# Recorded instrument mixes · 4.6.0-rc.7

## Listen, add and edit

In Advanced Studio, enable audio and open Sound Vault → Browse Sound Vault catalog. Expand Shogun Grand or Forge Room. **Track sound** starts dry. Choose the other entry to hear the same six-second passage through a mix. The piano preview uses the Studio profile. Lite has fewer recordings. Compare the mixes at comfortable playback levels. Preview follows the master and uses the project audio clock. It downloads one verified excerpt on demand. A preview needs a connection unless the browser has retained it. Installing the playable pack does not install these excerpts.

| Instrument | Optional group | Insert order |
|---|---|---|
| Shogun Grand | Blue Lantern v1 | 26 Hz high-pass, −2.5 dB at 310 Hz, +2 dB high shelf from 5.1 kHz |
| Forge Room | Backline v1 | +2 dB shelf at 86 Hz, −3 dB at 460 Hz, 45% parallel compressor at −26 dB and 3.5∶1 |

Stop playback before adding. Add the instrument alone or with the study MIDI. Each treated instrument routes through its own group. In Mix Chamber open **Settings → Inserts** for the group. Change a parameter, press Enter to commit, or Escape to keep its old value. Use the sliders icon to open a floating editor. Bypass individual slots or route the track directly to Master. The existing group routing supports order, automation and export. Undoing the original insertion removes the group, track and project sample copies together. Existing loaded or restored projects never pick up new settings automatically.

The filter plot reads the active biquad response, including phase when summing wet and dry. The horizontal axis is logarithmic from 20 Hz to 20 kHz. The trace clips at ±22 dB and stops at the device Nyquist limit. Max is the largest value on the plotted frequency grid. The compressor shows its wet detector's reduction in dB before blending, with a 24 dB meter range. Idle means the corresponding live processor is unavailable. Bypass removes the curve. These displays read no microphone input, allocate no additional audio nodes and stop reading when hidden.

### Preview against a running arrangement

For a reviewed Vault recording, use **Fit preview and insert** if its tempo differs from the project. For Studio Originals audio loops choose Preview at project tempo. A matching whole-beat loop joins the current transport position after decoding and follows wraps, including a shorter project loop. Pause or stop ends an aligned audition. The confirmation reads “Playing on the project grid.” Other previews play independently. Audio already inserted stays at its rendered speed. This is a constant-tempo feature.

## Reproduce and roll back

1. Set `STUDIO_MIX_REPORT` to an empty output directory. From the Studio package run `pnpm exec playwright test tests/recorded-mix.spec.ts --workers=1`. Keep the full WAVs outside the checkout.
2. From the repository root use `python scripts/stage-mix-previews.py OUTPUT_DIRECTORY` with NumPy and soundfile. The script selects six seconds from each full WAV, applies a short end fade and writes stereo FLAC, sizes, SHA-256 digests and waveform peaks. These four excerpts represent two original studies. They add no new sampled instruments or recordings to the inventory.
3. Keep the [piano credits](SHOGUN_GRAND.md) and [drum credits](FORGE_ROOM.md) with redistributed material. The source notices and changes also appear in both downloadable manifests. Test preview integrity and failure with `mix-audition.spec.ts` and active-clock looping with `vault-sync.spec.ts`. The release verifier compares the four public previews byte for byte.
4. To roll back, restore rc.6 with its retained assets at the existing origin. Preserve browser storage. Back up with samples included. These instrument chains use existing project group and insert schemas. The dry instrument remains playable without the new preview files. Older readers still need the [schema 13 precautions](CLIP_AND_SIDECHAIN.md) for other processing.

## Signal evidence

The [piano](evidence/rc7/piano.json) and [kit](evidence/rc7/drums.json) reports use full study exports on Windows Chrome. RMS differences are measured in integer PCM16 sample units across both channels. Compare the wet export to the same group bypassed, then compare bypass to the direct path. Dither or render variability can change the last digits. Both mixes survived undo, redo, save and compact reopen. Both filter probes returned zero dB at a fully dry setting. A separate steady oscillator into the kit group produced −13.33 dB wet reduction. Do not interpret this as the drum performance’s gain reduction.

| Mix | Measured center | Wet vs bypass RMS | Bypass vs direct RMS | Absolute peak |
|---|---:|---:|---:|---:|
| Blue Lantern | −2.50 dB | 247.76 | 0.194 | 7,368 |
| Backline | −3.00 dB | 495.81 | 0.187 | 14,171 |

[Blue Lantern browser](evidence/rc7/piano-browser.png) · [Backline browser](evidence/rc7/drums-browser.png) · [Piano test boost](evidence/rc7/piano-eq.png) · [Kit test boost](evidence/rc7/drums-eq.png). Both floating views show the temporary +6 dB test edit. The reports use the restored cuts. Each preview carries a source credit and link to the full corresponding bank manifest. Musical listening acceptance remains open.

[rc.6 clean endurance](evidence/rc6/clean-128.json) used 128 voices, zero enabled channel compressors and zero live synth layers in Chrome 159.0.8154.112 on Windows. Dense Mix selected 80 ms base latency, 48 kHz and a reported quantum of 768 frames. In 600.041 wall seconds the context advanced 600.064 seconds. All 3,000 spectrum probes contained 128 signals. Transport errors and reported underruns were both zero. The largest long task was 103 ms. JS heap peaked at 148,783,915 bytes, excluding native audio allocations. This does not establish device or loaded DSP capacity.

## Device evidence

[rc.6 Safari jobs](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/actions/runs/50224739637) passed desktop Safari. The current iPhone simulator stopped at the independent Tap control document. The iOS 18 simulator reported a session connection timeout, then delivered only pointerdown and touchstart to the plain button before timing out in Studio onboarding. Both iPhone jobs failed. These runs cannot qualify physical iOS or exclude an application issue.
