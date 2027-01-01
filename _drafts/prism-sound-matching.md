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

Suppose I pick out a plucked lead in a song. I can get the pitch right and still end up with a pad. The note swells in too slowly, and I can hear it well into the next one.

I'll walk through how [this version of Solstice](https://github.com/sabbour/solstice/tree/bc6872c1e61cefd25344f9e2ab00db403f951b69) turns a few seconds of audio into notes, chooses a starting sound, and searches for a better one.

## 1. From testing a synth to using it as a search engine

In my [previous post](/2026/12/17/reference-guided-iterative-reconstruction.html), I described how controlled audio comparisons guide the development of Solstice's synth engine. PRISM uses that engine for a different task: finding settings that reproduce a sound you want to play.

When I try to recreate a sound by ear, it's often hard to tell where to start. A dark waveform and a bright waveform through a low-pass filter can have a similar spectrum. Is that long tail part of the note, or am I hearing reverb?

PRISM treats the task as a search. A model proposes a starting point. Solstice plays the detected notes with that preset, compares the render with the reference, and tries changes that reduce the difference. Audition the result and decide whether it is useful.

## 2. Two models and one synth

The models answer different questions. Factory mode asks which known preset is a useful starting point. From scratch mode asks which settings to try without choosing a factory preset first. Both produce a preset document that the same Solstice synth can play.

![Flow chart showing Factory and From scratch model training, followed by a shared song-to-preset matching and refinement loop](/assets/images/2026-12-29-prism-sound-matching/prism-paths.svg)

Solstice ships both matching models. They run locally on the CPU. The separator and the model that finds notes download separately the first time you use them.

## 3. Training the Factory model

Factory training starts with the presets that Solstice can load and play. The data generator plays notes through the Solstice synth, renders each sound, and creates variations with known control changes. Each example has a known preset identity and a record of the edits used to make it.

The training input is a representation of the audio rather than the preset file itself. PRISM converts the sound into time-frequency features that describe how its energy changes over time. The labels tell the model which known preset produced the sound and which settings changed.

I also use examples that have passed through a separation process. A stem from a song often contains traces of other instruments, so a model trained only on clean synth renders would face a different input at match time. The separated examples give the model development data that is closer to the stems it will receive.

