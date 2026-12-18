# Lossless FLAC mix export

In Export song, open **Audio export settings**, select 16-bit or 24-bit PCM and choose the sample rate. **Export FLAC** downloads the chosen song, loop or bar range as a stereo `.flac` file. The rate, tail, optional normalization, TPDF dither, title and creator are shared with WAV. Title and creator become UTF-8 TITLE and ARTIST comments. Float export remains available as 32-bit WAV. Stems and project ZIP files still contain WAVs. MP3 keeps its existing settings.

## Processing and limits

The existing native renderer supplies the same PCM windows, latency compensation, cropping and quantization for both lossless formats. A worker loads on demand and receives one transferred batch at a time, up to 32,768 frames or 192 KiB at stereo 24-bit. It carries the unfinished 4,096-frame block across input boundaries and returns compressed Blob segments. Output storage grows with the file. Studio also needs space for the native render, source media and active effects. No intermediate full WAV or second live audio clock is needed.

Studio's original writer implements [RFC 9639](https://www.rfc-editor.org/rfc/rfc9639.html) with independent channels, fixed predictors of order 0–2, Rice residuals, constant blocks and a verbatim option when compression would increase the subframe size. It writes CRC-8 and CRC-16 checks. STREAMINFO uses the permitted unknown value for the whole-stream MD5. Some inspection tools may warn that this checksum is absent. There is no seek table. Compression depends on the material. Noise can produce a file slightly larger than PCM.

The worker requires a browser that supports module workers and access to the encoder assets. An unavailable worker fails the export. Cancel terminates an active encoder and discards output. An already running native render may finish before cancellation returns. Existing PCM size limits and long-render section warnings still apply. Losslessness is measured against Studio's integer PCM after quantization. Instrument and effect approximations in the native render remain audible in either format.

## Verification

Windows Chrome 159.0.8154.112 produced eight stereo WAV and FLAC pairs. An independent [libsndfile 1.2.2 comparison](evidence/flac/decoded.json) checked every signed integer value, channel ordering, duration, subtype and rate. **663,120 sample values matched with zero differences.** Browser decoding also produced identical channel floats for each pair. Chrome's 16-bit float scaling differs from dividing every signed word by 32,768. The integer comparison avoids this ambiguity.

| Rate | 16-bit frames | 24-bit frames | Normalize | Dither |
|---|---:|---:|:---:|:---:|
| 44.1 kHz | 26,460 | 26,460 | Off | Off |
| 48 kHz | 28,800 | 28,800 | Off | On |
| 88.2 kHz | 52,920 | 52,920 | On | Off |
| 96 kHz | 57,600 | 57,600 | On | On |

Compare the [48 kHz 24-bit WAV](evidence/flac/mix-48000-24.wav) (172,844 bytes) and [FLAC](evidence/flac/mix-48000-24.flac) (97,716 bytes). Both files come from the test's original synthetic fixture, 440 Hz left and 660 Hz right. At 120 BPM the export starts one beat into the source, lasts one beat and adds 100 ms of tail. These files are test signals and contribute no recorded instruments or library assets.

The focused runs passed 11 unit tests and 12 Chrome tests. They included a tagged non-silent 96 kHz download, cancellation on the second transferred batch, a blocked worker, a subsequent WAV, MP3 regression checks, and 528,385 mono frames across irregular windows ending with a single-sample block. Setup and tags fit without sideways scrolling. Review keyboard focus at [1366 × 768](evidence/flac/export-1366.png), [390 × 844](evidence/flac/export-390.png) and [320 × 568](evidence/flac/export-320.png). These are desktop browser viewports. Native mobile devices, Safari, offline-first use, multi-minute FLAC renders and peak process memory remain unqualified in this focused run.

### Reproduce

From `artifacts/studio`, use a fresh output directory. Python with NumPy and python-soundfile is needed only for the independent comparison. The report records SHA-256 hashes of both containers and left-aligned interleaved signed 32-bit little-endian samples. Rendering may vary across platforms, so compare the matched WAV and FLAC from the same run.

```sh
pnpm run typecheck
pnpm exec tsx --test scripts/flac.test.ts scripts/wav-export.test.ts scripts/window-wav.test.ts
STUDIO_FLAC_EVIDENCE=./test-results-flac pnpm exec playwright test flac.spec.ts wav-export.spec.ts offline-export-context.spec.ts --grep-invert "a long stereo range"
python scripts/verify-flac.py ./test-results-flac --report ./test-results-flac/decoded.json
```

For rollback, keep the downloaded files, then restore the previous Studio release through the normal publication process. No project, storage or policy migration is involved.
