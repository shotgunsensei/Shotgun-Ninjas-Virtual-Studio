# Pitched instrument freeze and thaw

## Backup and rollback

Freeze adds an optional inline archive of MIDI alongside the ordinary rendered audio clip. Write schema 14 only when that archive exists. Save a project version and sample-inclusive backup before using it. Older clients cannot safely interpret an active archive and must reject schema 14. Before returning to an earlier release, thaw each archive, save an independent sample-inclusive backup, verify the restored notes in a second profile and retain the WAV and original. Never clear IndexedDB during rollback. No changes to the database stores are required.

## Use

In Advanced → Tracks, stop playback and disarm the instrument. Open its options menu and choose **Freeze instrument · 24-bit**. Pitched MIDI-only tracks qualify. The command renders a 48 kHz stereo WAV before the mixer from the first clip through the last, keeping three seconds for releases. The usual volume, pan, inserts and routing stay live. While the print plays, scheduled notes and the instrument voice are dormant. Playing the keyboard can still load that voice. The recorded sound remains fixed at the original tempo. Thaw before changing tempo or instrument settings if the print should follow the change.

**Thaw instrument** brings the original MIDI back on the same track and keeps any newly added MIDI. An existing print goes to a separate muted audio lane, including edits to that clip. Moving the print to another track first leaves it on that track. Freeze and thaw each have one undo step. If the print is missing, thaw still recovers the notes. Normal relinking rules apply to missing original sample files.

This is a render using the native dry stem path. Synthesized voices can differ from live Tone approximations. The browser import limit of 50 MiB applies, approximately 179 seconds of material plus the release allowance. A silent, clipped, incomplete or superseded render cannot replace the score. Closing the track browser hides its cancel button until it is reopened. Whole effect-chain freezing and drum freezing remain open.

## Evidence

The [browser tests](../artifacts/studio/tests/freeze.spec.ts) exercise a cancelled take, concurrent edits, 24-bit print, local save and reopen, compact import, WAV signal, invalid dormant notes, an edited safety copy, undo and redo. The separate UI check starts the transport through the mixer and checks the live master signal while the melodic voice is absent. [One test run](evidence/pcm/freeze.json) records the restored notes, live allocation states, moved clip and exported peak. No hardware recording is involved.
