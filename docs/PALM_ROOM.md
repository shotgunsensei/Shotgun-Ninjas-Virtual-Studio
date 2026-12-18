# Palm Room · 4.6.0-rc.17

## Play Harbor Steps

Open Advanced Studio and enable audio. In Sound Vault, open Browse Sound Vault catalog → Palm Room. Preview Harbor Steps with Dry recording or choose High Tide to hear the two-band group. Stop playback to add the bank or the editable study. The original four bars follow the song tempo. Try 106 BPM for the reference groove. The optional group rolls off low rumble at 72 Hz and lifts hand attacks around 3.2 kHz. Adjust or bypass either insert in Mix Chamber. Dry is the default.

| Shortcut | MIDI | Recording | Shortcut | MIDI | Recording |
|---|---:|---|---|---:|---|
| T | 60 | High bongo | Y | 66 | High bongo mute |
| U | 61 | Low bongo | I | 67 | Low bongo mute |
| G | 63 | Quinto | H | 65 | Conga |
| J | 64 | Tumba | K | 62 | Tumba FM, the alternate source hit |

Use the slider for typing keys and onscreen strikes. MIDI input supplies its own velocities. Each drum rotates two real takes in each of three velocity bands, 1–55, 56–96 and 97–127. A mute closes its own bongo. Each one-shot rings to the staged end, subject to its choke and the 16-voice limit. The track holds mapped notes in the piano roll. The upstream name HitFM is preserved for the second tumba pad.

[Pads](evidence/hand/pads.png) · [320 × 568](evidence/hand/touch-320.png) · [390 × 844](evidence/hand/touch-390.png) · [MIDI](evidence/hand/harbor-steps.mid) · [Dry excerpt](../artifacts/studio/public/demos/hand-hand-dry.flac) · [High Tide excerpt](../artifacts/studio/public/demos/hand-hand-mixed.flac)

## Source, installation and rollback

The [48 recordings](../artifacts/studio/public/hand/manifest.json) are mapped from the CC0 Versilian Community Sample Library, revision c1ea7bcc3c7309650ab0da9d15c9cd1fbc4a4c7e. Studio trimmed, resampled, faded and remapped them. The [staging notes](../scripts/hand/README.md) preserve exact source hashes, edits and validation. The [overlap audit](evidence/hand/pcm-audit.md) found 15 stereo sources closely matching 30 earlier mono Vault edits. Treat this as one playable kit with 48 mappings. The 33 other files had no matching performance detected within the scope of that check.

Use Keep instrument offline for the 1,291,173-byte package. At 48 kHz it decodes to 15,610,608 bytes. Both preview files together use 347,806 additional bytes. Cancellation keeps complete files. Verify instrument rechecks existing downloads. Remove offline instrument removes the pack cache separately from saved songs. Save a backup with media before changing releases. Earlier versions supporting the project reader can play the saved mapped definition through their generic editor. Dedicated pads require rc.17. Restore rc.16 with its retained assets to withdraw the new catalog. No migration, cloud identity or storage clearing is involved.

## Reproduction and boundaries

Run the [source verifier](../scripts/hand/verify.py) with --signal and run python scripts/check-studio-pcm.py --hand --decode. Run hand.spec.ts, hand-touch.spec.ts, forge-room.spec.ts, shogun.spec.ts, mix-audition.spec.ts and recorded-mix.spec.ts in the Studio Playwright suite. Set STUDIO_HAND_REPORT to a new folder for both WAVs, MIDI, screenshots and measurements. The performance fixture lowers the first strike to 0.75 to verify that an edited note survives restoration. The preview uses that edit. The in-app study opens with the original velocity.

[Windows Chrome measurements](evidence/hand/hand.json) include cold installation and warm verification on localhost, live level, three WAV renders and pad levels. After compact restore with the pack removed, all 2,032 key, velocity and rotation combinations resolved to one region each. Each pad cycled back to the first hit. The muted residuals measured less than 0.01% of the unmuted tails while a mute on the other bongo preserved over 99%. The level meter reached −32 dB. Dry and group renders differed by about 171 integer units RMS. With the inserts bypassed, the difference was under 0.1. Browser profiles do not qualify physical MIDI, mobile hardware or musical listening quality.
