# Brass and woodwinds · collection 1

## Audition, insert and edit

In Advanced Studio open **Sound Vault → Browse Sound Vault catalog → Brass & woodwinds**. On phones open **Menu → Sound Vault**. Select an instrument and listen to a six-second dry excerpt. The optional mixer group has its own audition. Compare both at a comfortable level. On insertion the optional group becomes editable in Mix Chamber. The default dry selection adds no Studio inserts.

Choose **Keep instrument offline** to store the bank in this browser. Verify checks the installed bytes. An interrupted transfer can resume using the verified takes. The previews are separate online files. Stop playback before choosing **Add** for an empty playable track or **Add with MIDI** for an original four-bar phrase. The new track uses the current project tempo. Use 104 BPM to reproduce these examples.

The keyboard displays concert pitch. Change octave to reach the full mapped range. Hold a key by pointer, touch, QWERTY or hardware MIDI. The slider sets typing and pointer velocity. Hardware MIDI retains its incoming velocity.

- **Hold · C0** sends MIDI 12 and selects the default sustained sound.
- **Short · C♯0** sends MIDI 13 for staccato. Two genuine attacks alternate at each recorded layer.
- **D0** sends MIDI 14. Flute and tenor trombone offer recorded vibrato, French horn and trumpet offer recorded mutes. Clarinet has two switches.
- Place switches just before notes in the piano roll. Keep the low switch events when rearranging or transferring a phrase. Unrelated instruments may play these events as low notes.

See the [Sound Vault entry](evidence/wind/trumpet-catalog.png), [woodwind keyboard](evidence/wind/flute.png) and [320 × 568 touch layout](evidence/wind/small-board.png).

## What ships

| Bank | Instrument | Concert pitch | Sustain | Short | Alternate | Zones | FLAC bytes | PCM bytes at 48 kHz |
|---|---|---|---:|---:|---:|---:|---:|---:|
| Mistglass | Flute | G4–A6 | 14 | 28 | 7 vibrato | 49 | 2,028,645 | 8,388,912 |
| Blackwood | Clarinet | D3–D6 | 30 | 34 | — | 64 | 3,012,950 | 11,488,460 |
| Ridgeline | French horn | G2–D4 | 12 | 22 | 10 muted | 44 | 1,499,816 | 8,180,324 |
| Signal Bell | Trumpet | A3–C6 | 18 | 40 | 16 Harmon-muted | 74 | 3,634,416 | 13,144,152 |
| Copper Slide | Tenor trombone | F2–F4 | 16 | 24 | 11 vibrato | 51 | 2,198,313 | 9,788,476 |

The five banks use **282 distinct recordings** and 12,374,140 encoded bytes. Ten browser-rendered previews bring the total to 14,594,587 FLAC bytes. There are 134 looped sustains including alternate tones and 148 finite staccato attacks. The five MIDI studies, optional EQ groups and preview files add no source recordings. The clarinet extends a previously represented family.

Each bank has an eight-voice limit. Each mapped pitch is within three semitones of its source. Two-layer regions use velocities 1–82 and 83–127. Three-layer regions use 1–53, 54–93 and 94–127. Gain remains velocity sensitive throughout.

- Blackwood uses three sustained layers at all ten roots. Short notes at the F3, F4 and F5 roots have three dynamics. The D6 root has two and the remaining six roots have one. The previous Acoustic collection already uses 24 other clarinet staccato takes. Those files are excluded.
- The other banks use two sustained dynamics and two staccato dynamics except the G2 horn staccato root, which has one. Muted tones have two dynamics. Recorded vibrato uses one layer.
- These compact maps retain the original attacks. Long notes repeat a crossfaded portion of the recording. Note-off uses a gain envelope. Natural breath transitions, recorded releases, independent breath-controller expression, full-register coverage, native-device latency and peak browser memory with multiple instruments remain open.

## Listening and MIDI

Bar one introduces the held tone and bar two features short attacks. In bar three listen for recorded vibrato or mute. The clarinet returns to a connected phrase in a different register. Each MIDI file includes the same switch notes used in Studio.

| Original MIDI study | Dry excerpt | Optional editable mix | Measurements |
|---|---|---|---|
| [Blue Wren](evidence/wind/flute.mid) | [Flute](../artifacts/studio/public/demos/wind-flute-dry.flac) | [Gossamer](../artifacts/studio/public/demos/wind-flute-mixed.flac) | [Mistglass](evidence/wind/flute.json) |
| [Shade Path](evidence/wind/clarinet.mid) | [Clarinet](../artifacts/studio/public/demos/wind-clarinet-dry.flac) | [Slate](../artifacts/studio/public/demos/wind-clarinet-mixed.flac) | [Blackwood](evidence/wind/clarinet.json) |
| [Bell Tower](evidence/wind/horn.mid) | [Horn](../artifacts/studio/public/demos/wind-horn-dry.flac) | [Timber](../artifacts/studio/public/demos/wind-horn-mixed.flac) | [Ridgeline](evidence/wind/horn.json) |
| [Cornice](evidence/wind/trumpet.mid) | [Trumpet](../artifacts/studio/public/demos/wind-trumpet-dry.flac) | [Fanfare](../artifacts/studio/public/demos/wind-trumpet-mixed.flac) | [Signal Bell](evidence/wind/trumpet.json) |
| [Walking Span](evidence/wind/trombone.mid) | [Tenor trombone](../artifacts/studio/public/demos/wind-trombone-dry.flac) | [Burnish](../artifacts/studio/public/demos/wind-trombone-mixed.flac) | [Copper Slide](evidence/wind/trombone.json) |

