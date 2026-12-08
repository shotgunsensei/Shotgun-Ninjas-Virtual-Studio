# Changelog

## Unreleased

- Cleared the remaining four moderate and two low workspace dependency advisories. Updated Orval, esbuild, Fast Copy, the Tailwind Typography selector parser, and Babel. Both dependency audits report zero advisories.
- Updated Orval, cross-spawn, Vite and their affected workspace dependency paths. The workspace audit now reports zero critical and high findings.
- Updated the production API and database dependency paths to patched Zod, body-parser and qs releases. The production-only dependency audit reports zero advisories.
- Leaving Studio stops playback, clears transport schedules and count-in timers, and releases recording resources. Reopening starts a fresh transport session on the same project.
- Playback stops immediately while a recording finishes. Repeated Stop requests finalize the take once, and the recorded duration ends at the Stop request.
- Project save and recovery writes queue audio fingerprints one at a time. A failed read can retry on the same audio blob.
- Export shows the actual loading and mixdown phases, plus measured encoding progress. Cancelling an in-flight native mixdown prevents encoding and delivery of its output.
- Unimplemented automation targets and signal-follow modulation controls show their limits while saved settings remain readable.
- Documented the Studio architecture, feature coverage, sample provenance, security review, benchmarks, and release gates.

The existing public release history is available from the Studio's `/changelog` page.
