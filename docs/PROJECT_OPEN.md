# Explicit project selection · 4.6.0-rc.20

This local candidate starts at rc.19 commit `855373c`. The public rc.17 build and the unmodified rc.19 source both returned to Cyber Dojo Demo when a user opened a saved Window Lines copy with automatic restore disabled. The same saved copy opened correctly with the setting enabled.

## Selection and recovery

**Load → Open**, the Projects sidebar, backup import, **New project** and **Save as** all reset the editor. They pass the chosen local ID through that reset on the current history entry. Startup consumes the ID and restores the prior history state before reading the project. A second tab may change the shared last-project pointer without changing this selection.

Ordinary refresh and cold launch still follow **Settings → Project → Restore last project on launch**. Saving a reference copy leaves the current song open. If preservation fails before replacement, the original edit stays open. If the target disappears, the editor reports it. No media or project document is embedded in navigation state. There is no database version change.

## Reproduction and evidence

1. Open Advanced Studio in a fresh profile. Turn automatic restoration off. Save **01 Window Lines** separately from Sound Vault and select it in **Load**.
2. Verify the title and 146 BPM, rename it, increase tempo to 147 BPM, save and refresh. Expect the normal starter. Reopen the renamed copy and verify 147 BPM. Repeat with automatic restore on and expect the edited copy on refresh.
3. On the production build wait for offline readiness before disconnecting. Reopen the edited local song and check its media. Import the Field Notes backup, save a separate copy, make a new project with a specific default tempo and reopen the copy from Projects.
4. Run [project-open.spec.ts](../artifacts/studio/tests/project-open.spec.ts) on source and static builds. Run [revision-safety.spec.ts](../artifacts/studio/tests/revision-safety.spec.ts) with the real IndexedDB implementation and two tabs. Force a preservation failure and verify that unsaved work remains available.

On Windows Chrome, the first two-case run against rc.19 failed with restoration off and passed with it on. After the repair the three project-open and six revision-safety cases passed. The two reference-session checks and three sidebar routing checks also passed. Keep device acceptance separate from browser automation.

## Rollback

Keep a backup with media. Restore the previous verified static build and retained assets at the same origin after active playback and recording stop. Leave IndexedDB and local preferences intact. On earlier builds enable automatic restore before opening a saved project and verify its name and tempo.
