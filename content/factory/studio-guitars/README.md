# Guitar and bass intake

These are separate, local SFZ imports. Choose a melodic track, select **Import SF2 or SFZ**, select one generated SFZ, then choose its containing folder including `audio/`. Keep the manifest, credits, and license evidence alongside the unmodified recordings. Audition every key range and layer on speakers and headphones before considering a public release.

| Mapping | Sounding MIDI range | Recorded roots | Recorded velocity layers | Takes per layer | WAVs |
| --- | --- | ---: | --- | ---: | ---: |
| Spanish classical guitar | 40–83 | 38 | One, velocities 1–127 | 1 | 38 |
| Growlybass | 25–63 | 9 | pp and f, velocities 1–75 and 76–127 | 2 | 36 |
| Emilyguitar | 37–86 | 13 | p and f, velocities 1–75 and 76–127 | 2 | 52 |

The mappings use scientific pitch (MIDI 60 = C4). The bass filenames are octave-transposing. The `a2` files sound A1. Pitch checks excluded the sharpest low fortissimo attacks. The nylon-string selection stays within E2–B5. Pitch-shifted playback between sampled roots, the three preview WAVs, and repeated takes do not add instruments. The electric mappings cycle two takes at each dynamic. These selections omit key noises, extra articulations, randomization, and the upstream velocity curves. They use a 250 ms note-off release and let sustained notes decay naturally without looping.

## Rights and source editions

[FreePats](https://freepats.zenvoid.org/Guitar/acoustic-guitar.html) identifies Roberto’s Spanish classical guitar SFZ WAV edition dated 2019-06-18 as CC0. The archive contains the creator’s readme and the CC0 text. The exact archive digest is in [the review](reviewed-spanish.json).

[Karoryfer](https://shop.karoryfer.com/pages/free-samples) lists both electric instruments under CC0. The independently pinned [Growlybass license](https://github.com/sfzinstruments/karoryfer.growlybass/blob/4f483268fc66b5a6d5781d421c0d11b8d08d3fc6/LICENSE) and [Emilyguitar license](https://github.com/sfzinstruments/karoryfer.emilyguitar/blob/b4920dc662fd9cad6dcaccdeecffdd91c8725d8c/LICENSE) match [the included text](LICENSE.txt) byte for byte. [The review](reviewed-source.json) links each recording to its grant, source URL, byte length, and SHA-256. The generated SFZ files use Studio’s own mappings.

## Rebuild on Windows

Run in PowerShell from the checkout with pnpm 10 and 7-Zip installed. Choose a fresh parent folder outside Git. The FreePats download is a 7z archive. Check its digest before extraction. The electric pack uses the existing HTTPS intake directly.

```powershell
$ErrorActionPreference = "Stop"
$parent = Join-Path $env:TEMP ("studio-guitars-" + [guid]::NewGuid())
New-Item -ItemType Directory -Path $parent | Out-Null
$review = "content/factory/studio-guitars"
$archive = Join-Path $parent "SpanishClassicalGuitar-SFZ-20190618.7z"
Invoke-WebRequest -Uri "https://freepats.zenvoid.org/Guitar/SpanishClassicalGuitar/SpanishClassicalGuitar-SFZ-20190618.7z" -OutFile $archive -MaximumRedirection 0 -TimeoutSec 60
if ((Get-FileHash -LiteralPath $archive).Hash -ne "ef2fb7de0cc0ab561c4ebc28494f3fc2962596e4f32f16d6c96b8a385c7c098b") { throw "Archive digest mismatch" }
& "$env:ProgramFiles/7-Zip/7z.exe" x $archive "-o$parent"
if ($LASTEXITCODE) { throw "Archive extraction failed" }
$source = Join-Path $parent "SpanishClassicalGuitar-SFZ-20190618"
Copy-Item "$review/reviewed-spanish.json" $source
node scripts/stage-factory-samples.mjs "$source/reviewed-spanish.json" "$parent/freepats-stage"
if ($LASTEXITCODE) { throw "FreePats verification failed" }
node scripts/stage-factory-samples.mjs --fetch-missing "$review/reviewed-source.json" "$parent/karoryfer-stage"
if ($LASTEXITCODE) { throw "Karoryfer verification failed" }
foreach ($pack in "freepats-stage", "karoryfer-stage") {
  pnpm --filter @workspace/studio run build:staged-sfz --held-notes "$parent/$pack"
  if ($LASTEXITCODE) { throw "SFZ build failed" }
}
$env:STUDIO_TEST_GUITAR_STAGE = $parent
pnpm --filter @workspace/studio test staged-guitars.spec.ts
```

For the offline comparison, first [stage VSCO CE](../vsco-ce-acoustic/README.md). Then run `node content/factory/studio-guitars/verify.mjs <guitar-stage-parent> <VSCO-stage-directory>`. This checks original WAV hashes, exact PCM duplicates across all three collections, and key and velocity coverage. It compares two 250 ms windows starting 100 ms and 350 ms into each guitar recording against the expected period at A4 = 440 Hz. Normalized autocorrelation must reach 0.85 within 25 cents. This is a tuning check around a known pitch. It does not establish perceptual quality or detect every processed copy.

The opt-in browser test imports all three mappings, measures one root per instrument at velocities 50 and 108, and checks that voices release. It exercises repeated notes on both electric instruments. Independent listening, device latency, and public distribution remain open.
