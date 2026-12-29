---
layout: post
title: "From a song to a synth preset with PRISM"
date: 2026-12-29T12:00:00.000Z
description: "How Solstice uses trained models and its own synth engine to find and refine a preset for a sound in a song."
excerpt: "PRISM starts with a sound in a song and searches for a Solstice preset to play, edit, and save."
image: /assets/images/2026-12-29-prism-sound-matching/hero.png
tags:
  - audio
  - machine-learning
  - synthesizers
  - open-source
---

## Abstract

PRISM is a sound-matching workflow for [Solstice](https://sabbour.me/solstice). You select a short passage from a song, and Solstice searches for a synth preset that produces a similar sound. The result is an editable preset, ready to play with different notes and adjust in the editor.

PRISM has two ways to find a starting sound. Factory mode uses a trained model to rank presets from an installed factory library. From scratch mode is being developed to predict a new patch from the sound. Both paths use the Solstice synth to render candidates and compare them with the selected audio. A search algorithm then refines the controls of the best candidate.

## 1. From testing a synth to using it as a search engine

In my [previous post](/2026/12/17/reference-guided-iterative-reconstruction.html), I described how controlled audio comparisons guide the development of Solstice's synth engine. PRISM uses that engine for a different task: finding settings that reproduce a sound you want to play.

Imagine hearing a soft synth lead in a song. Listen for its waveform, filter, envelope, and effects, then adjust controls until your own patch sounds close. That process is rewarding, but a sound does not reveal its settings directly. A dark waveform and a bright waveform through a low-pass filter can have a similar spectrum. Reverb, other instruments, and the notes themselves add more uncertainty.

PRISM treats the task as a search. A model proposes a starting point. Solstice plays the detected notes with that preset, compares the render with the reference, and tries changes that reduce the difference. Audition the result and decide whether it is useful.

## 2. Two models and one synth

The models answer different questions. Factory mode asks which known preset is a useful starting point. From scratch mode asks which settings to try without choosing a factory preset first. Both eventually produce a preset document that the same Solstice synth can play.

![Flow chart showing Factory and From scratch model training, followed by a shared song-to-preset matching and refinement loop](/assets/images/2026-12-29-prism-sound-matching/prism-paths.svg)

The Factory model and its metadata are bundled with Solstice. At match time, the model runs on the CPU and looks for compatible presets in the installed library. The planned From scratch model will download from Hugging Face on first use and use a verified local cache after that.

## 3. Training the Factory model

Factory training starts with the presets that Solstice can load and play. The data generator plays notes through the Solstice synth, renders each sound, and creates variations with known control changes. Each example has a known preset identity and a record of the edits used to make it.

The training input is a representation of the audio rather than the preset file itself. PRISM converts the sound into time-frequency features that describe how its energy changes over time. The labels tell the model which known preset produced the sound and which settings changed.

I also use examples that have passed through a separation process. A stem from a song often contains traces of other instruments, so a model trained only on clean synth renders would face a different input at match time. The separated examples give the model development data that is closer to the stems it will receive.

The Factory model learns to rank known identities and suggest edits for a selected identity. The current model covers 1,334 preset classes. On one held-out separated validation split, the correct class appeared in its top four predictions for 47.6% of examples. That measures retrieval among known classes. It is not a listening score or a claim that the final sound matches in 47.6% of songs.

The model's output identifies preset content by hash. At runtime, Solstice matches that identity against the installed library. A changed or missing file is skipped instead of being substituted by name. The model weights and their metadata ship with the application, while the actual library stays on the user's computer.

## 4. Training the From scratch model

From scratch training starts with generated patches. A patch is a set of valid synth choices and control values: which source is active, which waveform it uses, how the filter and envelope behave, and other supported settings.

The generator creates those settings first, then asks the Solstice synth to play them. Because the settings are known before the render, each audio example has an answer for the model to learn. A shard groups 100 generated patches. Each patch has three note plans, so a complete shard contains features for 300 renders. Renders that fail the audio checks, including checks for a usable note level, are rejected and generated again.

The first corpus focuses on built-in wavetable sounds, optional noise, and the supported filter and control choices. It does not cover every sound that Solstice will eventually be able to make. Patch families and note conditions are separated between training and validation so the model is evaluated on conditions it did not simply repeat during training.

The planned output is an absolute patch: structural choices plus values for the active controls. Solstice will apply that prediction to a neutral preset document, validate it, and compile it through the same synth engine. The neutral document supplies the required file structure; it does not supply a starting sound from the factory library.

The initial corpus targets 200,000 patches. A smaller 7,500-patch model is in training while the full corpus is generated. From scratch mode still needs model integration and end-to-end sound validation before it is ready to use.

## 5. Preparing the sound in a song

During a match, you import a recording and mark a short clip. PRISM separates the clip into stems so that the selected synth has less competition from the rest of the mix. Choose the automatic stem or select a different one.

PRISM then estimates the notes in that stem. The note sequence gives the Solstice synth something concrete to play: pitch, timing, and duration. The model receives features from the selected sound, while the renderer uses the same detected notes for each candidate. This separates two questions: which settings should Solstice try, and what notes should those settings play?

A second marked passage can contain the same sound. PRISM renders each passage separately and gives them equal weight when it compares a candidate. A result that fits one phrase but fails on another is a poor starting point for an instrument you want to play.

## 6. Choosing the first candidate

In Factory mode, the model ranks the installed library and Solstice takes up to four compatible starting presets. For each one, the model can also suggest control changes. Solstice renders the original copy and the edited proposal against the selected clip. The comparison chooses the best available starting candidate, including the unedited copy when the suggested changes do not help.

From scratch mode will instead decode the predicted settings into a new patch. It does not need a matching preset in the factory library. It still needs supported source types and assets that the Solstice synth can render. An invalid prediction or a missing required asset is an error, not a reason to silently replace the sound with a different one.

Neither path needs to overwrite an existing preset. The Factory path works on copies, and the From scratch path creates a new document. Controls that you pin keep their chosen values during the search.

## 7. Comparing and refining candidates

For each candidate, Solstice renders the same note sequence through its native synth and compares the resulting audio with the reference stem. The score combines measurements of spectral shape, mel-frequency energy, and the amplitude envelope. The comparison uses several time scales so that a short attack and a sustained tone both contribute.

The comparison also fits a bounded gain and a small onset offset. Those values help compare the sound when the stem and the synth render have different levels or slightly different starts. They are comparison values, not controls written into the preset. The displayed score runs from 0 to 100: a higher score means a smaller measured audio distance. It is not a probability that the preset is correct.

Once a starting candidate is chosen, PRISM refines its active continuous controls with [CMA-ES](https://arxiv.org/abs/1604.00772), an optimization method that learns where to search from the results of earlier trials. One generation proposes a population of control combinations. Solstice renders and scores each candidate, then the search adjusts its distribution toward combinations that performed better.

CMA-ES can learn that controls are related. For example, a brighter source and a lower filter cutoff can compensate for each other. Searching their values together lets the algorithm explore that relationship instead of treating every knob as an independent decision.

The search keeps categorical choices, such as a selected source or filter type, fixed for a starting candidate. Pinned controls also stay fixed. The current Factory integration uses 150 generations with a population of eight, which gives up to 1,200 candidate evaluations. Each evaluation renders once per clip, in addition to the starting renders. The best completed candidate remains available when a search is cancelled.

## 8. What the result means

Several patches can sound close on one note. PRISM can find a useful candidate without recovering the settings that produced the original recording. A clean note, an audible attack, and a release tail give the comparison more information. A second phrase or a different pitch helps expose a candidate that only fits one moment.

The model's job is to make the search start in a useful place. The Solstice renderer then tests that proposal against the selected audio, and CMA-ES searches for improvements. The score helps order candidates, but listening remains the final check. Audition the preset, adjust it in the regular Solstice editor, and save a copy when it works for you.

The Factory model is bundled in the current Dev release. Its CMA-ES integration is merged for the next Dev build. From scratch training, model delivery, and application integration are still in progress. End-to-end evaluation must also check that the resulting preset works on an unheard passage, not only on the clip used for matching.
