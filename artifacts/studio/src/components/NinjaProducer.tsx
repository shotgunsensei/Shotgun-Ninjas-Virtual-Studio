import { useEffect, useMemo, useRef, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Sparkles } from "lucide-react";
import { getStore, makeId, makeTrack, useStore } from "../store";
import type { Project } from "../types";
import type { TimelineEdit } from "../lib/project/trackEditHistory";
import { findPreset } from "../lib/audio/sounds/presets";
import { audio } from "../lib/audio/engine";
import { resolveNativeAudioContext } from "../lib/audio/toneConnection";
import { startMasteringAudition, type AuditionSource } from "../lib/audio/masteringAudition";
import { compose, examples, inspectMidi } from "../lib/producer/composition";
import { planChanges, type Command, type Host, type Permission } from "../lib/producer/commands";
import { compare, measure, measureSong, type Measurement } from "../lib/producer/render";
import type { Passage, SongReport } from "../lib/producer/song";
import { recipes, saveRecipe } from "../lib/producer/suggestions";
import { providerStatus, requestPlan, type Provider, type ProviderStatus } from "../lib/producer/provider";
import { ProducerArrangement } from "./ProducerArrangement";
import { arrangement } from "../lib/producer/arrangement";
import { scores,keyName } from "../lib/creative/genreScores";
import { ProducerModels } from "./ProducerModels";
import { ProducerAnalysis } from "./ProducerAnalysis";
import { ProducerSongOverview } from "./ProducerSongOverview";
import "./NinjaProducer.css";

const host: Host = {
  id: makeId,
  create: makeTrack,
  supports: (kind, id) => findPreset(id)?.compatibleWith.includes(kind) ?? false,
};
const pages = ["Compose", "Mix & audio", "Presets", "Providers"] as const;
const ideas = [
  "Dark trap",
  "Rap vocal",
  "Cinematic piano",
  "Country rock",
  "Kick + bass",
  "Orchestra → metal",
  "Chords",
  "Melody",
  "Bassline",
  "House drums",
  "Countermelody",
  "Harmony",
  "Arrangement",
  "Variation",
  "Extract groove",
  "Humanize",
];
const errorText = (e: unknown) => (e instanceof Error ? e.message : "Could not complete that operation.");
type Draft = {
  source: Project;
  title: string;
  description: string;
  commands: Command[];
  plan: ReturnType<typeof planChanges>;
};
const locked = () => {
  const s = getStore().state;
  return s.isPlaying || s.isRecording || s.countingIn;
};
const historyPrefix = "Ninja Producer · ";
const stopping = "Stopping the current operation…";

