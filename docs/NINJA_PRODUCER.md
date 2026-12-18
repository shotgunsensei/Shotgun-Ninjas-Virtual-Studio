# Ninja Producer

**[Time stretch and local song forms · rc.5](STRETCH_AND_FORM.md)** — Choose Compose → Arrange a song. Change key, length, feel and instruments. Review, audition, grant permission and undo in the existing plan editor.

**[Shared dynamics · rc.4](CLIP_AND_SIDECHAIN.md)** — Producer splits preserve the time offset within each original region envelope. The editor can modify these curves after the split.

## Local restoration

Open the local audio tools instructions and download the Python helper if desired. For isolated digital spikes use `python producer-audio.py declick mix.wav`. Listen to the separate declicked.wav and import it manually if useful. The helper never replaces a project clip. Check percussion closely. Adjacent faults, clipping and scratches require other repair techniques. See the [audio review](NINJA_PRODUCER_AUDIO_REVIEW.md) for the measured scope.

## Offline transcription and restoration

The optional file utility streams model predictions, so the open-note state is bounded to 88 pitches. Completed events, MIDI data and the local model still use memory. Severe stereo cancellation switches analysis of that window to the difference channel. The original recording is unchanged.

For drum-heavy mixes, compare the original transcription with a transcription of the harmonic WAV. In the [three-stem fixture](NINJA_PRODUCER_AUDIO_REVIEW.md), this recovered six additional correct onsets but also introduced extra notes. Review the editable MIDI. Keep the first half-second of a denoising input free of music. This procedure covers steady noise only.

## Local audio files

Open Providers and expand Local audio tools and model check. The optional [desktop tool](../artifacts/studio/public/producer-audio.py) runs on local WAV files. Run its status check before processing. Split sustained and percussive components or estimate stationary hiss if the first half second contains noise alone. An authorized Basic Pitch ONNX file enables polyphonic MIDI estimates. [Setup and commands](../scripts/producer/README.md) include a local test. Bring results into fresh tracks at the source tempo. Solo the original or the new tracks for A/B and remove unwanted tracks. No changes are automatically applied.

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

## Check the whole song

In **Mix & audio**, stop playback and choose **Analyze entire song**. The scan starts at bar 1, ignores the loop and covers the timeline through the last project bar. It includes leading and trailing silence and excludes effect tails beyond the end. Leave **Include isolated channels in the song scan** checked for track comparisons such as masking and level differences. Clear it to scan just the master on a busy project.

The footer shows progress by passage and channel. **Cancel**, Panic, playback, closing the panel or changing the project will discard an incomplete scan. A native render already underway may take a moment to release the export slot. No edits are applied.

The overview shows integrated loudness, true peak and loudness range. Studio streams consecutive master samples into one meter, so loudness gating spans the whole song. The slider and **Next flagged passage** take you to local readings and the first finding for each range. Choose **Inspect passage** to set the start bar and remeasure all active channels there. Review individual fixes, compare A/B and grant permission as usual. An EQ or fader change applies across the song, even if the evidence came from a single passage. After an edit, scan again to refresh the results.

The local worker handles one passage at a time. Studio keeps a compact overview, with a 2 MiB safety budget for the meter's 10 Hz history. It renders up to 12 seconds of whole bars at once and warms the signal path with earlier audio where available. Long releases, randomized effects and sustained parts can differ at boundaries. Check critical passages and delivery levels on the final export. Pitch estimates, transcription and recording splits remain passage tools.

## Measure a real passage

In **Mix & audio**, choose a source track and a start bar, then **Analyze project audio**. Studio renders up to 12 seconds of the master and each active channel separately. It follows the offline export path. Read **Render limitations** for controls that path cannot reproduce. A busy session can take longer. Cancel the job or close the panel to stop it.

- Inspect the master readings and **Channel readings and checks**. The ten checks cover clipping, bass buildup, masking, dynamics, stereo balance, phase, sibilance, relative levels, reverb tails and mastering headroom. Each finding gives measured evidence and a listening suggestion. Correlation, spectral overlap and long decays can reflect intentional choices. A short passage cannot certify loudness or identify every problem across the song.
- Choose **Review this change** or tick several fixes and **Review selected**. Studio proposes one adjustment per affected control. A listening-only finding has no automatic fix. Compare both versions and accept only after listening. After accepting, measure again at the same bar.
- For **Audio to MIDI**, choose an isolated take. An inactive source falls back to the master and is labeled. **Melody notes** estimates one pitch at a time. **Drum hits** estimates one kick, snare or hat per attack. Both create a new MIDI part. Verify octaves, simultaneous hits and timing by ear. Check **Timing, groove and silence** for active spans and pauses.
- A dash means there was insufficient evidence. Tempo estimates need repeated attacks and may be half or double the intended tempo. **Review tempo** is an explicit project-wide change. Key and chord estimates work best on stable, clear material.
- **Review clip splits** requires one local recording with no MIDI on its track. Regions share the original audio and keep the silence. Studio checks standard and compact backup sizes against the 150 MiB limit. The default v2 file works with older readers and repeats the recording per region. To store it once, choose **Export → Advanced export options → Compact backup**. This v3 file requires a current reader and all media must be present. See [portable backups and rollback](PORTABLE_BACKUP.md).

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

No project migration is required. For rollback, [convert any compact file to standard v2 and verify it](PORTABLE_BACKUP.md) before switching builds. Stop the optional companion, return to the previous Studio build and open the verified copy. Existing Studio track and clip formats hold accepted content. Local plans remain unused by the previous build. Prior offline exports do not reproduce the new linear volume and pan automation support. Restore a pre-edit backup if you want the old mix as well as the old application.
