---
layout: post
title: "Reference-guided iterative reconstruction of a black-box audio engine"
date: 2026-12-17T21:00:00.000Z
description: "A reference-guided iterative reconstruction method for rebuilding a black-box audio engine using controlled differential comparisons."
excerpt: "I present reference-guided iterative reconstruction, a method for rebuilding a complex software program when the original program can be executed but its source code is unavailable."
image: /assets/images/reference-guided-iterative-reconstruction/hero.png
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

As an experiment, I decided to build that replacement, [Solstice](https://sabbour.me/solstice), without access to Equator2's source code. I adopted reference-guided iterative reconstruction from the outset.

<p style="text-align: center; margin: 1.5rem 0;">
  <a href="https://sabbour.me/solstice"><img src="/assets/images/reference-guided-iterative-reconstruction/solstice-wordmark.svg" alt="Solstice logo linking to the Solstice project website" style="width: 240px; max-width: 100%; height: auto;"></a>
</p>

## 2. Reference-guided iterative reconstruction

Reconstructing a complex synthesizer from scratch requires both a specification of target behavior and a way to sequence work. Traditional unit tests verify internal code invariants, but they cannot establish behavioral agreement with an external black-box engine.

Reference-guided iterative reconstruction solves both problems by organizing development into four repeating steps:

1. Run the replacement against a frozen library of real presets to rank unimplemented constructs by prevalence.
2. Isolate one target stage under controlled inputs so its transfer behavior can be measured independently of upstream or downstream stages.
3. Implement the subsystem in a narrow slice against explicit audio, control-direction, and byte-preservation criteria.
4. Rerun the isolated suite, the end-to-end signal-path suite, and the preset corpus to confirm that the new behavior holds in context and that no prior pass regressed.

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

## 4. Putting the four test layers together

Reconstructing a synthesizer requires both broad coverage across real presets and narrow isolation of individual stages. The harness coordinates the four test layers introduced in Sections 2 and 3:

| Layer | What it tests | Scope |
| --- | --- | --- |
| Preset parameters | Value readback, range limits, and audible sound changes when editing individual controls | All 452 editable controls in the Equator2 preset format |
| Isolated effects | Individual effect controls, single processors, and rack combinations | 556 fixed cases covering Equator2's 15 effect types and multi-slot rack combinations |
| End-to-end signal path | Sources, filters, routing, modulation, and levels under matched MIDI and MPE input | 42 fixed cases covering sources, filters, routing, modulation, and MPE gestures (run with repeats to measure baseline variation) |
| Installed presets | Parsing, asset resolution, and playback of real preset combinations | All 2,434 factory and Soundpack preset files installed with Equator2 |

Every test run logs its engine build hashes, fixed inputs, tolerances, and pass/fail results to a shared evidence ledger. I used Astra-6.3 to evaluate the ledger and create each scoped coding-agent task around one failing entry, its reproduction inputs, and its acceptance tolerances, and MAI Code 2 to implement the focused code change. A change merges only when the target case passes and every previously passing case across all four layers still passes.

![Diagram showing the four test layers feeding results into a shared evidence ledger, where Astra-6.3 evaluates the ledger to create scoped coding-agent tasks and MAI Code 2 implements focused code changes gated on passing the target case with zero regressions across all four layers](/assets/images/reference-guided-iterative-reconstruction/figure-3-four-layer-loop.svg)

## 5. Preset comparisons

Numbers alone do not show how waveform alignment translates into sound. The examples below pair Equator2 and Solstice renders across distinct synthesis paths, showing the full-window waveforms, the sample-by-sample residual on the same vertical scale, a zoomed transient or cycle view, and the measured metrics from Section 3.2.

Use the tabs or arrows to switch between examples. Inside each slide, toggle between **Equator2** and **Solstice** while playing to compare both renders at the same timestamp.

<section class="preset-carousel" aria-label="Preset audio and waveform comparisons" tabindex="0">
  <div class="preset-carousel__bar">
    <div class="preset-carousel__tabs" role="tablist" aria-label="Preset examples">
      <button type="button" class="preset-carousel__tab" role="tab" aria-selected="true">All Consuming Lead (before &amp; after)</button>
      <button type="button" class="preset-carousel__tab" role="tab" aria-selected="false">Multi-track EDM showcase (28 s)</button>
      <button type="button" class="preset-carousel__tab" role="tab" aria-selected="false">Digital wavetable</button>
      <button type="button" class="preset-carousel__tab" role="tab" aria-selected="false">Nylon guitar sampler</button>
    </div>
    <div class="preset-carousel__nav">
      <button type="button" class="preset-carousel__btn" data-carousel-prev aria-label="Previous preset" disabled>
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M10 3.5L5.5 8L10 12.5" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </button>
      <span class="preset-carousel__counter" aria-live="polite">1 / 4</span>
      <button type="button" class="preset-carousel__btn" data-carousel-next aria-label="Next preset">
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M6 3.5L10.5 8L6 12.5" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </button>
    </div>
  </div>
  <div class="preset-carousel__viewport">
    <div class="preset-carousel__track">
      <article class="preset-carousel__slide" aria-hidden="false">
        <header class="preset-carousel__header">
          <h3>All Consuming Lead: one iteration cycle on a 5D MPE note</h3>
          <p>One held D3 note (4.2 s) played through Strike, Slide, Press, Glide, and Lift. In the first pass, Solstice ran too hot, clipped, narrowed the stereo image, and barely reacted to Slide. Fixing filter gain, unity master level, legacy preset fields, and Filter 2 modulation routes removed the clipping and brought the stereo image and Slide response in line with Equator2. Solstice still runs 1.52 dB hotter and its envelope still drifts slightly, leaving room for another tuning pass on drive staging and modulation scaling.</p>
        </header>
        <div class="ab-player" data-active="equator2">
          <audio preload="metadata" data-engine="equator2" src="/assets/audio/reference-guided-iterative-reconstruction/all-consuming-lead-equator2.mp3"></audio>
          <audio preload="metadata" data-engine="solstice-before" src="/assets/audio/reference-guided-iterative-reconstruction/all-consuming-lead-solstice-before.mp3"></audio>
          <audio preload="metadata" data-engine="solstice-after" src="/assets/audio/reference-guided-iterative-reconstruction/all-consuming-lead-solstice-after.mp3"></audio>
          <button type="button" class="ab-player__play" aria-label="Play audio">
            <svg data-icon-play width="12" height="14" viewBox="0 0 12 14" fill="currentColor" aria-hidden="true"><path d="M1 1.2v11.6L11 7 1 1.2z"/></svg>
            <svg data-icon-pause width="12" height="14" viewBox="0 0 12 14" fill="currentColor" style="display:none" aria-hidden="true"><rect x="1" y="1" width="3.5" height="12" rx="1"/><rect x="7.5" y="1" width="3.5" height="12" rx="1"/></svg>
          </button>
          <div class="ab-player__switch" role="group" aria-label="Audio engine">
            <button type="button" class="ab-player__source" data-engine="equator2" aria-pressed="true">Equator2</button>
            <button type="button" class="ab-player__source" data-engine="solstice-before" aria-pressed="false">Solstice (before)</button>
            <button type="button" class="ab-player__source" data-engine="solstice-after" aria-pressed="false">Solstice (after)</button>
          </div>
          <div class="ab-player__timeline">
            <div class="ab-player__scrub" role="slider" tabindex="0" aria-label="Audio position" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
              <div class="ab-player__rail"><div class="ab-player__fill"></div></div>
            </div>
            <span class="ab-player__time">0:00 / 0:04</span>
          </div>
        </div>
        <figure class="preset-carousel__figure">
          <img src="/assets/images/reference-guided-iterative-reconstruction/figure-6-all-consuming-lead-iteration.png" alt="Three-panel before-and-after MPE iteration comparison on All Consuming Lead: Panel A overlays 20 ms RMS envelopes for Equator2, Solstice before the fix (+4.08 dB hot with 421 clipped samples), and Solstice after the fix (+1.52 dB with zero clipping); Panels B and C compare Equator2 and Solstice-after spectrograms across Strike, Slide, Press, Glide, and Lift">
        </figure>
        <dl class="preset-carousel__metrics">
          <div class="preset-carousel__metric"><dt>Loudness gap</dt><dd>+4.08 dB to +1.52 dB</dd></div>
          <div class="preset-carousel__metric"><dt>Clipped samples</dt><dd>421 to 0</dd></div>
          <div class="preset-carousel__metric"><dt>Stereo side (Eq2 / Sol)</dt><dd>0.0640 / 0.0627</dd></div>
          <div class="preset-carousel__metric"><dt>Slide RMS lift</dt><dd>+5.1% to +16.2%</dd></div>
          <div class="preset-carousel__metric"><dt>Envelope corr (r)</dt><dd>0.7546 to 0.7630</dd></div>
        </dl>
      </article>
      <article class="preset-carousel__slide" aria-hidden="true">
        <header class="preset-carousel__header">
          <h3>Multi-track EDM arrangement (128 BPM)</h3>
          <p>A 28-second multi-track arrangement in A minor combining three factory presets rendered identically through both engines: <code>Clean EDM Pluck</code> (16th-note arpeggio), <code>Firm Hybrid Pulse Bass</code> (MPE bassline), and <code>All Consuming Lead</code> (MPE lead with pitch glides, Slide sweeps, and Press swells). Both mixes use identical per-track weights and shared headroom.</p>
        </header>
        <div class="ab-player" data-active="equator2">
          <audio preload="metadata" data-engine="equator2" src="/assets/audio/reference-guided-iterative-reconstruction/solstice-epic-edm-equator2.mp3"></audio>
          <audio preload="metadata" data-engine="solstice" src="/assets/audio/reference-guided-iterative-reconstruction/solstice-epic-edm-solstice.mp3"></audio>
          <button type="button" class="ab-player__play" aria-label="Play audio">
            <svg data-icon-play width="12" height="14" viewBox="0 0 12 14" fill="currentColor" aria-hidden="true"><path d="M1 1.2v11.6L11 7 1 1.2z"/></svg>
            <svg data-icon-pause width="12" height="14" viewBox="0 0 12 14" fill="currentColor" style="display:none" aria-hidden="true"><rect x="1" y="1" width="3.5" height="12" rx="1"/><rect x="7.5" y="1" width="3.5" height="12" rx="1"/></svg>
          </button>
          <div class="ab-player__switch" role="group" aria-label="Audio engine">
            <button type="button" class="ab-player__source" data-engine="equator2" aria-pressed="true">Equator2</button>
            <button type="button" class="ab-player__source" data-engine="solstice" aria-pressed="false">Solstice</button>
          </div>
          <div class="ab-player__timeline">
            <div class="ab-player__scrub" role="slider" tabindex="0" aria-label="Audio position" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
              <div class="ab-player__rail"><div class="ab-player__fill"></div></div>
            </div>
            <span class="ab-player__time">0:00 / 0:28</span>
          </div>
        </div>
        <figure class="preset-carousel__figure">
          <img src="/assets/images/reference-guided-iterative-reconstruction/figure-7-solstice-epic-edm.png" alt="Three-panel comparison of Equator2 and Solstice on a 28-second multi-track EDM arrangement at 128 BPM: 50 ms amplitude envelopes (correlation r = 0.9598, +1.02 dB level difference) above matched Equator2 and Solstice log-frequency spectrograms from 50 Hz to 10 kHz">
        </figure>
        <dl class="preset-carousel__metrics">
          <div class="preset-carousel__metric"><dt>Envelope corr (r)</dt><dd>0.9598</dd></div>
          <div class="preset-carousel__metric"><dt>Loudness gap</dt><dd>+1.02 dB</dd></div>
          <div class="preset-carousel__metric"><dt>Bass / Pluck / Lead r</dt><dd>0.982 / 0.982 / 0.972</dd></div>
          <div class="preset-carousel__metric"><dt>Peak (Eq2 / Sol)</dt><dd>0.6524 / 0.8913</dd></div>
          <div class="preset-carousel__metric"><dt>Clipped samples</dt><dd>0 / 0</dd></div>
        </dl>
      </article>
      <article class="preset-carousel__slide" aria-hidden="true">
        <header class="preset-carousel__header">
          <h3>Digital wavetable synthesis</h3>
          <p>Pure wavetable synthesis (<code>Source 1 Type</code> and <code>Source 1 Wavetable Position</code>) playing two C2 notes on MPE channel 2: velocity 48 (0.02 to 0.51 s) and velocity 112 (1.05 to 1.54 s) at 48 kHz.</p>
        </header>
        <div class="ab-player" data-active="equator2">
          <audio preload="metadata" data-engine="equator2" src="/assets/audio/reference-guided-iterative-reconstruction/wavetable-digital-equator2.mp3"></audio>
          <audio preload="metadata" data-engine="solstice" src="/assets/audio/reference-guided-iterative-reconstruction/wavetable-digital-solstice.mp3"></audio>
          <button type="button" class="ab-player__play" aria-label="Play audio">
            <svg data-icon-play width="12" height="14" viewBox="0 0 12 14" fill="currentColor" aria-hidden="true"><path d="M1 1.2v11.6L11 7 1 1.2z"/></svg>
            <svg data-icon-pause width="12" height="14" viewBox="0 0 12 14" fill="currentColor" style="display:none" aria-hidden="true"><rect x="1" y="1" width="3.5" height="12" rx="1"/><rect x="7.5" y="1" width="3.5" height="12" rx="1"/></svg>
          </button>
          <div class="ab-player__switch" role="group" aria-label="Audio engine">
            <button type="button" class="ab-player__source" data-engine="equator2" aria-pressed="true">Equator2</button>
            <button type="button" class="ab-player__source" data-engine="solstice" aria-pressed="false">Solstice</button>
          </div>
          <div class="ab-player__timeline">
            <div class="ab-player__scrub" role="slider" tabindex="0" aria-label="Audio position" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
              <div class="ab-player__rail"><div class="ab-player__fill"></div></div>
            </div>
            <span class="ab-player__time">0:00 / 0:02</span>
          </div>
        </div>
        <figure class="preset-carousel__figure">
          <img src="/assets/images/reference-guided-iterative-reconstruction/figure-4-wavetable-digital.png" alt="Three-panel comparison of Equator2 and Solstice on the digital wavetable preset: aligned full-window waveforms, sample-by-sample residual on the same vertical scale (RMS 0.001945), and a 25 ms zoomed cycle view during the loud note">
        </figure>
        <dl class="preset-carousel__metrics">
          <div class="preset-carousel__metric"><dt>Equator2 RMS</dt><dd>0.050343</dd></div>
          <div class="preset-carousel__metric"><dt>Solstice RMS</dt><dd>0.050339</dd></div>
          <div class="preset-carousel__metric"><dt>Residual RMS</dt><dd>0.001945 (-28.3 dB)</dd></div>
          <div class="preset-carousel__metric"><dt>Peak (Eq2 / Sol)</dt><dd>0.139558 / 0.139570</dd></div>
          <div class="preset-carousel__metric"><dt>Repeat variation</dt><dd>0.000000</dd></div>
        </dl>
      </article>
      <article class="preset-carousel__slide" aria-hidden="true">
        <header class="preset-carousel__header">
          <h3>Nylon guitar multi-sampler</h3>
          <p>Multi-sample playback, stereo imaging, and velocity-layered pluck transients using the Nylon Guitar sampler source under the same two-note timing (velocity 48 from 0.02 to 0.51 s, velocity 112 from 1.05 to 1.54 s).</p>
        </header>
        <div class="ab-player" data-active="equator2">
          <audio preload="metadata" data-engine="equator2" src="/assets/audio/reference-guided-iterative-reconstruction/nylon-guitar-equator2.mp3"></audio>
          <audio preload="metadata" data-engine="solstice" src="/assets/audio/reference-guided-iterative-reconstruction/nylon-guitar-solstice.mp3"></audio>
          <button type="button" class="ab-player__play" aria-label="Play audio">
            <svg data-icon-play width="12" height="14" viewBox="0 0 12 14" fill="currentColor" aria-hidden="true"><path d="M1 1.2v11.6L11 7 1 1.2z"/></svg>
            <svg data-icon-pause width="12" height="14" viewBox="0 0 12 14" fill="currentColor" style="display:none" aria-hidden="true"><rect x="1" y="1" width="3.5" height="12" rx="1"/><rect x="7.5" y="1" width="3.5" height="12" rx="1"/></svg>
          </button>
          <div class="ab-player__switch" role="group" aria-label="Audio engine">
            <button type="button" class="ab-player__source" data-engine="equator2" aria-pressed="true">Equator2</button>
            <button type="button" class="ab-player__source" data-engine="solstice" aria-pressed="false">Solstice</button>
          </div>
          <div class="ab-player__timeline">
            <div class="ab-player__scrub" role="slider" tabindex="0" aria-label="Audio position" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
              <div class="ab-player__rail"><div class="ab-player__fill"></div></div>
            </div>
            <span class="ab-player__time">0:00 / 0:02</span>
          </div>
        </div>
        <figure class="preset-carousel__figure">
          <img src="/assets/images/reference-guided-iterative-reconstruction/figure-5-nylon-guitar.png" alt="Three-panel comparison of Equator2 and Solstice on the Nylon Guitar sampler preset: aligned full-window waveforms, flat sample-by-sample residual on the same vertical scale (RMS 0.000022), and a 35 ms zoomed pluck transient during the loud note">
        </figure>
        <dl class="preset-carousel__metrics">
          <div class="preset-carousel__metric"><dt>Equator2 RMS</dt><dd>0.025609</dd></div>
          <div class="preset-carousel__metric"><dt>Solstice RMS</dt><dd>0.025606</dd></div>
          <div class="preset-carousel__metric"><dt>Residual RMS</dt><dd>0.000022 (-61.3 dB)</dd></div>
          <div class="preset-carousel__metric"><dt>Stereo side RMS</dt><dd>0.005594 / 0.005593</dd></div>
          <div class="preset-carousel__metric"><dt>Repeat variation</dt><dd>0.000000</dd></div>
        </dl>
      </article>
    </div>
  </div>
</section>

## 6. Discussion

Reference-guided iterative reconstruction combines two established ideas into an executable development loop. The characterization step is *system identification*: applying controlled inputs and measuring outputs to propose a behavioral model. The verification step is *differential testing*: supplying matched inputs to two implementations and measuring their agreement. Pairing them turns the reference engine into both a work scheduler and an acceptance gate.

The same architecture applies to other black-box replacements. A legacy rules engine can be reconstructed by replaying production requests, comparing decisions and state transitions, and perturbing single fields near decision boundaries. A document renderer can use an existing document corpus to rank unsupported layout rules and verify each addition in isolation. A hardware simulator can use controlled stimuli to match response and settling times against a physical instrument.

Each domain requires controllable inputs, observable outputs, and domain-relevant agreement criteria. Passing tests establish behavioral agreement over the tested conditions. Different internal algorithms can satisfy the same behavioral contract.
