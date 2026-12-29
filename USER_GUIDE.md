# Shotgun Ninjas Virtual Studio — User Guide

**Open a saved copy.** When Sound Vault says it saved a session separately, choose **Load → Your projects → Open** beside its name. Check the title and tempo. In rc.20, **Settings → Project → Restore last project on launch** controls ordinary starts. You can leave it off and still open a specific song. On older builds, enable that setting first if Open returns to the demo.

For [downgrade and backup guidance](docs/STUDIO_QUALIFICATION.md#project-protection-and-rollback), keep a media-inclusive project and test it in another browser profile first. The free local editor needs no sign-in. Use [Sound Vault](docs/INSTRUMENT_DISCOVERY.md) to find instruments by technique and credit.

**[Find a playable instrument](docs/INSTRUMENT_DISCOVERY.md)** in Advanced → Sound Vault → Browse Sound Vault catalog. Choose Playable instruments or type the name of a study, such as Jetty. Use Play for the dry excerpt, the star to keep a favorite and the instrument name to open its recording, offline and mix options.

**[Palm Room](docs/PALM_ROOM.md)** is in Advanced → Sound Vault → Browse Sound Vault catalog. Add Harbor Steps for four editable bars. Select a pad with Tab and press Enter, play T Y U I and G H J K, or tap a drum. Use Hit velocity to change dynamics. Remove offline instrument keeps the recordings in saved songs.

**[Stereo export ceiling · rc.16](docs/TRUE_PEAK.md)** — In Export song → Audio export settings choose integer WAV or FLAC, turn off normalization and choose a True-peak ceiling. Keep the song or selected range and tail within 180 seconds. Read the peak and reduction results in the dialog.

**[Winds, installation and pitch editing · rc.15](docs/WIND_INSTRUMENTS.md)** — Choose Brass & woodwinds in Sound Vault. Compare dry and mixed examples, then add an instrument with MIDI. In [Vocal Lab](docs/MANUAL_PITCH.md), open Vocal pitch · Cleanup to move a detected note to its target and render a separate track.

**[Cabinet responses and vocal cleanup · rc.14](docs/CABINET.md)** — In Amp Arsenal use Load cabinet IR after an amp and compare bypass or wet blend. Open [Vocal pitch · Cleanup](docs/VOCAL_CLEANUP.md) for sharp consonants or a steady noise profile. Audition the processed copy before replacing a take. Click the zoom percentage for 100% at any time.

**[Bowed strings · rc.13](docs/BOWED_INSTRUMENTS.md)** — In Sound Vault choose Bowed strings. Add a study or an empty instrument. Hold C0, C♯0 or D0 just before a phrase to select bow, spiccato or pizzicato. On the instrument use the three articulation buttons. Keep those low switch notes with the MIDI.

**[Glide, rhythm and lossless mixdown · rc.12](docs/BASS_AND_EXPORT.md)** — Select an 808 bass, connect its notes and apply glide. In Beat Forge choose a lane and set cycle, hits, rotation and accents. Export song offers stereo FLAC for integer PCM. Stems stay WAV.

**[Recording and reversible editing · rc.11](docs/PCM_RECORDING.md)** — Stop and arm a recording track in Vocal Lab. Choose Punch for a specific beat interval. Select a region from a take lane to replace a section. In Advanced → Tracks, open the options for an unarmed MIDI instrument to [freeze and thaw](docs/TRACK_FREEZE.md).

**[Recorded bass and guitar · rc.10](docs/FRETTED_INSTRUMENTS.md)** — Choose Advanced → Sound Vault → Browse Sound Vault catalog → Bass & guitar. Keep an instrument offline, select its sound, then stop and choose Add with MIDI. Shift the first fret to reach other notes. Use C4 or C♯4 on Hollow Five for plucked or short notes.

**[Ninja Audio Engine 2.0 · rc.9](docs/ENGINE_2.md)** — With MIDI passthrough enabled, select a mapped instrument. Pedal CC64 holds notes, CC1 adds vibrato and CC11 controls live level unless already assigned. Record volume automation for an exportable level change. Clear idle PCM in Audio Diagnostics to release reusable memory.

**[Reference sessions · rc.8](docs/REFERENCE_SESSIONS.md)** — Choose a session, preview the mix and save an independent copy. Use Load to open it. The vocal and podcast cues are synthetic and can be muted before recording.

**[Recorded mixes · rc.7](docs/INSTRUMENT_MIXES.md)** — Choose Track sound in Sound Vault. Use the six-second buttons before downloading an instrument and edit the resulting group in Mix Chamber.

**[Forge Room · rc.6](docs/FORGE_ROOM.md)** — Open Sound Vault → Forge Room and choose Add with Iron Gate MIDI to try the kit. Play the dedicated pads and edit the pattern in the piano roll.

**[Time stretch and local song forms · rc.5](docs/STRETCH_AND_FORM.md)** — Press Shift+F10 on an audio region and choose Time stretch for a separate dry take. In Ninja Producer open Arrange a song to plan an editable song from one of 25 genre scores.

[Adjust gain and fades, crossfade overlapping takes and key a compressor from another track](docs/CLIP_AND_SIDECHAIN.md). Read the downgrade instructions before using older builds.

## Save a version or try a genre project

Use Load → Save snapshot before a major edit. Restore copy puts a separate song in Your projects. If another tab saved first, use Project → Save as to keep this tab’s version. Keep a backup with samples outside the browser.

Open Sound Vault → Browse Sound Vault catalog → Genre projects. Pick a style and preview its chorus. Select a part to insert at bar one or Save full project to try the entire score independently. [All styles and recovery instructions](docs/LOCAL_VERSIONS.md).

## Recorded piano and arrangement controls

Open Sound Vault → Browse Sound Vault catalog → Shogun Grand. Choose Lite for less memory. Keep offline stores the recordings. Stop transport and add Glass Steps to get an editable performance. Save with samples before changing devices. [Recording credits and listening examples](docs/SHOGUN_GRAND.md).

Choose Fit to see the whole song. Hold Shift while dragging for finer placement. Press Shift+F10 on a clip to open its menu and Escape to return. Find MOD next to MIDI in the Advanced inspector.

When reporting a problem, open About & Diagnostics. Include the version, revision and UTC build time. A tab that has yet to accept an update may show an earlier revision.

Welcome. This guide walks you through the studio end to end. The whole
app is free — no sign-up, no paywall, nothing to install. See
[`FREE_PRODUCT_POLICY.md`](./FREE_PRODUCT_POLICY.md) for the product
policy.

New users begin in **Beginner Mode**, which keeps each channel strip focused
on the controls needed to write and play. Tap the Beginner Mode control in the
footer whenever you want to reveal the full expert mixer; nothing is locked.

### Sound update: Resonance 4.4

Grand Piano now uses six real Kawai acoustic-grand recordings. Choose it in
the sound browser and let its HQ zones load; a playable model remains available
while loading or offline before the samples have been cached. Try **Electric
Piano** for warmer tine tones, or **Nylon Ghost** for plucks whose brightness
responds to how strongly you play. Room/Hall sends add stereo space; Tape Delay
follows the tempo and Dark Slapback adds a short filtered echo.

Existing VCSL instruments now play at the octave shown in the piano roll:
their source octave labels previously made them sound one octave too high.
Your saved notes are unchanged. If you want to preserve that old higher sound,
duplicate the project first and transpose the affected notes up 12 semitones.
Review old mixes before re-exporting: effect character and sampled bounce
levels have also been corrected. WAV/MP3 retain modeled preset families, but
advanced modulation and some rack effects still differ from live playback.

---

## 1. Enable audio

Browsers will not make a sound until you interact with the page. When you
first open the studio, the transport bar shows a glowing red
**Tap to Enable Audio** button. Click it once — or just press **Space** —
and the audio engine starts. You only have to do this once per session.

If you ever stop hearing anything, click the **Panic** button (the
red octagon icon in the transport bar) to release all notes and tails,
then press **Space** again to resume.

## 2. Create a beat

1. Pick a track from the **Tracks** panel on the left (or just click one
   of the channel strips at the bottom).
2. The right-hand inspector switches to that track's instrument:
   keyboard, drum pads, guitar, bass, or vocal panel.
3. Play notes using the on-screen UI, your computer keyboard
   (**A S D F G H J K L** = white keys, **W E T Y U O** = sharps), or
   a MIDI controller.
4. To record what you play, **Arm** the track (`R` on the channel
   strip), then press the red record button in the transport bar. The
   count-in (configurable in the transport bar) counts you in.
5. Press **Space** to play back. Recorded notes appear as clips on the
   arrangement timeline; you can drag, resize, rename, and color-tag
   them.

Drum tracks have a step sequencer — click pads in the grid, or play the
pads live with **Q W E R / A S D F**.

## 3. Explore sounds and learn by creating

Open the **Library** browser to explore 39 melodic presets and 19 complete
sound packs. The **HQ** badge marks an instrument recorded from the included
CC0 factory library. Its zones download only when you first preview, load, or
export that instrument, then remain available to the app's offline cache.

A fast sound-pack workflow:

1. Preview a sound pack to hear its drum groove and pitched phrase together.
2. Read its creative prompt, then choose **Start editable sketch**. The exact
   two-bar preview idea is added as normal drum and melody clips after your
   existing material. Your tempo is preserved.
3. On an HQ preset, open **Learn this sound**. Listen for the stated cue, then
   try the suggested register or playing technique.
4. Open **Lessons · Creative Practice** for short exercises on motif
   variation, call-and-response, timbre/register, and harmony tools.
5. Record a two-bar idea, duplicate it, and change only its last few notes.
   Repetition makes the idea recognizable; the small variation creates motion.

These are practice prompts, not rules. Use **Scale Lock** when you want to
focus on rhythm and phrasing, then turn it off to explore notes outside the
scale. Use **Chord Mode** to hear how one note can imply a fuller harmony.

### Use Creative Compass when you are not sure what comes next

Open **Learn → Creative Compass** on desktop/tablet, or tap **Create** in the
phone's bottom bar. The Compass reads only the music already in your current
project and shows four foundations:

- **Pulse** — a rhythmic reference.
- **Home** — a harmonic center.
- **Weight** — a low-frequency anchor.
- **Contrast** — a second scene or response.

Choose a target track, root, and musical character, then add one of four
editable seeds: Motif, Chord Lanterns, Pulse Line, or Pocket Groove. The
Compass places a new two-bar clip after the track's existing material. It does
not press Play, change your sound, replace clips, or send project data away.

Once a track has a clip, use **Write an answer**, **Create a lift**, or **Find
more pocket** to make a related variation. The explanation beside each move
tells you what to listen for. **Undo** removes only the last Compass clip;
**Undo Sketch** in the Sound Library removes only the latest generated clips
and restores the previous pack sound unless you changed that sound afterward.

## 4. Save a project

With Auto-save on, projects save to your browser's IndexedDB every 30 seconds
by default; the safe choices are 15, 30, or 60 seconds. A separate recovery
draft is queued about 8 seconds after an edit and waits while playback or
another storage operation is active. The Auto-save switch controls both paths.
To force a durable save at any time, press **S** (or **Ctrl/Cmd + S**) or click
**Save** in the header. To name a project, edit the title in the header.

To load, duplicate, or delete a saved project, click **Load** in the header.
New, Save As, and Project Info live under **Project**; learning tools live
under **Learn**; settings and diagnostics live under **More**. Loading replaces
the current project, so the Studio first saves a normal project or writes a
recovery draft for a temporary demo. If that preservation step fails, the
replacement is cancelled instead of risking your work.

## 5. Export a WAV

1. Click **Export** in the header (or press **B**).
2. Pick a format: **WAV** for highest quality, **MP3** for smaller files,
   or **Project JSON** to back up the whole project (including recorded
   vocals).
3. Watch the progress bar render the mix. If anything clipped the master
   you'll get a clipping warning so you can pull masters down and re-export.
4. The file downloads as `shotgun-ninjas-<project-name>-<timestamp>.<ext>`.

Factory-sampled instruments retain their recorded source timbre in WAV export.
Modeled Tone-only voices and advanced effects use stable native approximations,
so critically audition the downloaded mix before publishing it. WAV is the
lossless option; MP3 encodes the same native render into a smaller lossy file.

## 6. Import a sample

Drag any audio file (WAV, MP3, OGG, FLAC, M4A) onto the studio. A
preview dialog opens with a waveform; trim and name it, then drop it
onto a vocal track to add it as a clip, or save it to the sample
library for later. You can also click **Import sample** from the header.

To turn a recording into an instrument, choose **Create instrument from sample**
in the instrument panel or **Samples** browser. Upload a sound, name it, trim any
silence, then set **Source note** to the note in your recording (for example,
A4 for a 440 Hz tone). Click **Create instrument** to add a keyboard track.
Every key is mapped automatically; use **Octave − / +**, QWERTY, MIDI, or the
piano roll to play other registers. A clean recording of one note works best.

You can change **Source note** later or choose a project sample for another
melodic track. Duplicate a custom track to reuse its exact tuning and settings.
Attack, release, filters, mixer, and effects remain available. Choosing a factory
preset replaces the custom sound while keeping its source in the project library.

Custom instruments use resampling: higher notes play faster and end sooner,
lower notes play slower and last longer. They do not detect the source pitch,
stretch time independently, or loop a sustained tone. Set the source note yourself;
the recording ends naturally even if you hold a key.

Project saves, recovery drafts, and portable JSON include the recording. JSON
without audio keeps its reference; use **Samples → Locate sample** to restore
it. Missing or corrupt sources stay silent and exports warn about the omission.
WAV and MP3 use the same octave mapping as live playback.

## 7. Use demo projects

Open **Load** in the header and switch to the **Demos** tab. Each demo
loads instantly and is a fully editable project — change presets, mute
tracks, swap kits, rearrange clips, record over them. Demos won't
overwrite the project you currently have open until you click Load.

## 8. Install as a PWA

Supported browsers can show an **Install** prompt in the address bar.
Installing gives you:

- a standalone window with no browser chrome,
- an app icon you can launch from your dock / home screen,
- offline access to the app shell so the studio loads even without
  a network connection (your projects already live offline in IndexedDB).

Factory instruments become available offline after their zones have been used
once. The 101.38 MiB library is intentionally not downloaded with the initial
app shell.

If the prompt doesn't appear, the browser may need you to interact with
the app first; reload after a few minutes of use.

## 9. Use a MIDI controller

Plug in your MIDI keyboard or pad controller before loading the page
(or after — the device picker refreshes). Open the **MIDI** panel on
the right inspector:

1. Pick your device from the dropdown.
2. The **Live monitor** shows every event your controller sends so you
   can confirm it's connected.
3. Click any **MIDI Learn** button (transport play/stop/record,
   metronome, per-track volume sliders, drum pads) and then move the
   physical control or hit the pad you want to bind. The next note or
   CC becomes the mapping; click again to clear.

Web MIDI works best in Chromium browsers. Firefox and Safari will show
"MIDI unsupported" — the rest of the studio still works.

---

## Keyboard shortcuts

- **Space** — Play / Pause
- **Enter** — Stop
- **Esc** — Panic (kills all audio + stops transport)
- **R** — Toggle record
- **S / Ctrl+S** — Save project
- **M** — Toggle metronome
- **B** — Open export dialog
- **F** — Toggle fullscreen
- **?** — Show keyboard shortcut overlay
- **Delete / Backspace** — Delete selected clip
- **Ctrl/Cmd + C / V** — Copy / paste selected clip
- **1–8** — Focus tracks 1–8

## When something goes wrong

- **Stuck note?** Press **Esc** or click the Panic button in the
  transport bar.
- **No sound after a long session?** Click **Tap to Enable Audio** if
  it reappears, or reload the page — your project autosaved.
- **Crash screen?** The studio's error boundary catches render crashes
  and offers Reload, Copy error, and **Export recovery data** —
  downloads the current project as a JSON file you can re-open via
  **File · Import Project JSON**, plus a small `.meta.json` sidecar
  with the crash trace for bug reports.
- **Diagnostics** — open the **About** dialog from the header footer to
  see the app version, browser, AudioContext state, sample rate, saved
  projects count, Web MIDI support, storage estimate, and decoded sample-cache
  activity. Helpful when reporting a bug.
