# Bass, drums and lossless mixdown · 4.6.0-rc.12

## Make a groove

1. Choose 808 Bass or Tactical 808. Draw two notes an octave apart in one clip. Select **Link notes** and try **808 · Mono glide** at 200 ms. Then separate the notes and compare the fresh attack. The [two dry examples](TUNED_808.md) use the same pitches.
2. In Beat Forge select a hat lane. Choose a five-step cycle with two hits and one accent. Keep the kick on the downbeat. Apply to a bank or across the pattern, then edit individual hits. [Rhythm lanes](RHYTHM_LANES.md) explains rotation and undo.
3. Export the song using 24-bit FLAC. Choose WAV if you want 32-bit float or separate stems. The [FLAC comparison](FLAC_EXPORT.md) includes a paired lossless render, download checks and three screenshots.

The generator writes ordinary MIDI. It does not store a second performance. Both bass voices are synthesized. Existing songs using these two presets can sound different, including the default glide when notes touch. Render a reference before changing versions.

## Verification and recovery

On Windows the combined build passed type checking, audit, bundle budgets and 22 Chrome checks covering the new features, frozen tracks, PCM capture, retriggers and WAV export. Two opt-in browser cases were skipped. The focused Safari, 808, lane and encoder unit selection passed 15 cases. These are short tests. Check sustained CPU load, large-file memory and Bluetooth separately.

There is no storage migration in this candidate. To roll back, preserve a sample-inclusive project copy and a reference mix, then restore the previous static deployment on the same origin. rc.11 understands the MIDI, frozen scores and glide field. It restores the older 808 behavior. Thaw frozen instruments before using a reader earlier than 14. Existing exported files are independent.

## Native Safari investigation

The [rc.10 iOS 18 log](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/actions/runs/50349596798/job/155324141308) shows a trusted click and a running audio context with master signal. The failure occurred in setProjectName, before Save was tapped. The other runner could not establish a stable hit point. In the [next run](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/actions/runs/50350208887) a 100 ms pause became a 2,408 ms touch on onboarding, with no click. The other simulator delivered no click on an independent HTML button.

This revision removes the artificial hold, checks two hit points in one browser call and records the last observation. It compares actual keyboard input in a plain field and in Studio. Only selection is scripted. The harness requires trusted input events, the exact edited title, a successful save and two explicit update decisions. A failure before Studio loads is recorded separately. Physical iOS is unqualified.

Earlier release evidence includes the [rc.9 production files](evidence/rc9/publication.json) and [five public browser profiles](evidence/rc9/public-browser.json). Timing includes network and first navigation on the Windows test host. The small profiles emulate touch.
