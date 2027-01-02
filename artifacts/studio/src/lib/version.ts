/**
 * Single source of truth for the user-visible studio version.
 *
 * Bumped manually as each Phase 3 task lands. Surfaced in the footer,
 * the About dialog, and any future PWA update toast.
 */
export const APP_VERSION = "4.6.0-rc.27";
export const APP_NAME = "Shotgun Ninjas Virtual Studio";
/** Canonical landing URL stamped on exported projects so a JSON file
 *  always tells you where it came from. The browser preview rewrites
 *  the live origin into share copy at runtime. */
export const APP_URL = "https://shotgunninjas.studio/studio";
/** Identifier baked into every exported `.snproj.json` file. */
export const CREATED_WITH = APP_NAME;
/** Short, copyable share blurb the About dialog and Share menu offer. */
export const SHARE_TEXT = `Made this in ${APP_NAME}, a free browser DAW.`;

export interface ChangelogEntry {
  version: string;
  date: string;
  highlights: string[];
}

/**
 * Hand-curated changelog surfaced in the About → Changelog modal.
 * Newest entry first.
 */
export const CHANGELOG: ChangelogEntry[] = [
  {
    version: APP_VERSION,
    date: "2026-12-31",
    highlights: [
      "Choose FluidSynth when importing an SF2 preset to capture selected keys and velocity layers.",
      "Use sfizz to render SFZ pan, stereo width, cutoff and resonance. Both optional downloads run locally.",
      "Play, save and export the prepared instrument offline, even after clearing the engine downloads.",
    ],
  },
  {
    version: "4.6.0-rc.25",
    date: "2026-12-30",
    highlights: [
      "Request your saved audio buffer setting in Firefox too. The browser chooses the actual buffer size.",
      "Hear imported audio clips in Firefox when the transport starts and loops.",
      "Keep the start of a mixer fade smooth when you reverse it quickly.",
      "Allow live mixer routes to connect before fading when the browser reports zero base latency.",
    ],
  },
  {
    version: "4.6.0-rc.24",
    date: "2026-12-30",
    highlights: [
      "Open large mixers with less work by loading distant channel headers as you scroll or tab to them.",
      "Keep audio continuous during live mixer route changes in Dense Mix.",
    ],
  },
  {
    version: "4.6.0-rc.23",
    date: "2026-12-30",
    highlights: ["Keep a playing track and its sends audible while the mixer adjusts timing for compressors on a parallel path."],
  },
  {
    version: "4.6.0-rc.22",
    date: "2026-12-29",
    highlights: ["Reverse a mixer route while keeping effects and scheduled automation on the source when the destination is a plain bus."],
  },
  {
    version: "4.6.0-rc.21",
    date: "2026-12-29",
    highlights: ["Reverse a send between plain mixer buses during playback without waiting for the previous route to disconnect. Rapid routing and insert edits share a short fade window."],
  },
  {
    version: "4.6.0-rc.20",
    date: "2026-12-29",
    highlights: ["Open a saved project or backup even when Restore last project on launch is off. Each tab opens the song you chose."],
  },
  {
    version: "4.6.0-rc.19",
    date: "2026-12-18",
    highlights: ["Expanded release checks for recorded instruments and Safari project recovery."],
  },
  {
    version: "4.6.0-rc.18",
    date: "2026-12-18",
    highlights: ["Find playable instruments by name or study, audition and collect them in Sound Vault. Hear recorded performances on the public site."],
  },
  {
    version: "4.6.0-rc.17",
    date: "2026-12-18",
    highlights: ["Play recorded bongos and congas in Palm Room, edit the Harbor Steps study and compare it with the High Tide mix."],
  },
  {
    version: "4.6.0-rc.16",
    date: "2026-12-18",
    highlights: ["Apply an optional true-peak ceiling to short stereo integer WAV and FLAC mixes."],
  },
  {
    version: "4.6.0-rc.15",
    date: "2026-12-18",
    highlights: ["Play five recorded brass and woodwind banks. Set per-note targets for a new offline vocal take."],
  },
  {
    version: "4.6.0-rc.14",
    date: "2026-12-18",
    highlights: ["Use a short local cabinet response or create a separate take with less sibilance or steady noise."],
  },
  {
    version: "4.6.0-rc.13",
    date: "2026-12-18",
    highlights: ["Play four bowed banks and switch between sustained, spiccato and pizzicato recordings."],
  },
  {
    version: "4.6.0-rc.12",
    date: "2026-12-18",
    highlights: ["Link 808 notes, distribute hits with Beat Forge and export lossless FLAC."],
  },
  {
    version: "4.6.0-rc.11",
    date: "2026-12-18",
    highlights: ["Record optional 24-bit PCM takes, punch a section or freeze and thaw a pitched MIDI track."],
  },
  {
    version: "4.6.0-rc.10",
    date: "2026-12-18",
    highlights: ["Try four recorded bass and guitar instruments on the fretboard."],
  },
  {
    version: "4.6.0-rc.9",
    date: "2026-12-18",
    highlights: ["Play mapped instruments with MIDI expression and shared sample memory."],
  },
  {
    version: "4.6.0-rc.8",
    date: "2026-12-18",
    highlights: ["Explore seven production workflows in Sound Vault. Preview the mix, download the project or save a separate copy."],
  },
  {
    version: "4.6.0-rc.7",
    date: "2026-12-18",
    highlights: ["Choose dry recordings or editable piano and drum mixes in Sound Vault.", "See the active filter response and compressor reduction in Mix Chamber."],
  },
  {
    version: "4.6.0-rc.6",
    date: "2026-12-18",
    highlights: ["Play Forge Room acoustic drums with three velocity layers and two takes per layer."],
  },
  {
    version: "4.6.0-rc.5",
    date: "2026-12-18",
    highlights: ["Stretch audio without changing pitch and create eight-section songs in Ninja Producer."],
  },
  {
    version: "4.6.0-rc.4",
    date: "2026-12-18",
    highlights: ["Use a track’s audio to control compression in Mix Chamber.", "Shape audio clips with gain, fades and crossfades without changing the original."],
  },
  {
    version: "4.6.0-rc.3",
    date: "2026-12-18",
    highlights: ["Save local snapshots from Load and restore independent copies.", "Sound Vault adds 25 editable genre projects with chorus previews."],
  },
  {
    version: "4.6.0-rc.2",
    date: "2026-12-18",
    highlights: ["Shogun Grand brings layered piano recordings to Sound Vault.", "Fit the arrangement to the timeline, press Shift+F10 on clips and reach MOD in the tablet inspector."],
  },
  {
    version: "4.6.0-rc.1",
    date: "2026-12-18",
    highlights: ["Diagnostics now identify the running Studio revision and build time, even offline."],
  },
  {
    version: "4.5.0-instruments",
    date: "2026-09-12",
    highlights: [
      "Five new sampled instruments: Steinway B Grand, French Harpsichord, Chapel Pipe Organ, Concert Marimba, and Orchestral Glockenspiel. All 62 factory zones are CC0 and load on demand.",
      "Create an instrument from a recording: upload, trim, name it, set its source note, and play it across the keyboard and octaves.",
      "Custom sources travel with saved projects and portable JSON, render into WAV/MP3, and support missing-sample relinking.",
      "Custom voices share a source across notes with bounded decoding and polyphony; Stop, Panic, and instrument replacement release their audio.",
    ],
  },
  {
    version: "4.4.0-resonance",
    date: "2026-09-12",
    highlights: [
      "Grand Piano now plays six real Kawai acoustic-grand sample zones from the CC0 VCSL library, downloaded only when selected.",
      "Factory sample octave mappings now match the piano roll. Existing sampled parts sound one octave lower; transpose notes +12 semitones if you want to preserve the previous high register.",
      "Plucked instruments gain harmonic string bodies, velocity-sensitive brightness, distinct dampening, and working envelope controls.",
      "Electric Piano has a warmer FM tine character; drive uses 2x oversampling to soften digital aliasing.",
      "Room and Hall use stereo spaces with early reflections and darkening tails. Tape and Slapback repeats now shed low rumble and high-frequency buildup.",
      "WAV export preserves modeled preset families and envelopes, matches shared effect-bus settings, and includes a longer tail for ringing notes and halls.",
    ],
  },
  {
    version: "4.3.0-dojo",
    date: "2026-08-30",
    highlights: [
      "The Dojo turns Creative Compass into a project-aware local mentor with Teach, Surprise, and Quiet guidance levels.",
      "Never Lose the Jam captures a bounded history of successful live notes while formal Record is off, without recording scheduled playback.",
      "Recover the latest 15 seconds to two minutes as an editable clip with natural timing or optional 1/16 tightening.",
      "Recovered ideas are consumed only after placement and return to the recovery buffer when the scoped clip Undo is used.",
      "Jam history stays in this browser, flushes on page hide, spans at most four recent projects and 2,048 events, and can be discarded at any time.",
    ],
  },
  {
    version: "4.2.0-compass",
    date: "2026-08-30",
    highlights: [
      "Creative Compass reads the current arrangement and suggests one understandable next musical move.",
      "Editable motif, chord, bass-pulse, and drum-groove seeds plus answer, lift, and pocket variations.",
      "Sound-pack previews can become reversible two-bar sketches; Undo Sketch restores the prior clips and sound when those generated values are still current.",
      "Adaptive Project, Export, Learn, and More commands remain reachable from tablet through widescreen layouts.",
      "Beginner view is the new-user default; existing preferences remain unchanged.",
      "Scale Lock now chooses the nearest note correctly across octave boundaries.",
    ],
  },
  {
    version: "4.1.0-factory",
    date: "2026-08-30",
    highlights: [
      "Six original-quality CC0 factory instruments with 26 local chromatic sample zones.",
      "Nineteen sound packs, including six drum-and-instrument VCSL previews with composition prompts.",
      "Learn cards explain instrument family, useful register, listening cues, and a practical creative move.",
      "Three new Creative Practice lessons cover motif development, arrangement by timbre, and guided harmony.",
      "Bounded sample decoding, same-origin lazy loading, modeled fallbacks, and sampled offline WAV rendering.",
    ],
  },
  {
    version: "4.0.0-launch",
    date: "2026-05-20",
    highlights: [
      "Public landing page with hero, feature cards, tutorial steps, and Install App prompt.",
      "URL-based routing — /studio, /changelog, /credits, /press.",
      "Open Graph and Twitter Card metadata with a 1200×630 share image.",
      "Made with SN Studio share card generated after exports.",
      "Changelog, Credits, and Press kit pages linked from the landing footer.",
      "PWA manifest start URL points directly to /studio.",
    ],
  },
  {
    version: "3.2.0-share",
    date: "2026-05-20",
    highlights: [
      "Project Info dialog — title, creator, description, tags, mood, genre.",
      "Three-mode Export dialog: project only, project + samples, audio WAV.",
      "Project files stamped with brand + version metadata, new .snproj.json naming.",
      "Import Summary modal reviews incoming files before replacing the current project.",
      "Web Share, Save As, Open and Export To… use native pickers where supported.",
    ],
  },
  {
    version: "3.1.0-polish",
    date: "2026-05-20",
    highlights: [
      "Settings modal with audio, UI, project, keyboard and MIDI preferences.",
      "Four themes — Dojo Dark, Neon Control Room, Lo-Fi Smoke, Classic Console.",
      "Transport now shows swing, bar/beat/step position, and a master clip warning.",
      "About / Changelog / Feedback dialogs with Shotgun Ninjas brand links.",
      "Tooltips on advanced controls; reduce-animations + compact mode honored.",
    ],
  },
  {
    version: "3.0.0-foundation",
    date: "2026-05-12",
    highlights: [
      "Multi-track timeline with note + audio clips, drag, resize, sections.",
      "Per-track FX rack, EQ and four global send buses with mix presets.",
      "MIDI-learn for transport, metronome, track volume and drum pads.",
      "Demo library, save / load to IndexedDB, JSON import / export.",
    ],
  },
];
