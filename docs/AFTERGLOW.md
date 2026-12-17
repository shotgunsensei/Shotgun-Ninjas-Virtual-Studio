# Afterglow · optional offline study

## Inside Studio

In Advanced, open Sound Vault, browse the catalog, expand the arrangements and instruments section and choose Upright piano or Cello spiccato. Add pack to project downloads just that instrument. Save a compact backup to take the audio offline. Each bank adds a playable track. The optional archive below still includes the two scores.

On a melodic track open Synth Lab. Choose Glass corridor, Gravity bass, Lantern strings or Late train. Adjust the two oscillators, balance, voices, detune, cutoff, resonance, glide, modulation destination, rate, depth and envelope. Preview C4 before applying. Applying renders eight finite samples in a worker. Reopen Synth Lab on the same track to edit the patch again. A legacy reader can play the saved zones but may discard unknown recipe data on resave. Keep a backup before moving between versions.

[Download the Afterglow archive](https://shotgunninjas.studio/downloads/afterglow-1.zip) (35,797,216 bytes). The editor and recordings stay outside the Studio loader and service worker precache. A listener must explicitly request the archive. Studio itself remains free, local and usable without it.

## Play and edit

Extract the archive first. Save the open song, choose Advanced in Studio, then open Load and select a compact project from Scores. Enable audio and play. Each project contains two tracks and sixteen one-bar MIDI clips. Edit individual notes, repeat a bar, mute a layer or replace the instrument using existing Studio controls.

| Project | Tempo | Notes | Form |
|---|---:|---:|---|
| Winter Lanterns | 104 BPM | 104 | Broken piano chords and short string answers |
| Midnight Shuffle | 126 BPM | 176 | Syncopated piano and alternating cello accents |

For sound design, open the included Afterglow HTML file locally in a modern desktop browser. Choose one of four starting sounds and render a C4 preview. Save the patch JSON to reopen settings here. Save Studio project to get eight finite multisamples and a four-bar editable phrase. This companion works independently of the existing in-app Synth Lab. The controls cover two waveform sources, unison spread, attack glide, a resonant low-pass filter, one modulation destination at a time and a five-stage amplitude envelope. Glide sweeps from a fixed interval at each attack. It does not connect consecutive notes. Higher keys shorten the sample. The longest root-key render is ten seconds.

## Inventory and rights

The [pinned VSCO 2 CE source](https://github.com/sgossner/VSCO-2-CE/tree/440300901dfe9275fd84e0b7763af1f8443ae62e) carries [CC0](https://github.com/sgossner/VSCO-2-CE/blob/440300901dfe9275fd84e0b7763af1f8443ae62e/LICENSE). Credit Versilian Studios LLC and Sam Gossner. Simon Dalzell of Ivy Audio recorded the upright piano. The archive retains their original attribution, mapping chart and license. The source and processed manifests record immutable file digests.

The 14 piano takes and 26 cello spiccato takes are 40 distinct recordings. The cello uses two velocity layers on 13 keys. MIDI velocity 81 switches to the louder layer. Gain is matched by pitch across both layers. Delivered audio is stereo 44.1 kHz PCM16 with a final fade and a maximum duration of six seconds. Source bytes were checked against the pinned Git objects before processing.

Both scores embed the same recordings for portability. The four synthesized studies use eight generated sample zones each. These repeated embeddings, mapped pitches, zones, note events and two scores do not change the 498-entry Sound Vault inventory.

## Verify

The ZIP SHA-256 is `0992a8beead6e6252696cff829aaba7c1742013d2b57a760084fb91e4ae55a44`. Run `python scripts/afterglow/verify.py` at the repository root. It checks the archive, source records, original notices, embedded media tables, WAV parameters, velocity coverage and editable note counts without network access or a model. [Editor source](../scripts/afterglow/Afterglow.html) is included for review.

In local Chrome, all four patches reopened and rendered eight non-silent zones each. The two scores and four generated Studio projects imported, produced live output and exported stereo WAV with signal in every bar and no clipped sample. Physical listening and playability across devices remain separate checks.
