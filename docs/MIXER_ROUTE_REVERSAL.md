# Live mixer route changes · 4.6.0-rc.21–rc.25

## Interrupted fades · rc.25

[Signal measurements](evidence/rc25/mixer.json) distinguish three faults. Each trial used synthetic signals. Real output and listening remain separate.

### Reversing partway through a fade

On browsers without `cancelAndHoldAtTime`, cancelling a future ramp endpoint also removed its slope before the edit. A pair of opposite full-scale gains still summed to one while each channel jumped. At 48 kHz a 12 ms ramp spans 576 samples. Reversing after 144, 288, 432 or 576 samples produced steps of 0.25, 0.50, 0.75 and 1.00. A first attempt to restore the shortened ramp failed when the next edit arrived at the same start time. The [helper](../artifacts/studio/src/lib/audio/mixerTransitions.ts) now remembers the shortened endpoint until the start changes and reapplies it after cancellation. Native holds continue through the browser API.

[The offline test](../artifacts/studio/tests/mixer-fades.spec.ts) checks 3,072 frames per trial against two independent linear envelopes. Run the reversal at the exact start and end, three interior times and after settling. Repeat twice on one frame and hold both gains for 384 frames before resuming. Check each channel, their sum and adjacent steps. Chrome and Edge exercise both implementations by masking the hold method on individual test gains. Firefox 150 uses the fallback directly.

### Connecting and filling a replacement

Windows Firefox returned a base latency of zero. Immediate route edits jumped by 0.17778 in the first full live trial. In separate controls, two zero-lead runs and one of two 6 ms runs failed. Two 12 ms controls passed, but one of six runs with the browser’s unmodified zero report and a 12 ms allowance failed. At 24 ms, ordinary route changes held while two of eight runs dipped during parallel delay changes. A 24 ms connection allowance before filling the delay passed ten full runs.

The zero-report path now reserves 24 ms for a new connection, or the existing larger block allowance when applicable. A 24 ms replacement delay can therefore begin its fade after 48 ms. A ready, connected delay skips the extra fill. Positive base latency keeps the previous scheduling rule. Initial playback, offline export and the 12 ms fade duration are unchanged.

### Audible compressor changes

A compressor at zero wet mix still delays its dry signal. The first direct test changed the compressor count nine times on a sounding group. Both Firefox and both Dense Mix trials dipped, with maximum steps of 0.355 and 0.266 respectively. Both standard Chrome runs passed. The [insert branch](../artifacts/studio/src/lib/audio/mixerBusInsertChain.ts) now measures readiness after connecting the replacement. It reserves the same connection time as the parallel delay before counting compressor lookahead. With a positive base latency, that margin is one render block. For four compressors at 48 kHz on Dense Mix this gives 16 ms for connection and 24 ms for lookahead before the fade, compared with 32 ms previously.

[Run the live test](../artifacts/studio/tests/mixer-live-transitions.spec.ts) alone in ordinary Chrome, again with `STUDIO_MIXER_DENSE=1` and separately in Firefox with ordinary settings. The sounding group uses fully dry compressors in the sequence 4, 1, 0, 4, 0, 4, 1, 4, 0. Check both extremes throughout each transition against 0.40 on the dry output and 0.20 on the send. Keep the earlier silent parallel track, rapid edits, automation, delay, cabinet and decay windows independent of these measurements. A dry timing result cannot establish the sound of active compression.

### Results on Windows

The [rc.25 measurements](evidence/rc25/mixer.json) cover 45 offline trials with a maximum channel error under 0.00000085. The maximum step was 0.001737. The live tests ran one at a time with no concurrent local builds or exports. They used one constant signal, zero oscillators and up to four compressor inserts. The instrumented worklet stayed silent at the physical output.

| Windows browser | Frames per block | Reported base latency | Runs | Audible changes | Largest level error across both compressor tests |
|---|---:|---:|---:|---:|---:|
| Chrome 159 Balanced | 128 | 10 ms | 3 | 27 | 0.000000394 |
| Chrome 159 Dense Mix | 768 | 80 ms | 4 | 36 | 0.000000841 |
| Firefox 150 | 128 | 0 ms | 6 | 54 | 0.000000036 |

