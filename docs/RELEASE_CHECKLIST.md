# Studio Release Checklist

Use this checklist for the static Studio artifact. Its project and sample data belong to the browser origin. Keep the origin and project compatibility intact across deploys.

## Candidate verification

- Record the candidate SHA, base revision, Node/pnpm versions and browser. Run the workflow in `.github/workflows/release-verification.yml` against the reviewed candidate.
- Run `pnpm install --frozen-lockfile` and `pnpm verify:release`. The latter runs workspace type checks and builds, Studio unit tests, API security regressions and loopback health tests, reporter tests, the Select values guard, bundle budgets, source-browser workflows, and built static browser workflows. The workspace currently has no lint script.
- Run `pnpm test:post-merge` and `pnpm audit --json`. Review the affected package paths as well as browser bundle exposure. Check `pnpm audit --prod --json` for separately deployed runtime packages. Record advisory ownership and release disposition in [Security](SECURITY.md).
- Enable `STUDIO_PRODUCTION_TEST=1` and `STUDIO_LEARNING_SOAK=1` and run `pnpm --filter @workspace/studio run test:release` against a built artifact for the opt-in ten-minute production playback check. Run the scenario and hardware checks in [Performance benchmarks](PERFORMANCE_BENCHMARKS.md).
- Verify supported prior JSON and IndexedDB projects open with their media, playback, routing and editing intact. Save and re-open a disposable copy, then export project JSON and WAV and examine the files. Verify drafts after a reload. Use synthetic projects and fresh test profiles for destructive lifecycle checks.
- Verify `/`, `/studio`, `/changelog`, `/credits`, and `/press` directly and after reload. Missing assets and `/api/*` must return 404 from the static host. Test service-worker upgrade from the previous build and mixed-version tabs. Verify no console errors and no missing assets.
- Verify the free workflow end to end with a fresh profile. Review new bundled assets for redistribution permission, provenance, hashes, and credits. Check [Sample licenses](SAMPLE_LICENSES.md).
- Run the supported browser/device matrix with an actual output and microphone path. Record OS, browser version, sample rate, output/input devices, and pass/fail evidence.

## Deployment and rollback

1. Push only with authorization. Open a draft PR and attach evidence for the exact candidate. A verified change reaches production only through the reviewed integration and release process.
2. Publish `artifacts/studio/dist/public` using the Studio artifact build declared in `.replit`. Confirm the Studio domain, routes, cache policy and response headers on the deployed host. Keep API and database scaffolds out of this static deployment.
3. Preserve the prior verified artifact and its commit. If rollout fails, restore the prior artifact at the same origin, then verify routes, service-worker update and project recovery using a disposable profile. Never clear users' site data to roll back a deployment.
4. The reliability-foundation changes add no schema version, so compatibility rollback uses ordinary Git reverts and republishing. For later non-backward-compatible migrations, ship compatible readers before writers and verify old, new and restored copies before promotion. Use [Post-merge database safety](POST_MERGE_DATABASE_SAFETY.md) for any separately authorized server database migration.
