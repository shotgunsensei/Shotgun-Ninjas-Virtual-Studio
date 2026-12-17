# Ninja Producer audio technology review

## Piano, cello and percussion

On a separate 16-note mix built from the individually hashed upright and spiccato files, the CPU model matched 15 of 16 attacks within 50 ms on pitched instruments alone. Review every predicted note.

| Input | Correct attacks / predictions | Onset F1 | Median matched end error |
|---|---:|---:|---:|
| Piano and cello | 15 / 20 | 83.33% | 360.7 ms |
| Plus drums | 15 / 32 | 62.50% | 591.1 ms |
| Harmonic estimate | 16 / 27 | 74.42% | 545.6 ms |

The harmonic and percussive estimates improved error against the known sources by 2.24 and 1.21 dB. The two signals reconstructed the mixture within 5e-7 full scale. The seeded hiss test improved by 5.24 dB. The local interpolation action corrected eight isolated spikes, including samples beside processing boundaries. Error improved by 58.84 dB with no changes above 1e-6 elsewhere on this fixture. This says little about scratches, applause, real vocal isolation or complex restoration. Original and processed files remain separate. All tests used local data with no model downloads.

## December 17 · controlled recorded stems

Run [the multitrack check](../scripts/producer/test-multitrack.py) with the local Python environment used by the [offline companion](../scripts/producer/README.md). The test constructs a twelve-second fixture in memory from hashed CC0 Spanish Classical guitar, Growlybass and Stargate percussion. It generates temporary WAV files, adds seeded hiss and discards the outputs. The sources are separate recordings arranged against known onsets. No microphone sessions or commercial mixes were evaluated.

| Basic Pitch input | Matches out of 32 | Predictions | Onset F1 | Median matched end error |
|---|---:|---:|---:|---:|
| Guitar and bass | 26 | 28 | 86.67% | 22.7 ms |
| With percussion | 18 | 30 | 58.06% | 19.3 ms |
| Harmonic output | 24 | 40 | 66.67% | 17.8 ms |
| Mono and inverted stereo, each | 26 | 28 | 86.67% | 22.7 ms |

The onset metric matches each note once at the exact pitch within 50 ms of placement. Offset error uses the placed clip end, which may differ from the audible decay. The side signal is used when its energy exceeds the mid signal's by more than 16 times. Previously an equal and opposite stereo pair averaged to silence. Complex stereo, changing polarity and real rooms need further evaluation.

Against the known stems, harmonic and percussion estimates decreased squared error by 2.44 and 4.22 dB respectively. Maximum reconstruction error was below 2.38 × 10⁻⁷ full scale. Denoising reduced the controlled hiss error by 5.73 dB. These measurements do not qualify voice isolation, general restoration or transcription of complete songs. No model redistribution or dataset approval is implied.

## Local file tool qualification

Rechecked original fixture windows at 22,050 Hz with the pinned Basic Pitch CPU model. A nine-frame minimum, 0.35 sustain threshold and 0.60 peak threshold yielded 176 matched starts, 21 extras and 22 misses among 198 reference notes (89.11% onset F1 and 85.57% with offsets). These are tuning results on the same windows as the previous 72.76% onset baseline. On a separate six-second overlapping-window probe, 10 of 11 starts matched within 50 ms without extras. Repeated short notes and unfamiliar recordings need more tests.

