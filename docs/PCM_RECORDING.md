# PCM recording, punch and take lanes

In Advanced Studio, choose **Vocal Lab** or **Recording** on a phone. Arm the destination voice or audio track and disarm earlier tracks. Connect headphones before starting input monitoring. Select the input, preferred channel count and recording mode. Choosing a mode alone never opens a microphone.

| Mode | Behavior |
|---|---|
| Browser encoder | Existing default. The browser selects the codec. Use this for long takes and browsers without AudioWorklet. |
| PCM · 24-bit WAV | Starts on the scheduled transport edge after permission. Stop or Pause finalizes the take. If the processor module cannot load, the app warns and uses the browser encoder for this free take. |
| Punch · 24-bit WAV | Keeps only the chosen interval. Out stops capture and playback. An unavailable worklet blocks punch before requesting input. |

## Record a replacement

1. Stop playback. Choose **Punch · 24-bit WAV**. In and Out use one-based quarter-note beats. At 120 BPM, In 2 and Out 4 replace exactly one second starting half a second into the project. The out point is exclusive. Set at least a quarter beat. Keep the region inside the song and before or at the loop end when looping.
2. Put the cursor before or at In. Count-in reuses the Studio metronome and resets to the start. Press Record, grant access and perform. The input opens before playback so the browser can prepare it. The earlier take still plays as a guide during the pass. The processor discards all input outside the scheduled interval.
3. Stop before In to abandon the pass. Stop during the pass to replace only what was captured. Panic or switching projects cancels uncommitted input. After a successful pass, close the review to keep the take or use the existing sample editor. If playback restarts while the take is flushing, Studio preserves the recording as a separate overlapping clip and warns.
4. Audition the result. Overlapping source clips are kept whole on a new muted **Take** track, with the original mix and processing on the destination. The audible track keeps the untouched regions before and after the punch. Muting and unmuting ordinary tracks lets you compare recordings. Use headphones to check hard cuts. Use the existing clip fades for edge shaping.

![Vocal Lab punch controls](evidence/pcm/punch.png)

[320 × 568 phone view](evidence/pcm/punch-320.png) · [390 × 844 phone view](evidence/pcm/punch-390.png)

## Comp from another take

With playback stopped, select the track that should play. Open **Comp from muted take**, choose a clip on another muted audio track, and set In and Out inside that clip. **Use selected range** places its audio at the original timing. This keeps the source on its muted lane and archives any newly displaced clips. Each comp or punch is one Undo operation. The muted lanes and audible clips persist after reopening, so later comping also works after the session history expires.

Lanes are normal audio tracks, with independent IDs and mute switches. The source region retains its playback offset, reverse flag and gain envelope. Track processing follows the destination. Mute all source lanes when exporting the comp. This is single-pass recording and one selected region per comp. Automatic loop stacks, swipe comping, simultaneous multi-input capture, automatic overlap fades, variable-tempo maps and hardware latency calibration remain open.

## Clock, limits and recovery

- The microphone feeds a silent capture node on Studio's existing audio context. Explicit monitoring is separate. PCM requests unprocessed input where possible. The device may still resample, downmix or process audio. The review shows the output format separately from the input settings the device reports. A 24-bit file alone cannot certify microphone resolution.
- The recorder converts the scheduled start and duration to integer frames. It delays the input window by the configured input compensation, leaving the clip on the intended beat. A free take ends when Stop reaches the processor. Use punch to set an exact duration. Keep the project tempo and loop stable during the pass.
- The audio thread recycles eight 8,192-frame blocks. Stereo transfer storage is 384 KiB. The main thread takes immutable block snapshots for the WAV. The payload stops at 48 MiB so the file fits inside the existing 50 MiB sample guard. At 48 kHz this gives about 175 seconds stereo or 350 seconds mono. At the original rate a full take decodes to 64 MiB. Encoded files, waveform preparation, other tracks and project backup all consume additional memory.
- On a lost input, missed frame range, buffer exhaustion or timeout, Studio keeps the complete frames received and labels partial takes. A suspended context has 1.5 seconds to acknowledge a stop before the recorder salvages complete blocks. Save the result promptly. A browser crash during recording can still lose the in-progress take. A saved project with many takes can exceed compact-backup limits.
- Recording mode and punch points belong to the current session. Loading a project resets the plan. WAV bytes and standard audio clips use the existing project schema. For rollback, back up the project with recordings and check restore in a separate profile. Restore the prior same-origin release while retaining local storage. Older builds play the ordinary tracks and may omit the capture metadata and comp controls.

## Reproducible evidence

The [Windows Chrome 159.0.8154.112 run](evidence/pcm/punch.json) used generated sources and no physical microphone. The 48 kHz stereo punch contained 48,000 frames at 24 bits. Median-cycle measurements returned 330.00 and 440.00 Hz. Separate mono capture checked a 0.375 second punch after count-in. A manual free take checked a 60 ms compensation offset against the actual scheduled transport edge.

The original two-second 220 Hz take survived on a muted lane. Inserting the final half-second of that lane back into the punch left four audible regions and two muted archives. The local save, reopen and compact restore retained every clip. A 4,096-point live analyser on the restored mix confirmed the 220 → 330 → 220 Hz sequence. Each detected band had to exceed −45 dB and clear the other band by at least 6 dB. After export the 882,044-byte WAV measured 220.18, 331.03, 220.18 and 220.18 Hz in four successive left-channel windows using whole-sample period estimates. Measurements support ordering and media integrity. Physical routing, Bluetooth latency, mobile background behavior, device memory and musician listening remain unverified.

From the Studio package, run the processor, project and browser checks with the commands below.

```sh
pnpm exec tsx --test scripts/pcm-capture.test.ts
pnpm exec playwright test pcm-capture pcm-production recorder-lifecycle recording-compensation transport-route-exit
pnpm run build
pnpm exec playwright test --config playwright.release.config.ts pcm-production
```

The [processor fixture](../artifacts/studio/scripts/pcm-capture.test.ts) executes the shipping processor through a controlled series of render blocks. It checks exact sample values, arbitrary quantum sizes, signed channel order, pool exhaustion and reuse, clock discontinuities, cancellation, overlapping edits and reverse-envelope offsets. The [browser fixture](../artifacts/studio/tests/pcm-capture.spec.ts) exercises permission races, interrupted input, count-in, Panic, double Stop, fallback, comping, storage, export and two phone widths. The [built-app check](../artifacts/studio/tests/pcm-production.spec.ts) observes browser contexts from before imports, uses an internally generated tone and verifies one active clock after review. No recording files are attached to these tests.
