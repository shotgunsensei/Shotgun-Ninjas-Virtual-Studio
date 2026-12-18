# Stereo true-peak ceiling

## Choose the export

In **Export song → Audio export settings** choose 16-bit or 24-bit PCM. Leave sample-peak normalization off, choose a **True-peak ceiling** and export WAV or FLAC. The default is Off. The export dialog offers −0.5, −1, −2, −3, −6 and −12 dBTP. Dither and metadata still work. A completed export shows the estimated input and output peaks and maximum linked gain reduction. The measurements stay out of the shareable artwork.

This option applies to the final stereo mix, including any effects tail, up to **180 seconds**. A loop or selected bar range works within the same limit. Longer bounces use the existing section renderer with the ceiling off. Float WAV, stems, MP3, instrument imports, playback and recording retain their previous processing. Master Forge's targeted WAV still uses measured linear gain. Its guidance points to Export song for dynamic limiting.

The limit is an offline export choice for the current project in this tab. It leaves original media, the mix, project files and undo history intact. To compare, render the same range with the option Off. Export again to change the result. A limiter cannot recover dynamics or remove distortion already printed into the input.

## Listen

**Night Signal** is an original four-second stereo piece at 120 BPM. A synthesized kick drives a plucked ostinato, chimes and ticking high percussion. Listen for how the first attack affects the opposite channel, then how the quieter notes return. The −6 dBTP setting makes the reduction easy to hear. These fixtures came from the actual Export song buttons. They add no recorded instruments or preset counts.

| Original 48 kHz, 24-bit downloads | Independent 32× peak |
| --- | ---: |
| [WAV with the ceiling off](evidence/true-peak/night-signal-dry.wav) | −0.6900 dBTP |
| [WAV with the ceiling at −6](evidence/true-peak/night-signal-limited.wav) | −6.2499 dBTP |
| [FLAC with the same ceiling](evidence/true-peak/night-signal-limited.flac) | −6.2499 dBTP |

## Signal and resource limits

1. The existing native stereo mixdown runs first, including master processing. The limiter reads only the chosen PCM after pre-roll and delay compensation. No second audio clock is created.
2. A module worker runs Master Forge's existing 8× polyphase reconstruction on both channels. A 96-tap symmetric midpoint filter doubles the rate. Three 12-tap fractional phases then produce the remaining samples. The detector retains FIR history through block boundaries, aligns the analysis bins and flushes its final tail.
3. The larger reconstructed peak from either channel determines the shared attenuation. Gain points are roughly 1 ms apart. A five-bin raised-cosine attack anticipates the peak, with guard bins for reconstruction near boundaries. Release has an 80 ms time constant. Linear interpolation gives each original frame one stereo gain. The process adds no output frames and shifts no events.
4. A second pass measures the limited signal. It can apply an additional linked scalar trim for any overshoot caused by the changing gain. The readout includes this trim and precedes final integer quantization. The internal threshold allows **0.25 dB of headroom** for detector phase spacing and quantization. Material inside that margin may receive light reduction. There is no makeup gain or parallel blend.
5. The existing integer encoder applies the verified curve to private block copies and uses its usual optional TPDF dither for WAV and FLAC. With the ceiling Off the encoder follows the original path and creates no limiter worker.

The worker receives one block of up to 32,768 stereo float frames at a time (256 KiB). The gain curve uses roughly 1.4 MiB at the longest supported duration. No oversampled song buffer is allocated. The underlying native render, source audio and encoded file still consume memory. Progress reserves the first 75% of encoding for the analysis and recheck. Cancellation terminates the active worker and discards partial output. A native render already in progress may need to finish. A worker failure reports an error and releases the export slot.

## Evidence

[Machine-readable results, measured peaks and SHA-256 hashes](evidence/true-peak/verified.json) cover Chrome 159.0.8154.112 on Windows. The comparison script decodes with libsndfile 1.2.2, then independently reconstructs with SciPy 1.18.1 using a single-stage Kaiser filter spanning 96 input samples on each side. The browser and reference use different kernels and oversampling factors.

- Twenty tapered tones at 44.1, 48, 88.2 and 96 kHz cover 0.25–0.45 times the sample rate with phases from 11.25° to 60°. The maximum difference from the 64× reference was 0.0374 dB. The highest 64× limited output was −1.2125 dBTP for a −1 ceiling.
- A 12 kHz, 45° burst at 48 kHz straddled the worker boundary. Its largest original sample was below 0.82 full scale. The 8× estimate was +1.2153 dBTP. The independent 32× result after 16-bit dithered export was −1.2496 dBTP. The test excluded an intentionally hot pre-roll.
- A right-channel impulse at frame 32,768 left a quiet opposite channel at unity 500 frames before impact. The linked gain was 0.5521 at −150 frames, 0.4330 at impact, 0.7879 at +80 ms and 0.9850 at +14,000 frames. The impulse stayed at its original frame. Quiet material passed unchanged.
- All **1,032,600 signed sample words** were identical across ten WAV/FLAC pairs, including eight rate/depth combinations, the burst and the full two-bar download. The default path also matched a direct integer encode of the native PCM byte for byte.

These finite-band estimates do not certify every converter, arbitrary near-Nyquist material or subsequent lossy transcoding. Native phones, listening quality, sustained throughput and total memory remain separate qualifications. The feature has no live, wet/dry or automated mode.

## Browser acceptance

The final selection passed 15 Chrome checks, including the six new limiter scenarios. Two opt-in Basic production cases were skipped. The unchanged long stereo join case was excluded from this focused run. A separate 25-check regression run covered the existing FLAC, PCM punch, mastering, 808, rhythm lane, mapped retrigger, offline context and short WAV checks. The two runs overlap. Studio typechecking and all 24 selected unit checks passed.

The first inspection exposed an empty share-card canvas. Its first render effect could run before the dialog portal attached the canvas. Drawing now starts on attachment. The tests require the actual 1200-pixel canvas and the peak readout. Review the [320 × 568 settings](evidence/true-peak/limited.wav-settings.png) and [completion panel](evidence/true-peak/limited.wav-receipt.png), plus the [1280 × 720 settings](evidence/true-peak/limited.flac-settings.png) and [completion panel](evidence/true-peak/limited.flac-receipt.png).

## Reproduce or roll back

From `artifacts/studio`, choose a fresh output folder and a free port. Python with NumPy, SciPy and soundfile is used only by the independent check.

```sh
export TRUE_PEAK_EVIDENCE=./test-results-peak
export STUDIO_TEST_PORT=5487
pnpm run typecheck
pnpm exec tsx --test scripts/true-peak.test.ts scripts/mastering-analysis.test.ts scripts/flac.test.ts scripts/wav-export.test.ts scripts/window-wav.test.ts
pnpm exec playwright test true-peak.spec.ts flac.spec.ts wav-export.spec.ts mastering-workspace.spec.ts basic-production.spec.ts --workers=1 --grep-invert "a long stereo range"
python scripts/verify-true-peak.py "$TRUE_PEAK_EVIDENCE" --report "$TRUE_PEAK_EVIDENCE/verified.json"
```

Rollback requires only the previous static build on the same origin. No storage or project migration is involved. The previously downloaded audio remains independent of Studio.