The [signal test](../scripts/producer/test-audio.py) also measured an 11.57 dB improvement for a sustained tone against bursts, 6.68 dB improvement for steady hiss, and maximum absolute summed-stem error of 1.20e-7. Original median-filter separation uses no weights. It separates harmonic and percussive energy, with no claims about vocal isolation. The [Basic Pitch code license](https://github.com/spotify/basic-pitch/blob/fa5997af0a8210982619003269994a1be25eddf3/LICENSE) and a verified model identity do not independently establish training-data rights. Supply an authorized file separately. No external weights or datasets shipped.

### Additional synthetic checks · December 15

A separate 49-window probe used 198 note events across unfamiliar pitches and overlapping synthetic voices. With a fixed activation decoder, exact pitch and a 50 ms onset tolerance, Basic Pitch matched 179 starts, missed 19 and added 115. Onset F1 was 72.76%, falling to 69.11% with end timing. These measurements cover this decoder on these probes. Evaluate an onset-aware decoder next.

An unfamiliar synthetic vowel turned the separation gain from +15.54 dB to −1.19 dB. The median gain across five independent noise trials fell from +9.62 dB on steady hiss to +0.28 dB after a switch to motor noise. A four-millisecond repair at a new chord scored −14.98 dB versus −2.59 dB for interpolation. Keep these methods in evaluation.

## December 15 · Local qualification on original signals

The [offline test program](../scripts/producer/qualify-audio.py) checks exact SHA-256 hashes before inference. It accepts a local directory, generates its probes mathematically and uses a temporary folder for speech enhancement. It never reads a song or downloads files. No weights, binary runtimes or training recordings enter the Studio bundle. These are screening tests. Real multitrack material with known rights, human listening, memory profiles and device testing remain necessary for general release.

| Candidate | Measured outcome on OperatorOS | Decision |
|---|---|---|
| Original two-source nonnegative matrix factorization with 66 synthetic spectral templates and 40 iterations | Four seconds of synthesized vowel plus keys. Vowel reconstruction improved from 2.81 to 19.71 dB signal-to-error ratio, keys from −2.81 to 16.90 dB. | Retain as a local reference. The test generators share the templates' timbres. It cannot establish singing-voice separation quality. [Demucs](https://github.com/facebookresearch/demucs) and [Spleeter](https://github.com/deezer/spleeter/issues/898) were screened without fetching checkpoints. Require explicit clearance of the selected weights and training provenance. |
| Original noise-profile spectral gain estimator | Independent stationary noise sample. The four-second fixture improved from 8.73 to 18.42 dB. | Candidate for steady hiss only. Changing noise, consonants and music tails remain unqualified. [RNNoise's model terms](https://github.com/xiph/rnnoise/issues/284) need clarification before packaging. |
| DeepFilterNet3 with the official Windows CPU runner | The same musical test fell to 0.01 dB and returned 190,560 of 192,000 frames with delay compensation. | Reject for automatic music repair. This result says little about speech. The [upstream clarification](https://github.com/Rikorose/DeepFilterNet/commit/7b14b895fe7fc42cab72b4a4c1e49c982bd6404b) explicitly includes repository model weights under the MIT or Apache 2.0 options. Preserve applicable notices and review runner dependencies separately. |
| Original bidirectional linear predictor, order 384 | On a sustained chord, 1, 4 and 20 ms repairs scored 51.87, 38.27 and 36.26 dB. At a chord transition, 4 ms scored −15.98 dB against −5.64 dB with interpolation. | Unsuitable for unconstrained restoration. A future preview would need a transient rejection test, explicit region selection and reversible output. |
| Spotify Basic Pitch ONNX on CPU | The 230,444-byte model found all ten note pitches in three held synthetic chords with no extra pitches and none on silence. Raw note activation threshold 0.35, median over frames 9–54. | Promising for further polyphonic tests. This checks pitch sets only. Overlapping attacks, bends, durations and accuracy on recordings remain open. The [project license](https://github.com/spotify/basic-pitch/blob/main/LICENSE) is Apache 2.0. Verify the exact model distribution, [notices](https://github.com/spotify/basic-pitch/blob/main/NOTICE) and dataset record before shipping. |

Reproduce locally on Windows x64 with Python 3.13, NumPy 2.5.5, SciPy 1.18.1, ONNX Runtime 1.32.0 CPU and SoundFile 0.14.0. Supply the [Basic Pitch model](https://github.com/spotify/basic-pitch/blob/fa5997af0a8210982619003269994a1be25eddf3/basic_pitch/saved_models/icassp_2022/nmp.onnx) as `basic.onnx`, [DeepFilterNet3 ONNX archive](https://github.com/Rikorose/DeepFilterNet/blob/7b14b895fe7fc42cab72b4a4c1e49c982bd6404b/models/DeepFilterNet3_onnx.tar.gz) as `df.tar.gz` (7,983,136 bytes) and [deep-filter 0.5.6 for Windows x64](https://github.com/Rikorose/DeepFilterNet/releases/tag/v0.5.6) as `deepfilter.exe` (26,912,256 bytes). Use `python scripts/producer/qualify-audio.py LOCAL_DIRECTORY`. The additional Python environment requires separate disk space. No GPU was required in this run.

December 14, 2026 · Engineering selection for the free Studio

Studio uses original deterministic signal processing and its existing Web Audio renderer. It ships no model weights, datasets, Python runtimes or new client dependencies in this milestone. The assessment below is a source and deployment review. It does not establish model quality on Studio material, clear individual checkpoints, or grant redistribution rights.

| Job | Candidate and upstream evidence | Selection and trade-off |
| --- | --- | --- |
| Separate a recorded mix into voice and instruments | [Demucs](https://github.com/facebookresearch/demucs) and [Spleeter](https://github.com/deezer/spleeter) describe source separation and carry MIT code licenses. | Evaluate a pinned, maintained build in a local companion first. These are heavier batch jobs with large intermediate buffers. CPU time, memory and GPU support need qualification. Keep neural separation unavailable until the exact weights and source rights are reviewed. The existing stem export only isolates existing tracks and buses. |
| Noise reduction | [RNNoise](https://github.com/xiph/rnnoise) has BSD-3-Clause code for speech enhancement. [noisereduce](https://github.com/timsainb/noisereduce) has MIT code for spectral gating. | Prefer an offline WASM trial of RNNoise on isolated speech after checking its separate model inputs. A spectral noise estimate is a lower-cost companion alternative for steady hiss. Both can suppress consonants or musical tails. Neither is inserted on the master. |
| Restoration | [DeepFilterNet](https://github.com/Rikorose/DeepFilterNet) publishes speech enhancement code and pretrained models. [librosa](https://github.com/librosa/librosa) provides ISC-licensed analysis tools. | Evaluate speech repair separately from declipping, click repair and music restoration. Validate the exact artifact, including its weight terms, before bundling. Reference recordings with known injected noise and clipping are needed for listening tests. No claim of repairing lost samples. |
| Pitch, automatic note transcription and audio to MIDI | [Basic Pitch TypeScript](https://github.com/spotify/basic-pitch-ts) offers a TensorFlow.js path under Apache-2.0. [librosa pitch routines](https://github.com/librosa/librosa/blob/main/librosa/core/pitch.py) provide an independent comparison. | Current worker uses single-voice periodicity estimates without weights. Benchmark Basic Pitch only for polyphonic inputs where it may earn its runtime and model size. Prefer an explicit download with a CPU fallback. Test octave errors, repeated notes, overlaps and sustained instruments. |
| Drum transcription | [Magenta Onsets and Frames](https://github.com/magenta/magenta/blob/main/magenta/models/onsets_frames_transcription/README.md?plain=1) documents a separate E-GMD drum checkpoint. The [inference code](https://github.com/magenta/magenta/blob/main/magenta/models/onsets_frames_transcription/model.py) carries Apache-2.0 terms. | Current local worker identifies one likely kick, snare or hat per attack. Evaluate a companion implementation for simultaneous hits only after checkpoint and dataset provenance review. Do not redistribute the training set. |
| Transients, silence and segmentation | [librosa onset detection](https://github.com/librosa/librosa/blob/main/librosa/onset.py) and [energy-based split](https://github.com/librosa/librosa/blob/main/librosa/effects.py) offer reference implementations. | The local worker measures energy in short frames, estimates transient and silence intervals and proposes boundaries. This avoids runtime and model downloads. Clip splits preserve the source media. |
| Broader analysis | [Essentia.js](https://github.com/MTG/essentia.js) provides a WASM interface under AGPL-3.0. | No dependency added. Review the distribution obligations and separate model terms before considering integration. |

## Acceptance before adding a model

- Identify the exact code revision, model URL, SHA-256, training provenance, intended use, attribution and redistribution terms. Reject unclear or non-commercial-only assets for the distributable catalog.
- Measure download bytes, installed size, peak RAM and VRAM, import time, offline throughput and supported browsers on representative devices. Show those measured requirements before a user chooses to fetch anything. Never start a background model download.
- Compare against the local algorithms on owned or appropriately licensed fixtures. Include silence, phase inversion, overlapping instruments, drum flams, sustained notes and noise. Document false positives and listening results.
- Keep source material immutable. Propose a new editable clip, audition, cancel, and preserve the original through undo and portable restore. A text-provider grant cannot authorize transmitting audio.
- Favor CPU or WASM for predictable short jobs. Qualify WebGPU only with a working fallback. A user-run local companion avoids company inference spend and unsolicited recording transmission. External recording processing has no API path in this release.
