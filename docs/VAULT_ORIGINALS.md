# Studio Originals

**[Local versions and scores · rc.3](LOCAL_VERSIONS.md)** — The separate genre index contains 25 editable arrangements. Parts, key changes, previews and project copies are excluded from the asset count.

Open **Sound Vault → Browse Sound Vault catalog**. Choose **Studio Originals** in Sound source to browse without the recorded collections. Type a group name and choose **Audio loops** to find the three matching parts. Insert each at the same position on the timeline. Their two bars follow the project tempo.

| Search | Feel | Original tempo and key | Parts |
| --- | --- | --- | --- |
| Porch | Lo-fi | 88 BPM, C major | Pocket drums, bass steps and synth keys |
| Relay | House | 126 BPM, E minor | Pulse drums, bass and synth keys |
| Copper | Country rock | 112 BPM, G major | Backbeat, walking bass and guitar double stops |
| Velvet | Neo soul | 80 BPM, Bb major | Swing and ghost notes, bass and rolled ninth chords |
| Quarry | Trap | 148 BPM, C# minor | Half-time clap and fast hats, sub bass and a bell motif |
| Summit | Cinematic | 96 BPM, A minor | Rising tom pattern, low ostinato and sustained strings |
| Estuary | Afro house | 116 BPM, D minor | Cross rhythm, syncopated bass and synth guitar |
| Ember | Blues | 96 BPM, A major | Shuffle drums, bass and a synth tine reply |

Eight groups of three parts account for 24 loops. The three standalone loops are Switchyard break (drum and bass, 172 BPM), Neon conduit (techno, 132 BPM, F minor) and Rain on paper (ambient, 76 BPM, D minor). Neon conduit runs for four beats. All other authored loops run for eight.

- **Add to project** renders the chosen loop into a local audio clip. **Download** gives you the original WAV at its authored tempo and key.
- **Add as MIDI** brings the written score into the project at the playhead. Change the notes, kit or instrument. The synth used to render the WAV and the Studio instrument on the MIDI track can sound different. Pitched notes honor the transpose control, while drum hits keep their pad assignments.
- The preview tempo setting only affects auditioning. Both insertion choices follow the project tempo. Stop playback before adding a MIDI loop that extends beyond the song. Undo removes the new track and any added bars together.
- The MIDI option covers all 27 synthesized loops. Recorded files have their own attribution, playback and insertion paths. No recorded file is transcribed or altered by this command.

## Inventory and rights

The [authored list](../artifacts/studio/src/lib/creative/vault.ts) contains **49 recipes**. These comprise 27 synthesized audio loops, 10 synthesized one-shots, four MIDI drum patterns, three MIDI melodies, three MIDI chord progressions, one instrument preset and one effect preset. The [separate delivery inventory](evidence/qualification/inventory.json) includes 498 Vault audio files (493 samples and five loops) and excludes these generated recipes. Audio previews, editable views of a loop, transpositions and tempo changes never increase the count.

