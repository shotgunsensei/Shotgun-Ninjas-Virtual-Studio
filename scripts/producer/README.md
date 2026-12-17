# Optional Ninja Producer companion

## Optional click repair

Use `python producer-audio.py declick mix.wav` from the directory containing the downloaded tool to create a separate 24-bit declicked.wav. This local NumPy, SciPy and SoundFile operation interpolates isolated spikes that jump and immediately return against a quiet neighborhood. Compare the new audio with the original. Sharp transients can be mistaken for clicks and longer scratches will remain. No model or network is needed.

Run test-multitrack.py with the local dependencies to measure known click edits and compare piano, cello and drums from the licensed banks. Add `--model PATH` only for an independently authorized Basic Pitch file. The test downloads nothing.

## File-only audio tool

Download [producer-audio.py](../../artifacts/studio/public/producer-audio.py) through Providers or run that file locally. The optional tool needs 64-bit Python, NumPy, SciPy and SoundFile. For transcription add ONNX Runtime CPU and a separately authorized [230,444-byte Basic Pitch ONNX file](https://github.com/spotify/basic-pitch/blob/fa5997af0a8210982619003269994a1be25eddf3/basic_pitch/saved_models/icassp_2022/nmp.onnx). Use a dedicated environment. The tool has no automatic installation, network use, pairing or credentials. No GPU is required. Allow space for two stereo PCM24 files, about 30.3 MiB per minute at 44.1 kHz. Transcription streams overlapping windows and holds active pitches and completed note events. Severely cancelling stereo windows use the side signal.

Run `python scripts/producer/test-multitrack.py` at the repository root for a repeatable recorded-stem check. Add `--model nmp.onnx` for the note and polarity comparisons. It verifies the local source digests and uses temporary files. See [scoring and limitations](../../docs/NINJA_PRODUCER_AUDIO_REVIEW.md).

```sh
python producer-audio.py status
python producer-audio.py status --model nmp.onnx
python producer-audio.py separate mix.wav
python producer-audio.py denoise hiss-first.wav
python producer-audio.py transcribe mix.wav --model nmp.onnx --bpm 120
```

Denoise only when the first 0.5 seconds contain steady noise alone. Each run writes a fresh folder under the current directory or --out. Audition the new files against the original and edit MIDI at matching tempo. To uninstall, remove your local tool and model copies. Test from the repository root with `python scripts/producer/test-audio.py` and optionally add `--model nmp.onnx`.

The optional text companion never receives the song analysis or recordings. [Audio model qualification](../../docs/NINJA_PRODUCER_AUDIO_REVIEW.md) is a separate, manually provisioned engineering test. Its Python packages, Windows executable and weights are unnecessary for Studio or the companion.

Studio's local rules, project editing, analysis, saving and exports work without this service. The companion adds interpretation of short instructions in other languages or unfamiliar wording. It can ask an installed Ollama model or OpenAI to choose a supported musical instruction. Studio builds the actual edit locally. Review it before applying.

## Run a private copy

Use a trusted, single-user computer with Node 24 and a working Studio checkout. The companion runs only on `127.0.0.1:18426`. The public site never probes that address.

1. From the repository root build Studio without any provider credentials in your shell.

   ```powershell
   corepack pnpm@10.34.5 install --frozen-lockfile
   $env:BASE_PATH = "/"
   $env:PORT = "18425"
   corepack pnpm@10.34.5 --filter @workspace/studio run build
   ```

2. Configure one or both optional providers in the companion process environment as described below. No provider is enabled by default.
3. From the repository root run `node scripts/producer/companion.mjs`. Open the **one-time link** printed in that terminal. Keep the link private. Restart the companion for a fresh link after you close your browser session.
4. Open Ninja Producer and select a model. Review the instruction and confirm the destination before sending. For example, try “Quiero un ritmo oscuro de trap a 145 BPM en fa menor”. The model can return a single supported intent with an optional tempo and key. It cannot supply code, effect definitions, project edits, URLs, or audio.
5. Stop the server with Ctrl+C when finished. Clear any temporary environment variables from your shell.

**Local project storage is separate for each origin.** To move a song, save a portable backup **with samples** from the original site, then import the file into the companion copy. Keep the original backup. Take the same steps to bring an edited song back to the public site.

## Local model

Use a model already installed on your computer that supports structured text output. Check its license, size and CPU, RAM or GPU requirements with the model publisher. This service never requests a download. The [Ollama model inventory](https://docs.ollama.com/api/tags) reports installed sizes in bytes.

1. Start Ollama with [cloud features disabled](https://docs.ollama.com/faq#how-do-i-disable-ollamas-cloud-features). For example, set `OLLAMA_NO_CLOUD=1` in the **Ollama server** environment and restart Ollama.
2. Set `NINJA_OLLAMA_MODEL` in the **companion** environment to the exact local name including its tag as shown by `ollama list`.
3. Verify that your Ollama version exposes [the local status endpoint](https://github.com/ollama/ollama/blob/main/server/routes.go) and reports `cloud.disabled` as true. Older versions without that check remain unavailable.

Before each [Ollama chat request](https://docs.ollama.com/api/chat), the companion checks the server and local model list again. It rejects missing models, remote aliases and cloud tags. The only Ollama destination is `http://127.0.0.1:11434`.

## Optional OpenAI text interpretation

This is a bring-your-own-key connection to an external service. The provider may charge your account. The companion's allowance only controls these third-party requests. Studio has no usage quota, credit balance or account requirement.

- Supply `NINJA_OPENAI_KEY` only in the companion process environment using a trusted local secret manager. Follow [OpenAI's authentication guidance](https://developers.openai.com/api/reference/overview#authentication). Never enter a key in the Studio prompt, a browser setting, a Vite variable, a project file or the repository.
- Set `NINJA_LIMIT_CENTS` to a positive whole number of US cents. Missing, zero or invalid values leave the cloud option off. This cumulative allowance is shared across tabs and restarts for the current OS user. It has no automatic renewal. Close the companion and change that value to set a new total allowance.
- The companion sends only the typed instruction, a fixed classifier instruction and a fixed response schema to the [OpenAI Chat Completions API](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create). The request uses `store: false`. The provider's own data handling rules still apply. Leave private information out of the text. Neither connector accepts project files, recording attachments, metadata or chat history.
- The classifier uses the dated [GPT-5.4 nano model](https://developers.openai.com/api/docs/models/gpt-5.4-nano). The estimate uses standard uncached input at $0.20 and output at $1.25 per million tokens. Check current provider rates before enabling it. A fixed request schema and 640-byte user text budget keep the request under 4,096 serialized bytes. The companion reserves up to 8,192 input and 128 output tokens of estimated external cost **before** contacting the provider. It rejects requests that would exceed the allowance.
- A valid provider usage report replaces the reservation with the measured counts. Failed or interrupted calls without a valid report keep the full reservation. Aggregate input, output, unconfirmed and request counts live in `~/.ninja-producer/external-usage.json` outside Studio. A corrupt ledger blocks cloud dispatch. Do not delete that file to reset a limit. The UI displays estimated spending including reservations. The provider's invoice remains authoritative. Pricing changes, taxes, other applications and any account-specific charges are outside this estimate.

## Privacy and verification

The loopback service uses a single-use pairing link, a session-only HTTP-only cookie, exact host and origin checks and a private request header. Never forward its port, expose the service to a LAN or publish it as a shared endpoint. The build served from this origin must be trusted. Run the service only while using the optional models.

The companion has no endpoint for transmitting recordings. An instruction grants permission to interpret that text only. The browser validates the resulting instruction through the same project permissions and transaction preview as a local suggestion. No model can directly apply a change.

Run `node --test scripts/producer/companion.test.mjs` to test the loopback HTTP boundary, consent checks, cost controls and response validation. The tests use simulated providers and a temporary usage file. They require no model, credential or external service.
