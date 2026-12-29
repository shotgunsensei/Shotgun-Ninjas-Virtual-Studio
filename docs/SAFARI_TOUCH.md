# Native Safari touch persistence

The [rc.17 device evidence](STUDIO_QUALIFICATION.md#simulator-evidence-after-the-independent-control) separates two failures. One simulator reached playback but delivered no input to either the standalone HTML field or the Studio title. The other produced no click on the blank starter. Neither run reached Save.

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

From `artifacts/studio`, run `pnpm exec tsx --test scripts/safari-session.test.ts`. Run `project-open.spec.ts` in development and on the static build. The new test uses a 390 × 844 viewport, saves a changed kick, compares the project and track after opening a second tab and checks an independent empty browser profile. It passed locally on Chrome and on the Chrome and Firefox static builds. A passing diagnostic cannot qualify title entry, establish the cause of stalled input or qualify physical iPhones.