All 13 live trials passed. In Dense Mix both cabinet reversals occurred 20 ms after the input stopped, ahead of the delayed response. The clock repeated four times in standard Chrome and three times in Dense Mix. Each was isolated, with continuous numbered samples and matching clocks on both sides. All six damaged controls failed as expected when a block was omitted, a sample index changed or the clock failed to recover, once per fault at both block sizes. The controls exercise the same capture code as rc.24. The numbers bound the tested sessions only. They do not measure hardware latency or sound quality.

## Dense Mix route timing · rc.24

The rc.23 Dense Mix trial covered parallel compensation. Running the **full** [waveform probe](../artifacts/studio/tests/mixer-live-transitions.spec.ts) on the rc.24 mixer exposed two other problems.

1. Four 768-frame blocks take 64 ms at 48 kHz. Even with a message per block, the browser could deliver the first opportunity for a cabinet edit 60 ms after the input stopped. The delayed pulse starts at 55 ms. Two one-block controls missed this deadline. The probe now sends larger blocks individually and places the end of the input 20 ms before the second 80 ms buffer boundary. It retains the 75 ms impulse, independent delay and 15–55 ms edit window. The final Dense Mix edits occurred 20 ms after the input ended, in both directions.
2. Once the test could make the edit on time, one run showed a filter error of 0.03465 and another a 0.20 step on reversal. All five instrumented controls then showed steps of 0.20 or 0.40. The clock advanced one or two 16 ms blocks during graph construction. At a 12 ms lead the outgoing fade could finish before the incoming connection was ready.

The [shared scheduler](../artifacts/studio/src/lib/audio/mixerTransitions.ts) now allows two render blocks for live route and insert changes when the browser reports blocks larger than 128. The limit is at least the previous 12 ms and the actual lead never exceeds reported base latency. At 768 frames and 48 kHz with 80 ms base latency, this adds 20 ms before the 12 ms fade. Initial output remains immediate. An experimental 48 ms lead missed the original rapid-edit settling deadline in one of five trials. With 32 ms, six trials passed and four extended trials each passed 14 additional send and reverse pairs. The separate delay fill rule still applies.

### Reproduction and limits

Run `pnpm --filter @workspace/studio exec tsx --test scripts/live-mixer-routing.test.ts` alone. In Chrome, run `pnpm --filter @workspace/studio exec playwright test mixer-live-transitions.spec.ts --workers=1 --retries=0` first with `STUDIO_MIXER_DENSE` unset and then with it set to `1`. The Dense Mix trial requires 768-frame capture. Use a fresh output directory per trial. Keep builds and other playback tests idle.

