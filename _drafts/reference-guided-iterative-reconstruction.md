---
layout: post
title: "Reference-guided iterative reconstruction of a black-box audio engine"
description: "How controlled comparisons exposed missing functionality and guided the reconstruction of an audio engine."
tags:
  - audio
  - testing
  - software-engineering
  - ai
---

## Abstract

I describe an approach to rebuilding an audio engine when the original program is available to run but its source code is unavailable. I use controlled experiments to infer how the original responds to changes in its inputs. I then compare the replacement with the original under matched conditions. The comparisons reveal missing functionality and guide changes to the implementation. I applied the method to individual effects, the shared signal path, and a library of installed presets. Two musical examples illustrate what waveform comparisons and listening can reveal about the result.

## 1. Background and motivation

This work began with a hardware dependency problem. ROLI launched the [Seaboard Block](https://musictech.com/news/roli-launches-seaboard-block/) on June 8, 2017, as a compact MIDI Polyphonic Expression (MPE) controller with a continuous key surface. In [Equator2](https://roli.com/us/product/equator2), ROLI's software synthesizer, per-note pitch bend, vertical slide, and finger pressure modulate individual voices within a chord.

Corporate continuity for that software became uncertain after two insolvencies. The original ROLI Ltd entered administration in August 2021, and its successor, Luminary Roli Limited, entered administration in October 2026 ([Companies House](https://find-and-update.company-information.service.gov.uk/company/13407346/insolvency)). While third-party MPE synthesizers accept input from the Seaboard Block, preserving the behavior of existing Equator2 presets without relying on vendor maintenance or authorization requires an independent preset editor and synthesis engine. That goal motivated [Solstice](https://github.com/sabbour/solstice).

## 2. Reference-guided iterative reconstruction

A layered trance preset exposed an early capability gap before Solstice produced a single sample. The preset used a phaser, which Solstice did not implement. An audit of the installed library identified 321 presets and templates that failed compilation for the same reason.

Library audits establish what is missing, but they do not specify how an effect responds to audio signals or parameter changes. Determining that behavior requires isolating the effect under controlled inputs and then retesting the full preset. An effect can pass isolated measurements while the complete preset still fails because of routing, modulation, or another unimplemented feature.

I call this loop *reference-guided iterative reconstruction*. A failing preset or test case isolates one missing behavior and provides evidence for a narrow code change. After the change, the failing experiment runs again alongside all previously passing cases to catch regressions.

## 3. Experimental method

### 3.1 Matched inputs and isolated effects

In an end-to-end comparison, both Equator2 and Solstice load the same preset settings and receive identical note events and control changes at matched timestamps. Each engine generates its own audio. This measures the output a player hears, though it can obscure which stage introduced a discrepancy.

An isolated effect comparison starts further down the signal path. I capture the reference signal with the effect mix set to zero and verify that it matches an empty rack. Those dry samples feed directly into the replacement effect, and its output is compared with the reference wet output. This removes source-stage differences from the effect measurement.

> **Figure 1 placeholder.** Show both setups. The end-to-end path starts with a shared note timeline and preset settings. The isolated path starts with a shared dry stereo signal.

### 3.2 Output measurements

Both renders are compared over the same time window after compensating for reported latency. Output RMS summarizes signal level. *Residual RMS* is the RMS of the sample-by-sample difference between the two aligned waveforms. Two renders can share the same output RMS even when an echo arrives late. The residual registers that timing error, and an onset measurement or waveform plot locates it.

Additional metrics target specific signal properties. Peak level records maximum amplitude. Stereo side level measures the difference between left and right channels. Spectral and envelope profiles track frequency distribution and amplitude over time.

Repeated runs of the reference engine measure its baseline variation under identical inputs. That variation is tracked separately from the comparison tolerance applied to Solstice. Solstice also runs a separate repeatability check. Unedited presets carry an exact byte-level requirement: opening and saving a preset without edits must produce identical bytes.

## 4. Multi-scale evaluation and observed progress

| Scale | Target behavior | Recorded scope |
| --- | --- | --- |
| Foundation | Sources, filters, routing, modulation, and levels in the shared signal path | 136 render pairs across 42 cases and six anchor checks |
| Effects | Individual controls, isolated effects, and rack combinations | 556 frozen cases (477 effect cases and 79 rack cases) |
| Installed presets | Parsing, asset resolution, and playback of real preset combinations | 2,434 installed preset paths |

The three scales operate as a closed feedback loop. Real presets surface missing capabilities, isolated tests characterize the target behavior, and Foundation and library runs test whether the fix holds in context or exposes a downstream blocker.

When an AI agent investigates a failure, it receives one recorded failure case and the exact reproduction inputs. The agent proposes a cause and a code change, and the same test suite accepts or rejects the result while preserving prior passes. Each evidence record binds the outcome to specific builds, inputs, and tolerances.

Recent Solstice sessions illustrate how this loop resolves gaps and exposes remaining work. On preset import, `8bit Syncovox` failed to load with a format-version error. Tracing showed the actual cause was duplicate Math parameter records. A [parser update](https://github.com/sabbour/solstice/pull/350) added support for five older preset forms. After that change, 11 installed presets compiled, played audio, and preserved identical bytes on unedited saves.

At the effect level, implementing the native phaser in [PR #344](https://github.com/sabbour/solstice/pull/344) brought 27 isolated cases within tolerance (maximum residual RMS `0.0000881`) and passed 27 end-to-end cases, with all nine controls moving the output in the same direction as Equator2. At that revision, the [installed-library audit](https://github.com/sabbour/solstice/issues/286) rose from 922 to 1,250 passing paths across 2,434 scanned paths with zero regressions. That audit predates the parser update and still leaves 509 failing paths and 675 unsupported 1.x files.

The same workflow also isolates unfinished modulation and filter behavior. On `12 String Steel Guitar`, a finger-slide gesture produced an arpeggio-like response in Equator2 that was absent in Solstice. Ruling out Studio Player's separate arpeggiator narrowed the investigation to the preset's native Slide route. Solstice can store and edit several modulation routes that its engine does not yet play, and [PR #348](https://github.com/sabbour/solstice/pull/348) remains open for curve handles and real-host verification. Separately, the Foundation sweep completed all 136 pairs with seven filter mismatches tracked in [#340](https://github.com/sabbour/solstice/issues/340).

## 5. Preset comparisons

### 5.1 Layered trance preset

After the phaser implementation landed, all 27 isolated phaser cases met their comparison tolerances, with a maximum residual RMS of 0.0000881 in linear sample units. The representative trance preset rendered audible stereo output in Solstice and preserved identical bytes on an unedited save. The next comparison evaluates the complete preset through both engines.

> **Input placeholder.** Show the preset settings relevant to the phaser, the notes and velocities, and the interval after note release.
>
> **Figure 2 placeholder.** Show the aligned outputs at the same scale, then the residual waveform. Mark the note release and the region where the effect is easiest to hear.
>
> **Listening placeholder.** Add reference and replacement clips of the same phrase at the same playback gain. The earlier version rejected the preset, so there is no earlier replacement waveform to plot.

| Measurement | Value |
| --- | --- |
| Reference output RMS | TBD |
| Replacement output RMS | TBD |
| Residual RMS | TBD |
| Repeat variation in the reference | TBD |

### 5.2 Bell preset with macro control

A bell preset exercises a separate path. A performance macro raises the level of a second source from zero and shifts a filter cutoff. The comparison tests whether the same control change introduces the second voice in both engines and shifts the spectrum consistently.

> **Input placeholder.** Show the note timeline and the macro values and times.
>
> **Figure 3 placeholder.** Mark the control change on the aligned waveforms. Show the residual before and after the change and report RMS over both intervals.
>
> **Listening placeholder.** Add the paired clips and indicate where to listen for the second voice.

<!-- Use publication-cleared renders for the figures and listening examples. Keep local campaign captures and report bundles out of the site repository. -->

## 6. Discussion

The inference step is *system identification*: applying controlled inputs and measuring outputs to propose a behavioral model. The comparison step is *differential testing*: supplying matched inputs to two implementations and comparing their outputs. Combined into an iterative loop, the reference engine determines both what to build next and whether the resulting implementation agrees within defined bounds.

The same structure applies to other black-box replacements. A legacy rules engine can be tested by replaying production requests, comparing decisions and state transitions, and perturbing single fields near decision boundaries. A document renderer can use an existing document corpus to expose missing layout rules. A hardware simulator can use controlled stimuli to compare response and settling times against a physical instrument.

Each domain requires controllable inputs, observable outputs, and domain-relevant agreement criteria. Passing tests establish behavioral agreement over the tested conditions. Different internal algorithms can satisfy the same behavioral contract.

## References

1. Lennart Ljung. *System Identification: Theory for the User*. 2nd ed., 1999.
2. William M. McKeeman. "Differential Testing for Software." *Digital Technical Journal*, 10(1), 1998.
