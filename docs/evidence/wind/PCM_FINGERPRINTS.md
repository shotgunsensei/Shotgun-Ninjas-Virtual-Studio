# Wind release PCM fingerprints

The [audit](pcm-fingerprints.json) joins the nine primary audio catalogs by their delivered file SHA-256. Each row has its [shipping manifest](../../../artifacts/studio/public) index, source path, license identifier, byte hashes and decoded PCM fingerprints. The `columns` array defines the row order. The pair list identifies both sides of every match.

The 1,589 shipped files total 400,441,218 bytes. They have 1,589 different delivery PCM fingerprints. The verified original bytes yield **1,555 distinct pre-edit PCM fingerprints**. Exactly 34 source pairs match, all Cedar Nylon and Sound Vault Spanish Classical. Both full interleaved PCM32 and peak-normalized mono PCM16 produce those same pairs. There are 1,091 files outside Vault and 1,057 of those have source PCM absent from Vault.

These counts include loops and sampled synthesizers. They cannot establish the number of independently recorded performances. Edits, pitch shifts, resampling and other transforms can change both fingerprints. The scope excludes archive mirrors, previews, MIDI studies, alternate mixes and kit assignments.

## Reproduce

Run `python scripts/check-studio-pcm.py` at the repository root. It checks all shipped byte hashes against their manifests, reconstructs both match sets from archived fingerprints and verifies the canonical audit hash. The standard library suffices for this check.

Add `--decode` to re-decode all shipped files and compare the PCM fingerprints. For a fully independent rerun use the command below with local folders for the exact upstream editions named by each manifest. The verifier checks each original byte hash before decoding. It has no network step. The original measurement used Python 3.13.15, NumPy 2.5.5, SoundFile 0.14.0 and libsndfile 1.2.2.

```sh
python scripts/check-studio-pcm.py \
  --source afterglow=../originals/afterglow \
  --source shogun=../originals/salamander \
  --source forge=../originals/muldjord \
  --source bass=../originals/black-and-blue \
  --source clean=../originals/fsbs \
  --source nylon=../originals/spanish-classical \
  --source bow=../originals/vsco-ce \
  --source wind=../originals/vsco-ce
```

The Afterglow directory holds the original WAVs under their bare filenames. Each other root preserves the relative paths in its manifest. Factory VCSL, Vault and Acoustic carry the original WAV bytes directly. To write a fresh report to an unused path, append `--output new-audit.json` to the full command.
