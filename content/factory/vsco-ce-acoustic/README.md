# VSCO 2 CE acoustic pack

The review pins 36 original recorded WAVs from Versilian Studios’ VSCO 2 Community Edition. The clarinet has 24 staccato takes over MIDI notes 48–85. The contrabass has 12 pizzicato takes over MIDI notes 28–39. Each mapped pitch pairs two distinct recorded velocity layers with two alternating takes. The SFZ mappings use concert pitch, play the original one-shot tails, and leave source dynamics intact. The reviewed lower-register contrabass set omits the upstream E1 files because of pitch instability in its softer attacks. [Original WAV terms](https://versilian-studios.com/vsco-community/) · [Pinned readme](https://github.com/sgossner/VSCO-2-CE/blob/440300901dfe9275fd84e0b7763af1f8443ae62e/Readme.txt)

1. Run `node scripts/stage-factory-samples.mjs --fetch-missing content/factory/vsco-ce-acoustic/reviewed-source.json <new-stage-directory>` from the repo root. Choose an output directory outside the repository.
2. Run `pnpm --filter @workspace/studio run build:staged-sfz <stage-directory>`.
3. In Studio, select a melodic track and open **Import SF2 or SFZ**. Choose `clarinet-staccato.sfz` or `contrabass-pizzicato.sfz`, then select the containing stage directory so Studio can locate `audio/`.

The acoustic pack stays separate from the built-in instrument list. Preserve `ATTRIBUTION.txt`, `MANIFEST.json`, and `licenses/` when sharing a copy. This edition uses the original raw WAV release and original Studio mappings. The upstream request to keep raw samples free is reflected in the pack’s free distribution.
