# Ninja Producer

Make a part, hear what would change and keep only the edits you like. The existing Studio editor, audio engine, export and project storage work without a provider, account or model. The panel and analysis worker load on demand. Load Studio and the tools you will use before disconnecting a new browser.

## First four bars

1. Open a blank project in Advanced, enable audio and stop the transport. Choose **Ninja Producer** in the workspace bar or Learn menu. On a phone open **Menu → Ninja Producer**. The Dojo remains available separately.
2. In **Compose**, set the start bar to 1 and choose **Dark trap**. The plan lists a tempo change, drum pattern, bass and pad. Review which tracks will change. On an existing project a BPM change affects the whole timeline. Recordings keep their playback speed.
3. Select **Prepare A/B**, then compare **A · Original** with **B · Suggested**. A blank starting song will be silent on A. Both sides use the same monitor gain. Change the preview bar to hear another passage. If tempo changes, the beats can drift apart. Stop the preview when done.
4. Optionally expand **Save as preset** before accepting. Give the plan a name. Presets remember the original bars and track references on this device for this project. They contain commands only. A portable song includes accepted parts and media, but excludes the local preset library.
5. Grant the permission shown for this plan and choose **Accept changes**. **Discard** leaves the song alone. Use **Revert last change** or **Redo** while this is the latest compatible edit. Studio also keeps it as one action in track history. Save a project backup with samples before making further changes, especially before switching browsers.
6. Open the notes in the piano roll or pattern editor. Mute parts, change sounds, move clips and edit automation as usual. Export a MIDI file for the notes, a WAV for the mix, or a portable Studio project for the editable arrangement and mixer settings.

## Instructions that work locally

Local rules recognize short musical instructions. Request one idea at a time. Include one tempo from 40 to 240 BPM, a major or minor key and one to eight bars as needed. Use **Try a variation** to change the pattern. The suggestions use four beats per bar.

| Try this | Expected result and requirements |
| --- | --- |
| Create a dark trap beat at 145 BPM in F minor. | Four bars of trap drums, 808 and dark pad. The preview names the chords. |
| Give this vocal a polished modern rap sound. | Applies Studio's Rap vocal chain to the chosen vocal channel or another available vocal track. If there is none, it proposes an empty vocal track. Record or import a take to hear it. Pop, Trap and Rock are also available. |
| Generate a piano progression with cinematic tension. | A piano clip with editable chord voicings. |
| Create a country-rock drum arrangement. | A drum pattern with verse and hook sections where space permits. Other rhythmic templates cover trap, hip hop, rock, metal, house and pop. |
| Make the bass and kick work better together. | Proposes short dips in a bass fader at MIDI kicks. Select a passage with kicks and a bass track whose volume lane is free. This creates editable automation. |
| Create an orchestral introduction that builds into a metal arrangement. | Synthesized brass with a crescendo, followed by a guitar riff, saturation and double kick. Use at least two bars. |

**Key, scale, chords and MIDI groove** shows what can be inferred from the song. Use the other starting points for chords, melody, bass, drums or an arrangement. Select an existing pitched MIDI clip for harmony or a countermelody. Humanization, variations and groove transfer create new parts so you can compare them to the source. Mute one copy when judging a doubled phrase. Groove transfer uses the MIDI timing and accents of the source. Audio groove is reported as timing offsets.

## Measure a real passage

In **Mix & audio**, choose a source track and a start bar, then **Analyze project audio**. Studio renders up to 12 seconds of the master and each active channel separately. It follows the offline export path. Read **Render limitations** for controls that path cannot reproduce. A busy session can take longer. Cancel the job or close the panel to stop it.

- Inspect the master readings and **Channel readings and checks**. The ten checks cover clipping, bass buildup, masking, dynamics, stereo balance, phase, sibilance, relative levels, reverb tails and mastering headroom. Each finding gives measured evidence and a listening suggestion. Correlation, spectral overlap and long decays can reflect intentional choices. A short passage cannot certify loudness or identify every problem across the song.
- Choose **Review this change** or tick several fixes and **Review selected**. Studio proposes one adjustment per affected control. A listening-only finding has no automatic fix. Compare both versions and accept only after listening. After accepting, measure again at the same bar.
- For **Audio to MIDI**, choose an isolated take. An inactive source falls back to the master and is labeled. **Melody notes** estimates one pitch at a time. **Drum hits** estimates one kick, snare or hat per attack. Both create a new MIDI part. Verify octaves, simultaneous hits and timing by ear. Check **Timing, groove and silence** for active spans and pauses.
- A dash means there was insufficient evidence. Tempo estimates need repeated attacks and may be half or double the intended tempo. **Review tempo** is an explicit project-wide change. Key and chord estimates work best on stable, clear material.
- **Review clip splits** requires a single local recording and no MIDI on its track. Regions keep the original audio and silence. Local regions share the media. The review counts both encoded audio and project details against the 150 MiB portable backup limit. Backups remain compatible with older versions and still embed the full recording per region. Studio reads the source once and restores matching regions with a single local copy. For large takes use fewer manual cuts or a shorter source.

## Availability and privacy

| Capability | Where it runs | What it needs |
| --- | --- | --- |
| Composition, project analysis, mix recommendations, preview, transcription estimates and editing | Browser | A loaded Studio, source material for analysis and Web Audio for listening |
| Additional wording or languages | Optional model on this computer | Paired companion and a compatible installed local Ollama model with its cloud features disabled |
| External text interpretation | Optional network service | Paired companion, your own OpenAI account, external provider allowance and one-time approval of the text |
| Neural source separation, noise reduction and restoration | Unavailable | See the [audio technology review](NINJA_PRODUCER_AUDIO_REVIEW.md). Exporting stems from existing tracks is a different operation. |
| External recording transmission and voice cloning | Unsupported | No upload or cloning command exists |

The **Providers** tab shows availability and estimated external spending. Local rules remain the default. The public site never searches for a provider. Follow the [private companion guide](../scripts/producer/README.md) to configure and pair a separate local copy. Never paste credentials or personal information into an instruction. Only the instruction text goes to a selected interpreter after confirmation. No model downloads start automatically. There is no provider path for your recordings or project. Moving between origins requires a portable backup with samples.

## Edit boundary and recovery

Studio validates each instruction against a finite operation schema and the current project before showing a proposed copy. Supported operations add tracks, select compatible instruments, insert MIDI and drum patterns, mark sections, change tempo, add automation or effects, apply vocal presets, adjust supported parameters, and split recordings. Local rules also bound note counts, durations and operation counts. Protected reference tracks cannot be edited. A provider can suggest a supported intent, never arbitrary operations or executable code.

The plan starts with preview permission. A grant to add parts cannot authorize edits to existing tracks or global controls. A project change invalidates the preview. Stop transport, count-in and recording to make changes. If the project changed, prepare a fresh preview. If you made other edits since accepting a plan, use normal track history where compatible or reopen a backup. Keep a copy of current work before restoring.

No project migration is required. To roll back this milestone, stop the optional companion, return to the previous Studio build and open a backup. Existing Studio track and clip formats hold accepted content. Local plans remain unused by the previous build. Prior offline exports do not reproduce the new linear volume and pan automation support. Restore a pre-edit backup if you want the old mix as well as the old application.
