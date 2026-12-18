# Four recorded bass and guitar instruments

## Play and edit

Enable audio in Advanced Studio. Choose **Sound Vault → Browse Sound Vault catalog → Bass & guitar**. On a phone use **Menu → Sound Vault**. Choose the instrument, audition its six-second original study and compare the optional group mix. The initial selection has no Studio inserts. Neon Bridge includes the source producer's clean amplifier processing.

Choose **Keep instrument offline** to install the selected recordings. Verify checks each download again. Resume reuses files with valid hashes. The previews are separate online excerpts. Stop playback before inserting. **Add with MIDI** inserts the named four-bar study at bar one using the current project tempo. Set 104 BPM to match the listening examples. Change notes, velocities and durations in the piano roll. Edit or bypass the optional mixer group in Mix Chamber. Undo the insertion to remove the new track and its project media.

Hold a string to play. Move **First fret** to change the visible neck position. The labels show sounding pitch. **Velocity** sets the strike level for pointer and typing keys. Hardware MIDI retains its own velocity. The fretboard uses the recorded instrument's pitch map. Two fingerings of a given pitch share the same sample selection. Use C4 and C♯4 on Hollow Five for sustained and short attacks. Place a switch just before the notes it affects, as in Jetty. A switch has no sound of its own. See the [fretboard](evidence/fret/finger.png) and [catalog](evidence/fret/clean-catalog.png).

| Instrument and study | Recorded notes | Takes | FLAC bytes | Decoded bytes at 48 kHz | Voices |
|---|---|---:|---:|---:|---:|
| Hollow Five · Jetty | B0–A3, 13 roots, three pluck velocities × two, plus one release and one staccato per root | 104 | 2,894,092 | 31,200,000 | 12 |
| Bolt Five · Turnstile | B0–A3, 13 roots, two pick velocities × two | 52 | 2,298,619 | 18,969,600 | 8 |
| Cedar Nylon · Iberia | E2–G5, 34 roots, one velocity, gain follows performance velocity | 34 | 1,965,856 | 15,002,072 | 16 |
| Neon Bridge · Side Street | E2–G5, 15 roots, two velocities through F4, one above, two takes per velocity | 50 | 4,606,380 | 40,320,000 | 16 |

The four banks deliver 240 different playable recordings in 11,764,947 encoded bytes. The [PCM comparison](evidence/fret/overlap.json) against all 498 Vault WAVs found the same 34 Spanish guitar performances already in Sound Vault. Cedar Nylon provides a playable mapping of those recordings. The two basses and clean electric guitar together represent 206 additional takes relative to that inventory. The eight previews, MIDI studies and processing choices add no new samples. Figures exclude the browser's temporary decoding and storage overhead. Each pack fits the existing 48 MiB import and 96 MiB decoded budgets at rates up to 96 kHz. Peak device memory with all four active remains unqualified.

### Listening examples

| Original performance | No Studio inserts | Optional mix |
|---|---|---|
| Jetty · finger dynamics and key switches | [Hollow Five](../artifacts/studio/public/demos/fret-finger-dry.flac) | [Harbor](../artifacts/studio/public/demos/fret-finger-mixed.flac) |
| Turnstile · syncopated pick attacks | [Bolt Five](../artifacts/studio/public/demos/fret-pick-dry.flac) | [Bearing](../artifacts/studio/public/demos/fret-pick-mixed.flac) |
| Iberia · interleaved arpeggio and open bass | [Cedar Nylon](../artifacts/studio/public/demos/fret-nylon-dry.flac) | [Atrium](../artifacts/studio/public/demos/fret-nylon-mixed.flac) |
| Side Street · alternating MIDI strum directions | [Neon Bridge](../artifacts/studio/public/demos/fret-clean-dry.flac) | [Chrome](../artifacts/studio/public/demos/fret-clean-mixed.flac) |

## Source rights and changes

All selected recordings have [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) dedications in their pinned editions. [The manifest](../artifacts/studio/public/fret/manifest.json) identifies the specific source, dedication, original file SHA-256, source mapping, delivered SHA-256, frame count and trims for each recording. It also contains preview hashes, waveform summaries and mixer settings.

