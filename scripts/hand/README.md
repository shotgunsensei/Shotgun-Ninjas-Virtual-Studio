# Palm Room source audit

The reviewed VCSL revision is [c1ea7bcc](https://github.com/sgossner/VCSL/tree/c1ea7bcc3c7309650ab0da9d15c9cd1fbc4a4c7e), the same edition as the factory. The [pinned README](https://github.com/sgossner/VCSL/blob/c1ea7bcc3c7309650ab0da9d15c9cd1fbc4a4c7e/README.md) identifies Versilian Studios LLC and the collection-wide CC0 designation. The [license](https://github.com/sgossner/VCSL/blob/c1ea7bcc3c7309650ab0da9d15c9cd1fbc4a4c7e/LICENSE) is CC0 1.0. The Bongos and Conga source directories have no separate notice. Studio ships both original notices as plain text. The [manifest](../../artifacts/studio/public/hand/manifest.json) binds each recording to that revision, Git blob ID, byte length, SHA-256, creator and license. It also records the delivered FLAC hash, byte length, frame count and gain trim.

Use an external copy of the pinned tree with `LICENSE`, `README.md` and the listed WAVs under `Membranophones/Struck Membranophones`. Keep this directory outside the checkout. Run from the Studio repository root with NumPy, SciPy and soundfile installed for build and signal measurement.

```sh
python scripts/hand/build.py /path/to/external/VCSL
python scripts/hand/verify.py --assets-only --signal
```

After rendering both versions of the study in Studio, run `scripts/hand/previews.py` with the capture folder. Then run `python scripts/hand/verify.py --signal` to include both previews and mix settings. The default verifier without `--signal` uses the standard library. Intake rejects unreviewed source changes before conversion. Existing preview and mix metadata survive a rebuild.

| Studio MIDI | Source hit | Recorded velocities |
| ---: | --- | --- |
| 60 | BongoH Hit1 | 1, 2, 3 |
| 61 | BongoL Hit1 | 1, 2, 3 |
| 62 | Tumba HitFM | 2, 3, 4 |
| 63 | Quinto HitN | 1, 2, 3 |
| 64 | Tumba HitN | 2, 3, 4 |
| 65 | Conga HitN | 1, 2, 3 |
| 66 | BongoH HitMuted1 | 1, 2, 3 |
| 67 | BongoL HitMuted2 | 1, 2, 3 |

Every layer uses both original rr1 and rr2 recordings. The normal Tumba v1 pair differed by about 25 dB RMS. The quieter take peaked at −57.8 dBFS, so the bank starts at v2. The [published VCSL SFZ](https://github.com/sgossner/VCSL/blob/b6e6ac82d22248edee98a0bde185eb9ef6d439ad/Membranophones/Struck%20Membranophones/Conga.sfz) distinguishes HitFM from HitN without expanding the initials. The pad retains the source label.

The eight pads use 48 source files. The [World Percussion credits](../../artifacts/studio/public/vault/credits/world-percussion-readme.txt) identify VCSL as the conga source for earlier FreePats edits in Sound Vault. Of the 24 conga-family source rows, a waveform comparison identified 15 possible performance matches to 30 Vault edits. No exact match was found against the archived Wind inventory using source or delivered byte hashes, interleaved PCM or normalized mono PCM. Different mic mixes, trimming, resampling and EQ can change even a normalized fingerprint. Treat these as mappings and avoid adding them to unique performance totals without independent evidence.

Playback uses one-shot MIDI layers 1–55, 56–96 and 97–127. To accommodate the player's 2 ms attack, the first transient above 5% of the take's peak is aligned to frame 110 at 48 kHz. Positive `offset48` drops leading frames and a negative value adds lead-in. Each stereo file keeps its natural decay with a short end fade. A common 6 dB boost precedes 16-bit FLAC encoding. Per-take trim in the SFZ map preserves a small variation between takes and a roughly 1 dB RMS increase per layer before the player's velocity curve.

The staged bank measures 1,291,173 bytes and expands to 15,610,608 bytes of stereo float PCM at 48 kHz. The largest FLAC is 40,648 bytes. Across the 48 deliveries the maximum calibrated peak was −7.10 dBFS. Using the first 500 ms, the largest within-pair RMS difference was 0.508 dB. Mean layer increments ranged from 0.994 to 1.007 dB. These are source-stage measurements. Browser playback, export and listening checks are separate.
