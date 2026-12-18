# Local cabinet impulse responses

## Load and edit

1. Select a guitar or bass and open **Amp Arsenal**. Add an amplifier if needed. Choose **Load cabinet IR** to insert the response directly after that amp. You can also choose **Cabinet** in the inserts menu of a group or auxiliary bus.
2. Choose a local mono or stereo PCM WAV (16-bit, 24-bit or 32-bit float). Use a short response up to 100 ms, 8,192 frames and 96 KiB. Rates from 8 to 192 kHz are accepted. The file must contain finite samples within ±1 and a non-silent response.
3. Use **Cabinet wet** to blend, **Bypass cabinet** to compare or **Replace IR** to change only the response. On a mixer bus, **Wet mix** supports the existing step, linear and smooth automation. The floating editor accepts a percentage. Reset restores 100% wet. Copy and paste transfer the mix setting without copying the file.
4. Choose an export tail long enough to hear the decay. A zero tail cuts audio at the range boundary. The original track audio or MIDI is unchanged. Removal and replacement use Studio's existing undo history.

The [Amp Arsenal panel](evidence/cabinet/cabinet.png) controls a cabinet immediately following the first amp. Use the [mixer window](evidence/cabinet/floating.png) to edit cabinets elsewhere in the chain. A group insert processes every track routed to the group.

## What is saved

- Studio retains the impulse as interleaved float PCM in the mixer insert. This preserves each supported PCM value and excludes the original path and WAV metadata. A full or compact backup contains that audio. Share only responses that you have permission to redistribute.
- **Export project only** strips the PCM and file name. It keeps the slot, bypass setting, level and automation. The empty slot passes audio through and warns that its response is missing. Choose **Relink cabinet WAV** before creating a compact backup.
- Loading an impulse makes no provider request. The optional sync serializer keeps the bytes in a separate SHA-256-addressed float WAV. Its metadata contains a media reference and file name. The local test used an in-memory asset map and a deliberately corrupt replacement. No hosted service or external transmission was involved.

## Signal path and limits

The existing mixer creates a [Web Audio convolver](https://www.w3.org/TR/webaudio-1.1/#ConvolverNode) in the same graph for live playback and offline rendering. The original amp voicing and speaker filter remain active. A mono response applies to both channels. Stereo responses keep independent left and right taps. Existing lead silence is intentional. Studio adds no lookahead for this insert. While playing, a replacement branch hears a response-length interval before the mixer crossfades to it.

Native automatic normalization is off. When rates differ, a windowed sinc maps each impulse tap onto the render timeline, preserving its sum at the edges. If a channel's sum of absolute tap amplitudes exceeds two, both channels scale down by the same factor for playback. This caps worst-case gain for dense responses without changing the saved samples. Check the amp level before and after adding a response.

An 8 MiB project budget reserves 64 KiB per cabinet slot plus four bytes per encoded character for PCM, working buffers and processing. This is an estimate. Browser convolution memory and transition overlap vary. This path is designed for short cabinets. Long room responses, multichannel true-stereo files, physical interface latency, other browsers and native mobile devices remain unqualified.

## Compatibility and rollback

Back up the project with media before editing. Projects with cabinets require reader 15, including bypassed and empty slots. The existing requirement for instrument freezes stays at 14. Projects without cabinets retain their earlier minimum reader. Older releases reject the higher reader requirement to prevent silent loss of the insert.

Before reverting Studio, save a second copy, remove all cabinets from that copy and export it with audio. Verify that the copy opens in the intended earlier release before changing versions. Retain the original project and source impulse WAV. No IndexedDB migration is needed. Leave the origin and local media intact during rollback.

## Measured evidence

Windows Chrome 159.0.8154.112 used generated signals only. Listen to the [Crunch amp](evidence/cabinet/amp.wav) and [the same amp with Ember](evidence/cabinet/cabinet.wav). The original four double-stops were synthesized for this test. The [Ember test impulse](evidence/cabinet/impulse.wav) combines two positive taps, a decaying 1.2 kHz resonance and an inverted reflection after 60 ms. None of these fixtures counts as a recorded instrument or commercial cabinet model.

- Both WAVs contain 52,800 stereo frames at 48 kHz, 24-bit. A 100 ms tail after a one-second range exposed floating-point rounding to 52,801 frames. The exporter now ignores machine-precision error at integer boundaries. Independent [libsndfile measurements and SHA-256 hashes](evidence/cabinet/checksums.json) confirm the files and tail levels.
- [Save, reopen and compact restoration](evidence/cabinet/reopen.json) had zero decoded sample difference against the pre-save render. A separate render starting at the decay matched the first 4,600 frames of that tail exactly. Left-channel RMS 35–55 ms after the source ended was 0.000342 with the amp alone and 0.014765 with the cabinet.
- [Known impulse tests](evidence/cabinet/impulses.json) measured zero difference for bypass, half wet and scheduled mix changes. The first tap appeared at frame zero. The 60 ms tap landed at frames 2,646, 2,880, 5,292 and 5,760 at 44.1, 48, 88.2 and 96 kHz. A disconnected graph produced silence.
- [Live and offline projections](evidence/cabinet/parity.json) of separate 1 kHz and 2 kHz tones agreed within 0.000001 amplitude before and after changing the response. The live check used the existing Studio clock and a zero-gain destination. It recorded no microphone or loopback input.

The focused checks passed TypeScript, 14 processor and migration tests, 78 storage tests and 14 Chrome tests. The browser evidence above came from a local development server. To reproduce from `artifacts/studio`, use a fresh evidence directory.

```sh
pnpm run typecheck
pnpm exec tsx --test scripts/cabinet.test.ts scripts/storage-migration.test.ts scripts/sfz-import.test.ts
node --experimental-vm-modules --test scripts/storage-delete.test.mjs scripts/storage-import-validation.test.mjs
STUDIO_CABINET_EVIDENCE=./test-results-cabinet pnpm exec playwright test cabinet.spec.ts cabinet-processing.spec.ts amp-processing-pcm.spec.ts mixer-console-processing.spec.ts wav-export.spec.ts --grep-invert "a long stereo range"
```