Shotgun Ninjas Productions supplies these original scores and synthesis recipes under the existing Studio Originals [CC0-1.0 designation](https://creativecommons.org/publicdomain/zero/1.0/). Audio comes from deterministic oscillator, envelope, filter and seeded noise calculations. No samples, external performances, models, voice likenesses or third-party datasets enter the rendering process.

## Verification

Run `pnpm --filter @workspace/studio run build:vault <external-directory>` with a fresh directory outside the repository. The builder emits a manifest and content-addressed audio, MIDI, preset and preview files. It also checks canonical hashes without naming metadata. Generated audio is built on demand in the browser. The offline build is verification material and is excluded from deployment.

The current qualification evaluated the 49 recipes directly in Node.js 24.19.0. All 49 canonical file hashes were distinct. All 37 synthesized audio payloads contained finite, non-silent samples at their authored tempos. All 27 loops produced MIDI note events. The download hashes below use the ordinary files with their metadata.

### Earlier verification of 43 recipes

The previous 1.3 run on OperatorOS produced two identical sets of 55 files. All 24 prior payload and preview files and all 19 existing identifiers were preserved. The earlier manifest SHA-256 was `4068c4bfa67b4c4a3cc70c5df5e6cacac95e749a27c2694c512c550793c170e7`. The builder retains the 1.3 edition label. Use content hashes to distinguish revisions.

The audio checks cover exact duration, finite PCM, clean boundaries, unique canonical downloads and summed peak levels with all three parts playing. Tests cover each group's source BPM plus 76, 128 and 172 BPM. The four new groups' summed absolute peaks ranged from 0.496 to 0.887 over those tempos. The tests also check note timing, velocity, pitched transposition and unchanged drum mapping. These measurements do not establish listening quality on every device.

On OperatorOS, Chrome previewed and stopped all 24 additions through Sound Vault. The master meter registered a signal on each preview. No WAV requests or page errors occurred. A separate check inserted all 21 synthesized loops as MIDI at 117 BPM with transpose set to +3. Undo, redo, save and reload retained all 358 note events with no audio clips.

## Current download fingerprints

| Asset ID | Kind | SHA-256 |
| --- | --- | --- |
| `sub-kick` | one-shot | `49a197eddb8edd97417cd91da4598cae6e4550d0a413874098e4ed520b79dbe6` |
| `wire-snare` | one-shot | `5cd5fdee26b99e314081977b40fe0cc623a70b15966ccfcba8127d478ffba1a4` |
| `short-hat` | one-shot | `b53f33ab61636bd1119e8f512799e55e3843c7e9dc7d28d70d43b0e2f2ed4fa5` |
| `back-room` | drum-pattern | `6890df79cbdf0cd78687f3b74d6c242fbdc7ad22522ea611e3d7bae7e6699bd0` |
| `signal-house` | drum-pattern | `00e94f15f0edbfa63b4d63538b95621ccd83b733aa85d0a619a6c2e77a39e12b` |
| `bluelight-motif` | melody | `4acf987136a033a85c31d938a449745a88044454d38db39406d2a3966452079a` |
| `paper-lanterns` | chords | `550f7d4361d4437e0ec5e970b766114d7c8b804b94c6a365a65020d2484b89d9` |
| `soft-circuit` | instrument | `c7979893912896b71426e3d71b47ee24e4cf5dbe5b90c7c29d155c655ab7acee` |
| `edge-warmth` | effect | `cfd5c7d70fee648fcb25a821032db6e1745084706471412ae178937a7c45d160` |
| `switchyard-break` | audio-loop | `480d329378e10aefb08afce9040abe473a819aff7aaa76f0e5ccb7326f976e8d` |
| `neon-conduit` | audio-loop | `ec83b1c40a853025c18905a82db707f86039ef2c743d61451b731d810a6a64cd` |
| `rain-on-paper` | audio-loop | `63e7691858066ea5173e18137daae75735e4018e19db95961f3d562f856c1df3` |
| `pressure-lift` | one-shot | `a6acf6a58d38ac404d2a1d52aa3e23a2e4ce83f650412c733de5d6754d3ada18` |
| `porch-pocket` | audio-loop | `d996d90437a56ccc1a61be5246bbb5f8d93f14cf20479e6f7ce3d3e6830a9e1f` |
| `porch-steps` | audio-loop | `09479b4b7ec9150a23ba01f7abd9f72af40098126e6bd6d61774a7e3a68d5eab` |
| `porch-glass` | audio-loop | `3e696f23bb5aa318069bc8fedc6d1314e381c4187f94fd9a37d6f8838da7cbad` |
| `relay-pulse` | audio-loop | `d3b1c8eb779d15d669e20d75b404cf9f0bd35a678494c2d39f67cd2f768e30b1` |
| `relay-current` | audio-loop | `ae4d7647541c1445a4a4ab5e9b988e768f062a70d2db7388f74e293695746d6f` |
| `relay-sparks` | audio-loop | `c5455b37695aa44c39b83af9ecdf0063ede28f0a32e5473ca37ff2d9a7b00fe5` |
| `copper-backbeat` | audio-loop | `13328be0f812a014d19458dac609efcdc0401d118e3965e1133a6b0f70ed9603` |
| `copper-walk` | audio-loop | `f19d86f43ada1993d2af755f3b19aefd596be76cba6c9e1be388ccce1533ae96` |
| `copper-twang` | audio-loop | `9a6bd1fbcf206daf8d2838e91b5e2a6d477959476d94abdac88d76208c7102c6` |
| `velvet-pocket` | audio-loop | `fddd215e5da1d0c37c217600db22293b71a449a671a2d049ef45862168a07058` |
| `velvet-glide` | audio-loop | `b3b6224a221d331b703e78dee57d8c23dc4afaa16fce87495d6b3b71ee848497` |
| `velvet-voicings` | audio-loop | `5086ce1cd3cb8471e8214546ef3dccefad86666ca38487996872f3e2366f8f45` |
| `quarry-rolls` | audio-loop | `e22723b1448c1018563f04710b26fe9983422dcc67437704a8e82c847fa9b206` |
| `quarry-floor` | audio-loop | `66b3eae34ee3609476ba2c932a92724113142c1ae7ef019f7d12fa83a3ca0670` |
| `quarry-lights` | audio-loop | `03a5df359e2fa7dab2ae0c7b5a4ced6f24d6ad2d482b105bf88d38879229095a` |
| `summit-march` | audio-loop | `41210c504af70622a6cf227494dbe4e55f3020d001e596d0a5a9b113ece88ad4` |
| `summit-drones` | audio-loop | `80a6dee2aa7d73bd28affe977c91c9db24d254cca9fec186691b55a673d688d0` |
| `summit-strings` | audio-loop | `248e3677cb5643262df2fe1a6392638d76b33ee95b90d6a2c966c0765ab3c449` |
| `estuary-rhythm` | audio-loop | `93cc62da1b15dd4d0f36307dd69e7d7ebbd9a323bf0f12585acb1ee23e0a3d2b` |
| `estuary-tide` | audio-loop | `25ffd602e1ea5b382fb8536922b43e325422f977c116fee265abbff1fa9d041f` |
| `estuary-spray` | audio-loop | `f04a4e09c6b9878cac0f11c6b7dbe8eff663e2cc6fe8f8ad36d43638f83f15fd` |
| `ember-shuffle` | audio-loop | `525c1a444742b99471e59ce216f4409d4dac7ecf1b7e3da2743e37c260329b94` |
| `ember-walk` | audio-loop | `dc0e8ec969d15c87e4bcb6f37989363170ecc3d009079abe957f1c99d44a1a17` |
| `ember-reply` | audio-loop | `9a83eabbcabc5da02c3cbe67d2142efc3a7ca4b0053ada93e22ed2f6dc3cc21b` |
| `courtyard-clap` | one-shot | `3efb6c76140a1b444b2a287371d3e3f6d4a98f15f358470545442c6b362959f8` |
| `foil-open-hat` | one-shot | `79703555e8df58e63e7af7ea4ad73c1f824f77a9e897f4123481266ef93a1cc1` |
| `cedar-floor-tom` | one-shot | `f79a7556a95efb50f0aa30f63e0be094ee05c59db49df8998efb8c20f1f09814` |
| `resin-rack-tom` | one-shot | `e6d71cae0941588982d89e65996d4f80a28fb1fc9082261031ea06400a8fb8de` |
| `bronze-strike` | one-shot | `27f8bded8cdf2e35899934c4bf41cac2e948caff103ba2a3ffa1da5696ccd0bc` |
| `gravity-fall` | one-shot | `cef5d90b0d0c95e21e9ce5244687db78019f5520cafbfc6fefbcfd8dc7274aa5` |
| `runway-fill` | drum-pattern | `861a055cb4db2dca0b026ff470f0701ce89f2867916359bae575f8ed0590367e` |
| `slipstream-fill` | drum-pattern | `f27d0b7e47b5e653ab314fa785f97c26e13f326513103dbd4b09bf92e5bcc758` |
| `porcelain-arc` | melody | `9b1712fec4db138b515c2a7935ae8913022df9dacfdb6c90e884de8a8bcd633d` |
| `tower-answer` | melody | `9404b3386eef6aedae8bacc68465b4c6a44b68b879bde030fb7467ae69d6ea2a` |
| `service-road` | chords | `81cc784f2acd00a317dae192e292e40a91a1d82b0486c0ae4edbd5b3fe2e1f17` |
| `ridge-tension` | chords | `20cda816c7d58a1a33b3d6441fa1fe1f0593bf9db6552d16d7ff9444cfabe283` |
