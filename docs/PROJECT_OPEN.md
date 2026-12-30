# Explicit project selection · 4.6.0-rc.20

## Upgrading from an archived client

A local rehearsal with the verified rc.23 files and the rc.24 build at `4a75c8e` exposed a stale assertion in [pwa-upgrade.spec.ts](../artifacts/studio/tests/pwa-upgrade.spec.ts). Chrome and Firefox each timed out waiting for the second tab to switch to A. In the Chrome diagnostic, the project list already held a separate saved demo in B before A saved its blank project under a new name. The shared last-project key still named A after B reloaded. The landing page opened A, including after it accepted the update.

Use `STUDIO_PREVIOUS_PUBLIC_DIR` with the complete predecessor, including `studio-build.json`. The client accepting the update determines what it can preserve. Through rc.19 the first upgrade can only follow the shared save. From rc.20 the test names and saves B first, saves A last, then requires each tab to keep its own project. A new demo must fail this comparison. In the restore-off case, save A then B, edit B and update separately. Verify the previous entry while B is still open and the ordinary launch preference after another reload. Dismiss the old release notes on the landing page before accepting its update.

This local candidate starts at rc.19 commit `855373c`. The public rc.17 build and the unmodified rc.19 source both returned to Cyber Dojo Demo when a user opened a saved Window Lines copy with automatic restore disabled. The same saved copy opened correctly with the setting enabled.

## Selection and recovery

**Load → Open**, the Projects sidebar, backup import, **New project** and **Save as** all reset the editor. They pass the chosen local ID through that reset on the current history entry. Startup consumes the ID and restores the prior history state before reading the project. A second tab may change the shared last-project pointer without changing this selection.

Ordinary refresh and cold launch still follow **Settings → Project → Restore last project on launch**. Saving a reference copy leaves the current song open. If preservation fails before replacement, the original edit stays open. If the target disappears, the editor reports it. No media or project document is embedded in navigation state. There is no database version change.

The update prompt also restarts Studio. **Save and reload** saves pending edits first. For a clean project it checks the saved key without reading any media or writing over another tab's work. It checks the open project and revision again before requesting the one-use selection. An untouched, unsaved starter has no saved key. An older client cannot pass this selection to the new version on its first upgrade.

## Reproduction and evidence

1. Open Advanced Studio in a fresh profile. Turn automatic restoration off. Save **01 Window Lines** separately from Sound Vault and select it in **Load**.
2. Verify the title and 146 BPM, rename it, increase tempo to 147 BPM, save and refresh. Expect the normal starter. Reopen the renamed copy and verify 147 BPM. Repeat with automatic restore on and expect the edited copy on refresh.
3. On the production build wait for offline readiness before disconnecting. Reopen the edited local song and check its media. Import the Field Notes backup, save a separate copy, make a new project with a specific default tempo and reopen the copy from Projects.
4. Run [project-open.spec.ts](../artifacts/studio/tests/project-open.spec.ts) on source and static builds. Run [revision-safety.spec.ts](../artifacts/studio/tests/revision-safety.spec.ts) with the real IndexedDB implementation and two tabs. Force a preservation failure and verify that unsaved work remains available.
5. Run [pwa-upgrade.spec.ts](../artifacts/studio/tests/pwa-upgrade.spec.ts) with two generations of the built client. Turn off launch restore and autosave. Save A then B, edit B and accept the update separately in each tab. Confirm that A still shows A, B shows its latest edit and another ordinary reload starts the demo.

On Windows Chrome, the first two-case run against rc.19 failed with restoration off and passed with it on. After the repair the three project-open and six revision-safety cases passed. The two reference-session checks and three sidebar routing checks also passed. The initial update test returned the demo in both tabs. After the update repair, all six project-opening and update cases passed in each of Chrome and Firefox on Windows. Keep device acceptance separate from browser automation.

## Offline readiness and upgrades

On the first rc.20 build, deleting both cached startup pages left the Offline check mark visible after another check. Linux Playwright WebKit also reproduced a storage failure outside Studio. A temporary profile could cache a response but failed to store a Blob in IndexedDB. A persistent profile stored the Blob but returned no cache entries after successful writes. Disconnecting the static host in that profile produced an HTTP 503. These observations are specific to the test environment.

The active worker now checks the same HTML fallback used during offline navigation. It checks the entry JavaScript and CSS even when the resource timeline omits them. A newly written chunk must pass a matching cache read and content-type check. An absent file prevents the badge. The existing sequential installation and limit of three active backfill requests remain. Later eviction is still possible.

All three new worker tests failed against the prior implementation. All fourteen worker tests passed after the repair. On the built Chrome fixture, deleting both pages hid the badge on the next check, an online reload repaired it, and the editor reopened after disconnection. This does not make unavailable browser storage durable.

On a separate local origin, the archived rc.17 landing page showed its release notes after two tabs had upgraded to rc.20. The rehearsal now checks and dismisses that dialog via its Close button before accepting the upgrade. Both Chrome and Firefox passed the three-tab scenario. The old launcher retains its own version's behavior until the update completes.

## Rollback

Keep a backup with media. Restore the previous verified static build and retained assets at the same origin after active playback and recording stop. Leave IndexedDB and local preferences intact. On earlier builds enable automatic restore before opening a saved project and verify its name and tempo.
