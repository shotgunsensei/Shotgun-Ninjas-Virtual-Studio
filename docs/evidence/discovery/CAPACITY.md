# Short reference sessions · capacity measurements

All trials ran one at a time on a Windows desktop with an i9-10900X and 64 GiB of RAM in installed Chrome 159. The phone and tablet settings use emulated touch on this same machine. The harness imports a generated project at 1440 × 980 and resizes before unlocking audio. The 1024-pixel width uses the inline mixer. The 390-pixel width uses the phone drawer. Import timings do not qualify the phone file picker.

[Machine-readable results](capacity.json) include source manifests, voice allocation, touch and mixer checks, reported audio quantum, memory observations, main-thread timing and export digests. See [the five desktop playback runs](../rc15/capacity.json) for the earlier desktop control.

## Playback on rc.17

Each recording is a four-second mono tone at a distinct frequency. Playback uses the Dense latency preference, two looping bars and no synth or compressor load. During the 16-second measurement each run opens, closes and reopens the mixer. The instrumented window starts after transport startup. Startup below includes audio unlock and Play. The observed quantum was 768 frames at 48 kHz. No transport errors or browser-reported underruns occurred.

| Viewport | Voices | Enable to play ms | Complete spectra | Clock ratio | Longest task ms | Slowest mixer paint ms | Observed JS heap MiB |
|---|---:|---:|---:|---:|---:|---:|---:|
| 390 × 844 | 8 | 171 | 80/80 | 1.00449 | 53 | 577 | 43.1 |
| 390 × 844 | 16 | 254 | 80/80 | 1.00106 | 95 | 568 | 64.4 |
| 390 × 844 | 32 | 335 | 80/80 | 1.00097 | 0 | 580 | 76.1 |
| 390 × 844 | 64 | 523 | 80/80 | 1.00403 | 0 | 576 | 135.7 |
| 390 × 844 | 128 | 806 | 80/80 | 0.99961 | 53 | 581 | 336.2 |
| 1024 × 768 | 8 | 257 | 80/80 | 0.99960 | 53 | 94 | 64.8 |
| 1024 × 768 | 16 | 317 | 80/80 | 0.99968 | 93 | 148 | 89.1 |
| 1024 × 768 | 32 | 328 | 80/80 | 0.99901 | 0 | 78 | 110.9 |
| 1024 × 768 | 64 | 635 | 80/80 | 1.00392 | 0 | 98 | 208.5 |
| 1024 × 768 | 128 | 1054 | 80/80 | 0.99848 | 63 | 112 | 445.9 |

## Four-second multitrack WAV on the rc.18 candidate

Each independent trial exports the same two-bar score with the loop disabled, no effect tail and stereo PCM16 at 44.1 kHz. Every WAV has 176,400 frames. The probe checks the RIFF lengths, all one-second stereo windows and each reference bin on both channels in the second second. All tones exceeded −72 dBFS. No sample clipped. The table reports milliseconds from export confirmation to the downloaded file.

| Tracks | Desktop | 1024 × 768 | 390 × 844 | Weakest tone dBFS | Largest JS heap MiB |
|---:|---:|---:|---:|---:|---:|
| 8 | 882 | 900 | 989 | -41.51 | 73.6 |
| 16 | 1260 | 1139 | 1337 | -41.52 | 94.4 |
| 32 | 2015 | 1972 | 2051 | -41.52 | 119.1 |
| 64 | 3371 | 3245 | 3286 | -41.51 | 197.2 |
| 128 | 6643 | 6470 | 5979 | -41.51 | 447.7 |

A one-second bin check does not measure the full tail or certify audio quality. JS heap omits native buffers. Aggregate renderer CPU time includes UI work. Keep actual hardware, long sessions, microphones, inserts and synth loads separate. Each count and layout has one run. Repeat on the intended device before using these timings as a performance expectation.

## Separate real-time context measurements

The [instrumented desktop runs](web-audio.json) queried Chrome’s Web Audio realtime data once at each mixer transition. The table records the reported renderCapacity values, a dimensionless ratio for the context. The browser figures include the entire graph. They do not isolate individual effects, and the three samples cannot bound the worst audio deadline. The clean playback trials above run without this additional observer. A 32-track pass that overlapped production verification was discarded and repeated on its own.

| Tracks | Open | Close | Reopen | Enable to play ms | Complete spectra | Underruns |
|---|---:|---:|---:|---:|---:|---:|
| 8 | 0.029 | 0.030 | 0.028 | 347 | 80/80 | 0 |
| 16 | 0.053 | 0.054 | 0.062 | 181 | 80/80 | 0 |
| 32 | 0.054 | 0.065 | 0.053 | 375 | 80/80 | 0 |
| 64 | 0.101 | 0.082 | 0.100 | 663 | 80/80 | 0 |
| 128 | 0.180 | 0.163 | 0.147 | 1085 | 80/80 | 0 |

## Phone mixer after the motion change

The rc.17 phone drawer inherited a half-second exit animation. The rc.18 mixer uses 160 ms for its panel and backdrop and 1 ms with reduced motion. It leaves the project surface at its original scale. The WAV and desktop context measurements above preceded this styling change.

[Two separate reruns](mixer.json) used the same Windows Chrome phone layout, Dense setting, 48 kHz and 768-frame quantum. Time from backdrop input to observed dismissal went from 577 to 230 ms at 8 tracks and from 581 to 230 ms at 128. The first open still took 379 and 370 ms respectively. Each rerun had all tones in 80 of 80 checks and zero reported underruns. These results cover two single desktop observations using touch emulation. Phone hardware still needs testing.
