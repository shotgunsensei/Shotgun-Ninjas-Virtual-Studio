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

## Verification scope

From `artifacts/studio`, run `pnpm exec tsx --test scripts/safari-session.test.ts`. All 16 local checks passed, including the timeout guard, trusted gesture and full-bar comparison cases. Both Safari scripts passed Node syntax checks. Native execution of this diagnostic remains unverified. A passing diagnostic cannot qualify title entry, establish the cause of the stalled input or qualify physical iPhones.
