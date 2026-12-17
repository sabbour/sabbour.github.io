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

## 1. Why I started Solstice

ROLI launched the [Seaboard Block](https://musictech.com/news/roli-launches-seaboard-block/) on June 8, 2017. I bought one because its continuous key surface lets me shape each note as I play. In [Equator2](https://roli.com/us/product/equator2), ROLI's software synthesizer, I can bend one note in a chord, slide my finger, or press harder to change that note's sound. MIDI Polyphonic Expression (MPE) carries those gestures to the synth.

The original ROLI Ltd entered administration in August 2021, and its successor, Luminary Roli Limited, entered administration in October 2026. [Companies House records](https://find-and-update.company-information.service.gov.uk/company/13407346/insolvency) confirm the later date. Other MPE synths work with the Seaboard. I wanted to keep playing my Equator2 presets with the same response to my fingers, without relying on ROLI to maintain and authorize its software.

That was the starting point for [Solstice](https://github.com/sabbour/solstice): building an independent preset editor and synth engine that can play Equator2 presets. Loading a preset was the first test. Then I played the same chord in both synths, slid one finger, and compared the sound.

## 2. A preset the replacement could not play

A layered trance preset exposed a gap before the replacement produced a single sample. The preset used a phaser, and the replacement had no implementation for that effect. An audit of the installed library found 321 presets or templates that the replacement first rejected because they used this effect.

The audit identified what to build next. It did not establish how the phaser should respond to the signal or its controls. For that, I needed an experiment that isolated the effect. I also needed to return to the original preset afterward. An effect can pass on its own while the full preset still fails because of routing, modulation, or another unsupported feature.

I call this approach *reference-guided iterative reconstruction*. A failed case provides evidence for a specific change. After the change, I run the same experiment again and replay the cases that already passed.

## 3. Experimental method

### Matched inputs and isolated effects

In an end-to-end comparison, both engines load the same preset settings and receive the same notes and control changes at the same times. Each generates its own audio. This tests what the listener hears from the complete engine, but it does not tell me where a difference began.

An isolated effect comparison starts further down the signal path. I capture the reference signal with the effect mix set to zero and check that it matches the empty rack. The dry samples then become the input to the replacement's effect. I compare its output with the reference's wet output. This removes differences between the two source engines from the effect comparison.

> **Figure 1 placeholder.** Show both setups. The end-to-end path starts with a shared note timeline and preset settings. The isolated path starts with a shared dry stereo signal.

### Measuring the outputs

I compare both renders over the same time window after accounting for reported latency. Output RMS summarizes signal level. To compute *residual RMS*, I subtract one aligned waveform from the other and take the RMS of the resulting signal. Two renders can have the same output RMS even when an echo arrives late. The residual registers the difference, and an onset measurement or waveform plot helps locate it.

Other measurements answer more specific questions. Peak level records the largest amplitude. Stereo side level measures how much of the signal differs between the left and right channels. Spectrum and envelope describe how energy is distributed across frequencies and how it changes over time. I choose measurements that can expose the behavior under study.

Repeated runs measure how much the reference varies under the same conditions. That variation is separate from the differences I accept in the replacement. I record the limit used for each comparison and keep a separate repeatability check for the replacement. An untouched preset also has an exact requirement: opening and saving it without an edit must preserve its bytes.

## 4. Testing at three scales

| Scale | What I test | Recorded scope |
| --- | --- | --- |
| Foundation | Sources, filters, routing, modulation, and levels in the shared signal path | One run produced 136 render pairs across 42 cases and six anchor checks |
| Effects | Individual controls, isolated effects, and combinations in the rack | 556 frozen cases, including 477 effect cases and 79 rack cases |
| Installed presets | Loading, asset resolution, and playback of real combinations of settings | One audit scanned 2,434 installed paths |

The three scales feed into one another. A real preset exposes a missing capability. An isolated test lets me study it without having to measure the rest of the signal path. After the repair, the Foundation and library runs can show whether the change holds in context and whether the same preset reaches a second blocker.

When I use an AI agent to investigate, I give it one recorded failure and the conditions needed to reproduce it. The agent proposes an explanation and a change. I rerun the failing case and keep earlier passes in the test suite. The evidence record ties each result to the engine builds, inputs, and comparison limits.

The counts show how broadly the method was applied. They do not describe a finished reconstruction. For example, the Foundation run completed all 136 pairs and reported seven filter mismatches.

## 5. Musical preset comparisons

### 5.1 The layered trance preset

After the phaser was implemented, 27 isolated phaser cases met their comparison limits. The maximum residual RMS in that isolated set was 0.0000881 in linear sample units. The representative trance preset also rendered audible stereo audio in the replacement and retained identical bytes on an unedited save. The next comparison is the complete preset played through both engines.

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

### 5.2 A bell preset with a performance control

A bell preset exercises a different capability. A performance macro raises the level of a second source from zero and moves a filter cutoff. The experiment asks whether the same control change introduces the second voice in both engines and whether it alters the sound as expected.

> **Input placeholder.** Show the note timeline and the macro values and times.
>
> **Figure 3 placeholder.** Mark the control change on the aligned waveforms. Show the residual before and after the change and report RMS over both intervals.
>
> **Listening placeholder.** Add the paired clips and indicate where to listen for the second voice.

<!-- Use publication-cleared renders for the figures and listening examples. Keep local campaign captures and report bundles out of the site repository. -->

## 6. Applications and limits

The inference step is *system identification*: use controlled inputs and measured outputs to propose a model of the behavior. The comparison step is *differential testing*: give two implementations matched inputs and compare the results. Here the steps form a development loop. The same reference helps determine what to build next and assess whether the resulting change works.

The method can also guide replacement of a legacy rules engine: replay real requests, compare decisions and state changes, then vary one field near a decision boundary. A document renderer can use the same files to expose missing layout behavior. A simulator can use controlled stimuli to compare how quickly it and the instrument it represents respond and settle.

Each application needs a way to control the inputs, observe the outputs, and define agreement in terms that matter to users. The tests establish agreement for the conditions they cover. Different implementations can satisfy those tests without using the same internal algorithm.

## References

1. Lennart Ljung. *System Identification: Theory for the User*. 2nd ed., 1999.
2. William M. McKeeman. “Differential Testing for Software.” *Digital Technical Journal*, 10(1), 1998.