- Hollow Five and Bolt Five use the fingered hollowbody and picked solidbody from [Karoryfer Samples, Black And Blue Basses](https://shop.karoryfer.com/pages/free-black-and-blue-basses), [v1.002 source](https://github.com/sfzinstruments/karoryfer.black-and-blue-basses/tree/6e7d674cdb41be7a54dbccb15472401ad01099b9) with [its original dedication](../artifacts/studio/public/fret/bass-cc0.txt). Only regular plucks, short notes and releases from the two physical instruments were selected. Synthetic detune variants and ARIA controls were excluded. For example, the source maps a low B to MIDI 35, but the fundamental is about 31 Hz. Both bass maps move down one octave to match sounding pitch.
- Cedar Nylon uses [FreePats Spanish classical guitar, 2019-06-18](https://freepats.zenvoid.org/Guitar/acoustic-guitar.html), recorded by Roberto. See [recording notes](../artifacts/studio/public/fret/nylon-readme.txt) and [license](../artifacts/studio/public/fret/nylon-cc0.txt).
- Neon Bridge uses [FreePats Electric Guitar FSBS clean #1, bridge, 2026-08-07](https://freepats.zenvoid.org/ElectricGuitar/clean-electric-guitar.html). See [recording notes](../artifacts/studio/public/fret/clean-readme.txt) and [license](../artifacts/studio/public/fret/clean-cc0.txt). The alternating strums are editable MIDI performances of single notes.

Samples retain the source channel count. Staging uses at most 4 ms of pre-roll before a 3.2% onset threshold, a short entry ramp and a cosine-squared tail fade. Finite audio is capped at 1.9 s for bass plucks, 720 ms for staccato, 380 ms for bass releases, 2.65 s for nylon and 2.1 s for electric. No sustain loop is invented. Each sample ships as 48 kHz PCM16 FLAC. SFZ zone gain aligns mean attack power within each layer and preserves differences between takes. Alternation is deterministic. The sampler's native velocity curve remains active.

## Reproduce and check

Use a separate staging directory. Keep complete upstream archives outside the checkout. Place the pinned Karoryfer source tree there, retaining its original file bytes. The two full SFZ+FLAC archives linked in the manifest belong alongside it as `nylon.7z` and `clean.7z`. Rebuild from a clean checkout with Python 3.11+, NumPy, SciPy, soundfile and a 7z-capable bsdtar named tar.

1. Run `python scripts/fret/build.py STAGING_DIRECTORY`. The source hashes cover the selected original takes and the mapping and license files.
2. Run `pnpm exec playwright test tests/fret.spec.ts` from the Studio package with `STUDIO_FRET_REPORT` set to an empty directory outside the checkout. Keep the existing audition index and excerpts for this step.
3. From the repository root run `python scripts/fret/previews.py REPORT_DIRECTORY` to package only the rendered original studies.
4. Run `python scripts/fret/verify.py` to compare both indexes with the manifest, licenses, file hashes, FLAC metadata and budgets. Add `--pitch` to check the dominant period and mean take power. The verifier uses an autocorrelation estimate from the first 100–500 ms of each regular attack around its expected root. Across 214 regular attacks the largest residual after whole-cent correction was 0.495 cents under this estimator. The 49 adjacent recorded layer transitions measured 0.4–0.6 dB mean power changes before the player's velocity curve. This estimate does not establish human perception of tuning, later pitch drift or device response.

## Recovery and limits

Removal deletes the selected instrument cache only. Saved tracks hold their own audio as ordinary mapped SFZ project assets and retain their mixer parameters. The existing project schema is unchanged. To roll back, save a sample-inclusive project archive and WAV, verify restoration in a second profile and restore the preceding publication at the same origin. Older mapped readers can play the imported notes without the new fretboard. Keep browser storage intact and retain the [schema 13 precautions](CLIP_AND_SIDECHAIN.md).
