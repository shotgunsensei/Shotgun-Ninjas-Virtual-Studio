# Find and audition a recorded instrument · 4.6.0-rc.18

## Current candidate · keyboard search

Find Neon Keys by name, TX81Z, FM, Last Train or Night Shift. One Shogun Grand entry covers Lite, Studio and Reference. Its preview still uses Studio. See [keyboard operation](KEYBOARD_FIDELITY.md). The archived gallery screenshots below predate this addition.

## In the Studio

Choose Advanced → Sound Vault → Browse Sound Vault catalog. On a phone choose Menu → Sound Vault. Set Content type to Playable instruments for the bank list. Search by instrument, performance, mix, playing technique or recording credit. Try “Jetty”, “solo violin spiccato”, “Cedar nylon”, “clarinet Shade Path”, “hammer releases” or “Conga”. Search is local and ignores case and combining accents.

A matching row has a dry preview, a button that opens the matching instrument and a favorite star. Open the pack for source credits, offline management, a dry or processed mix, and the option to add it with an editable study. The search index holds one entry for all three Shogun Grand profiles. Its listening example uses Studio. The key, tempo and genre filters for loops and scores do not assign a fixed musical key or tempo to a playable instrument.

Collect stores a name and a reference to the bank in local Vault preferences. The collection can also contain the usual sounds. Use View to retrieve favorites, recent previews and insertions, or a collection. Removing an entry from a collection preserves downloads and saved projects. A previous browser version ignores unfamiliar bank IDs. Cache keys, recording ownership and project format are unchanged.

[Desktop result](evidence/discovery/search-1480.png) · [Small phone result](evidence/discovery/search-320.png)

## Listening on the public site

The [instrument gallery](https://shotgunninjas.studio/#instrument-gallery) presents the 15 non-piano studies in six families. The separate piano section compares Glass Steps using the VCSL and Salamander recordings. Switch between Dry and Mixed and press Play to start either excerpt. The preview uses the existing six-second FLACs and stored waveform measurements. Opening the gallery alone transfers no recordings. A change of performance cancels the previous audition. A missing file reports an error. Studio still requires an explicit instrument insertion.

[Desktop](evidence/discovery/showcase-1480.png) · [390 × 844](evidence/discovery/showcase-390.png) · [320 × 568](evidence/discovery/showcase-320.png)

## Inventory and checks

The [index](../artifacts/studio/src/lib/creative/bankIndex.ts) combines four individual banks, four fretted, four bowed and five wind banks. It adds no samples. The 17 entries are separate from 45 melodic preset entries, 19 sound packs, 49 original Vault recipes, 498 Vault audio files, 25 genre scores and seven reference projects. These inventories overlap. Do not sum them as a total of independent assets. The [source audit](evidence/hand/pcm-audit.md) includes stereo and mono relationships across existing deliveries.

Run bank-index.spec.ts and instrument-showcase.spec.ts with fresh STUDIO_DISCOVERY_REPORT and STUDIO_SHOWCASE_REPORT folders for the screenshots. Run the Vault, public entry, recorded mix, audition, Forge, hand and Shogun regressions. The browser checks include silent browsing, switching between versions, recoverable media failure, 320-pixel controls, collection persistence, focus on the selected instrument and keyboard activation. The first local development suite lost the Forge dialog during a concurrent source edit. All 27 cases passed on the subsequent run against settled files.

After release verify the complete public manifest and the previous generation with verify-publication.mjs. Then run check-live-editor.mjs with that JSON. The live check includes a title search, a saved star and playback of Quarry Walk on the public site. Use isolated profiles. Roll back to the previous verified static deployment and retained assets without clearing Studio preferences, local projects or cached media.