export default function NinjaProducer({ close }: { close: () => void }) {
  const project = useStore((s) => s.project);
  const selected = useStore((s) => s.selectedTrackId);
  const busy = useStore((s) => s.isPlaying || s.isRecording || s.countingIn);
  const panic = useStore((s) => s.panicRevision);
  const undo = useStore((s) => s.undoTrackLabel);
  const redo = useStore((s) => s.redoTrackLabel);
  const [page, setPage] = useState<(typeof pages)[number]>("Compose");
  const [trackId, setTrackId] = useState(selected);
  const [bar, setBar] = useState("1");
  const [previewBar, setPreviewBar] = useState("1");
  const start = (Number(bar) - 1) * 4;
  const target =
    project.tracks.find((t) => !t.reference && t.id === trackId) ?? project.tracks.find((t) => !t.reference);
  const [prompt, setPrompt] = useState(examples[0]!);
  const [variant, setVariant] = useState(0);
  const [draft, setDraft] = useState<Draft>();
  const [permission, setPermission] = useState<Permission["mode"]>("preview");
  const [report, setReport] = useState<Measurement>();
  const [song, setSong] = useState<SongReport>();
  const [includeChannels, setIncludeChannels] = useState(true);
  const [presetName, setPresetName] = useState("");
  const [saved, setSaved] = useState(() => recipes(project.id));
  const [model, setModel] = useState<Provider | "rules">("rules");
  const [consent, setConsent] = useState(false);
  const [status, setStatus] = useState<ProviderStatus>();
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [job, setJob] = useState("");
  const [playing, setPlaying] = useState<AuditionSource>();
  const [pair, setPair] = useState<Awaited<ReturnType<typeof compare>>>();
  const work = useRef<AbortController | null>(null);
  const listen = useRef<ReturnType<typeof startMasteringAudition> | null>(null);
  const generation = useRef(0);
  const reviewArea = useRef<HTMLDivElement>(null);
  const mountedProject = useRef(project.id);
  const evidence = useMemo(() => inspectMidi(project, target?.id ?? null), [project, target]);
  function stop() {
    generation.current++;
    listen.current?.stop();
    listen.current = null;
    setPlaying(undefined);
  }
  function cancel() {
    // Native OfflineAudioContext renders finish asynchronously. Leave the
    // job locked until run() releases it so a retry cannot race that slot.
    work.current?.abort();
    setJob(work.current ? stopping : "");
    stop();
  }
  function discard() {
    cancel();
    setDraft(undefined);
    setPair(undefined);
    setPermission("preview");
    setError("");
    setMessage("");
  }
  function resetInput() {
    discard();
    setReport(undefined);
    setSong(undefined);
    setConsent(false);
  }
  useEffect(
    () => () => {
      work.current?.abort();
      work.current = null;
      generation.current++;
      listen.current?.stop();
    },
    [],
  );
  useEffect(() => {
    if (project.id !== mountedProject.current) {
      close();
      return;
    }
    // A transport or Panic event retires in-flight audio as well as playback.
    cancel();
    if (draft && draft.source !== project) {
      setDraft(undefined);
      setPair(undefined);
      setError("The project changed. Review a fresh plan.");
    }
    setReport(undefined);
    setSong(undefined);
  }, [busy, panic, project]);
  useEffect(() => {
    if (draft) reviewArea.current?.focus({ preventScroll: false });
  }, [draft]);

  function rights(mode: Permission["mode"]): Permission {
    // This editor owns a local project copy only. No remote write capability
    // exists here, even when a cloud workspace is open in another panel.
    return {
      projectId: project.id,
      mode,
      editableIds: new Set(project.tracks.filter((t) => !t.reference).map((t) => t.id)),
    };
  }
  function review(title: string, description: string, commands: Command[]) {
    try {
      discard();
      if (project !== getStore().state.project) throw new Error("Choose the current project first.");
      const plan = planChanges(project, commands, rights("preview"), host);
      setDraft({ source: project, title, description, commands, plan });
      setPreviewBar(bar);
      setPresetName(title.slice(0, 60));
    } catch (e) {
      setError(errorText(e));
    }
  }
  function currentBar() {
    if (!Number.isInteger(Number(bar)) || !bar || start < 0 || start >= project.bars * 4)
      throw new Error("Choose a starting bar from 1 to " + project.bars + ".");
    return start;
  }
  async function run(label: string, task: (signal: AbortSignal) => Promise<void>) {
    cancel();
    setMessage("");
    setError("");
    const controller = new AbortController();
    work.current = controller;
    setJob(label);
    try {
      if (locked()) throw new Error("Stop playback and recording to continue.");
      await task(controller.signal);
    } catch (e) {
      if (!controller.signal.aborted) setError(errorText(e));
    } finally {
      if (work.current === controller) {
        work.current = null;
        setJob("");
      }
    }
  }
  function local(text: string, index: number, explanation = "") {
    try {
      const idea = compose(project, target?.id ?? null, text, currentBar(), index);
      setVariant(index);
      review(idea.title, explanation + idea.description, idea.commands);
    } catch (e) {
      discard();
      setError(errorText(e));
    }
  }
  function generate(index: number) {
    if (model === "rules") {
      local(prompt, index);
      return;
    }
    const provider = model,
      approved = consent;
    discard();
    setConsent(false);
    void run("Interpreting the instruction", async (signal) => {
      const text = await requestPlan(provider, prompt, approved, signal);
      signal.throwIfAborted();
      const usage = await providerStatus(signal);
      signal.throwIfAborted();
      setStatus(usage);
      local(text, index, "Interpreted as “" + text + "”. ");
    });
  }
  function clearPassage() {
    discard();
    setReport(undefined);
  }
  function analyze(passage?: Passage) {
    if (passage) {
      clearPassage();
      setBar(String(passage.start / 4 + 1));
    } else resetInput();
    void run("Preparing the offline renderer", async (signal) => {
      const m = await measure(
        project,
        passage?.start ?? currentBar(),
        target?.id ?? "",
        signal,
        setJob,
        passage?.end,
      );
      signal.throwIfAborted();
      if (getStore().state.project === project) setReport(m);
    });
  }
  function analyzeSong() {
    resetInput();
    void run("Preparing the whole song", async (signal) => {
      const result = await measureSong(project, includeChannels, signal, setJob);
      signal.throwIfAborted();
      if (getStore().state.project === project) setSong(result);
    });
  }
  function prepare() {
    if (!draft || draft.source !== project) return;
    void run("Preparing comparison", async (signal) => {
      const at = Number(previewBar);
      if (!Number.isInteger(at) || at < 1 || at > draft.plan.project.bars)
        throw new Error("Choose a preview bar within the proposed arrangement.");
      const result = await compare(project, draft.plan.project, (at - 1) * 4, signal, setJob);
      signal.throwIfAborted();
      if (getStore().state.project === project) setPair(result);
    });
  }
  async function play(side: AuditionSource) {
    if (!pair || locked() || draft?.source !== getStore().state.project) return;
    if (listen.current) {
      listen.current.select(side);
      setPlaying(side);
      return;
    }
    const n = ++generation.current,
      silence = audio.getSilenceGeneration();
    try {
      await audio.unlock();
      if (
        n !== generation.current ||
        locked() ||
        getStore().state.project !== project ||
        audio.getSilenceGeneration() !== silence
      )
        return;
      listen.current = startMasteringAudition(resolveNativeAudioContext(), pair.buffers, pair.gain, side, () => {
        if (n === generation.current) {
          listen.current = null;
          setPlaying(undefined);
        }
      });
      setPlaying(side);
    } catch (e) {
      if (n === generation.current) setError(errorText(e));
    }
  }
  function apply() {
    try {
      if (!draft || draft.source !== getStore().state.project || locked())
        throw new Error("Stop transport and prepare a fresh plan.");
      if (permission === "preview" || (draft.plan.needsEdit && permission !== "edit"))
        throw new Error("Grant access to this edit first.");
      stop();
      const next = draft.plan.project;
      const changes: TimelineEdit = {};
      for (const key of ["bpm", "bars", "sections", "loopEndBeat", "masterVolume"] as const) {
        if (next[key] !== project[key]) Object.assign(changes, { [key]: next[key] });
      }
      // Keep the current instrument and selection. Focusing a new part can
      // force a previously unopened editor to fetch its module while offline.
      if (!getStore().commitTrackEdit(next.tracks, historyPrefix + draft.title, undefined, undefined, changes))
        throw new Error("Edit was not applied.");
      discard();
      setReport(undefined);
      setMessage("Applied " + draft.title + " as one undoable edit.");
    } catch (e) {
      setError(errorText(e));
    }
  }
  function replay(dir: "undo" | "redo") {
    discard();
    const store = getStore();
    if (
      !locked() &&
      (dir === "undo" ? store.state.undoTrackLabel : store.state.redoTrackLabel)?.startsWith(historyPrefix) &&
      store.replayTrackHistory(dir)
    ) {
      setMessage(dir === "undo" ? "Reverted the last producer edit." : "Restored the producer edit.");
    } else setError("Cannot safely replay this edit after other changes.");
  }
  function save(name: string, commands: Command[] | null) {
    try {
      setSaved(saveRecipe(project.id, name, commands));
      setError("");
      setMessage(commands ? "Saved a local project preset." : "Removed the preset.");
    } catch (e) {
      setError(errorText(e));
    }
  }
  const ready = permission !== "preview" && (!draft?.plan.needsEdit || permission === "edit");
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) {
          cancel();
          close();
        }
      }}
    >
      <DialogContent className="np" data-testid="ninja-producer">
        <DialogHeader>
          <DialogTitle>
            <Sparkles size={18} /> Ninja Producer
          </DialogTitle>
          <DialogDescription>
            Build editable parts and check your mix. Nothing changes until you accept.
          </DialogDescription>
        </DialogHeader>
        <nav aria-label="Producer tools">
          {pages.map((p) => (
            <button
              key={p}
              aria-pressed={page === p}
              disabled={!!job}
              onClick={() => {
                discard();
                setPage(p);
                setConsent(false);
              }}
            >
              {p}
            </button>
          ))}
        </nav>
        <div className="np-scroll">
          {busy && <p role="status">Stop playback or recording before using the producer.</p>}
          <fieldset disabled={!!job || busy}>
            {page !== "Providers" && (
              <div className="np-controls">
                <label>
                  Source track
                  <select
                    value={target?.id ?? ""}
                    onChange={(e) => {
                      resetInput();
                      setTrackId(e.target.value);
                    }}
                  >
                    {project.tracks
                      .filter((t) => !t.reference)
                      .map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                  </select>
                </label>
                <label>
                  Start bar
                  <input
                    type="number"
                    min={1}
                    max={project.bars}
                    value={bar}
                    onChange={(e) => {
                      resetInput();
                      setBar(e.target.value);
                    }}
                  />
                </label>
              </div>
            )}
            {page === "Compose" && (
              <>
                <ProducerArrangement bpm={project.bpm} clear={resetInput} review={settings=>{
                  try {
                    const {commands,retained}=arrangement(settings,project,currentBar());
                    setConsent(false);
                    review(scores[settings.genre][0]+" · "+keyName(settings.key),
                      settings.bars+" bars · "+settings.bpm+" BPM · "+settings.mood+" · "+settings.complexity+". "+retained+" existing section names retained.",commands);
                  }catch(error){setError(errorText(error))}
                }}/>
                <div className="np-row">
                  <h3>Describe the part</h3>
                  <small>
                    {model === "rules" ? "Local rules" : model === "local" ? "Local model" : "OpenAI · network"}
                  </small>
                </div>
                <textarea
                  aria-label="Production instruction"
                  maxLength={640}
                  rows={2}
                  value={prompt}
                  onChange={(e) => {
                    discard();
                    setConsent(false);
                    setVariant(0);
                    setPrompt(e.target.value);
                  }}
                />
                {model !== "rules" && (
                  <label>
                    <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /> Send
                    this text once to{" "}
                    {model === "cloud"
                      ? "OpenAI using the companion’s API account. External charges may apply."
                      : "the local Ollama model."}{" "}
                    No recording or project data is sent.
                  </label>
                )}
                {model !== "rules" && !status?.[model] && (
                  <p>This interpreter is unavailable. Check the companion or select local rules in Providers.</p>
                )}
                <div className="np-row">
                  <button
                    className="np-primary"
                    disabled={!prompt.trim() || (model !== "rules" && (!consent || !status?.[model]))}
                    onClick={() => generate(variant)}
                  >
                    Review plan
                  </button>
                  {model === "rules" && (
                    <button onClick={() => generate((variant + 1) % 100)}>Try a variation</button>
                  )}
                </div>
                <details open={!draft}>
                  <summary>Starting points · local rules</summary>
                  <div className="np-row">
                    {examples.map((text, i) => (
                      <button
                        key={text}
                        title={text}
                        onClick={() => {
                          setModel("rules");
                          setConsent(false);
                          setPrompt(text);
                          local(text, 0);
                        }}
                      >
                        {ideas[i]}
                      </button>
                    ))}
                  </div>
                </details>
                <details>
                  <summary>Key, scale, chords and MIDI groove</summary>
                  {evidence.map((s) => (
                    <p key={s}>{s}</p>
                  ))}
                </details>
              </>
            )}
            {page === "Mix & audio" && (
              <>
                <h3>Listen to the project · local</h3>
                <p>
                  Measure up to 12 seconds from the start bar or scan the entire timeline from bar 1. Select
                  an isolated recording for pitch and rhythm estimates.
                </p>
                <div className="np-row">
                  <button className="np-primary" onClick={() => analyze()}>
                    Analyze project audio
                  </button>
                  <button onClick={analyzeSong}>Analyze entire song</button>
                </div>
                <label>
                  <input
                    type="checkbox"
                    checked={includeChannels}
                    onChange={(e) => setIncludeChannels(e.target.checked)}
                  />{" "}
                  Include isolated channels in the song scan
                </label>
                <p>
                  The master and channels render one at a time. For a faster scan on large projects, clear the
                  checkbox.
                </p>
                {song && <ProducerSongOverview song={song} invalidate={clearPassage} inspect={analyze} />}
                {report && (
                  <ProducerAnalysis
                    report={report}
                    project={project}
                    trackId={target?.id ?? ""}
                    start={start}
                    review={review}
                    invalidate={discard}
                  />
                )}
              </>
            )}
            {page === "Presets" && (
              <>
                <h3>Saved plans · this project</h3>
                <p>
                  Presets store instructions and track references on this device. They retain their original bar
                  positions and include no recording data.
                </p>
                {!saved.length && <p>Review an idea or mix change, then save it here before accepting.</p>}
                {saved.map((r) => (
                  <div className="np-row" key={r.name}>
                    <button onClick={() => review(r.name, "Saved project preset", r.commands)}>{r.name}</button>
                    <button onClick={() => save(r.name, null)}>Remove</button>
                  </div>
                ))}
              </>
            )}
            {page === "Providers" && (
              <>
                <h3>Instruction interpreter</h3>
                <select
                  aria-label="Instruction interpreter"
                  value={model}
                  onChange={(e) => {
                    setConsent(false);
                    setModel(e.target.value as typeof model);
                  }}
                >
                  <option value="rules">Local rules · works offline</option>
                  <option disabled={!status?.local} value="local">
                    Local Ollama model · companion required
                  </option>
                  <option disabled={!status?.cloud} value="cloud">
                    OpenAI · companion and API account required
                  </option>
                </select>
                <p>
                  Optional models translate short text into supported music instructions. Open the one-time Studio
                  link from your companion to connect. Keep keys in the companion environment. No model downloads
                  or recording uploads.
                </p>
                <button
                  onClick={() =>
                    void run("Checking companion", async (signal) => {
                      const s = await providerStatus(signal);
                      signal.throwIfAborted();
                      setStatus(s);
                    })
                  }
                >
                  Check provider availability
                </button>
                {status && (
                  <p>
                    Ollama {status.local ? "ready" : "unavailable"} · OpenAI{" "}
                    {status.cloud ? "ready" : "unavailable"} · {status.requests} cloud requests ·{" "}
                    {status.usedCents} of {status.limitCents} USD cents reserved or spent for the external
                    provider.
                  </p>
                )}
                <ProducerModels />
                <h3>Capabilities</h3>
                {[
                  ["Chords, melody, harmony, bass, drums and arrangement", "Local"],
                  ["Key, tempo, chord estimates, groove and humanization", "Local"],
                  ["Passage and full-song mix checks, A/B, editable FX and automation", "Local"],
                  ["Pitch, monophonic MIDI and drum transcription", "Local estimates"],
                  ["Transient, silence and region detection", "Local"],
                  ["Free-form text interpretation", "Optional local model"],
                  ["Cloud text interpretation", "Network · external provider balance"],
                  ["Harmonic and percussive split, steady hiss removal, single-sample click repair", "Local Python tool"],
                  ["Polyphonic MIDI estimates", "Local tool and model"],
                  ["Vocal separation, neural denoising and general restoration", "Unavailable"],
                  ["Voice cloning and external recording uploads", "Unsupported"],
                ].map(([feature, mode]) => (
                  <div className="np-cap" key={feature}>
                    <span>{feature}</span>
                    <small>{mode}</small>
                  </div>
                ))}
              </>
            )}
            {draft && (
              <article className="np-block np-review" tabIndex={-1} ref={reviewArea} data-testid="producer-review">
                <h3>{draft.title}</h3>
                <p>{draft.description}</p>
                <ul>
                  {draft.plan.summaries.map((s, i) => (
                    <li key={i}>{s}</li>
                  ))}
                </ul>
                {draft.plan.project.tracks.length > project.tracks.length && project.tracks.some((t) => t.solo) && (
                  <p>Existing solo settings may silence added tracks.</p>
                )}
                <label>
                  Preview from bar
                  <input
                    type="number"
                    min={1}
                    max={draft.plan.project.bars}
                    value={previewBar}
                    onChange={(e) => {
                      stop();
                      setPair(undefined);
                      setPreviewBar(e.target.value);
                    }}
                  />
                </label>
                <div className="np-row">
                  {!pair ? (
                    <button onClick={prepare}>Prepare A/B</button>
                  ) : (
                    <>
                      <button aria-pressed={playing === "mix"} onClick={() => void play("mix")}>
                        A · Original
                      </button>
                      <button aria-pressed={playing === "reference"} onClick={() => void play("reference")}>
                        B · Suggested
                      </button>
                      <button onClick={stop}>Stop preview</button>
                    </>
                  )}
                </div>
                {pair && (
                  <>
                    <small>
                      Same monitor gain · up to 12 seconds from bar {previewBar}. Tempo changes can move beats out
                      of sync.
                    </small>
                    {pair.warnings.length > 0 && (
                      <details>
                        <summary>Preview limitations</summary>
                        {pair.warnings.map((w) => (
                          <p key={w}>{w}</p>
                        ))}
                      </details>
                    )}
                  </>
                )}
                <label>
                  <input
                    type="checkbox"
                    checked={ready}
                    onChange={(e) =>
                      setPermission(e.target.checked ? (draft.plan.needsEdit ? "edit" : "add") : "preview")
                    }
                  />{" "}
                  Allow this plan to{" "}
                  {draft.plan.needsEdit ? "edit this local project" : "add parts to this local project"}
                </label>
                <div className="np-row">
                  <button className="np-primary" disabled={!ready || draft.source !== project} onClick={apply}>
                    Accept changes
                  </button>
                  <button onClick={discard}>Discard</button>
                </div>
                <details>
                  <summary>Save as preset</summary>
                  <div className="np-row">
                    <input
                      aria-label="Preset name"
                      maxLength={60}
                      value={presetName}
                      onChange={(e) => setPresetName(e.target.value)}
                    />
                    <button onClick={() => save(presetName, draft.commands)}>Save preset</button>
                  </div>
                </details>
              </article>
            )}
          </fieldset>
        </div>
        <footer>
          {error && <p role="alert">{error}</p>}
          {message && <p role="status">{message}</p>}
          {job ? (
            <div className="np-row">
              <span role="status">{job}</span>
              <button disabled={job === stopping} onClick={cancel}>
                Cancel
              </button>
            </div>
          ) : (
            <div className="np-row">
              <small>Local project · original media preserved</small>
              {undo?.startsWith(historyPrefix) && (
                <button disabled={busy} onClick={() => replay("undo")}>
                  Revert last change
                </button>
              )}
              {redo?.startsWith(historyPrefix) && (
                <button disabled={busy} onClick={() => replay("redo")}>
                  Redo
                </button>
              )}
            </div>
          )}
        </footer>
      </DialogContent>
    </Dialog>
  );
}
