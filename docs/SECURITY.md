# Studio security and privacy audit

Source review for baseline `5487706` on 2026-12-08. Production scope is the static Studio artifact. The separate Express/Drizzle workspace is included in the dependency and interface review. Provider headers, account configuration, hosted infrastructure and production traffic require separate verification.

## Trust boundaries and safeguards

| Boundary | Existing behavior | Evidence |
| --- | --- | --- |
| App origin | Project metadata, recorded audio and imported samples are scoped to browser storage on the serving origin. Same-origin code runs with the page’s access to this data. | `src/lib/storage/db.ts`, `src/lib/settings.ts` |
| Imported JSON and audio | External project JSON receives size, shape, nesting, finite-number, identifier and base64 checks before migration or persistence. Missing legacy optional values retain migration defaults. File checks, decode failure handling and missing-source recovery protect project state. Current checks cover selected fields and resource budgets. | `src/lib/storage/importValidation.ts`, `src/lib/storage/performanceGuards.ts`, storage import/replacement tests |
| Media permissions | The browser owns microphone permission. The recorder obtains a stream on recording demand and stops owned tracks during teardown. Standard MIDI omits sysex. | `src/lib/audio/recorder.ts`, `src/lib/midi/midi.ts`, recorder lifecycle tests |
| Modules | The plugin host invokes bundled factories. Remote WAM loading fails closed and displays an explanation. AudioWorklet profiling is opt-in at build time. | `src/lib/plugins/host.ts`, `src/lib/plugins/wam-loader.ts` |
| Sharing and caching | The app creates downloads locally. A deliberate Share action may hand a file to the system share sheet. The service worker bypasses API paths, cross-origin requests and private media paths. Factory WAVs are the intended audio-cache exception. | `src/lib/share.ts`, `src/components/Header.tsx`, `public/sw.js` |
| Accounts, storage and billing | The studio has no login, paid tiers, project API, cloud storage, server-side authorization, or tenant schema. The separate API exposes a health response and uses default proxy trust. | `.replit`, `artifacts/api-server/src`, `lib/db/src/schema/index.ts`, [Free Product Policy](../FREE_PRODUCT_POLICY.md) |
| Dependencies | pnpm lockfile, minimum release age and explicit dependency build controls apply to workspace installation. Workspace overrides cover the reviewed `body-parser`, `path-to-regexp`, `qs` and `proxy-addr` versions. The API test verifies configured dependency behavior and health over loopback. | `pnpm-workspace.yaml`, `.github/workflows/release-verification.yml`, `artifacts/api-server/scripts/dependency-security.test.ts` |
| Operational data | API request logging retains route path, method and request ID while eliding the query string, and redacts authorization/cookie headers if present. Browser diagnostics and recovery downloads can contain local project details and should be shared deliberately. | `artifacts/api-server/src/app.ts`, `artifacts/api-server/src/lib/logger.ts`, Studio error recovery UI |

## Dependency audit

The baseline pnpm 10.34.5 workspace audit returned 80 findings (12 critical, 38 high, 24 moderate and 6 low). Critical paths were primarily in the Orval generator and included a promotional-tooling `cross-spawn` path. The production-only workspace audit returned three findings through `lib/api-zod` and the API artifact. Those production paths are outside the Studio package’s listed production dependencies. Vite also bundles some packages declared as development dependencies, so a production-only package-manager audit does not establish browser bundle exposure.

| Production dependency path | Severity | Patched release |
| --- | --- | --- |
| `lib/api-zod > zod` | High | Zod `4.6.6`. Scope the major upgrade to the API Zod package first and verify its generated schema and health route. [Advisory](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5) |
| `artifacts/api-server > express > body-parser` | High | `body-parser` `2.4.0` for the installed 2.x line. [Advisory](https://github.com/advisories/GHSA-27r3-jxmh-p828) |
| `artifacts/api-server > express > qs` | Moderate | `qs` `6.16.1`. [Advisory](https://github.com/advisories/GHSA-6pq8-jhm2-2vcw) |

Both Express transitive dependencies already have workspace overrides. Refresh the lockfile for any dependency updates and rerun the full and production-only workspace audits, API tests, browser bundle and build checks before release. Orval and promotional tooling require a wider compatibility pass.

## Open hardening items

| Priority | Finding and scope | Acceptance evidence |
| --- | --- | --- |
| High before adding cloud or external plugins | Same-origin script access would expose local projects. The checked-in static host configuration has no verified Content Security Policy, frame-embedding policy, Permissions Policy or transport security configuration. Provider defaults were outside this source audit. | Record actual headers on the deployed origin, apply compatible policies at the host as needed, and run static routes, downloads, service-worker updates, microphone, MIDI and worklet checks against a staging deployment. |
| High before exposing dev infrastructure | Studio Vite dev and preview bind broadly when run through the package scripts and allow any host. This is separate from the configured static product deploy. | Bind local verification to loopback. Qualify the exact dev proxy/host requirements before adding an allowlist or exposing preview outside trusted environments. |
| High for project availability | Separate tabs can modify the same local project. Site-data clearing, profile isolation, storage pressure and service-worker/browser behavior can affect availability. | Exercise conflicting sessions and browser storage failure on disposable profiles. Preserve both revisions via explicit conflict handling and verify portable backups including media. |
| Medium for imported content | Parsed import structure is bounded, but JSON parse and large base64/media processing can still consume memory. Selected structure checks are narrower than a full cross-reference, field-range and decoded-audio budget check. | Verify invalid imports preserve current project and existing saves. Add representative largest-valid and invalid media fixtures while measuring long tasks and memory under supported device budgets. |
| Medium before adding protected API data | Separate Express middleware currently enables general CORS and parses bodies globally. The only route is public health. Authentication, tenant scoping, authorization, CSRF decision, upload constraints and audit requirements need a new design when protected endpoints exist. | Introduce origin and route-specific controls with authorization and tenant isolation tests before exposing project data. Establish backup/restore and migration rollback for any database target. |
| Medium for release accuracy | The Trust & Privacy dialog makes absolute local/offline statements. Current behavior includes ordinary application fetches, lazy assets and explicit system sharing of user-selected files. | Document same-origin requests, first-use connectivity requirements and explicit outbound sharing accurately. Verify these states under online and offline conditions. |

Future cloud sync and shared sessions require opt-in accounts that preserve anonymous local editing and export. The minimum design is authenticated project membership, isolated project and asset authorization, expiring share grants, revision and revocation handling, validated media, and an explicit retention policy. An isolated third-party plugin design needs a reviewed execution boundary, explicit user trust, pinned artifacts and audio-node lifecycle tests before activation. See [Studio architecture](STUDIO_ARCHITECTURE.md) and [Release checklist](RELEASE_CHECKLIST.md).
