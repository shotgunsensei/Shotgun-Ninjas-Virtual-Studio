# Offline cleanup in Vocal Lab

## Working with a take

1. Record a vocal or import audio onto a vocal track. Open **Vocal pitch · Cleanup**, select **Take**, then choose a **Vocal take mode**.
2. For sharp S sounds, choose **Dynamic de-esser**. Start at 6,500 Hz and a relative threshold of −10 dB. Lower the threshold to catch more of the selected band. If consonants sound dull, raise the threshold or lower **Maximum cut**.
3. For constant background noise, choose **Steady noise reduction**. Use **Noise start** and **Noise duration** to identify 200–2,000 ms of room tone. Measure from the start of the original file. Keep speech and music out of this interval. The tool rejects silence and large level changes but cannot identify every contaminated profile.
4. Set **Wet mix** and choose **Render preview**. Compare **Original** with the processed audio. Wet mix at zero bypasses the processor. Changing settings invalidates the previous preview. The readout shows the largest applied spectral cut, time above 0.5 dB, measured room-tone level when applicable and any peak trim.
5. **Add muted take track** creates an independent WAV and track next to the source. **Undo added take** removes that edit. Track history can redo it. For normal playback, unmute the new track and mute the original. To try both processes in series, select the first rendered copy and process that source. The unprocessed recording remains available.

The preview covers the full source file in its original direction. The added clip preserves the timeline position, trim, reverse flag, gain and fades. It inherits the track's mixer settings, with recording, solo and automation lanes cleared. The render settings are temporary. The WAV and editable clip persist. There is no new project field, change to the reader, upload or live insert. To roll back, revert the cleanup change. Existing rendered copies still use ordinary audio clips.

[Vocal Lab in Chrome at 1480 × 940](evidence/vocal-cleanup/desktop.png) · [Touch preview at 320 × 568 in Chrome emulation](evidence/vocal-cleanup/phone.png)

## Signal path and bounds

Both tools run locally in the existing vocal take worker. Cleanup skips pitch detection, so unvoiced material can be processed. The original pitch, harmony and double tools share the offline decoder. Decoding uses an OfflineAudioContext at 48 kHz without opening a second live clock. A rendered take uses the existing 16-bit WAV encoder.

The de-esser uses a 1,024-sample Hann analysis window, 256-sample hop, a tapered band around the selected frequency and a 150–3,500 Hz body reference. Above the −52 dBFS band floor, excess contrast drives a limited cut with 3 ms attack and 46 ms release. Only the selected spectral region is attenuated. Strong cymbals, noise or other bright sounds can also trigger the detector.

Noise reduction estimates a fixed power spectrum from the selected interval. A 2,048-sample Hann window separates low-frequency noise from nearby pitched content. Three-bin averaging, a gain floor and faster opening than closing temper isolated tonal artifacts. This can still color audio or leave residual noise. Changing voices, transients, reverberation and changing backgrounds are outside its intended scope.

Both processors share stereo-linked power detection, conjugate gains and four-way overlap-add. The dry signal and residual are aligned to the same frames. A single linked peak trim protects the WAV if a processed peak exceeds full scale. Cancel, closing the panel, changing sources or beginning recording stops the current operation. An in-progress browser decode may finish before cancellation takes effect. Once running, the worker is terminated on cancellation, completion or error.

The existing 50 MiB file guard applies before decode. Known source duration is checked before allocation. Cleanup additionally checks the decoded channel count and frame count before copying to the worker. The job accepts at least 50 ms and up to six million channel samples, or 125 seconds mono and 62.5 seconds stereo at 48 kHz. FFT scratch memory stays constant with take length. The browser decoder can still allocate an entire compressed source before the decoded size is known. Trimmed clips retain their full source.

## Listening and measurements

These original 1.5-second mono WAVs contain generated harmonics, a short high-frequency burst, or a deterministic fan and hiss bed. They contain no recorded vocals, microphone input or loopback. Start at a low listening level.

| Comparison | Input | Output | Measured change in float PCM |
| --- | --- | --- | --- |
| De-esser | [Harmonics and burst](evidence/vocal-cleanup/burst.wav) | [De-essed](evidence/vocal-cleanup/de-essed.wav) | [6.5 kHz fell by 7.56 dB, 200 Hz changed by less than 0.001 dB](evidence/vocal-cleanup/deess.json) |
| Steady noise | [Fan and hiss](evidence/vocal-cleanup/room.wav) | [Reduced](evidence/vocal-cleanup/reduced.wav) | [Room tone fell by 7.61 dB, RMS error against the clean note fell by 6.25 dB](evidence/vocal-cleanup/denoise.json) |

The preservation check used the first channel of the [approved VSCO 2 Community Edition clarinet](../artifacts/studio/public/acoustic/MANIFEST.json) by Versilian Studios LLC and Sam Gossner. The test verifies its SHA-256 digest, approved CC0 entry and local license digest. It adds synthetic noise in memory. [RMS error fell by 5.43 dB on the corrupted take](evidence/vocal-cleanup/clarinet.json). The clean recording triggered no de-essing. No copy of the instrument recording is included here.

[Chrome 159 results](evidence/vocal-cleanup/restored.json) on Windows cover the generated take in Vocal Lab. The browser test compared 0%, 50% and 100% wet settings, added two muted renders, applied undo and redo, saved in IndexedDB, and reopened through compact v3 and portable v2. Both files used project schema 13 because of the clip envelope. All three sources had distinct keys and 72,000 frames. The original bytes matched. After restoration the de-essed 6.5 kHz burst changed by −7.60 dB and the 200 Hz component by −0.002 dB. The independent noise render changed the noise interval by −7.66 dB. Both restored stems contained signal. These tests do not qualify natural vocal quality, live monitoring or physical phones.

## Reproduce

Run from `artifacts/studio`. Set `STUDIO_CLEANUP_EVIDENCE` to an empty external directory before both test runs to generate fresh fixtures, reports and screenshots.

```sh
pnpm run typecheck
pnpm exec tsx --test scripts/vocal-cleanup.test.ts scripts/vocal-pitch.test.ts
pnpm exec playwright test vocal-cleanup.spec.ts vocal-pitch-production.spec.ts --workers=1
```

Unit tests cover 24, 44.1, 48 and 96 kHz processing, focus, threshold and depth changes, exact bypass, wet interpolation, inverse-polarity stereo, aligned impulses, peak protection, invalid PCM, unstable profiles, source preservation and oversized inputs. Browser tests cover the worker, source and wet previews, cancellation, clip restoration, WAV export, compact phone controls and regression coverage for pitch, harmony and doubling.
