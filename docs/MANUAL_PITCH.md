# Vocal Lab manual pitch editor

## Edit a take

1. In **Advanced** mode select a vocal track in **Vocal Lab**. On phones open the vocal track's **Instrument** tab. Open **Vocal pitch · Cleanup** and choose a take.
2. Choose **Manual pitch editor** and **Analyze pitch**. The blue line shows pitch measured from the source file. Gaps indicate unvoiced frames. Each shaded area marks a detected note. The brighter area is selected.
3. Drag a note up or down or use **Measured note** and **Target note**. A red line indicates the requested target. An asterisk in the list marks an edit. With the graph focused, Left and Right select notes, Up and Down move a semitone and Delete or Backspace clears the selected target.
4. To change only part of a note, enter **Edit start** and **Edit end** in seconds from the beginning of the original file. Press Enter or leave the field to confirm. Each range stays within one measured note. Times use 10 ms steps and each edit needs at least 60 ms. Repeat on other notes.
5. Use **Render preview**. Compare **Original** with **Pitch edited**. Listen especially for changes at the two ends of each edit. A changed target or range invalidates the preview.
6. Choose **Add muted take track** to retain the result, then save. Mute the source and unmute the edited track to hear it in the mix. **Undo added take** removes the copy. Ordinary undo and redo also apply.

The editor previews the entire forward source. The new muted track retains the selected clip's arrangement position, trims, fades and reverse setting. The source stays intact. Closing this panel, changing takes or leaving the editor discards the temporary target list. Saved edits are rendered audio. To change them later, start from the original take.

## Processing limits

- One dry singing voice, mono or stereo. Background music, simultaneous voices, strong vibrato and slides can confuse the tracker or split a note. No microphone permission, network request or extra live audio clock is required for processing.
- The existing YIN analyzer runs in the offline worker with 10 ms hops and a 65–1,000 Hz search range. The chart shows measured frames with up to 1.5 seconds of context on each side. Unvoiced gaps and sustained pitch changes divide the take. A partial final frame stays dry.
- Each note accepts one span and one integer target within 12 semitones of the nearest measured note. The worker shifts the selected span's median toward the target using the existing pitch-synchronous overlap-add renderer. It preserves small pitch movements and blends the edges back to the source. A change of 1.5 cents or less is skipped. Larger shifts can change the timbre. There is no live correction or formant control here.
- The existing six-million-sample work budget covers 125 seconds mono or 62.5 seconds stereo at 48 kHz. Studio decodes to that rate before analysis. Edited takes use 32-bit float WAV, preserving decoded samples outside the selected ranges. The original file and any different source encoding or sample rate remain available on the original track.

## Controlled verification

The [source generator](../artifacts/studio/tests/helpers/pitch-recording.ts) builds three harmonic tones with small periodic pitch movement and two pauses. Compare the [24-bit source](evidence/manual-pitch/original.wav) with the [32-bit float edit](evidence/manual-pitch/edited.wav). Both are synthetic listening fixtures. These tests do not establish sound quality for a particular singer or device.

Chrome 159.0.8154.112 on Windows rendered a 96,000-frame take, recovered it from IndexedDB and a compact backup, then exported it in isolation as a 48 kHz 24-bit WAV. Interpolated positive zero crossings in three steady 200 ms intervals gave these [measurements](evidence/manual-pitch/signal.json).

| Selected time in source | Original Hz | Requested Hz | Restored take Hz | Mix export Hz |
| --- | ---: | ---: | ---: | ---: |
| 0.10–0.48 s | 219.971 | 261.626 | 261.366 | 261.377 |
| 0.80–1.20 s | 261.593 | 233.082 | 232.919 | 232.932 |
| Third note untouched | 195.961 | — | 195.961 | 195.968 |

The restored source was byte-identical. All 58,560 decoded mono samples outside the two edits matched exactly. The isolated mix includes the clip envelope and master processing. Independent signal tests cover stereo phase, a connected note change, silence, partial frames, invalid targets and edit order.

The [desktop](evidence/manual-pitch/manual-1480.png), [390 × 844](evidence/manual-pitch/manual-390.png) and [320 × 568](evidence/manual-pitch/manual-320.png) captures show the running application. The browser checks cover keyboard selection, pointer drag, numeric validation, touch selection, preview invalidation, undo, redo and rendering on both compact layouts. The phone checks use Chrome emulation. Native Safari and physical mobile hardware remain unqualified by this test.

From `artifacts/studio`, run the focused checks below. Set `STUDIO_MANUAL_EVIDENCE` to a fresh output directory before running Playwright to write the screenshots, generated WAVs and measurements.

```sh
pnpm run typecheck
pnpm exec tsx --test scripts/manual-pitch.test.ts scripts/vocal-pitch.test.ts scripts/vocal-cleanup.test.ts
pnpm exec playwright test manual-pitch.spec.ts vocal-cleanup.spec.ts vocal-pitch-production.spec.ts
```

## Rollback

There is no project schema, reader version or IndexedDB change. Before reverting, save a compact backup with media and verify both audio clips. A previous release with float WAV playback can use the rendered track as ordinary audio. Keep the unedited original and local media intact.
