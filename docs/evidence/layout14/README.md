# Studio layout and playback checks · rc.14

Windows Chrome 159.0.8154.112. The [earlier run](before/metrics.json) used the rc.13 client from c73d9ed. The [updated run](after/metrics.json) used the rc.14 client from de3c28d. Both loaded the built Advanced editor with the default Cyber Dojo Demo in isolated profiles. The phone and tablet inputs are emulated. Open the PNG links to inspect the original pixels.

| Viewport | Before | After |
|---|---|---|
| 1920 × 1080 | [rc.13](before/1920x1080.png) | [rc.14](after/1920x1080.png) |
| 2560 × 1440 | [rc.13](before/2560x1440.png) | [rc.14](after/2560x1440.png) |
| 1366 × 768 | [rc.13](before/1366x768.png) | [rc.14](after/1366x768.png) |
| 1480 × 940 | [rc.13](before/1480x940.png) | [rc.14](after/1480x940.png) |
| 1024 × 768 | [rc.13](before/1024x768.png) | [rc.14](after/1024x768.png) |
| 390 × 844 | [rc.13](before/390x844.png) | [rc.14](after/390x844.png) |
| 320 × 568 | [rc.13](before/320x568.png) | [rc.14](after/320x568.png) |

The old four-bar timeline left unused width at 1366 and 1480 and clipped the section control at 1024. The first zoom now fits short arrangements to the pane. Zoom choices take precedence. Master output stays together at the right edge. With no saved layout a tall screen gets a deeper editor, capped at 420 px. The two phone sizes retain the existing single-panel design. Both builds showed zero document overflow and no unhandled page errors.

## During playback

Development browser test at 1440 × 1000. The transport remained active through the workspace sequence. Master analysis still requires stopped playback. Portable review remains file based.
- [Arrangement](tour/studio-workspace.png)
- [Mix Chamber](tour/console.png)
- [Vocal Lab](tour/vocals.png)
- [Amp Arsenal](tour/amp.png)
- [Beat Forge](tour/beat.png)
- [Master Forge](tour/master.png)
- [Sound Vault](tour/library.png)
- [Ninja Producer](tour/producer.png)
- [Dojo Sessions](tour/sessions.png)

## Reproduce

From the Studio package, build and run `node scripts/studio-gallery.mjs <output-directory>`. Run `pnpm exec playwright test studio-visual.spec.ts` with STUDIO_GALLERY pointing to another empty folder. The tests check section visibility, zoom reset and resize, MOD access at all five larger sizes, the tablet drawer, keyboard actions and transport continuity.

All 30 targeted browser cases passed with the tour enabled. This is functional and visual evidence only. It does not qualify hardware latency, real microphones or remote collaboration.
