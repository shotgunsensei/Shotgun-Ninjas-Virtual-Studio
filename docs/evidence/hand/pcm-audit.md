# Palm Room and the existing sample inventories

## PCM fingerprints

The [Palm Room audit](pcm-fingerprints.json) extends the [unchanged Wind baseline](../wind/pcm-fingerprints.json). Append the 48 new rows to its 1,589 rows, preserving the shared column order. The summary and match list in the extension cover all ten inventories. Row numbers start at zero in each public source manifest.

| Check | Wind | With Palm Room |
|---|---:|---:|
| Delivered files | 1,589 | 1,637 |
| Delivered audio bytes | 400,441,218 | 401,732,391 |
| Distinct pre-edit file SHA-256 values | 1,589 | 1,637 |
| Distinct delivered PCM32 fingerprints | 1,589 | 1,637 |
| Distinct pre-edit PCM32 fingerprints | 1,555 | 1,603 |
| Exact source PCM pairs | 34 | 34 |

The full interleaved PCM32 and normalized mono PCM16 comparisons agree. All 34 exact matches are Cedar Nylon and Vault Spanish Classical. Palm Room adds 48 individually mapped VCSL recordings (1,291,173 FLAC bytes) with distinct PCM fingerprints. The source and delivery hashes are tied to the [shipping ledger](../../../artifacts/studio/public/hand/manifest.json). Audio fingerprints cannot establish a count of independent performances.

## Shared conga recordings

The [World Percussion source notes](../../../artifacts/studio/public/vault/credits/world-percussion-readme.txt) identify VCSL as the source for the FreePats congas and claves. FreePats edited those samples before distribution. The [attack comparison](pcm-related.json) finds **15 Palm Room stereo sources whose separate left and right channels closely match 30 mono files already in Vault**. Count these as shared takes when reporting recording coverage. The other 33 Palm Room files had no candidate among the comparisons performed.

The mono comparison aligned all 30 pairs with correlations of 0.91632 or higher. On the corresponding individual stereo channels the minimum correlations were 0.99990 before spectral whitening and 0.99352 after whitening, rounded to five decimals. These attack matches remain separate from the 34 exact source PCM pairs above.

| Palm Room row | Source take | Vault left row | Vault right row |
|---|---|---|---|
| 014 | `Tumba_HitFM_v3_rr1_Sum.wav` | 308 | 309 |
| 015 | `Tumba_HitFM_v3_rr2_Sum.wav` | 310 | 311 |
| 016 | `Tumba_HitFM_v4_rr1_Sum.wav` | 304 | 305 |
| 017 | `Tumba_HitFM_v4_rr2_Sum.wav` | 306 | 307 |
| 020 | `Quinto_HitN_v2_rr1_Sum.wav` | 288 | 289 |
| 021 | `Quinto_HitN_v2_rr2_Sum.wav` | 290 | 291 |
| 022 | `Quinto_HitN_v3_rr1_Sum.wav` | 292 | 293 |
| 023 | `Quinto_HitN_v3_rr2_Sum.wav` | 294 | 295 |
| 026 | `Tumba_HitN_v3_rr1_Sum.wav` | 284 | 285 |
| 027 | `Tumba_HitN_v3_rr2_Sum.wav` | 286 | 287 |
| 028 | `Tumba_HitN_v4_rr1_Sum.wav` | 282 | 283 |
| 032 | `Conga_HitN_v2_rr1_Sum.wav` | 274 | 275 |
| 033 | `Conga_HitN_v2_rr2_Sum.wav` | 276 | 277 |
| 034 | `Conga_HitN_v3_rr1_Sum.wav` | 278 | 279 |
| 035 | `Conga_HitN_v3_rr2_Sum.wav` | 280 | 281 |

## Method and limits

The comparison uses original audio from the pinned editions. For each file, average the channels and resample to 44.1 kHz if needed. Select up to 14,500 frames starting 650 frames before the first sample at 2% of the absolute peak, within file bounds. Zero-pad to 32,768 frames, remove DC and normalize by signal energy. For the whitened comparison divide each Fourier coefficient by the magnitude raised to 0.85, after flooring the magnitude to 0.001 of the largest bin. This reduces the influence of a shared drum tuning.

Find the largest absolute normalized cross-correlation of the whitened signals across time offsets. Flag a candidate when that score reaches 0.70 and the unwhitened signals at the same lag reach 0.85. Repeat against both individual channels of all 24 Palm Room conga recordings and all 38 Vault conga files. The report records the lag in samples applied to the right-hand entry and both scores. The 30 channel confirmations describe the same 30 candidate pairs as the mono pass. Do not add them twice.

The [18 comparison groups](pcm-related.json) cover 94,489 comparisons, including those channel checks. They cover Palm Room, World Percussion, related VCSL and Stargate content, Forge, guitar and bass banks, VSCO clarinet, cello and double bass, and piano banks. The nylon comparison recovered all 34 known matching pairs. No other group met both thresholds. Specific group sizes and the largest excluded whitened scores are in the report.

This is an exploratory screen of plausible shared editions. Thresholds were selected after inspecting the conga signals. They do not estimate false-positive or false-negative rates. A changed onset, pitch, duration, filtering or microphone can conceal a shared take. Matching attacks alone cannot prove whole-file identity. The catalogs also include loops and sampled synthesizers.

## Reproduce locally

Run `python scripts/check-studio-pcm.py --hand` from the repository root to verify the ten inventories, compare all archived PCM fingerprints and check both report hashes. No dependencies beyond the standard library are needed for this mode.

- Add `--decode` to re-decode the shipped files.
- Add `--source hand=../originals/vcsl` to decode the original Palm Room sources as well as all shipped files. The directory must contain the VCSL `Membranophones` tree at the paths named in the manifest.
- For the full run, use the eight roots in the [Wind reproduction command](../wind/PCM_FINGERPRINTS.md) and append `--hand --source hand=../originals/vcsl --related`. This checks all original byte hashes before decoding and recomputes the attack comparison. The measurement used Python 3.13.15, NumPy 2.5.5, SoundFile 0.14.0, libsndfile 1.2.2 and SciPy 1.18.1.

The historical Wind command and evidence remain valid without `--hand`. The verifier does not fetch any sample content.
