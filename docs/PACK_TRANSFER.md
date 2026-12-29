# Recorded instrument transfer

Opening Sound Vault reads the catalog and cache metadata. Only a requested pack enters the instrument transfer path in `artifacts/studio/src/lib/creative/shogun.ts`. This change keeps the existing cache names, asset hashes, SFZ mappings and project format. Reverting the transfer change leaves completed downloads readable.

## Cold install and offline verification

The serial installer at `c73d9ed4ee27e8e8d2bc47682fddd517c9f8bdff` waited for every cache check, network request, SHA-256 digest and cache write before starting the next take. The new reader overlaps a small number of independent fetches and digests. One consumer writes to Cache Storage and decodes in manifest order.

Chrome 159.0.8154.112 on Windows, one Playwright worker, local Vite server, service workers blocked. Each fresh browser context installed Hollow Five and verified it again. The fixture delayed each real FLAC fetch by 60 ms before localhost dispatch, with 120 ms on the first file to exercise reordered completion. The timer covers the install call through its final cache write. It excludes page startup and project insertion.

| Layout | Serial cold | Concurrent cold | Serial warm | Concurrent warm | Peak concurrent requests before → after |
| --- | ---: | ---: | ---: | ---: | ---: |
| Desktop 1480 × 940 | 7193 ms | 1866 ms | 64 ms | 37 ms | 1 → 4 |
| Emulated touch 390 × 844 | 6879 ms | 3471 ms | 61 ms | 38 ms | 1 → 2 |

Each run stored exactly 104 distinct FLACs totaling 2,894,092 encoded bytes, advanced 104 progress steps in order and issued zero warm network requests. The project remained unchanged. The instrument reports 31,200,000 decoded PCM bytes at 48 kHz. Keep offline stores compressed files. Adding the instrument triggers decoding.

These are single controlled comparisons. Production latency, throughput, physical phone performance, total process memory and hardware audio continuity require separate measurements. See [measured results](evidence/pack-transfer.json).

## Ownership, budgets and recovery

The wide desktop check sets zero touch points explicitly. Headless Chrome on a Windows desktop reported ten touch points even with touch emulation disabled. The second wide check models that device. Across the three simulated input profiles, Chrome fetched 104 distinct takes on each cold install and zero on each warm check. Peak request counts were four on the non-touch desktop and two on both the touch desktop and phone. The byte checks cover the same wide-screen distinction and a narrow non-touch window. Runtime limits are unchanged.

- Desktop allows four pending takes and 1 MiB of declared encoded payload. Touch input, coarse pointers, viewports up to 1024 px and Data Saver reduce those limits to two takes and 512 KiB. The reservation covers the item in use as well as completed reads waiting behind it. Temporary browser buffers, cache storage and decoded PCM are separate.
- Each cache hit and fetch must have the declared byte count and SHA-256. A bad cache entry is removed and retried. Network failure or a checksum error cancels sibling reads. The failed operation drains pending readers before releasing ownership. Committed files survive so the next request can verify and reuse them.
- A single owner covers install, verify, add and removal. Another operation receives an actionable error immediately. Browsers with Web Locks also enforce ownership across participating same-origin tabs. Other browsers enforce it within the current tab.
- Only one take is decoded and encoded at a time. The existing 96 MiB decoded instrument check and 96 kHz device rate guard still apply. Progress, project identity, load revision, transport state and cancellation are checked during insertion. Only a fully imported bank can commit the track and samples.
- Cancellation can leave an already-started verified cache write on disk. No project track or sample edit is committed on cancellation. A resumed transfer can use that file.

## Qualification on this branch

Studio typechecking and all four Python checks below passed. The seven transfer tests passed. All 19 delivery, recorded mix and visual checks passed across the main run and focused piano rerun. The initial interruption check anchored its locator to the hidden Add piano button during a busy transfer. The rerun used the persistent Resource profile selector and proved that corruption of the third entry retained two verified takes, then fetched exactly the 25 missing Lite files and 37 additional Studio files. The optional workspace tour captured nine screens while playing.

## Reproduce

From `artifacts/studio` run with a free `STUDIO_TEST_PORT` and optionally set `STUDIO_PACK_REPORT` to a fresh evidence directory. The two timing tests also attach JSON to Playwright. The suite checks exact request counts and concurrency without a wall-clock pass threshold.

```sh
pnpm run typecheck
pnpm exec playwright test pack-transfer.spec.ts --workers=1
pnpm exec playwright test bow.spec.ts fret.spec.ts forge-room.spec.ts shogun.spec.ts recorded-mix.spec.ts mix-audition.spec.ts studio-visual.spec.ts --workers=1
```

For the serial comparison, copy the timing tests onto the pinned baseline and expect a peak of one. Set `STUDIO_GALLERY` to include the optional workspace tour. The transfer tests cover same-origin ownership, partial resume, corrupted concurrent responses, stale insertion on reopening the same project, cancellation on the last take and both encoded byte bounds. The delivery suite covers offline save and portable restore, playback, exports and the relevant Studio controls.

Run the pinned asset checks from the repository root with the local verification dependencies.

```sh
python scripts/bow/verify.py --pitch
python scripts/fret/verify.py --pitch
python scripts/forge/verify.py
python scripts/shogun/verify.py artifacts/studio/public/demos/steinway.wav artifacts/studio/public/demos/shogun.wav
```

## One missing response

A combined local test initially reported Failed to fetch during the violin install. The supplied error did not identify a network cause. The installer now retries a rejected GET once after 150 ms when the browser reports online and the signal remains active. This happens inside the existing slot and memory reservation. HTTP errors, invalid sizes, corrupt content and user cancellation do not qualify for retry. A persistent transport error leaves the existing verified prefix available. The focused test injects the failed request and checks the exact attempt counts, HTTP 404, cancellation and persistent failure.
