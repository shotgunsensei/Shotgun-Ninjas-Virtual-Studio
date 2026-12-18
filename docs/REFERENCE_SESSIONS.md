# Reference sessions · 4.6.0-rc.8

Open Advanced Studio, enable audio and choose **Sound Vault → Browse Sound Vault catalog → Reference sessions**. Preview mix plays eight beats from bar seven with a short tail. Save session copy writes a new local project. It never replaces the open song. Use Load to open the copy. Download session saves an independent compact Studio file that can be imported on a second device.

The seven projects are arrangements of existing Studio Originals. They include original MIDI, editable mixer groups and, for two sessions, synthetic cue audio. They add no new sampled-instrument or source-recording counts. The factory presets use their existing delivery and [licenses](SAMPLE_LICENSES.md). First playback of built-in recordings can require a connection. Make a sample-inclusive backup before moving personal recordings between devices.

| Session | Production exercise | Tracks | MIDI clips | WAV peak, PCM16 |
|---|---|---:|---:|---:|
| [Window Lines](../artifacts/studio/public/sessions/01-window-lines.snproj.json) | Mute the synthetic vowel guide, record the trap lead and check presence EQ and compression | 6 | 24 | 20,986 |
| [Clay Porch](../artifacts/studio/public/sessions/02-clay-porch.snproj.json) | Sing over nylon chords and clean guitar. Adjust the Cedar EQ and the independent voice group | 5 | 24 | 17,440 |
| [Iron Bridge](../artifacts/studio/public/sessions/03-iron-bridge.snproj.json) | Compare high-gain and bypass on panned metal guitars with staggered attack times | 5 | 29 | 21,405 |
| [Skylight](../artifacts/studio/public/sessions/04-skylight.snproj.json) | Compare keyed compression and direct EDM chords against the same drum part | 4 | 24 | 21,512 |
| [Snowfall Study](../artifacts/studio/public/sessions/05-snowfall-study.snproj.json) | Balance harp, grand and glockenspiel in an orchestration sketch | 5 | 31 | 8,963 |
| [Ferry Lights](../artifacts/studio/public/sessions/06-ferry-lights.snproj.json) | Adjust room sends, panning and compression on swung jazz parts | 4 | 24 | 10,524 |
| [Field Notes](../artifacts/studio/public/sessions/07-field-notes.snproj.json) | Replace synthetic cues with Host and Guest recordings. Select Host as the theme compressor’s key | 7 | 9 | 12,156 |

![Sound Vault reference session controls](evidence/rc8/session.png)

## Evidence and limits

The [seven measurements](evidence/rc7/sessions.json) were taken on the rc.7 application tree during authoring. Each project was saved through the existing library path, reopened, edited on bass pan, compact-exported, parsed again and played through the Studio transport in Chrome. The master peak records a short live check. Each full stereo WAV was then rendered and checked for signal and length. No voice, microphone or device quality claim follows from synthetic cues. These are working templates for a recording session. Musician review is still required.

The [versioned index](../artifacts/studio/src/lib/creative/sessions.json) lists sizes and SHA-256 values for all seven files, 938,434 bytes together. The client checks one requested file before parsing. Reference sessions use the existing independent import IDs and media keys. The new browser tests check seven edit and reopen paths, two independent podcast copies, uninterrupted project playback, an actual preview source after pre-roll, an exact download and a damaged file.

[rc.6 publication](evidence/rc6/publication.json) · [rc.7 mixer evidence](INSTRUMENT_MIXES.md). Roll back by restoring the rc.7 deployment and retaining browser storage on the original origin. Existing project copies remain ordinary projects. Keep the [schema 13 restrictions](CLIP_AND_SIDECHAIN.md) in mind if rolling back further.

## Isolated playback trials

Separate 120-second runs on the local rc.7 build used Windows Chrome 159.0.8154.112, Dense Mix, 128 tracks, 48 kHz, 768-frame quantum and 80 ms base latency. Measurements cover browser-reported playback statistics. No physical loopback audio was captured.

| Evidence | Compressors | Synth layers | Oscillator starts | Complete spectra | Audio clock seconds | Transport errors | Reported underruns |
|---|---:|---:|---:|---:|---:|---:|---:|
| [Compression](evidence/rc7/compressors.json) | 128 | 0 | — | 599/599 | 120.000 | 0 | 0 |
| [Synthesis](evidence/rc7/synths.json) | 0 | 8 | 960 | 599/599 | 120.032 | 0 | 0 |
| [Combined](evidence/rc7/combined.json) | 128 | 8 | 960 | 598/598 | 120.016 | 0 | 0 |

The earlier [clean run](evidence/rc6/clean-128.json) had no inserts or synths. Mixer toggles in the combined test still took hundreds of milliseconds. These trials apply only to the measured configuration. Physical iPhone, Android, Bluetooth, microphone and external MIDI acceptance are still open.
