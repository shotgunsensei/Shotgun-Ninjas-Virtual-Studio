# Tuned 808

## Editor readiness

The [two 808 tests](../artifacts/studio/tests/tuned-bass.spec.ts) use a returning Advanced profile with automatic restore and autosave off. The live test enables audio. The offline preset check waits for the same visible button before rendering and checking glide, key release and disposal. Run the [first-visit check](../artifacts/studio/tests/basic-learning.spec.ts) separately to exercise onboarding and tutor choices.

## Playing and editing

Choose **808 Bass** or **Tactical 808** from the Bass category on a bass or piano track. These are two existing synthesized presets. No recordings, effects or catalog entries were added.

In the inspector, set **808 · Mono glide** from 0 to 400 milliseconds, then choose **Apply glide**. The inspector can undo a glide edit. Track history can undo and redo both glide and gate edits. A value of zero disables the slide. Each fresh attack still has the preset's 90 ms pitch drop.

Different pitches slide if the earlier note reaches the next onset. Draw the durations in the piano roll or select the clip and use **Link notes**. **Separate notes** shortens connected notes to introduce gaps. Both edit the clip's actual MIDI durations. They preserve repeated keys, chords, rolls and every other clip. With multiple clips, select one first. The helper uses the static project BPM and authored microtiming. Very short gaps at or below the existing 50 ms gate floor are skipped. Groove and probability can still change whether adjacent hits connect.

## Signal and compatibility

The transport adapter and native renderer use the same Web Audio oscillator, envelope, initial transient attenuation and pitch scheduler. Slides are linear in semitones and can retarget a slide already in progress. Each new pitch rearticulates the envelope, with a four-millisecond fade of the old oscillator. The preset duck is a fixed transient shape. A kick-controlled duck still requires the signal-driven mixer sidechain.

Transport and WAV share the existing chronological retrigger order. Only the sample path needs release tokens and keyswitch history. A range starting halfway through a phrase starts its first included pitch as a fresh attack. Randomized performances and the processed channel effects can differ between playback and render. This comparison isolates the source.

The existing `sound.glide` in seconds and MIDI durations persist through normal project storage and portable export. The preset defaults for projects without overrides are 80 ms and 45 ms respectively. Existing projects using these presets will sound different due to the shared oscillator and corrected slide semantics. Reverting this change restores the prior synthesizers with no project migration.

## Evidence

[Listen with glide](evidence/tuned-808/slide.wav) · [Listen with retrigger](evidence/tuned-808/retrigger.wav) · [Measurements](evidence/tuned-808/results.json)

Original two-note dry WAV renders, 48 kHz stereo, 16-bit, 1.25 seconds each. A2 to A3 at 120 BPM, velocity 0.8, 200 ms versus zero glide. No microphone, loopback or uploaded recording. Chrome 159.0.8154.112 on Windows measured positive zero crossings in three intervals relative to onset. The middle window spans 572–628 ms. At exactly 600 ms the expected sliding pitch is 155.56 Hz.

| Signal | Before (Hz) | Middle (Hz) | After (Hz) | Peak amplitude |
| --- | ---: | ---: | ---: | ---: |
| Live transport, 200 ms | 110.00 | 155.71 | 220.00 | 0.32000 |
| Dry WAV, 200 ms | 110.00 | 156.58 | 220.00 | 0.31999 |
| Dry WAV, glide off | 110.00 | 222.29 | 220.00 | 0.31999 |

The live and exported release windows were silent. No oscillator remained active. At 44.1 kHz Tactical 808 without sound overrides matched a held-key fixture within 0.0001 sample amplitude. The older key's release did not cut the current key. Silencing a queued attack produced zero PCM.

Reproduce from `artifacts/studio` with `pnpm exec tsx --test scripts/tuned808.test.ts` and `pnpm exec playwright test tuned-bass.spec.ts mapped-retrigger-order.spec.ts --workers=1`. Set `STUDIO_BASS_EVIDENCE` to an empty external directory to retain fresh WAVs and measurements. The browser test exercises inspector edits, undo, redo, IndexedDB, compact restoration, Play, Stop, the live pre-insert signal and decoded WAV. This does not qualify physical devices, latency or a full release.
