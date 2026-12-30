# Studio 4.6 · Publication and recovery evidence

## Local candidate · eleven inventories

The [updated inventory](evidence/qualification/inventory.json) adds the keys delivery manifest. [Keyboard verification](KEYBOARD_QUALIFICATION.md) distinguishes local build results from published receipts. Retain prior generation assets and repeat the public verifier against the actual merge after publication.

[rc.24 on Replit](STUDIO_QUALIFICATION.md#december-30--rc24-on-replit) was built from the exact GitHub merge. The retained digest matches rc.23. Use the active digest in [the rc.24 receipt](evidence/rc24/publication.json) when verifying the next release.

The [rc.23 verification](STUDIO_QUALIFICATION.md#december-30--rc23-on-replit) applies the rc.19 procedure to the deployed tree. Run the gallery and editor in separate tabs of one clean browser context per profile. A failed tab creation leaves the probe incomplete, even when the editor already exported audio.

## What changed

The older publication check compared current and retained scripts, the Sound Vault catalog, selected notices, demos, sessions and the more recent packs. It did not compare all older sample files at the public origin. The [extended verifier](../artifacts/studio/scripts/verify-publication.mjs) includes the eleven delivery inventories, demos, session files and accompanying credits at the specified merge. It accepts a Windows line-ending change only if normalization recovers the precise tracked text. Binary files have no such conversion. The production comparison uses SHA-256. An identity change during verification fails the check.

| Scope | Evidence |
|---|---|
| Library | [1,749 delivered audio files](evidence/qualification/inventory.json) totaling 415,543,918 bytes, including 498 Vault files |
| Source comparison | [1,715 distinct full-source PCM fingerprints](evidence/qualification/inventory.json) including the [keyboard extension](evidence/keys/pcm.json) with [overlap evidence](evidence/hand/pcm-audit.md) for nylon and conga |
| Demonstrations | 40 demo files, including different mixes of the same performance |
| Other public checks | 59 session and metadata files including manifests and notices |
| Release scope | 1,848 files in those folders, plus the active and retained JavaScript and CSS manifests and every listed bundle |

The count includes recorded loops and sampled synthesizers. It excludes MIDI parts, downloads that mirror existing packs and alternate preset settings. Neither the file nor fingerprint count determines the number of unique performances. See the [recording licenses](SAMPLE_LICENSES.md), [original recipes](VAULT_ORIGINALS.md) and [instrument workflow](INSTRUMENT_DISCOVERY.md).

## Reproduce

In a clean checkout containing the release merge, run the following with a fresh evidence directory. The manifest digest is the active SHA-256 of the previously verified publication. The Replit synchronization revision may differ from the GitHub merge. Confirm clean status, ancestry and matching tracked trees before publication. Run the two Node checks after publication, without another deployment in progress.

```sh
python scripts/instrument-inventory.py
pnpm verify:release
node artifacts/studio/scripts/verify-publication.mjs 4.6.0-rc.19 "$GITHUB_MERGE" "$REPLIT_SHA" "$PRIOR_DIGEST" > publication.json
node artifacts/studio/scripts/check-live-editor.mjs publication.json public-browser
```

Compare the inventory output as JSON to the checked-in record. Run the full byte check on an unmetered connection. It requests all recordings from the public origin with up to four reads in parallel. No personal browser profile or user recording is required. This work runs outside the client. The browser probe separately exercises the shipped app and samples requested on demand. Attach the resulting build date, two SHAs, checksums, native workflow and failures to the release pull request.

## Evidence and open limits

The [rc.16 production receipt](evidence/rc16/publication.json), [browser results](evidence/rc16/public-browser.json) and [export screen](evidence/rc16/Ceiling.png) precede this expanded file check. The [13-second stereo FLAC](evidence/rc16/Jetty.json) reached [−6.21 dBTP](evidence/rc16/measured-jetty.json) with a −6 dBTP ceiling by independent 16× reconstruction. This is one public browser export. See [signal fixtures and supported paths](TRUE_PEAK.md).

The [native touch diagnostic](SAFARI_TOUCH.md) distinguishes a stalled keyboard path from actual save and update behavior. A failed rename cannot produce a green result. [Physical device and audio qualification](STUDIO_QUALIFICATION.md) is separate. See the [capacity report](evidence/discovery/CAPACITY.md) for Windows Chrome controls and emulation.

No release in this qualification step changes a project schema or starts a hosted service. For rollback restore the previous verified static release at the same origin with its retained files, do not interrupt a live tab, and keep backups and local media. Verify both generations of assets again. Follow [older reader precautions](STUDIO_QUALIFICATION.md#project-protection-and-rollback) before reopening a copy in an older client.
