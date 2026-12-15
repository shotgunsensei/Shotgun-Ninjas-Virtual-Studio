# Portable Studio backups

## Compatibility and rollback

The compact format is an opt-in download. It changes neither IndexedDB nor a saved project. Existing v1 and v2 files continue to open through **Load**. **Export project + samples** and the Basic **Download project backup (JSON)** still write v2. A v2 file embeds the whole recording at every split and can be considerably larger.

Keep a v2 copy before sharing with someone who uses an earlier build. To roll back a v3 file, open it with a Studio build that supports compact backups, verify the recording and save locally. Use **Export project + samples** and reopen that v2 file to verify the copy before changing builds. Older readers reject version 3. If a v2 export exceeds 150 MiB, retain both the current reader and compact file, then prepare smaller project copies for earlier builds. A project-only export omits audio and cannot replace a full backup.

## Make a compact copy

Choose **Export → Advanced export options → Compact backup**. Each distinct in-memory audio source is stored once. This saves the most space after splitting a recording. All offsets, trims, sample assignments and original audio remain editable. Downloaded files retain the .snproj.json extension. To check a backup, use **Load**, inspect the import summary, then confirm. Import assigns a new project ID. Existing saved projects are preserved.

## Format

Version 3 uses minified JSON with a file-local source table. Integer media references address that table directly. A recording, sample or Chop Lab take can reuse the same immutable Blob. Equal filenames, byte lengths or database keys alone never cause deduplication. The importer checks references, encoded data, byte lengths and a checksum for accidental media corruption. This checksum does not authenticate the sender. Each imported project owns its media keys, and related regions within one track share their restored source.

There is no cloud dependency, migration or automatic conversion. The 150 MiB import ceiling includes all UTF-8 metadata and encoded media. Studio also checks the size of audio that the restored project would write to local storage. Multiple regions on one track count once per source. Independent tracks, sample library items and Chop Lab own separate media keys. If their combined audio would exceed 150 MiB, Studio rejects the file before writing any audio. The Studio project schema version remains independent of the file format version.

## Verification on OperatorOS

In Chrome, `tests/compact-backup.spec.ts` split a generated four-second mono WAV into eight regions. The test disconnected the network, downloaded the compact backup, restored it under a new project ID, deleted the original and reopened the copy from IndexedDB. All eight offsets and the WAV SHA-256 survived. The compact file measured 522,259 bytes against 4,121,092 bytes for v2, a reduction of 87.3% on this split-heavy fixture. Savings depend on how often the same source is reused.

A separate check used the previous release's parser and migration code at `e3e73f7` with an in-memory storage adapter. The older reader rejected v3 and successfully opened a v2 copy exported from the compact restore. The 384,044-byte WAV, eight regions and all offsets matched the original v2 fixture.
