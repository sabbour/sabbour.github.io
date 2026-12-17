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

I present *reference-guided iterative reconstruction*, a method for rebuilding an audio engine when the original program can be executed but its source code is unavailable. The method treats the original program as a behavioral reference and uses controlled experiments to specify one subsystem at a time. Each subsystem is characterized under matched inputs, implemented against explicit comparison tolerances, and locked into a regression suite before moving to the next stage. I apply this method to reconstruct the synthesis engine of Equator2 in [Solstice](https://github.com/sabbour/solstice) across editable preset parameters, individual effects, the shared signal path, and a corpus of installed presets. Two musical examples show how waveform comparisons and listening evaluate the end-to-end result.

## 1. Background and motivation

This project addresses a software-longevity dependency for expressive MIDI hardware. ROLI launched the [Seaboard Block](https://musictech.com/news/roli-launches-seaboard-block/) on June 8, 2017, as a compact MIDI Polyphonic Expression (MPE) controller with a continuous key surface. In [Equator2](https://roli.com/us/product/equator2), ROLI's software synthesizer, per-note pitch bend, vertical slide, and finger pressure modulate individual voices within a chord.

Corporate continuity for that software became uncertain after two insolvencies. The original ROLI Ltd entered administration in August 2021, and its successor, Luminary Roli Limited, entered administration in October 2026 ([Companies House](https://find-and-update.company-information.service.gov.uk/company/13407346/insolvency)). Although third-party MPE synthesizers accept input from the Seaboard Block, preserving the behavior of existing Equator2 presets without relying on vendor maintenance or authorization requires an independent preset editor and synthesis engine.

To build that replacement, [Solstice](https://github.com/sabbour/solstice), without access to Equator2's source code, I adopted reference-guided iterative reconstruction from the outset.

## 2. Reference-guided iterative reconstruction

Reconstructing a complex synthesizer from scratch requires both a specification of target behavior and a way to sequence work. Traditional unit tests verify internal code invariants, but they cannot establish behavioral agreement with an external black-box engine.

Reference-guided iterative reconstruction solves both problems by organizing development into four repeating steps:

1. Run the replacement against a frozen library of real presets to rank unimplemented constructs by prevalence.
2. Isolate one target stage under controlled inputs so its transfer behavior can be measured independently of upstream or downstream stages.
3. Implement the subsystem in a narrow slice against explicit audio, control-direction, and byte-preservation criteria.
4. Rerun the isolated suite, the shared signal-path suite, and the preset corpus to confirm that the new behavior holds in context and that no prior pass regressed.

Applying this sequence to the phaser illustrates the workflow. The corpus inventory ranked the phaser as a high-impact target, affecting 321 installed presets and templates. Isolating the phaser first kept source, filter, and modulation differences out of the measurement. Once its parameter response matched Equator2 in isolation, full-preset runs validated integration.

## 3. Experimental method

### 3.1 Matched inputs and isolated effects

The test harness runs comparisons at two points in the signal chain. In an end-to-end comparison, both Equator2 and Solstice load identical preset settings and receive identical note events and control changes at matched timestamps. Each engine generates its own audio. End-to-end runs measure what a player hears from the complete instrument.

In an isolated effect comparison, the comparison begins after the source stage. I capture the reference signal with the effect mix set to zero and verify that it matches an empty rack. Those dry stereo samples feed directly into Solstice's effect processor, and its output is compared against the reference wet output. Isolating the dry input removes source-stage differences from the effect measurement.

> **Figure 1 placeholder.** Show both setups. The end-to-end path starts with a shared note timeline and preset settings. The isolated path starts with a shared dry stereo signal.

### 3.2 Output measurements

Both renders are compared over the same time window after compensating for reported latency. Output RMS summarizes signal level. *Residual RMS* is the RMS of the sample-by-sample difference between the two aligned waveforms. Two renders can share the same output RMS even when an echo arrives late. The residual registers that timing offset, and an onset measurement or waveform plot locates it.

Additional metrics target specific signal properties. Peak level records maximum amplitude. Stereo side level measures the difference between left and right channels. Spectral and envelope profiles track frequency distribution and amplitude over time.

Repeated runs of the reference engine measure its baseline variation under identical inputs. That repeat variance is recorded separately from the comparison tolerance applied to Solstice, and Solstice runs its own repeatability check. Unedited presets carry an exact byte-level invariant: opening and saving a preset without edits must produce identical bytes.

### 3.3 Verifying editable preset parameters

To verify that every knob, switch, and setting in a preset file can be edited cleanly, the test suite runs an automated sweep across all 452 editable preset parameters using the actual Equator2 VST3 plug-in.

For each parameter, Solstice writes modified preset files and loads them into the plug-in four times under the same note input: twice with unchanged settings (`noise A` and `noise B`) to measure the plug-in's normal run-to-run variation, once with the parameter set to its lowest value (`minimum`), and once at its highest value (`maximum`). Those four loads check three things:

1. Value readback: after loading the edited preset file, the plug-in reports the same parameter value that Solstice wrote.
2. Range limits: setting a parameter to its minimum or maximum stays within legal bounds without disturbing neighboring controls.
3. Audible effect: moving the parameter from minimum to maximum changes the rendered audio by more than the `noise A` and `noise B` baseline variation, confirming that the parameter changes the sound.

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

At the parameter layer, the automated sweep inside the VST3 plug-in passed value readback and range limits on all 452 editable parameters and confirmed an audible change on 431 of them. The remaining 21 parameters are tracked in [#219](https://github.com/sabbour/solstice/issues/219), where the test presets are being adjusted so each control sits in an active audio path.

At the parser layer, the corpus inventory grouped five older preset formats with structural edge cases, including duplicate Math parameter records in `8bit Syncovox`. A single targeted [parser slice](https://github.com/sabbour/solstice/pull/350) added support for all five forms and verified compilation, audible playback, and byte-identical unedited saves across 11 representative installed presets.

At the effect layer, implementing the native phaser in [PR #344](https://github.com/sabbour/solstice/pull/344) satisfied all 27 isolated cases within tolerance (maximum residual RMS `0.0000881`), passed all 27 end-to-end cases, and matched Equator2's control direction across all nine parameters. At that revision, the [installed-library audit](https://github.com/sabbour/solstice/issues/286) rose from 922 to 1,250 passing paths across 2,434 scanned paths with zero regressions. That audit predates the parser slice and leaves 509 failing paths and 675 unsupported 1.x files queued for subsequent iterations.

Remaining open tracks follow the same acceptance rules. On MPE expression routing, `12 String Steel Guitar` provides a concrete target for per-note Slide routing inside the native engine, separate from Studio Player's performance arpeggiator. Editor support for MPE connections in [PR #348](https://github.com/sabbour/solstice/pull/348) remains open until curve handles and VST3 plug-in tests pass. In the Foundation suite, all 136 render pairs execute, with seven filter transfer cases tracked in [#340](https://github.com/sabbour/solstice/issues/340) awaiting native calibration.

## 5. Preset comparisons

### 5.1 Layered trance preset

As an end-to-end validation case for the phaser milestone, the representative layered trance preset compiles, renders audible stereo output in Solstice, and preserves identical bytes on an unedited save. The isolated phaser fixture set establishes a maximum residual RMS of 0.0000881 in linear sample units across 27 cases. The full-preset comparison below evaluates the complete signal chain through both engines.

> **Input placeholder.** Show the preset settings relevant to the phaser, the notes and velocities, and the interval after note release.
>
> **Figure 2 placeholder.** Show the aligned outputs at the same scale, then the residual waveform. Mark the note release and the region where the effect is easiest to hear.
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
> **Figure 3 placeholder.** Mark the control change on the aligned waveforms. Show the residual before and after the change and report RMS over both intervals.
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