## Source rights and reproduction

The [Versilian Studios Community Edition](https://versilian-studios.com/vsco-community/) source WAVs are from revision [440300901dfe9275fd84e0b7763af1f8443ae62e](https://github.com/sgossner/VSCO-2-CE/tree/440300901dfe9275fd84e0b7763af1f8443ae62e). Its [CC0 dedication](https://github.com/sgossner/VSCO-2-CE/blob/440300901dfe9275fd84e0b7763af1f8443ae62e/LICENSE) permits redistribution and commercial use. Library credit goes to Sam Gossner and Simon Dalzell (Ivy Audio) for recording and Elan Hickler / Soundemote for sample cutting. The [license](../artifacts/studio/public/wind/LICENSE), [terms](../artifacts/studio/public/wind/Readme.txt) and [credits](../artifacts/studio/public/wind/README.md) retain the original bytes.

The [manifest](../artifacts/studio/public/wind/manifest.json) records each original source path, source SHA-256, license, reviewed pitch map, dynamics, take, tuning, trim, loop points and delivered size and SHA-256. The source file labels here use C3 for MIDI 60. The Studio displays that note as C4. The source and derivative hashes and source paths were checked against seven earlier inventories. The [comparison](evidence/wind/sources.json) also covers peak-normalized mono PCM against all 36 prior Acoustic files after dropping leading and trailing digital silence. It detects exact normalized matches. It cannot rule out all separately edited versions of one performance.

1. Keep the original WAVs external. Stage only the listed paths and notices at the pinned revision. Run `python scripts/wind/compare.py EXTERNAL_ROOT` and `python scripts/wind/build.py EXTERNAL_ROOT`. This uses the shared [orchestral staging code](../scripts/bow/build.py) with a dedicated source lock, 48 kHz mono downmix, onset and gain trims, short fades, crossfaded sustain seams and 16-bit FLAC output. Staging used Python 3.13, NumPy 2.5.5, SciPy 1.18.1, soundfile 0.14.0 and libsndfile 1.2.2.
2. Run `python scripts/wind/verify.py` with the standard library. Add `--pitch` with the above audio dependencies. The latter checks pitch near each mapped root, loop guards and gain steps. The maximum residual using the tuning estimator was 0.499 cents. A second window across frames 38,000–64,000 measured deviations up to 5.41 cents. No measured loop join exceeded the largest ordinary sample-to-sample change on that loop. These technical checks leave perceived timbre, intonation and sustained loop quality for listening.
3. From `artifacts/studio` set `STUDIO_WIND_REPORT` to an empty external directory. Run `pnpm exec playwright test tests/wind.spec.ts tests/bow.spec.ts tests/fret.spec.ts tests/forge-room.spec.ts tests/shogun.spec.ts tests/mix-audition.spec.ts`. From the repository root, regenerate excerpts with `python scripts/wind/previews.py REPORT_DIRECTORY` and verify the resulting inventory again.

## Acceptance and rollback

Windows Chrome 159.0.8154.112 ran the 21 focused cases in 3.1 minutes. All five wind cases, mobile touch, MIDI, bowed and fretted strings, Forge Room, Shogun Grand and shared audition passed. One earlier trial timed out after 15 seconds waiting for the audio-enable button before any trumpet action. The isolated rerun passed. The combined test allows 30 seconds for that initial control. This run does not establish a root cause for the first delay. The 320 × 568 case emulates a handset in Chrome. Native iOS and physical MIDI remain unqualified.

The four-bar studies passed MIDI export, reimport, switch ordering and byte comparison with archived files. All five instrument cases verified browsing without sample fetches, both audible previews, hash-verified install, warm verification, offline insertion, track pan edit, IndexedDB save, compact restore after cache removal, live output and dry, mixed and bypassed WAV export. Each tested pointer attack matched a restored offline selection in loop state, tuning, playback rate, frame count and 128 PCM probes. This checks the actual scheduled source without comparing loudspeaker output. Every mapped pitch, velocity and switch combination selected one take per pass. Tests also measured three strike levels, repeated-note variation and return, sustain under pedal beyond a loop, release silence and disposal.

In these local runs, the installer took 977–1,009 ms cold and 349–492 ms for warm verification, including UI waits. Three WAV renders together took 1,892–2,014 ms per bank. Bypassed groups matched the direct dry PCM. Separate checks compared the delivered excerpts with the same six seconds of the rerendered WAVs, including the quarter-second tail fade. Maximum residual was 0.5 signed 16-bit units. Local timings do not predict public-network download times.

The project schema remains unchanged. The project's saved WAVs remain available after removing the offline cache. Before rolling back a publication, export a sample-inclusive archive and a WAV. Check recovery from the archive in another browser profile, then restore the preceding publication at the same origin. Keep local project storage intact. Compatible older SFZ readers can play the saved MIDI and maps without the new instrument controls.
