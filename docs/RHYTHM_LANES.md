# Beat Forge rhythm lanes

Open **Euclidean rhythms** in the existing drum sequencer. Choose a lane, cycle length, hit count, rotation and accent count. The preview shows the current bank. A short blue bar is a normal hit, a tall bar is an accent and a low grey line is a rest. Keyboard users can open the disclosure with Enter and change each selection with the arrow keys.

**Replace** rewrites only the named lane across the displayed step range. The checkbox extends the edit to every bank of the current pattern. Undo restores the original notes, including microtiming, rolls and probability. Each lane is ordinary MIDI after application. Use the usual step editor to add individual flams, probability changes or extra retriggers. Save the project or choose **Pattern MIDI** to keep the result. The generator settings themselves are temporary.

## A five-step hat against a straight kick

Choose a two-bar pattern and the 1/16T grid. Select Hat, set Cycle to 5, Hits to 2, Rotate to 1 and Accents to 1. Select **All banks in this pattern** and apply. The accented hits fall on steps 2, 7, 12 and so on. Quieter hits fall on steps 5, 10, 15 and so on. This makes 19 hat hits across the 48 steps, ten of them accented. A kick on the first beat stays in place.

Cycle length ranges from 1 to 32 current grid steps. Rotation delays the complete cycle. Accents are distributed over occupied steps. The pattern starts at step 1 and continues through bank boundaries. It restarts when the clip loops. On imported patterns longer than 4,096 steps, use successive banks to bound the work of one edit. The phase stays aligned across banks.

## Checks

From `artifacts/studio` run `pnpm exec tsx --test scripts/rhythm-lane.test.ts scripts/midi-export.test.ts` and `pnpm exec playwright test rhythm-lane.spec.ts drum-pattern-editing.spec.ts --workers=1`.

Unit coverage checks every valid combination of cycle length, hit count and accent count, rotation, even spacing, partial final steps, triplets and the equivalence of separate banks to a full-lane write. The browser fixture checks keyboard access, an individual bank, undo and redo, a whole-pattern edit, actual MIDI velocities, compact project restoration, all 20 scheduled attacks and signal above 0.003 peak amplitude inside each disjoint 50 ms attack window of the decoded WAV. The earlier 128-step fixture also checks final-bank editing and retriggers.

There is no new project schema, dependency, background scheduler or audio route. Reverting the UI and generator leaves already-written notes playable in older versions.
