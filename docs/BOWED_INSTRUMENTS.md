# Bowed strings · collection 1

## Play an instrument

In Advanced Studio enable audio and open **Sound Vault → Browse Sound Vault catalog → Bowed strings**. On phones start at **Menu → Sound Vault**. Choose an instrument and press **Hear** for the six-second excerpt. Compare the dry track and the optional mixer group. The group uses existing editable EQ inserts in Mix Chamber.

Choose **Keep instrument offline** for the selected bank. Verify checks the cached bytes. A retry reuses valid files and fetches the failed takes again. The short previews are separate online files. Stop playback before insertion. **Add** creates a playable track. **Add with MIDI** also places the original four-bar study at the start of the arrangement at the project's current tempo. Choose 104 BPM to match the listening examples.

Hold a key with a pointer or typing key to sustain a note. Use the velocity slider or an external MIDI keyboard. Each articulation button sends a silent MIDI switch. The default bow uses a continuous loop. C0 selects bow, C♯0 selects spiccato and D0 selects pizzicato. In the piano roll place MIDI note 12, 13 or 14 just before the affected phrase. Keep those events when editing the studies. The switches sound like very low notes if played through an unrelated instrument without this mapping.

See the [instrument catalog](evidence/bow/bass-catalog.png), [violin keyboard](evidence/bow/violin.png) and [320 × 568 touch layout](evidence/bow/small-board.png).

## Instrument inventory

| Bank | Recorded source | Playable range | Bow | Spiccato | Pizzicato | Total | FLAC bytes | PCM bytes at 48 kHz | Voices |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|
| Solstice | Solo violin | G3–A5 | 18 | 36 | 36 | 90 | 3,466,262 | 14,742,080 | 8 |
| Amber Row | Viola section | C3–F5 | 18 | 36 | 36 | 90 | 2,875,954 | 14,512,268 | 12 |
| Ember Row | Cello section | C2–F4 | 18 | 18 | 36 | 72 | 2,416,254 | 13,110,056 | 12 |
| Bedrock | Solo double bass | E1–B♭2 | 14 | 26 | 15 | 55 | 1,858,997 | 9,252,728 | 8 |

**307 distinct recordings** map to 307 zones, totaling 10,617,467 encoded bytes. The eight previews bring the encoded total to 12,458,541 bytes. The studies, mixer settings, preview renders and transposed playback add no recordings. Decoded sizes count mono float samples only. Source transfers and decoding run one take at a time. Each bank fits the shared instrument importer and playback budgets through 96 kHz. Browser process peaks with multiple banks installed remain unqualified.

- The 68 sustained bows have two recorded dynamics, with MIDI velocity ranges 1–82 and 83–127. Solstice, Amber Row and Ember Row each have nine bow roots. Bedrock has seven. Each played pitch is within two semitones of a recorded root in every articulation.
- Solstice and Amber Row each offer two dynamics and two rotating attacks per short-note root. Ember Row rotates two pizzicato takes. Its spiccato uses only the second upstream take at each dynamic, since Afterglow already includes the first.
- Bedrock has two spiccato takes per root, with two velocity layers through the E2 root and one higher up. F♯1 and B♭1 pizzicato have two layers of two takes, D2 has one take, and F♯2, G♯2 and A2 have one layer of two takes. The player still follows velocity at every root.
- Viola and cello here are recorded sections. Solo versions of these two instruments, true legato transitions, separate release recordings and long unlooped bows remain open. Release is a gain envelope. The short articulations use finite recordings. The violin, viola and cello sustain samples include vibrato and the double bass uses a non-vibrato bow.

## Original studies

Each MIDI file retains the articulation switches and expressive velocity data. The audio links are excerpts of the edited Studio project's dry and group-processed exports. Their levels differ.

| Four-bar MIDI | Dry excerpt | Optional group | Browser evidence |
|---|---|---|---|
| [Ascending Glass](evidence/bow/violin.mid) | [Solstice](../artifacts/studio/public/demos/bow-violin-dry.flac) | [Silk](../artifacts/studio/public/demos/bow-violin-mixed.flac) | [Violin](evidence/bow/violin.json) |
| [Paper Garden](evidence/bow/viola.mid) | [Amber Row](../artifacts/studio/public/demos/bow-viola-dry.flac) | [Meadow](../artifacts/studio/public/demos/bow-viola-mixed.flac) | [Viola](evidence/bow/viola.json) |
| [Tide Marks](evidence/bow/cello.mid) | [Ember Row](../artifacts/studio/public/demos/bow-cello-dry.flac) | [Cinder](../artifacts/studio/public/demos/bow-cello-mixed.flac) | [Cello](evidence/bow/cello.json) |
| [Quarry Walk](evidence/bow/bass.mid) | [Bedrock](../artifacts/studio/public/demos/bow-bass-dry.flac) | [Foundation](../artifacts/studio/public/demos/bow-bass-mixed.flac) | [Double bass](evidence/bow/bass.json) |