The [bundled Factory model](https://github.com/sabbour/solstice/blob/887d1b2c/docs/design/prism.md#factory-training-evidence) covers 1,042 Equator 2 presets. I trained it on 106,024 clean examples and 53,189 separated examples and picked the checkpoint from epoch 29. On held-out separated audio, the preset I used to make the sound ranked first 32.45% of the time. It made the top four 46.62% of the time. On clean audio, those numbers were 63.41% and 75.85%.

That's a big drop from clean audio. It's also a different question from the one I ask when I play the result. If a second preset sounds closer after a few edits, I'll take it.

The model's output identifies preset content by hash. At runtime, Solstice matches that identity against the installed library. A changed or missing file is skipped instead of being substituted by name. The model weights and their metadata ship with the application, while the actual library stays on the user's computer.

## 4. Training the From scratch model

From scratch training starts with generated patches. A patch is a set of valid synth choices and control values: which source is active, which waveform it uses, how the filter and envelope behave, and other supported settings.

The generator creates those settings first, then asks the Solstice synth to play them. Because the settings are known before the render, each audio example has an answer for the model to learn. A shard groups 100 generated patches. Each patch has three note plans, so a complete shard contains features for 300 renders. Renders that fail the audio checks, including checks for a usable note level, are rejected and generated again.

The version in Solstice comes from the 7,500-patch pilot. That's 17,061 training examples and 5,439 validation examples. The sounds use built-in wavetables, optional noise, filters, and modulation.

The model output is an absolute patch: structural choices plus values for the active controls. Solstice applies that prediction to a neutral preset document, validates it, and compiles it through the same synth engine. The neutral document supplies the required file structure rather than a starting sound from the factory library.

### Why I kept the smaller model

I also trained a model on a [larger dataset of 200,000 patches](https://github.com/sabbour/solstice/issues/68#issuecomment-8216993583), or 600,000 renders. Training error fell, but validation error rose from 34.38 to 45.75. On six development sounds, one audio measure improved and the other got worse before refinement. I kept the pilot in the app.

One problem was how I split the data. All the Pulse waveforms landed in validation. Neither model learned to identify Pulse. In a [later experiment with mixed batches](https://github.com/sabbour/solstice/issues/829#issuecomment-8245453636), the model recognized Pulse in 378 of 1,187 unseen patches, but it got worse at Triangle, Square, and Scratch Morph.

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

### Choose the stem

On the PRISM page, **you choose the stem**. Select **Separate stems**, pick **Other**, and use **Play stem**. If you hear the bass clearly but the pluck is missing, try **Piano**. With DeFormer, I'd try **Keys** first. Switching stems reuses the audio from the same separation.

For unattended runs, I also have a [headless stem chooser](https://github.com/sabbour/solstice/blob/887d1b2c/src/app/PrismStemChoice.cpp). It finds notes in the mix and measures each stem's share of the energy around each active pitch in short windows. If **Other** has 80% of the energy near 440 Hz, it gets 0.8 of that vote. A much louder bass note gets one vote to split too. The highest average share wins. That picks out pitched material, but it doesn't tell me which part of the song you wanted to play.

### Find the notes and pitches

When you select a stem, [MuScriptor](https://huggingface.co/MuScriptor) transcribes it. The [local worker](https://github.com/sabbour/solstice/blob/887d1b2c/tools/prism/muscriptor_worker.py) mixes the stem down to mono and resamples it at 16 kHz. It pairs each note's start and end events, drops drum events, and trims notes at the clip boundary. The stereo stem stays intact for the sound comparison.

Under **Note model**, choose Small (412 MB), Medium (1.23 GB), or Large (5.47 GB, the default). Those are the weight downloads. For the first download, accept the selected model's license on Hugging Face and save a read token in PRISM settings. Each size keeps its own local weights and note results. Switching sizes keeps the separated audio and reruns transcription for the selected stem.

Suppose MuScriptor returns MIDI note 69 from 0.10 to 0.35 seconds. That's an A4 at 440 Hz with a key press of 250 milliseconds. If you hear two plucks but **Notes** lists one long A4, fix the reference first. Another minute of filter adjustments won't put the second key press back.

### Two searches or two clips?

**Compare both** is the default when both modes are available. It runs Factory and From scratch in parallel with the same notes and one clock. Each keeps its own best preset, previews, and search history. Switch **View result** to hear what each one came up with.

**Match both clips** asks a different question. Can one preset play the pluck in the verse and the higher phrase in the chorus? Mark two passages from the same recording and leave at least 100 milliseconds after the last note in each. PRISM renders both passages separately and averages their losses. During refinement, a better average has to come without making either passage worse.

## 7. Choosing the first candidate

In Factory mode, Solstice takes up to four ranked presets that it can find and edit in your library. It renders each original and the model's proposed edits. Say the model ranks a pad first and a muted lead third. If the original lead plays the phrase better than any of the proposed edits, the search starts from a copy of that lead.

From scratch builds a new patch from the predicted settings. For a lead, it starts Source 1 at zero semitones so the oscillator follows the notes. With a wavetable and a noise source, it also tries a cleaner mix with less noise, filter drive, and wet effects during refinement.

If I want the lead an octave lower, I can pin **Source 1 Coarse** at −12 semitones. The pin overrides the starting value and takes that control out of the search. The rest of my open preset stays out of the starting sound.

## 8. Comparing and refining candidates

### What goes into the score?

Two oscillators playing the same note can start at different points in the waveform. Subtract one recording from the other and the difference can be huge. Instead, PRISM lines up their volume envelopes within 30 milliseconds in either direction, in 1-millisecond steps. It matches their energy with a gain between 0.25 and 4. Those adjustments apply to the comparison. The preset keeps its own level and timing.

The [full-clip comparison](https://github.com/sabbour/solstice/blob/887d1b2c/src/app/PrismSpectralScore.cpp) looks at the spectrum in windows of 512, 1,024, and 2,048 samples. At 48 kHz, that's roughly 11, 21, and 43 milliseconds. The shorter windows catch sudden changes. The longer ones separate nearby frequencies more clearly.

PRISM weights the spectral difference by 0.5, the scaled log-mel difference by 0.25, and the volume envelope difference by 0.25. It adds a penalty when a strong pitch in the reference loses its share of the energy in the render. A burst of noise can follow the volume of my pluck perfectly and still miss the note.

### Where did the pluck go?

Imagine three short A4s over a held chord. The chord accounts for most of the energy in the clip. A preset that gets the chord right but smears the three attacks together can score surprisingly well.

So [the refinement code](https://github.com/sabbour/solstice/blob/bc6872c1/src/app/PrismRefinement.cpp) also listens at each note's pitch. For A4, it measures 440, 880, and 1,320 Hz and follows whichever is strongest in the first 80 milliseconds. It compares 40-millisecond windows at the start, just after it, halfway through the note, and just before key-up. It measures each level relative to the note's peak.

PRISM looks for notes that last 100 to 600 milliseconds. At least a third of the audible notes in that group must peak early and lose at least 20% of their level before key-up. It needs three distinct starts that fit that pattern. So the two notes in the screenshot get the full-clip comparison, while three clear plucks can also get this extra comparison.

Decay happens while I hold the key. Release starts when I let go. With 100 milliseconds of audio after key-up, PRISM also measures the sound 40 milliseconds into the release, unless the next note masks that frequency. Two exposed endings inside a phrase give it enough evidence to adjust release even when the clip cuts off at the last note.

Sometimes I hear a rest, but MuScriptor holds the A4 right up to the next attack. So I [measure the gap in the stereo stem](https://github.com/sabbour/solstice/blob/bc6872c1/src/app/PrismJointMatch.cpp#L242-L298). Both modes look for a 60-millisecond stretch at least 16 dB quieter than both the preceding sound and the next attack. If it stays quiet, PRISM ends the note or a stack of aligned octaves at the drop. It leaves chords, overlapping notes, and the original transcription intact. The search and replay use the same copy with the revised endings.

If the notes already leave a gap, PRISM [tries a shorter release](https://github.com/sabbour/solstice/blob/bc6872c1/src/app/PrismRefinement.cpp#L564-L593) of 20 milliseconds and leaves the other controls alone. If it moved a note ending, it also caps attack at 7.5 milliseconds and the delay and reverb mixes at 10%. After two generations, From scratch tries those limits on its best sound so far. A shorter release can work better once the mix is right.

For a clear plucked phrase, PRISM tries a faster attack and a tighter envelope with less delay. With a median note length of 250 milliseconds, the tight version aims for about 5 milliseconds of attack, 94 of decay, and 14 of release. PRISM also tries shortening decay and release separately when those controls are free and the envelope is unsynced. These ideas take the place of random trials. They have to beat the other sounds on the same score.

### How the next eight sounds get picked

I use [covariance matrix adaptation evolution strategy](https://arxiv.org/abs/1604.00772), or CMA-ES. Think of a dot on a graph with filter cutoff on one axis and resonance on the other. Each dot is a preset. In the [actual search](https://github.com/sabbour/solstice/blob/bc6872c1/src/prism/PrismCmaEs.cpp), each free continuous control gets its own axis, scaled to its range. The source and filter types stay fixed for that search.

The search starts at the chosen preset. It draws eight sets of settings per generation from a bell-shaped distribution, with the targeted trials taking some of those slots. If a draw goes past a control's limit, it reflects back into range. Solstice renders the phrase with each set and ranks the results by unrounded loss.

The best four move the center. Their weights come from `log(4.5) - log(rank)`, normalized to add up to one. That's about 53%, 29%, 14%, and 4%. If their cutoff values are 0.2, 0.3, 0.4, and 0.5, the next center lands near 0.27.

The covariance update combines the steps those four took from the old center with a running record of the direction the center has moved. If higher cutoff keeps working better with lower resonance, the next batch spreads out along that diagonal. A second running record measures movement relative to the current spread. Consistent steps lengthen the overall stride. Steps that cancel each other shorten it.

Each mode has room for 150 generations of eight trials, or 1,200 evaluations after initialization. A partial batch can produce a better sound, but it takes a complete batch to update the distribution.

The clock starts after separation and transcription. It defaults to 300 seconds, and you can set it from 1 to 86,400 seconds. At the limit, **Continue +60 s** resumes the search. Select **Stop and keep** to take the best completed candidate.

### Listen while the search runs

In the [Solstice Dev build](https://github.com/sabbour/solstice/releases/tag/dev), you don't have to wait for the search to finish. Take the two notes in [this From scratch search](/assets/images/2026-12-29-prism-sound-matching/hero.png). Select **Play Reference** to hear the Keys stem, then **Play 1** to hear the highest-scoring preset play the same phrase. PRISM keeps up to three distinct previews per mode. Try **Play 2** and listen for the first note ringing over the second.

The latest trial scored 75, but the best one scored 81. Select a dot to hear that trial. The star marks the best score. PRISM uses principal component analysis on the first generation to pick two axes and keeps them fixed. Here they show 68.2% of the variation across seven controls. Two dots close together can still sound quite different.

![PRISM shows Glass Horizon as the Factory starting preset, the search map, and a heatmap of seven controls across eight generations.](/assets/images/2026-12-29-prism-sound-matching/prism-heatmap.png)

Switch **View result** to **Factory**. Here, **Factory start** says **Glass Horizon**. That name stays put as PRISM edits the copy. Select **Show heatmap** and follow **Amp Envelope Release** across the row. Each column shows the winner of one generation, even if an earlier generation scored higher. The colors show control settings relative to their ranges. Under **Changes**, the release went from 8 milliseconds to 0.39 seconds. That's enough time for the two notes to overlap.

## 9. What the result means

PRISM displays `floor(100 / (1 + loss))`. A loss of 0.25 gives 80. So does 0.24. The search prefers 0.24, even though the number on screen hasn't moved. That 80 measures similarity on this phrase. A preset with a long release can score well on a held chord and turn a fast run into a blur.

For that plucked lead, I'd listen to the gaps between the notes. If the candidate fills them, I'd load it in the editor and bypass the effects. If the gap comes back, I'd turn down the delay or reverb. If I still hear the note, I'd shorten the amp envelope's release. Then I'd play the phrase an octave higher. That's the part I wanted a preset for in the first place.