The [Windows Chrome 159 record](evidence/rc24/route-windows.json) includes four final standard runs, six final Dense Mix runs and the four extended tests made with the same two-block timing and a 30 ms cabinet edit. Across these runs the maximum adjacent change was below 0.001513. Both extrema on the parallel dry and send paths stayed within 0.00000085 of 0.40 and 0.20. The maximum cabinet error was below 0.00000044. The maximum filter error was below 0.00000027 with the late reference always above 0.061. No retired buses remained. See the [earlier controls](#render-block-boundaries) for sample numbering.

One standard and one extended trial each reported a single repeated clock reading. Numbered samples advanced continuously with matching clock readings on both sides. Separate negative tests omitted a block, changed a single sample number and repeated the timestamp twice. Both render sizes rejected all three errors. The [14 routing cases](../artifacts/studio/scripts/live-mixer-routing.test.ts) also cover a shorter reported latency, an absent block size and cleanup just before and after the fade. Listening on physical hardware remains separate.

## Parallel delay changes · rc.23

At [21883d9](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/commit/21883d9f4aab2fd1a3f548851b7d144cc3b7d232), adding four native compressors on a silent parallel path moved the mixer's compensation from zero to 24 ms at 48 kHz. With a 10 ms edit lead and 12 ms fade, the old output reached zero at 22 ms. The replacement reached full gain at 36 ms. The [unit test](../artifacts/studio/scripts/live-mixer-routing.test.ts) exposed the 14 ms mismatch. The [live probe](../artifacts/studio/tests/mixer-live-transitions.spec.ts) measured silence on both channels even though the largest adjacent change was only 0.000695 and both final levels were correct.

The live router now connects a new delay at zero gain after checking for feedback. It holds the existing contribution until the replacement can supply samples, then fades both together. This only applies to the same source tap, target and output or send. Repeated edits hold the current blend. Reusing a connected path avoids waiting for a second fill. Cleanup follows the audio clock. No added startup delay is scheduled.

### Measurements on December 30, 2026

Use one Chrome worker and no other local build, playback or export. Run the routing unit suite separately. In the live test the only input is a synthetic constant, with zero oscillators. Pan the dry group left at 0.40 and its half-level send right at 0.20. Route a second, silent track to the master and the same return through a separate group. Add four compressors, reduce to one and remove the last one. Repeat with a burst of changes. Compare **every** sample with each reference level within 0.0005. Record the frame numbers in arrival order and reject missing, repeated or incomplete blocks.

The cabinet check sends a 20 ms pulse with short ramps through a single impulse tap at 75 ms. The opposite channel uses a plain delay outside the mixer. Reverse the route after the input stops and before the delayed pulse arrives. Repeat in the opposite direction. Require the original processor, a late reference of 0.20, a peak step below 0.004 and a channel error below 0.0001. The separate resonant filter, automated 0.50 and steady 0.60 checks remain active.

Chrome 159 on Windows used 48 kHz, 128-frame blocks and 10 ms reported base latency. All ten routing unit cases passed, including repeated configuration, undo during a fade and a late cleanup alarm.

| Isolated trial | Outcome |
| --- | --- |
| rc.22 parallel baseline | One complete capture dropped to zero on both channels. Two failed with 128 missing frames during the earlier track send and rapid edits. |
| rc.23 before batching | Seven of ten passed. Three failed with 128 missing frames during compressor addition, removal and the burst. |
| rc.23 with four blocks per message | Six of eight passed. Two failed on repeated block timestamps during the preceding bus send and the filter trial. Keeping arrival order exposes duplicates that a map keyed by frame could overwrite. |
| Unedited control | Eight of eight 3.3 s captures with the same probe on the attached track and no edits had continuous timestamps. This does not establish the cause of the active failures. |
| Final rc.23 with reusable sample analysis storage | Five of eight passed. Three failed on repeated timestamps during reset, removal and the resonant filter trial. Both channels stayed within 0.0000004 of target in all five complete parallel trials. Maximum cabinet error was below 0.00000036 in both directions. |

To repeat the unedited control in a disposable copy, keep the source and probe active after the initial 100 ms wait. Omit all edits. Collect 3.3 seconds and compare each block's frame number to the previous block's end. Run eight times in isolation without retries.

These synthetic tests isolate gain changes. They cannot establish hardware underrun totals, listening quality or phase behavior with arbitrary musical input.

### Render block boundaries

The original [PR #49 run](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/actions/runs/52692380381) failed three times on repeated worklet timestamps. All earlier gaps and retries above retain their recorded outcomes. A separate diagnostic observed three reported block starts of 148480, 148480 and 148736 while a buffer on the same clock produced samples starting at 148480, 148608 and 148736. There was no missing sample in that observation.

The [live test](../artifacts/studio/tests/mixer-live-transitions.spec.ts) now feeds exact, consecutively numbered samples into an independent second input on the silent worklet. The signal never touches the mix. Check every number in arrival order against the scheduled origin. A single repeated clock reading is recorded in the attachment and annotation only when both surrounding timestamps agree with the continuous sequence. The test fails on any missing, corrupted or repeated sample number or an unresolved clock discrepancy. It never fills gaps or discards blocks.

In a disposable copy, skip posting the 200th block, then separately corrupt sample 36 of that block and subtract one block from the reported clock on blocks 200 and 201. Each control must fail. The three controls failed as intended, including a 128-frame skip from expected 64384 to observed 64512.

This revealed a separate timing defect. During one edit at 48 kHz, the new delay was connected at the clock reading 323584. The mixer scheduled the fade at 324736, exactly 1152 samples later. It lost level at frames 324737 through 324863, then jumped by 0.088194. The audio thread can take a render block to pick up the connection. An added stress loop also caught a send dip. Its first harness incorrectly classified the earlier reversal as a steady signal, so those runs do not count as passes.

For a new replacement path use the later of the ordinary edit lead and the compensation delay plus one render block. A return to zero delay also needs this allowance. At 48 kHz, the default 128 frames take 2.67 ms. Dense Mix measured 768 frames or 16 ms, longer than the 12 ms maximum lead. Existing warm paths, initial attachments and the master latency plan remain unchanged.

| Isolated Windows Chrome 159 trial | Result |
| --- | --- |
| Default and Dense Mix timing | Both new timing cases failed before the guard. All 11 routing tests passed with the guard, including direct return, undo and delayed cleanup. |
| Balanced, 48 kHz | All eight initial runs passed with two isolated repeated timestamps recorded. Five extended runs each added 19 four-compressor addition and removal pairs before the standard edit. All 95 extra pairs passed. Peak adjacent change in the extra pairs stayed below 0.00000039. |
| Dense Mix, 48 kHz | A dedicated copy measured only the parallel edits, sending each 768-frame block immediately. All four trials with a margin on delayed paths alone dipped on return to direct sound. All seven trials with the direct return covered passed. Six further full Balanced trials passed with one repeated timestamp recorded. |

The extra tests use the same levels, extrema limits and single-clock source. These observations measure a captured signal before hardware output. They cannot establish physical latency or listening quality.

## Processed returns · rc.22

The mixer now checks both endpoints against their old and requested settings before detaching any bus. On a conflicting connection it still prefers a plain source. Where the source has inserts or automation, it can replace the plain destination. That keeps an existing filter and its scheduled volume curve on the original processor. The new destination receives the incoming crossfade. The old one finishes its output fade and retires. No routing order or delay setting changes in the saved project.

If both ends carry insert or automation state, the cycle guard still waits until the old connection is removed. A delayed cleanup can still delay that return. This is also a safety check for more complex graphs. The tests make no claim for all possible effect histories.

### Qualification on December 29, 2026

The [routing cases](../artifacts/studio/scripts/live-mixer-routing.test.ts) exercise both automated directions, continued scheduling on the original pan parameter, two protected buses and resource cleanup. The two new cases failed on rc.21. All nine passed with the change.

The isolated [browser check](../artifacts/studio/tests/mixer-live-transitions.spec.ts) scheduled a linear volume ramp from unity to half over 40 ms on a 2 kHz low-pass return before reversing the path. The test requires processor identity and a 0.50 left level after the edit. Three consecutive Chrome runs passed without retries. The original 0.004 step limit, sample continuity and retirement checks still apply.

A separate fault injection repeated the rc.21 procedure below with one low-pass insert and constant volume automation at unity. With a 125 ms page-thread hold, both complete baseline captures reached only 0.40 during the original window and 0.60 later. The third attempt missed 128 frames during the preceding bus send and failed. The final connection was 125.33 to 128 ms after the edit in the two complete trials. All five candidate trials connected within the same audio clock reading, returned 0.60 in both windows and finished with no retiring buses. The largest adjacent reversal step was below 0.000348.

The measured clock resolution is one 128-frame block at 48 kHz. A shared clock reading does not mean zero physical latency. The same Chrome settings and silent signal method below apply. A physical listening check remains outstanding.

### Filter decay through both directions

The [live waveform test](../artifacts/studio/tests/mixer-live-transitions.spec.ts) also compares two resonant 25 Hz low-pass filters at 18 dB resonance on the same audio clock. A 20 ms pulse excites both. The routed return feeds the left channel. A separate half-level send and untouched filter feed the right. The source is silent for at least 15 ms before the first edit. The test checks that Group → Aux changes to Aux → Group and back while the filters are still ringing.

Compare every sample from 5 ms before the first reversal until 70 ms after the second. Require a reference peak above 0.02 in the final 30 ms, an absolute channel difference below 0.0001, a step below 0.004 and no missing frames or retiring buses. The late peak prevents two silent channels from passing.

Five isolated Windows Chrome runs passed with no retries. Each captured 6,928 stereo frames. The largest channel difference was 0.000000224 or less, the largest step was below 0.000889 and the late reference peak reached 0.09096. In a separate negative control, changing only the insert ID at the first reversal caused the mixer to build a fresh filter. The comparison failed at 0.23415 despite the adjacent step staying below 0.001. This checks one filter's decay. Cabinet, compressor and physical listening trials remain separate.

## Plain bus changes · rc.21

During playback, changing Group → Aux to Aux → Group briefly asks the audio graph to support both directions. The mixer correctly refuses to connect a feedback cycle. Fading a native gain to zero leaves its connection in place until the browser delivers the cleanup callback. Delaying that callback reproduced a missing 0.20 return in the rc.20 measurement window. The original intermittent observation did not record callback timing, so its exact cause is still unconfirmed.

For a plain source bus, [LiveMixerRouting](../artifacts/studio/src/lib/audio/liveMixerRouting.ts) checks the requested destination against live connections, including indirect paths. If the destination still feeds the source, the mixer creates a separate source processor on the existing audio context. Incoming edges crossfade. The old output stays up through the input fade to avoid attenuating the same signal twice. Once silent and no longer referenced, its gates, processor and meter resources are released. Repeating an unchanged configuration reuses its processor.

An old or new insert chain or automation lane on that source prevents replacement. The cycle guard still waits for disconnection in that case. Protecting effect history and scheduled automation takes priority over the faster reversal.

Through rc.23, live route and insert changes allowed up to one reported base latency interval, capped at 12 ms, before their 12 ms fades. On a context without a reported base latency the added lead is zero. Existing compressor and cabinet warm-up times still apply. This gives a rapid sequence of edits time to settle before a transient route becomes audible. It can delay the response to a mixer edit. It does not change initial track attachment, audio buffering, the master clock, the project format or offline rendering.

## Reproduction and measurements

Run each command on its own, with no competing local audio, builds or exports.

```sh
pnpm --filter @workspace/studio exec tsx --test scripts/live-mixer-routing.test.ts
pnpm --filter @workspace/studio exec playwright test mixer-live-transitions.spec.ts --workers=1 --retries=0
```

The unit fixture rejects any transient cycle and withholds cleanup through 125 ms of simulated audio time. It covers direct and multi-hop routing, successive reversals, disposal while waiting, automation and the lead cap. The browser test records the input to a silent worklet, checks both directions and repeats the reversal. It requires consecutive frames, a peak adjacent step below 0.004, correct final stereo levels, one remaining track route and no retiring bus.

For the separate fault injection, use a disposable copy of the waveform check. Immediately after the first reversal, hold the page thread for 125 ms while the audio thread runs. Trace connection times against the context clock. After receiving the worklet blocks, compare the final 12 ms of the original 90 ms window with a second window at 170–200 ms. Never introduce the stall into the app. For rapid edits, restore the bypassed high-pass and enabled low-pass configuration, wait 75 ms, alternate the insert and send settings 30 times, remove the buses and measure through 75 ms. Repeat 45 times.

Chrome 159 on Windows used the balanced setting, 48 kHz, 128-frame capture blocks, 10 ms reported base latency and 40 ms reported output latency. The input was synthetic DC with a silent reference, zero oscillators and no inserts during reversal. The burst used up to two filters. No microphone, loopback or audible output was recorded.

| Isolated trial | Outcome |
| --- | --- |
| rc.20 delayed cleanup | Both complete captures connected after 120–141.33 ms. The left level was 0.40, then 0.60. A third run failed with missing frames during bypass. |
| rc.21 delayed cleanup | Four of five runs connected within 0–5.33 ms and measured 0.60 in both windows. Peak reversal step was 0.000521 or less. All four ended with zero retiring buses. One run failed with 128 frames missing during reversal. |
| Rapid edits before scheduling lead | Of 45 bursts, 39 passed, two exceeded the step limit and four missed frames. |
| Intermediate timing trials | The route-only trial had one excessive step and one capture gap. Its tracing wrapper dropped the new start-time argument. After correcting the wrapper and including insert timing, 44 of 45 passed and one capture missed a block. |
| Final rapid edits | All 45 passed. Peak adjacent step was 0.001039 or less. All 45 bursts submitted within one audio clock reading. This run does not cover every possible block boundary. |

All seven routing unit tests passed. The expanded browser test passed three consecutive runs without retries. Capture gaps in the separate stress trials count as failures. These checks cannot determine hardware underrun totals, perceived latency or listening quality. Repeat on physical devices with sustained material and effects before extending the result to other configurations.

## Rollback

Revert the rc.23 mixer change and rebuild to restore the rc.22 compensation timing. No project conversion is needed.

Revert the rc.22 routing change and rebuild to restore the rc.21 plain-source behavior. To return to rc.20, revert the earlier rc.21 change as well. No stored projects, recordings, identity, infrastructure or dependency changes need reversal.
