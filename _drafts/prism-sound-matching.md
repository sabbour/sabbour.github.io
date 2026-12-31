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

PRISM's design has two paths to a starting sound. Factory mode uses a trained model to rank presets from an installed factory library. From scratch mode predicts a new patch from the sound. Both paths use the Solstice synth to render candidates and compare them with the selected audio. A search algorithm then refines the controls of the best candidate.

I ran a signed Dev build on an original synthetic clip against a mixed library of 1,835 installed presets. It matched the clip and saved a format 2.0.11 candidate preset.

On an approved song excerpt, the first-candidate controller test passed in both Factory and From scratch modes with fixed stems and notes. The full Factory run hit a separate Multi-mod route error ([#847](https://github.com/sabbour/solstice/issues/847)); the full From scratch run reached an external one-hour timeout ([#850](https://github.com/sabbour/solstice/issues/850)). Neither run saved playable song artifacts.

## 1. From testing a synth to using it as a search engine

In my [previous post](/2026/12/17/reference-guided-iterative-reconstruction.html), I described how controlled audio comparisons guide the development of Solstice's synth engine. PRISM uses that engine for a different task: finding settings that reproduce a sound you want to play.

Imagine hearing a soft synth lead in a song. Listen for its waveform, filter, envelope, and effects, then adjust controls until your own patch sounds close. That process is rewarding, but a sound does not reveal its settings directly. A dark waveform and a bright waveform through a low-pass filter can have a similar spectrum. Reverb, other instruments, and the notes themselves add more uncertainty.

PRISM treats the task as a search. A model proposes a starting point. Solstice plays the detected notes with that preset, compares the render with the reference, and tries changes that reduce the difference. Audition the result and decide whether it is useful.

## 2. Two models and one synth

The models answer different questions. Factory mode asks which known preset is a useful starting point. From scratch mode asks which settings to try without choosing a factory preset first. Both produce a preset document that the same Solstice synth can play.

![Flow chart showing Factory and From scratch model training, followed by a shared song-to-preset matching and refinement loop](/assets/images/2026-12-29-prism-sound-matching/prism-paths.svg)

The delivery design bundles both models and their metadata with Solstice for CPU inference without a first-use model download. Factory mode looks for compatible presets in the installed library.

## 3. Training the Factory model

Factory training starts with the presets that Solstice can load and play. The data generator plays notes through the Solstice synth, renders each sound, and creates variations with known control changes. Each example has a known preset identity and a record of the edits used to make it.

The training input is a representation of the audio rather than the preset file itself. PRISM converts the sound into time-frequency features that describe how its energy changes over time. The labels tell the model which known preset produced the sound and which settings changed.

I also use examples that have passed through a separation process. A stem from a song often contains traces of other instruments, so a model trained only on clean synth renders would face a different input at match time. The separated examples give the model development data that is closer to the stems it will receive.

The Factory model learns to rank known presets and suggest edits for a selected preset. I completed Equator 2-only training across 1,042 preset classes and selected epoch 29. On held-out examples, the correct preset ranked first 32.45% of the time and in the top four 46.62% of the time. These numbers measure preset retrieval, not how close the final sound is. I'm preparing the new model for delivery; it is not in Dev yet.

The refinement and controller suite also passed 35 focused native cases with 1,290 assertions. Those cases include synthetic renders and replay through the Solstice synth, pinned controls, and cancellation.

The model's output identifies preset content by hash. At runtime, Solstice matches that identity against the installed library. A changed or missing file is skipped instead of being substituted by name. The model weights and their metadata ship with the application, while the actual library stays on the user's computer.

## 4. Training the From scratch model

From scratch training starts with generated patches. A patch is a set of valid synth choices and control values: which source is active, which waveform it uses, how the filter and envelope behave, and other supported settings.

The generator creates those settings first, then asks the Solstice synth to play them. Because the settings are known before the render, each audio example has an answer for the model to learn. A shard groups 100 generated patches. Each patch has three note plans, so a complete shard contains features for 300 renders. Renders that fail the audio checks, including checks for a usable note level, are rejected and generated again.

The full synthetic dataset is now complete: 200,000 patches and 600,000 rendered rows, split into 453,483 training rows and 146,517 validation rows. The baseline intentionally holds out the Pulse waveform family, with 95,880 rows in validation. This tests whether the model can generalize to a waveform it never trains on. I prepared a separate supplement for training only.

I started the full training run at 15:57 UTC on December 29, 2026. Three of eight epochs have finished, and full training continues with a checkpoint saved. Training loss fell from 12.93 to 11.96 to 11.58. Validation loss rose from 34.38 to 42.64 to 46.69. Epoch 1 remains the best saved candidate so far on validation loss. Waveform accuracy and listening quality are separate measures. There are no new waveform or listening results yet.

On 5,439 permitted synthetic validation rows from the same split, the 200k model at epoch 1 reached 16.82% waveform accuracy, versus 15.54% for the 7,500-patch model. Both had 0% Pulse recall across 3,561 Pulse rows. Results varied by waveform, and these are not listening ratings. The supplement gives a later comparison a way to test whether training on Pulse changes that gap.

I compared a baseline and a supplemented model in a matched local Pulse pilot, with 2,500 updates each and the same 5,439 frozen synthetic validation rows. The supplement added 1,200 patches and 3,600 training renders. Validation loss fell from 21.92 to 14.55, but neither model predicted Pulse, and non-Pulse accuracy went from 37.81% to 37.17%. Lower composite loss did not fix waveform recognition. The next check compares behavior on training notes and frozen notes.

The provisional model trained on 7,500 patches matched my original 3.5-second synthetic mix. Across 1,201 renders, PRISM's audio-match score rose from 66 to 70, and the run saved a format 2.0.11 preset with two native stereo renders. That score measures audio similarity, not listening quality.

The first corpus focuses on built-in wavetable sounds, optional noise, and supported filter and control choices. Patch families and note conditions are separated between training and validation so the model is evaluated on conditions it did not repeat during training.

The model output is an absolute patch: structural choices plus values for the active controls. Solstice applies that prediction to a neutral preset document, validates it, and compiles it through the same synth engine. The neutral document supplies the required file structure rather than a starting sound from the factory library.

## 5. How the models learn

The models use supervised learning. Each training example pairs a rendered sound with the preset identity or patch settings that produced it. Both models are built with [PyTorch](https://pytorch.org/) and use convolutional neural networks to learn patterns in the sound features.

### Turn audio into features

Solstice renders stereo audio at 48 kHz. The feature extractor separates the stereo signal into a mid channel, which carries the shared content, and a side channel, which carries the difference between left and right:

```text
mid  = (left + right) / 2
side = (left - right) / 2
```

For each channel, a short-time Fourier transform measures how the spectrum changes over time. Triangular filters combine the magnitudes into 128 mel bands, and a logarithm compresses those values. The model input has 200 time frames, two channels, and 128 bands: 51,200 values per example. The From scratch model uses a mask to ignore padded frames in short clips.

### Factory network

The Factory model uses four convolutional layers to turn those features into a fixed-length audio representation. A classification head scores the known preset classes. After selecting a class, the network combines the audio representation with an embedding of that class and predicts edits, source choices, and asset choices for that candidate.

During training, classification losses compare the predicted classes and choices with the known labels. A separate error measures the predicted control edits against the edits used in the render. Control ranges scale that error so fields with larger numerical ranges do not dominate it.

### From scratch network

The From scratch model uses a smaller two-layer convolutional encoder. After pooling the audio features, separate output heads predict continuous control values, categorical choices, topology, and which controls are active. A continuous output can describe a filter value. A categorical output can choose a waveform. The activity mask tells the decoder which values belong to the predicted patch.

Its loss combines an activity-mask error, classification errors for active choices, and absolute errors for active continuous controls. Inactive controls do not contribute a value error. This matters when, for example, a control belongs to a source that is switched off.

### Train and export

Training processes examples in batches. A loss function measures how the predictions differ from the labels. Backpropagation calculates the gradients, and the Adam optimizer updates the network weights. Validation uses held-out examples to measure performance during training.

The trained network is exported to ONNX. The export is compared with the PyTorch model on fixed inputs, then [ONNX Runtime](https://onnxruntime.ai/) runs the model on the CPU in Solstice. The bundled metadata records the input and output contract, normalization, model size, and hash so Solstice can reject a mismatched model.

## 6. Preparing the sound in a song

During a match, you import a recording and mark a clip of up to four seconds. The recording contains a mixture of instruments, so PRISM first separates the clip and then estimates the notes in the selected stem.

### Separate the clip into stems

The default separator uses [Hybrid Transformer Demucs](https://arxiv.org/abs/2211.08553), or HTDemucs. It is a neural network trained to separate a mixture into instrument groups. Its time and frequency paths analyze the waveform and its spectrum, while a transformer shares information between those representations. The model returns six stereo stems: drums, bass, other, vocals, guitar, and piano.

Solstice takes up to 0.75 seconds of neighboring audio on each side of the marked clip and converts the input to 44.1 kHz stereo. The extra context gives the separator more of the sound's attack and decay. HTDemucs processes a 7.8-second window. Solstice pads a shorter input, trims away the context, and restores the stems to the source sample rate and clip length.

Solstice also offers [DeFormer](https://arxiv.org/abs/2612.27220). It encodes the stereo mixture into a shared representation, lets the instrument streams exchange information through time-frequency attention, and decodes each stem. Solstice uses DeFormer-S through a separate CPU worker. It separates 12 instrument groups, including **Keys** as its own stem alongside bass, piano, guitars, and strings.

DeFormer uses a four-second window centered on the clip. When the marked clip fills that window, less neighboring context fits. Both separators return their stems to the same PRISM cache, so the later note and matching stages work with either choice.

The stems are estimates. A synth can appear in **Other**, **Piano**, **Keys**, or another stem, and a stem can contain traces of more than one instrument. Listen to the separated stems and choose one yourself.

### Choose the stem

For an automatic choice, PRISM first runs [Basic Pitch](https://arxiv.org/abs/2203.09893) on the marked mixture to estimate stable pitches. It then measures how much energy each stem contains near each pitch. Each pitch gets an equal vote, and the vote is shared between stems according to their energy at that frequency. This stops a loud low note from dominating the choice solely because of its level.

The stem with the highest average share becomes the initial choice. If the mixture has no stable pitch evidence, PRISM starts with **Other** for HTDemucs or **Keys** for DeFormer and marks that choice as an estimate. A different stem can be selected without separating the clip again.

### Find the notes and pitches

PRISM analyzes the chosen stem again with Basic Pitch, a neural network for polyphonic note transcription. Solstice converts the stem to mono at 22.05 kHz and runs the model over overlapping windows. Basic Pitch returns per-frame predictions for note activity and onsets across 88 note bins.

The decoder looks for onset peaks, follows the activity of each pitch, and turns sustained regions into note events. It reports a start, an end, a MIDI note number, a frequency, and a confidence value for each event. MIDI note 69, for example, maps to A4 at 440 Hz. Multiple notes can overlap, so a chord does not need to be reduced to one pitch.

The detected note sequence gives the Solstice synth the pitches and timing to play. The matching model receives features from the selected sound, while the renderer uses the same notes for every candidate. A wrong stem or missed note can affect the search, which is why the page shows the notes and lets you choose another stem or clip.

A second marked passage can contain the same sound. PRISM renders each passage separately and gives them equal weight when it compares a candidate. A result that fits one phrase but fails on another is a poor starting point for an instrument you want to play.

## 7. Choosing the first candidate

In Factory mode, the model ranks the installed library and Solstice takes up to four compatible starting presets. For each one, the model can also suggest control changes. Solstice renders the original copy and the edited proposal against the selected clip. The comparison chooses the best available starting candidate, including the unedited copy when the suggested changes do not help.

From scratch mode decodes the predicted settings into a new patch. It needs supported source types and assets that the Solstice synth can render. An invalid prediction or a missing required asset returns an error.

The Factory path works on copies, and the From scratch path creates a new document. Both preserve existing presets. Controls that you pin keep their chosen values during the search.

## 8. Comparing and refining candidates

For each candidate, Solstice renders the same note sequence through its native synth and compares the resulting audio with the reference stem. The score combines measurements of spectral shape, mel-frequency magnitudes, and the amplitude envelope. The comparison uses several time scales so that a short attack and a sustained tone both contribute.

The comparison also fits a bounded gain and a small onset offset. Those values help compare the sound when the stem and the synth render have different levels or slightly different starts. They are comparison values, not controls written into the preset. The displayed score runs from 0 to 100: a higher score means a smaller measured audio distance. It is not a probability that the preset is correct.

Once a starting candidate is chosen, PRISM refines its active continuous controls with [CMA-ES](https://arxiv.org/abs/1604.00772), an optimization method that learns where to search from the results of earlier trials. One generation proposes a population of control combinations. Solstice renders and scores each candidate, then the search adjusts its distribution toward combinations that performed better.

CMA-ES can learn that controls are related. For example, a brighter source and a lower filter cutoff can compensate for each other. Searching their values together lets the algorithm explore that relationship instead of treating every knob as an independent decision.

The search keeps categorical choices, such as a selected source or filter type, fixed for a starting candidate. Pinned controls also stay fixed. Each evaluation renders once per clip. When the time limit runs out, PRISM pauses. You can give it another minute or select **Stop and keep** to keep the best completed candidate.

### Listen while the search runs

In the [Solstice Dev build](https://github.com/sabbour/solstice/releases/tag/dev), you don't have to wait for the search to finish. Take the two notes in [this From scratch search](/assets/images/2026-12-29-prism-sound-matching/hero.png). Select **Play Reference** to hear the Keys stem, then **Play 1** to hear the highest-scoring preset play the same phrase. PRISM keeps up to three distinct previews per mode. Try **Play 2** and listen for the first note ringing over the second.

The latest trial scored 75, but the best one scored 81. Where did the search go in between? Each dot on the search map represents a set of control values. Select one to hear that trial. The star marks the best score. Two dots close together can sound quite different because the map shows just two dimensions of a seven-control search.

![PRISM shows Glass Horizon as the Factory starting preset, the search map, and a heatmap of seven controls across eight generations.](/assets/images/2026-12-29-prism-sound-matching/prism-heatmap.png)

When you run **Compare both**, switch **View result** to **Factory**. Here, **Factory start** says **Glass Horizon**. That name stays put as PRISM edits the copy. Select **Show heatmap** and follow **Amp Envelope Release** across the row. Each column shows the best trial in one generation. Under **Changes**, the release went from 8 milliseconds to 0.39 seconds. That's enough time for the two notes to overlap.

## 9. What the result means

Several patches can sound close on one note. PRISM can find a useful candidate without recovering the settings that produced the original recording. A clean note, an audible attack, and a release tail give the comparison more information. A second phrase or a different pitch helps expose a candidate that only fits one moment.

The model's job is to make the search start in a useful place. The Solstice renderer then tests that proposal against the selected audio, and CMA-ES searches for improvements. The score helps order candidates, but listening remains the final check. Audition the preset, adjust it in the regular Solstice editor, and save a copy when it works for you.
