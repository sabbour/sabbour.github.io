---
layout: post
title: "Reference-guided iterative reconstruction of a black-box audio engine"
description: "A reference-guided iterative reconstruction method for rebuilding a black-box audio engine using controlled differential comparisons."
tags:
  - audio
  - testing
  - software-engineering
  - ai
---

## Abstract

I present *reference-guided iterative reconstruction*, a method for rebuilding a complex software program when the original program can be executed but its source code is unavailable. The method treats the original program as a behavioral reference and uses controlled experiments to specify one subsystem at a time. Each subsystem is characterized under matched inputs, implemented against explicit comparison tolerances, and locked into a regression suite before moving to the next stage.

## 1. Background and motivation

A few weeks ago, I bought a ROLI [Seaboard Block](https://www.youtube.com/watch?v=6SCug5kUsBs), a compact [MIDI Polyphonic Expression (MPE)](https://midi.org/mpe-midi-polyphonic-expression) controller with a continuous key surface launched in 2017. ROLI Ltd went insolvent in 2021 and [again in 2026](https://find-and-update.company-information.service.gov.uk/company/13407346/insolvency), placing uncertainty on the future of the software powering the controller.

[Equator2](https://roli.com/us/product/equator2) is ROLI's software synthesizer, which uses per-note pitch bend, vertical slide, and finger pressure to modulate individual voices within a chord. Although third-party MPE synthesizers accept input from the Seaboard Block, preserving the behavior of existing Equator2 presets without relying on vendor maintenance or authorization requires an independent preset editor and synthesis engine.

As an experiment, I decided to build that replacement, [Solstice](https://github.com/sabbour/solstice), without access to Equator2's source code. I adopted reference-guided iterative reconstruction from the outset.

## 2. Reference-guided iterative reconstruction

Reconstructing a complex synthesizer from scratch requires both a specification of target behavior and a way to sequence work. Traditional unit tests verify internal code invariants, but they cannot establish behavioral agreement with an external black-box engine.

Reference-guided iterative reconstruction solves both problems by organizing development into four repeating steps:

1. Run the replacement against a frozen library of real presets to rank unimplemented constructs by prevalence.
2. Isolate one target stage under controlled inputs so its transfer behavior can be measured independently of upstream or downstream stages.
3. Implement the subsystem in a narrow slice against explicit audio, control-direction, and byte-preservation criteria.
4. Rerun the isolated suite, the shared signal-path suite, and the preset corpus to confirm that the new behavior holds in context and that no prior pass regressed.

## 3. Experimental method

### 3.1 End-to-end and isolated comparisons

A synthesizer turns note and gesture events into audio through a chain of stages: sound sources (wavetables, samples, noise, and granular engines), filters and routing, and an effects rack. Comparing only the final stereo output measures what a player hears, but any discrepancy in an early stage propagates downstream and obscures whether a later effect is accurate.

To separate whole-instrument behavior from single-stage behavior, the test harness runs comparisons at two points in that chain:

1. End-to-end comparison: Equator2 and Solstice load identical preset settings and receive the same MIDI notes, MPE gestures, and control changes at matched timestamps at a fixed sample rate (48 kHz, 512-sample blocks) and tempo (120 BPM). Each engine renders its own stereo output from start to finish.
2. Isolated effect comparison: to test one effect without source or filter differences, I render Equator2 with the target effect's mix set to zero and verify that the output matches an empty effects rack, confirming there is no hidden coloration or latency from the slot. That dry stereo signal feeds directly into Solstice's `EffectRack` processor, and Solstice's wet output is compared against Equator2's wet output under the same effect settings.

![Diagram showing the end-to-end comparison path through Equator2 and Solstice SourceProcessor, FilterProcessor, and EffectRack alongside the isolated effect comparison path using a verified dry stereo signal](/assets/images/reference-guided-iterative-reconstruction/figure-1-comparison-paths.svg)

### 3.2 Output measurements and acceptance criteria

Comparing audio from two synthesizers cannot rely on bit-exact sample equality. Even when given identical inputs, a reference synthesizer can vary across repeated runs due to noise generators, free-running modulators, and host state. To account for this, the harness separates exact invariants from bounded audio measurements.

For every test case, both renders are aligned over the same analysis window after compensating for reported plug-in latency. The harness then computes metrics targeting distinct failure modes:

1. Level and timing: output RMS summarizes overall loudness, while *residual RMS* measures the RMS of the sample-by-sample difference between the two aligned waveforms. Two renders can match in overall loudness even when a delay echo arrives late. The residual catches that offset, and an onset measurement locates when the sound starts.
2. Dynamics and stereo image: peak level records maximum amplitude, envelope profiles track amplitude decay over time, and stereo side level measures the difference between left and right channels.
3. Tone and control response: spectral profiles compare frequency balance across bands, and control-direction checks verify that turning a parameter moves the sound in the same direction in both engines.

Each test runs Equator2 multiple times on the same input to record its run-to-run variation alongside Solstice's comparison tolerance. Solstice runs its own repeat check to confirm deterministic output.

### 3.3 Verifying editable preset parameters

To verify that every knob, switch, and setting in a preset file can be edited cleanly, the test suite runs an automated sweep across all 452 editable preset parameters using the actual Equator2 VST3 plug-in.

For each parameter, Solstice writes modified preset files and loads them into the plug-in four times under the same note input: twice with unchanged settings (`noise A` and `noise B`) to measure the plug-in's normal run-to-run variation, once with the parameter set to its lowest value (`minimum`), and once at its highest value (`maximum`). Those four loads check three things:

1. Value readback: after loading the edited preset file, the plug-in reports the same parameter value that Solstice wrote.
2. Range limits: setting a parameter to its minimum or maximum stays within legal bounds without disturbing neighboring controls.
3. Audible effect: moving the parameter from minimum to maximum changes the rendered audio by more than the `noise A` and `noise B` baseline variation, confirming that the parameter changes the sound.

![Diagram showing the four-load parameter verification protocol: Solstice writes noise A, noise B, minimum, and maximum preset variants, loads each into Equator2 VST3 under the same note input, and checks value readback, range limits, and audible audio change above baseline noise](/assets/images/reference-guided-iterative-reconstruction/figure-2-parameter-verification.svg)

## 4. Multi-scale evaluation and execution

To track reconstruction progress systematically, the harness partitions verification into four scales.

| Scale | Target behavior | Recorded scope |
| --- | --- | --- |
| Preset parameters | Value readback, range limits, and audible sound changes when editing individual controls | 452 editable parameters tested inside the VST3 plug-in |
| Foundation | Sources, filters, routing, modulation, and levels in the shared signal path | 136 render pairs across 42 cases and six anchor checks |
| Effects | Individual controls, isolated effects, and rack combinations | 556 frozen cases (477 effect cases and 79 rack cases) |
| Installed presets | Parsing, asset resolution, and playback of real preset combinations | 2,434 installed preset paths |

Each scale plays a distinct role in the loop. The parameter sweep confirms that Solstice can edit each control in a preset file and that the reference plug-in responds to it. The installed-preset corpus prioritizes which capabilities to schedule next and measures generalization across real parameter combinations. Isolated effect fixtures specify exact control behavior. The Foundation suite guards shared synthesis, routing, and filter stages across all presets.

The same structure governs AI-assisted implementation. Each agent task is scoped to one recorded target from the ledger, paired with its exact reproduction inputs and acceptance tolerances. A proposed change merges only after passing its target suite and replaying all previously passing cases without regression. Every evidence record binds the verdict to specific engine builds, input fixtures, and comparison bounds.

Progress across recent Solstice milestones reflects this staged execution:

At the parameter layer, the automated sweep inside the VST3 plug-in passed value readback and range limits on all 452 editable parameters and confirmed an audible change on 431 of them. For the remaining 21 parameters, the test presets are being adjusted so each control sits in an active audio path.

At the parser layer, the corpus inventory grouped five older preset formats with structural edge cases, including duplicate Math parameter records in `8bit Syncovox`. One targeted parser update added support for all five forms and verified compilation, audible playback, and byte-identical unedited saves across 11 representative installed presets.

At the effect layer, implementing the native phaser satisfied all 27 isolated cases within tolerance (maximum residual RMS `0.0000881`), passed all 27 end-to-end cases, and matched Equator2's control direction across all nine parameters. At that revision, the installed-library audit rose from 922 to 1,250 passing paths across 2,434 scanned paths with zero regressions. That audit predates the parser update and leaves 509 failing paths and 675 unsupported 1.x files queued for subsequent iterations.

Remaining open tracks follow the same acceptance rules. On MPE expression routing, `12 String Steel Guitar` provides a concrete target for per-note Slide routing inside the native engine, separate from Studio Player's performance arpeggiator. Editor support for MPE connections remains open until curve handles and VST3 plug-in tests pass. In the Foundation suite, all 136 render pairs execute, with seven filter transfer cases awaiting native calibration.

## 5. Preset comparisons

### 5.1 Layered trance preset

As an end-to-end validation case for the phaser milestone, the representative layered trance preset compiles, renders audible stereo output in Solstice, and preserves identical bytes on an unedited save. The isolated phaser fixture set establishes a maximum residual RMS of 0.0000881 in linear sample units across 27 cases. The full-preset comparison below evaluates the complete signal chain through both engines.

> **Input placeholder.** Show the preset settings relevant to the phaser, the notes and velocities, and the interval after note release.
>
> **Figure 3 placeholder.** Show the aligned outputs at the same scale, then the residual waveform. Mark the note release and the region where the effect is easiest to hear.
>
> **Listening placeholder.** Add reference and replacement clips of the same phrase at the same playback gain. Because earlier revisions rejected the preset before phaser support landed, only the post-implementation comparison is plotted.

| Measurement | Value |
| --- | --- |
| Reference output RMS | TBD |
| Replacement output RMS | TBD |
| Residual RMS | TBD |
| Repeat variation in the reference | TBD |

### 5.2 Bell preset with macro control

A bell preset validates time-varying control routing. A performance macro raises the level of a second source from zero while shifting a filter cutoff. The comparison measures whether the same control trajectory introduces the second voice in both engines and shifts the spectrum consistently.

> **Input placeholder.** Show the note timeline and the macro values and times.
>
> **Figure 4 placeholder.** Mark the control change on the aligned waveforms. Show the residual before and after the change and report RMS over both intervals.
>
> **Listening placeholder.** Add the paired clips and indicate where to listen for the second voice.

<!-- Use publication-cleared renders for the figures and listening examples. Keep local campaign captures and report bundles out of the site repository. -->

## 6. Discussion

Reference-guided iterative reconstruction combines two established ideas into an executable development loop. The characterization step is *system identification*: applying controlled inputs and measuring outputs to propose a behavioral model. The verification step is *differential testing*: supplying matched inputs to two implementations and measuring their agreement. Pairing them turns the reference engine into both a work scheduler and an acceptance gate.

The same architecture applies to other black-box replacements. A legacy rules engine can be reconstructed by replaying production requests, comparing decisions and state transitions, and perturbing single fields near decision boundaries. A document renderer can use an existing document corpus to rank unsupported layout rules and verify each addition in isolation. A hardware simulator can use controlled stimuli to match response and settling times against a physical instrument.

Each domain requires controllable inputs, observable outputs, and domain-relevant agreement criteria. Passing tests establish behavioral agreement over the tested conditions. Different internal algorithms can satisfy the same behavioral contract.

## References

1. Lennart Ljung. *System Identification: Theory for the User*. 2nd ed., 1999.
2. William M. McKeeman. "Differential Testing for Software." *Digital Technical Journal*, 10(1), 1998.
