# Live mixer route reversal · 4.6.0-rc.21 and rc.22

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

Live route and insert changes allow up to one reported base latency interval, capped at 12 ms, before their 12 ms fades. On a context without a reported base latency the added lead is zero. Existing compressor and cabinet warm-up times still apply. This gives a rapid sequence of edits time to settle before a transient route becomes audible. It can delay the response to a mixer edit. It does not change initial track attachment, audio buffering, the master clock, the project format or offline rendering.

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

Revert the rc.22 routing change and rebuild to restore the rc.21 plain-source behavior. To return to rc.20, revert the earlier rc.21 change as well. No stored projects, recordings, identity, infrastructure or dependency changes need reversal.
