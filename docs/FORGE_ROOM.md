# Forge Room · 4.6.0-rc.6

## Play the acoustic kit

1. Enable audio, stop playback and open Sound Vault → Browse Sound Vault catalog → Forge Room. Keep kit offline stores verified downloads on this device. Cancel leaves completed files for Resume kit. Verify kit rechecks every file. Add kit can also fetch the samples directly without installing.
2. Choose **Add with Iron Gate MIDI** for an editable four-bar performance at the project's tempo. Start a blank song at 108 BPM to follow the reference recording. Play the pads, use the indicated keys or send MIDI. Hit velocity applies to pointer and typing keys. Hardware MIDI uses its own velocities. Edit individual notes and velocities in the piano roll.
3. The existing mapped-instrument track holds these samples. The drum pattern editor uses its own kit path. A pad triggers one hit up to its staged tail. Closed and open hats choke one another. Two recordings rotate independently within each velocity range. Undo removes the added track and project samples. Muting, mixer effects, saving and exporting follow the ordinary instrument path.
4. Save the song and export a sample-inclusive backup. Remove offline kit removes only the pack cache. Project copies, recordings and the Shogun Grand cache remain separate. Browser eviction is possible.

| Instrument | Key | MIDI | Longest tail |
|---|---|---:|---:|
| Kick | F | 36 | 0.85 s |
| Snare | D | 38 | 1.05 s |
| Closed hat | A | 42 | 0.58 s |
| Open hat | S | 46 | 1.45 s |
| Floor tom | Y | 41 | 1.55 s |
| Mid tom | T | 45 | 1.25 s |
| High tom | R | 48 | 1.10 s |
| Crash | Q | 49 | 2.40 s |
| Ride | W | 51 | 2.15 s |
| China | E | 52 | 2 s |

## Rights and staging

Lars Muldjord recorded the kit. Roberto assembled the stereo edition for [FreePats](https://freepats.zenvoid.org/Percussion/acoustic-drum-kit.html). Use the [October 18, 2020 SFZ and FLAC edition](https://github.com/freepats/muldjordkit/releases/download/2020-10-18/MuldjordKit-SFZ+FLAC-20201018.7z). Preserve the artist, FreePats attribution, source, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) and changes with redistributed samples. See the original [README](../artifacts/studio/public/forge/README.txt), [license](../artifacts/studio/public/forge/LICENSE.txt) and [per-file manifest](../artifacts/studio/public/forge/manifest.json) including archive, mapping, path and recording hashes. No photograph is included.

Run `python scripts/forge/build.py PATH_TO_7Z` from a clean checkout with the external archive, Python 3.11+, bsdtar, NumPy, SciPy and soundfile. The script checks the archive SHA-256 before extraction and selects two different takes from the source groups covering velocities 32, 76 and 117. Long tails are cropped with cosine-squared fades. Stereo 44.1 kHz PCM24 becomes stereo 48 kHz PCM16 FLAC. MIDI percussion mapping uses three layers at 1–55, 56–96 and 97–127. Studio's SFZ subset omits random intervals and amp_veltrack=0. Deterministic sequence positions replace random selection, with level trims for the native velocity curve. One-shot zones use a 2 ms attack and full sustain. Full SFZ and 16-channel DrumGizmo playback remain outside this adaptation.

Run `python scripts/forge/verify.py` to match the shipped bytes, STREAMINFO, license hashes, inventory, takes and 96 kHz memory bounds. The existing SFZ reader, scheduler and WAV renderer own playback. The mapped keyboard panel loads pad artwork on demand. For rollback, keep the verified predecessor and same-origin data intact. Save a sample-inclusive archive and WAV. Older compatible mapped-instrument readers can play the MIDI notes without the new pad view. Preserve schema 13 precautions for other processing.

## Other backend and release evidence

The [sfizz WebAudio frontend](https://github.com/sfztools/sfizz-webaudio) documents an embedded-sample and generator prototype loading all files to memory with the background loader disabled. This conflicts with current on-demand memory goals. No dependency or model was added. A browser and licensing trial would still be needed before shipping a backend.

[rc.4 verified production report](evidence/rc4/publication.json) · [Time stretch and song forms](STRETCH_AND_FORM.md) · [Releases and rollback](RELEASE_CHECKLIST.md).

## Measurements and listening review

[Hear Iron Gate](evidence/rc6/iron-gate.wav) · [Pad view](evidence/rc6/kit.png) · [Browser measurements](evidence/rc6/kit.json). Iron Gate is an original 53-event performance using the attributed MuldjordKit recordings. The 2,097,244-byte stereo WAV was rendered after saving, removing the offline pack, reopening from local storage and restoring a compact project without network access. The instrument panel modules were loaded before disconnecting for this development-server test. Real user listening on supported equipment remains open.

The pack contains 60 unique source files and 60 derived FLAC files. Count 60 recordings once. Download size is 5,096,480 bytes for the audio. Decoded stereo float32 totals 33,002,320 bytes at 48 kHz, excluding temporary decode and project WAV copies. The mapped track uses 32 voices. Windows Chrome on localhost took 1,042 ms to cache the kit and 355 ms to verify the warm cache. Offline export took 912 ms. The peak sample was 12,673 PCM16. A live snare meter reached −24.35 dB.

Fixed boosts initially risked a drop in level across zone boundaries. Each piece now measures the first half second of stereo power across the two actual takes in each layer. A shared layer adjustment retains take differences while aligning with the hardest pair minus 0.5 dB per step. Across the 20 transitions from 55 to 56 and 96 to 97, rendered mean pair power rose between 0.615 and 0.901 dB. Individual hits can still vary. The first two snare attacks differed by RMS 0.01917. The third reproduced the first exactly. A closed hat reduced the open hat test window from RMS 0.0155 to below 0.000001. The 60 verified files are a subset with shortened room tails. This is one kit.

Run forge-room.spec.ts with STUDIO_KIT_REPORT pointing to a fresh directory. The first development run exposed an import-order crash in the new pad loader. Moving the lazy component declaration below the React import restored both instrument tests. The same tests now limit action waits to 15 seconds. The independent [local utility test](evidence/rc6/producer-multitrack.json) used the repository's cleared stems with no model, correcting eight injected clicks with no changes outside those samples.

## Previous candidate

[PR 30](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/pull/30) merged at c607837cbb3c09355234495b5f8153c2a67cd50c. [Release verification](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/actions/runs/50222093828) passed 239 development and 18 built cases. The [ten-minute Windows Chrome playback run](evidence/rc5/production-soak.txt) checked the mixer, switching Basic and Advanced, transport progress, Stop and Panic. It does not measure device underruns. [Native Safari](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/actions/runs/50222093838) passed desktop. One iOS job timed out connecting and the other did not dispatch a trusted click on an independent HTML button. Both remain failed.
