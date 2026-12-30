# Native Safari touch persistence

The [rc.17 device evidence](STUDIO_QUALIFICATION.md#simulator-evidence-after-the-independent-control) separates two failures. One simulator reached playback but delivered no input to either the standalone HTML field or the Studio title. The other produced no click on the blank starter. Neither run reached Save.

## Establish simulator readiness

On [rc.22 desktop Safari](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/actions/runs/52645257237/job/162917354154) the two tabs saw the same saved project, track and revision 1. Both updates passed. The [initial iOS 18 job](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/actions/runs/52645257237/job/162917354145) booted but stayed on the home screen through the MobileSafari launch deadline. It made no Studio requests. The [iOS 26.5 job](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/actions/runs/52645257237/job/162917354095) passed the plain click, saw no input and timed out preparing the onboarding tap. No Studio tap was recorded.

The simulator now opens a blank page served on the runner's loopback address. Its script must acknowledge a fresh URL before the first SafariDriver session. A definite host-startup rejection can still trigger only one new attempt, with a different URL. An old acknowledgement cannot satisfy the next launch. This page loads no editor code, service worker or project. Desktop Safari skips this step.

In the report, check `simulator.launchMs` for the time through acknowledgement. Check `simulator.lastPreparation` for the phase and step when a tap stalls, then `touchTargets` for gestures actually attempted. In `simulator.typing[].observed`, `keyboard` counts trusted key, composition start and beforeinput events without recording individual keys. The independent HTML field and the Studio title must each receive trusted input and the exact expected text. Key counts cannot qualify a rename. [WebKit issue 322938](https://bugs.webkit.org/show_bug.cgi?id=322938) describes a related failure on iOS. The counters distinguish missing keys from keys that reached the field without editing it.

## When this diagnostic runs

Only the first failure pattern qualifies. SafariDriver must accept Send Keys for the independent field and the first Studio title attempt, in order. Every observation must show focus, the original value and no input events. Both waits must time out at their own assertions. Partial entry, lost focus, a rejected command or a failed starter cannot trigger this diagnostic.

The original title error is always rethrown. The job fails, rename fails and the required Save and two-tab checks stay blocked. A successful named-project run follows its existing path.

## Reading the evidence

Open `result.json` from the workflow artifact `studio-native-safari-ios-18` or `studio-native-safari-ios`. Check `simulator.typing` and then `simulator.touchPersistence`. An absent diagnostic means the guarded path did not run. Its own `passed`, `phase` and optional `error` describe only the following sequence.

1. Read the selected drum track and its first bar. Toggle the first kick step in tab A, press Save and require “Project saved”. Open the same Studio in a second tab and confirm the edited pattern under the previous worker.
2. Publish the test update. Verify A is still on its original document before consenting. Use Save and reload, confirm the new document, worker and entry script, and check the entire edited bar.
3. Check that B retains the previous document and pattern under the new worker. Toggle the second snare step there. With autosave off and no separate Save, use Save and reload in B. Confirm the new document, worker, entry script and twice-edited bar. A must retain its updated document.

All taps in this sequence require WebDriver touch actions. The grid edits and manual Save must each produce trusted touchstart, touchend and click events. No script enters text, fires a replacement click or writes project data.

Each entry in `grids` encodes 16 kick, 16 snare and 16 hat steps in that order. The track ID must stay the same. Compare `editedA`, `openedB`, `updatedA` and `pendingB` with `expectedA`, then `editedB` and `updatedB` with `expectedB`. Each expectation flips exactly one bit of the preceding verified bar. The probe checks this bar only.

## Diagnose the second tab

The rc.20 iOS 18.6 run acknowledged Save, then timed out waiting for the saved drum track. A screenshot showed the welcome dialog in B. That alone does not identify what happened to the stored project.

The [rc.22 iOS 18.6 retry](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/actions/runs/52645257237/job/162921775403) reached playback. Neither field received text. In the separate touch trial, A acknowledged the changed kick and contained the saved record at revision 1. SafariDriver's New Window opened B at the same origin with a different track, no settings marker, no onboarding flag and no last project or Save pointer. This observation cannot establish that A lost a project.

On simulators the harness now uses a single touch on a test link in A to open the same origin's `/studio` in a new tab. The link keeps its opener in this local fixture. Neither tab reads the other tab's window. Desktop still exercises New Window where supported. See `recovery.navigation` for the actual path. A mismatch still fails the check, even if the extra read at `recovery.recheckedA` shows the original saved record. No retry opens a substitute tab.

### Linked-tab evidence at 3a894a1

The [iOS 18.6 job](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/actions/runs/52648241804/job/162927274743) failed native text entry. The standalone input saw 19 trusted keydown, keypress and keyup events each. The Studio title saw 23 of each. Both kept focus, received zero beforeinput or input events and retained their initial values.

The separate touch-only sequence passed. The link opened B with the same marker, project, track and revision 1 as A. The first-bar comparison retained the kick edit through A's update. B stayed on its previous document until consent, added a snare and retained both edits after Save and reload. This verifies the linked-tab path on that simulator. The independent New Window result above, native rename and physical acceptance remain open.

The [iOS 26.5 simulator](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/actions/runs/52648241804/job/162927274848) delivered 19 of each key event to the plain field with no text change. The driver found the starter, then timed out before scrolling or sending the tap. The next harness combines locating the button, centering it, two hit tests 180 ms apart and registering the first-click observer into one page command. Only a stable, uncovered point is eligible. The separate WebDriver touch, trusted first click and visible coach remain mandatory.

The native harness now checks both the named and touch-only flows. It places a random marker in local storage on the test setup page. It never copies that marker or the project to B. In the workflow report, compare `recovery.savedA` and `recovery.openedB` before looking at the rendered title or drum grid.

| Observation | Interpretation |
| --- | --- |
| Different origin or missing marker | The test could not establish shared local settings. Check the tab origin and browser profile. |
| Restore disabled | The ordinary launch preference prevents automatic reopening. |
| Database missing or inaccessible | Inspect storage availability in that tab. An empty profile stays empty. |
| Missing last project pointer, saved record or revision | The browser did not expose a complete saved selection. Check the failing tab and the recorded Save metadata. |
| Same project and revision, but onboarding appears | Investigate startup selection and the rendered workspace. |
| Matching metadata and no onboarding | Continue with the mandatory title or full grid assertion and both update consents. |

The probe counts the project key without reading its media or project body. It records the selected drum track when available. A mismatched revision reports a failure even if two different projects have the same visible name. Missing evidence cannot establish data loss.

The first Linux WebKit run left an empty database listed after an aborted open in a clean profile. The probe now uses the database list first and reports an unavailable list as a failed diagnostic. The second run verified the empty list before and after the read. Linux WebKit does not qualify native iOS.

## Verification scope

In one full built-browser run Firefox timed out in `linked.setViewportSize` during popup navigation. The test now sets the phone viewport on the browser context before any tab opens and verifies the actual dimensions of A and both new tabs. The original 60-second deadline and the empty-profile control remain in place. Six consecutive Firefox runs passed without retries.

Linux WebKit passed both tab-opening paths and all three worker upgrades. Three other project tests failed on the temporary profile. Two reported errors saving binary files and one timed out importing a project. A separate blank page reproduced the binary write failure. With a persistent profile the blank page saved the file and Studio imported the project. The offline indicator stayed hidden in one Open trial and the other timed out later reopening the edited copy. Keep these limitations separate from [native iOS](STUDIO_QUALIFICATION.md) and the [earlier WebKit storage checks](PROJECT_OPEN.md#offline-readiness-and-upgrades).

From `artifacts/studio`, run `pnpm exec tsx --test scripts/safari-session.test.ts`. Run `project-open.spec.ts` in development and on the static build. At 390 × 844 the test sets up A once, saves a changed kick and checks the saved record, selected track and kick in both a direct tab and a linked tab. It also checks an independent empty browser profile. A passing diagnostic cannot qualify title entry, establish the cause of stalled input or qualify physical iPhones.
