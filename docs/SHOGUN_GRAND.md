# Shogun Grand · 4.6.0-rc.2

## Current candidate · Reference

[The third profile](KEYBOARD_FIDELITY.md) adds four recorded dynamics and longer attacks. Its independent installation reuses the same 16 mechanical releases. Lite and Studio continue to share their original cache, mappings and studies. The figures below describe the earlier two-profile release.

Open Advanced → Sound Vault → Browse Sound Vault catalog → Shogun Grand. Choose Lite, Studio or Reference and Keep offline. Use Verify download to check again. A cancelled transfer resumes at the first missing file. Stop playback to add the instrument alone or with Glass Steps. The latter adds four bars of editable notes at bar one, preserving project tempo. Solo the new track to listen. Try different note velocities, then save a backup with samples. Removing the original offline pack clears Lite and Studio. Reference has a separate remove button. Songs already saved with their recordings retain that audio.

## Recording inventory

The [source lock](../scripts/shogun/source.json) pins the [Salamander Grand Piano v3 edition](https://github.com/sfzinstruments/SalamanderGrandPiano/tree/3382bf9496bba2486f5ab0de55a264d1dfc38404) by Alexander Holm, with kinwie's mapping, under [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). Retain the artist, source, license link and changes when sharing samples. [Distribution manifest](../artifacts/studio/public/shogun/manifest.json) pairs each original path and digest with its derived SHA-256, frames, pitch, layer and bytes. License and README are preserved byte for byte. Shotgun Ninjas selected, trimmed, faded, converted to stereo 48 kHz PCM16 FLAC and remapped the notes. Raw sources stay outside this repository. Rebuild from the pinned directory with Python, numpy and soundfile using `python scripts/shogun/build.py <source-directory>`. Run `python scripts/shogun/verify.py artifacts/studio/public/demos/steinway.wav artifacts/studio/public/demos/shogun.wav`.

| Profile | Roots | Attack velocity | Releases | FLAC bytes | Stereo PCM bytes at 48 kHz | Voice cap |
|---|---:|---|---:|---:|---:|---:|
| Lite | 9 | 1–79, 80–127 | 9 | 1,739,314 | 18,165,624 | 16 |
| Studio | 16 | 1–55, 56–96, 97–127 | 16 | 4,514,624 | 47,040,040 | 32 |

In the original profiles, Lite reuses 27 of the 64 files. There are 48 distinct attacks and 16 mechanical releases. Attacks last up to 2.4 seconds, with 350 ms tail fades. Audition held notes for decay, especially across root boundaries. The full 16-layer source is outside the current memory envelope. The additional Reference selection uses no artificial sustain loop, modeled resonance or round robin. Existing 12 VCSL presets and 62 zones are unchanged. Other unreviewed catalogs are excluded.

## Delivery and playback

Opening the catalog loads metadata only. Explicit installation checks storage availability and caches verified bytes under sn-instruments-shogun-v1. A cache count shows presence. Consumption rechecks each size and SHA-256, discards a corrupt file and tries the same-origin source. No credential-bearing or redirected asset request is needed. Browser eviction remains possible. Adding decodes one file at a time on the Studio context, checks channel count and duration, then imports ordinary WAVs through the existing SFZ subset. Legacy import ownership describes the project copy. Attribution travels in sample names and WAV metadata. Project copies consume additional space. The table excludes temporary decode buffers and browser overhead. Rates above 96 kHz and unsupported decoders report errors. No IndexedDB schema change. Old project copies need no catalog reference.

## Sound and release evidence

Compare the original 32-event study at 98 BPM on [VCSL Steinway B](../artifacts/studio/public/demos/steinway.wav) and [Shogun Grand](../artifacts/studio/public/demos/shogun.wav). Both are actual Studio WAV exports. [Measurements](evidence/rc2/bench/analysis.json) show 220 Hz at A3 in all three source layers. First-second left RMS rises from 0.0307 to 0.0537 to 0.1116. The high-band energy fraction increases with velocity. These clips differ in loudness. Match listening levels before judging tone.

[Browser run](evidence/rc2/bench/piano.json) includes a 966 ms upgrade from 27 to 64 files on localhost and 386 ms warm operation. See [test](../artifacts/studio/tests/shogun.spec.ts) for timing boundaries, invalid file, resume, offline insertion, local reopen, portable restoration, live meter and export checks. This does not qualify mobile peak memory, blind listening, all keys, sample-level live/export agreement or hardware latency.

[Before](evidence/identity/before) · [Live baseline](evidence/identity/live) · [After](evidence/rc2/after) · [Arrangement, mixer, vocals and piano](../artifacts/studio/public/images) · [Other workspaces during playback](evidence/rc2/tour). The gallery includes all seven requested viewport sizes. The separate workspace tour waits for controls and checks transport state. Run studio-visual.spec.ts with STUDIO_GALLERY set to an output directory for new captures.

## Isolated backend trial

The optional Node 24 [trial](../scripts/shogun/fluidsynth-trial.mjs) takes an external directory containing [js-synthesizer](https://github.com/jet2jet/js-synthesizer) 1.13.0. npm integrity sha512-KXhyJcY90mUvJwbfF1aBNurodm16w8R/wrZYRRc+SSlm58EtL88bspbs7ixtAmoV9QQvf/2EuPAwxj2ExdZSmQ==. It checks the hash of the bundled FluidSynth 2.4.6 file without libsndfile. Generated SF2 input yielded RMS 0.00879 and 0.04611, 441.6 Hz estimated and identical repeated hard-note output. The engine logged filesystem stubs and a missing percussion preset on channel 9. Neither library ships in Studio. The BSD-3-Clause wrapper and LGPL engine require separate review of notices, corresponding source, relinking, build inputs and bundled dependencies before distribution. Browser scheduling, worklet deadlines, full backend controls, offline equivalence and independent sfizz evaluation remain open.

## Publication and rollback

[PR 26](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/pull/26) merged as 88dca56b5464a413eaabf32c6177d93c5c6fcfa8. Replit rc.1 reported 1bf5530199b84b54e9283b48ce697e9f09c28f0d built 2026-12-18T03:08:43.943Z. Both trees matched 09cd2b66db665e37d94d2f6efbf4dce2dcd6dc3f. All 111 active assets verified against manifest SHA-256 30bd912f31b0fd9b3183ec5c5bb15159bb44c8ec98ddd0c7663b6d8c35e22d2f and the prior manifest was retained. Revert to that deployment with prior hashed resources at the same origin. Keep IndexedDB and recording stores. Restore a sample-inclusive project before resuming work. Never clear site data as an upgrade step.