## Rights and staging

All source recordings come from [Versilian Studios' VSCO 2 Community Edition](https://versilian-studios.com/vsco-community/), specifically [the WAV tree at 440300901dfe9275fd84e0b7763af1f8443ae62e](https://github.com/sgossner/VSCO-2-CE/tree/440300901dfe9275fd84e0b7763af1f8443ae62e/Strings). The library credits Sam Gossner and Simon Dalzell (Ivy Audio) with recording and Elan Hickler / Soundemote with sample cutting. The [pinned CC0 dedication](https://github.com/sgossner/VSCO-2-CE/blob/440300901dfe9275fd84e0b7763af1f8443ae62e/LICENSE) permits redistribution and commercial reuse. See the preserved [license](../artifacts/studio/public/bow/LICENSE), [terms](../artifacts/studio/public/bow/Readme.txt) and [credits](../artifacts/studio/public/bow/README.md).

The [versioned manifest](../artifacts/studio/public/bow/manifest.json) binds each source path at that exact revision to a source SHA-256, license, key, velocity layer, articulation, take number, trim, tuning, loop points and delivered FLAC SHA-256. The two violin source naming conventions use different octave numbers. The bow and pizzicato names use C4 for MIDI 60. Violin spiccato and the other three banks use C3 for MIDI 60. The verification script protects the reviewed mapping and rejects known source collisions against the earlier acoustic library and Afterglow. It also checks earlier Vault, Forge, Shogun and fretted manifest hashes.

1. Keep the source tree external. Obtain only the three notices and source paths listed in the manifest at the pinned revision. From the repository root run `python scripts/bow/build.py EXTERNAL_ROOT`. It verifies the pinned inputs before encoding individual files. The tested environment used Python 3.13, NumPy 2.5.5, SciPy 1.18.1, soundfile 0.14.0 and libsndfile 1.2.2.
2. The builder downmixes to mono, resamples to 48 kHz, trims onset silence, fades short tails and writes 16-bit FLAC. For sustained bows it finds a matching seam near 1.65 seconds, blends into the region before the 0.7-second loop start and appends 960 guard frames for interpolation. Studio converts the loop coordinates to its actual audio rate during SFZ import.
3. Run `python scripts/bow/verify.py` with Python's standard library. Add `--pitch` with the audio dependencies above. The 307 recorded pitch estimates had at most 0.494 cents of residual error against the same estimator used for whole-cent tuning. A separate window covering frames 38,000–64,000 of the 68 sustained recordings showed deviations up to 6.35 cents. The largest one-frame loop seam was 58.6% of the largest ordinary step in the corresponding loop. These estimates leave musical intonation and audible loop quality for listening evaluation.
4. From `artifacts/studio` set `STUDIO_BOW_REPORT` to a clean external directory. Run `pnpm exec playwright test tests/bow.spec.ts tests/fret.spec.ts tests/forge-room.spec.ts tests/shogun.spec.ts tests/mix-audition.spec.ts`. From the repository root run `python scripts/bow/previews.py REPORT_DIRECTORY` to regenerate previews from the exported studies, then verify the new hashes again.

## Browser acceptance and rollback

Windows Chrome 159.0.8154.112 passed the four instrument cases, compact touch case and MIDI archive case. The four prior fretted banks, compact fretboard, Forge Room, Shogun Grand and shared mix audition tests also passed. The touch case emulates a phone in Chromium. Native iOS and physical MIDI hardware still need qualification.

The instrument tests cover silent browsing, dry and mixed preview signal, verified offline installation, one corrupt violin file repaired, track insertion offline, a project pan edit, IndexedDB save, cache removal, compact restore and three WAV exports. For each bank the three live pointer selections matched the restored offline scheduler's playback rate, tuning, loop coordinates, frame count and 128 PCM probes per attack. The velocity checks cover every mapped key, all 127 velocities and both passes through rotating samples. Each bank also passed repeated-note variation and return, audible pedal-held bow beyond the loop, silence after release and voice disposal. The separate MIDI test reimports each study and checks its pitches, velocities, start times, switch order and archived bytes.

The linked results capture single local runs. Cold download through the UI took 967–991 ms, warm verification 462–1,001 ms and the three serial WAV renders together 1,863–2,040 ms per instrument. The largest bypass difference against a direct dry WAV was below 0.06 signed 16-bit units RMS. Local timings include UI waits and do not predict public-network transfer times. The tests verify selected attack data and non-silent renders without claiming identical loudspeaker output.

The project schema is unchanged. Each saved track retains its own samples, MIDI and optional group. Removing the offline pack leaves those project files intact. Before reverting a publication save a portable archive with media and a WAV. Verify the archive in another browser profile, then restore the preceding publication at the same origin without clearing storage. Earlier SFZ readers can play the saved maps without the new articulation buttons.
