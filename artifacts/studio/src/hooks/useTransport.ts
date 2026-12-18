import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
} from "react";
import type { ReactNode } from "react";
import * as Tone from "tone";
import { audio } from "../lib/audio/engine";
import type { ClipPlayer } from "../lib/audio/clipPlayer";
import { ticksToQuarterNotes } from "../lib/audio/musicalTime";
import { getStore, useStore, makeId } from "../store";
import { cancelAllRecorders, clearCountInTimers, noteRecorder, vocalRecorder } from "../lib/audio/recorder";
import { startPerfTimer } from "../utils/performanceDiagnostics";
import {
  firstPlayMark,
  firstPlayMeasure,
  getFirstPlayFlags,
} from "../lib/performance/firstPlayTrace";
import { getSettings, useSettings } from "../lib/settings";

/**
 * Hook providing the play/pause/stop/record actions for the transport bar.
 * Centralizing them keeps the keyboard shortcuts and transport buttons
 * behaviorally identical, and lets MIDI Learn invoke the same code paths.
 */

export interface TransportActions {
  play: () => Promise<void>;
  pause: () => void;
  stop: () => Promise<void>;
  record: () => Promise<void>;
}

const TransportContext = createContext<TransportActions | null>(null);

export async function enableStudioAudio() {
  try {
    await audio.unlock();
    getStore().set({ audioUnlocked: true });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    getStore().setStatus(`Audio could not start: ${reason}. Try again.`, "error");
  }
}

function useTransportController(): TransportActions {
  const audioUnlocked = useStore((s) => s.audioUnlocked);
  const panicRevision = useStore((s) => s.panicRevision);
  const scheduleRevision = useStore((s) => s.transportScheduleRevision);
  const bpm = useStore((s) => s.project.bpm);
  const masterVolume = useStore((s) => s.project.masterVolume);
  const loopEnabled = useStore((s) => s.project.loopEnabled);
  const loopStartBeat = useStore((s) => s.project.loopStartBeat);
  const loopEndBeat = useStore((s) => s.project.loopEndBeat);
  const metronome = useStore((s) => s.project.metronome);
  const globalSwing = useStore((s) => s.project.globalGroove?.swing ?? 0);
  const metronomeVolume = useSettings((s) => s.metronomeVolume);

  // Separate mute/solo signal — cheap string comparison, no reschedule.
  const muteKey = useStore((s) =>
    s.project.tracks
      .map((t) => `${t.id}:${t.muted ? 1 : 0}:${t.solo ? 1 : 0}`)
      .join("|"),
  );

  // Schedule existing clips on play. Re-schedule only when clip structure
  // or BPM actually changes (scheduleKey), not on every fader/mute move.
  const scheduledRef = useRef<{
    noteIds: number[];
    audioPlayers: Array<ClipPlayer>;
    audioIds: number[];
  }>({
    noteIds: [],
    audioPlayers: [],
    audioIds: [],
  });
  const preparedRevisionRef = useRef<number | null>(null);
  const preparationGenerationRef = useRef(0);
  const preparationRef = useRef<{
    revision: number;
    generation: number;
    controller: AbortController;
    promise: Promise<boolean>;
  } | null>(null);
  // User transport intents are separate from engine-level Panic generations.
  // Stop must be able to revoke a Play/Record action while it is awaiting
  // AudioContext resume, project preparation, or microphone permission.
  const transportIntentGenerationRef = useRef(0);
  const vocalFinalizationRef = useRef<Promise<void> | null>(null);
  const handledPanicRevisionRef = useRef(panicRevision);

  // View-independent project → engine synchronization. Keeping this beside
  // the sole transport owner makes desktop and mobile playback identical.
  useEffect(() => {
    audio.setBpm(bpm);
  }, [bpm]);
  useEffect(() => {
    audio.setMaster(masterVolume);
  }, [masterVolume]);
  useEffect(() => {
    audio.setLoop(loopEnabled, loopStartBeat, loopEndBeat);
  }, [loopEnabled, loopStartBeat, loopEndBeat]);
  useEffect(() => {
    audio.setMetronome(metronome);
  }, [metronome]);
  useEffect(() => {
    audio.setMetronomeVolume(metronomeVolume);
  }, [metronomeVolume]);
  useEffect(() => {
    audio.setSwing(globalSwing);
  }, [globalSwing]);

  // Safari can interrupt audio while the transport remains started. Restore
  // the gesture target without automatically resuming or releasing Panic.
  useEffect(() => {
    const context = Tone.getContext().rawContext;
    let interrupted = false;
    const refresh = () => {
      const store = getStore();
      if (context.state === "running") {
        if (interrupted && !store.state.audioUnlocked) store.set({ audioUnlocked: true });
        interrupted = false;
      } else if (store.state.audioUnlocked && (store.state.isPlaying || store.state.isRecording)) {
        interrupted = true;
        store.set({ audioUnlocked: false });
        if (!document.hidden) store.setStatus("Audio interrupted. Tap to enable audio again.", "warn");
      }
    };
    context.addEventListener?.("statechange", refresh);
    window.addEventListener("pageshow", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      context.removeEventListener?.("statechange", refresh);
      window.removeEventListener("pageshow", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);

  const ensureUnlocked = useCallback(async (intentIsCurrent: () => boolean) => {
    // The store flag records that audio worked once; it cannot represent an
    // OS sleep, Bluetooth/output switch, or background-tab suspension. Verify
    // the actual context on every user Play/Record action. `unlock()` is a
    // cheap no-op while already running.
    firstPlayMark("useTransport.ensureUnlocked:before", { audioUnlocked });
    await audio.unlock();
    if (!audioUnlocked) {
      window.requestAnimationFrame(() => {
        if (!intentIsCurrent()) return;
        firstPlayMark("useTransport.ensureUnlocked:set-audioUnlocked");
        getStore().set({ audioUnlocked: true });
      });
    }
  }, [audioUnlocked]);

  const clearProjectSchedules = useCallback(() => {
    preparationGenerationRef.current += 1;
    preparedRevisionRef.current = null;
    preparationRef.current?.controller.abort();
    audio.cancelScheduled([
      ...scheduledRef.current.noteIds,
      ...scheduledRef.current.audioIds,
    ]);
    audio.disposeScheduledAudioPlayers(scheduledRef.current.audioPlayers);
    scheduledRef.current = { noteIds: [], audioPlayers: [], audioIds: [] };
  }, []);

  /** Build every audible voice and transport callback before playback starts.
   * The old first-play path armed drums only, which made melodic and recorded
   * audio clips silent on the first Play click. */
  const prepareProjectSchedules = useCallback(async (): Promise<boolean> => {
    const revision = getStore().state.transportScheduleRevision;
    if (preparedRevisionRef.current === revision) return true;
    if (
      audio.getPlaybackState() === "playing" ||
      audio.getPlaybackState() === "starting"
    ) {
      return false;
    }
    if (
      preparationRef.current?.revision === revision &&
      preparationRef.current.generation === preparationGenerationRef.current
    ) {
      return preparationRef.current.promise;
    }

    preparationRef.current?.controller.abort();
    const controller = new AbortController();
    const generation = ++preparationGenerationRef.current;
    const isCurrent = () =>
      generation === preparationGenerationRef.current &&
      getStore().state.transportScheduleRevision === revision;
    const run = async () => {
      const flags = getFirstPlayFlags();
      firstPlayMark("project-schedule:run:start", {
        revision,
        disableProjectSchedules: flags.disableProjectSchedules,
        disableTransportCallbacks: flags.disableTransportCallbacks,
        disableGraphBuildOnPlay: flags.disableGraphBuildOnPlay,
        useMinimalAudioGraph: flags.useMinimalAudioGraph,
      });
      if (flags.disableProjectSchedules || flags.disableTransportCallbacks) {
        preparedRevisionRef.current = revision;
        firstPlayMark("project-schedule:skipped");
        return true;
      }

      const allTracks = getStore().state.project.tracks;
      const tracks = flags.leanDrumValidation
        ? allTracks.filter((track) => track.kind === "drums")
        : allTracks;
      const keepTrackIds = new Set(allTracks.map((track) => track.id));
      const noteIds: number[] = [];
      const audioPlayers: ClipPlayer[] = [];
      const audioIds: number[] = [];
      const audioReady: Promise<void>[] = [];
      const yieldToBrowser = () =>
        new Promise<void>((resolve) => window.setTimeout(resolve, 0));
      const cleanupPending = () => {
        audio.cancelScheduled([...noteIds, ...audioIds]);
        audio.disposeScheduledAudioPlayers(audioPlayers);
      };

      audio.cancelScheduled([
        ...scheduledRef.current.noteIds,
        ...scheduledRef.current.audioIds,
      ]);
      audio.disposeScheduledAudioPlayers(scheduledRef.current.audioPlayers);
      scheduledRef.current = { noteIds: [], audioPlayers: [], audioIds: [] };

      try {
        for (const id of audio.getActiveTrackIds()) {
          if (!isCurrent()) return false;
          if (!keepTrackIds.has(id)) {
            audio.removeTrack(id);
            await yieldToBrowser();
          }
        }

        for (const capturedTrack of tracks) {
          if (!isCurrent()) {
            cleanupPending();
            return false;
          }
          // Selector-only edits intentionally do not invalidate transport
          // callbacks. Resolve the authoritative track immediately before
          // realizing it so a sound-pack change during yielded preparation
          // cannot be overwritten by this run's older project snapshot.
          const track = getStore().state.project.tracks.find(
            (candidate) => candidate.id === capturedTrack.id,
          );
          if (!track) {
            cleanupPending();
            return false;
          }
          firstPlayMark("project-schedule:track", {
            trackId: track.id,
            kind: track.kind,
            noteClips: track.noteClips.length,
            audioClips: track.audioClips.length,
          });
          audio.ensureTrack(track, {
            mode: track.kind === "drums" ? "lean" : "tone",
            reason: "project-schedule",
            allowHeavy: track.kind !== "drums",
            deadlineMs: track.kind === "drums" ? 50 : undefined,
          });
          if (track.sampleInstrument?.definition && track.noteClips.length > 0) {
            const ready = audio.whenMappedInstrumentReady(track.id);
            if (ready) audioReady.push(ready);
          }
          for (const clip of track.noteClips) {
            noteIds.push(...audio.scheduleClip(track, clip));
          }
          for (const clip of track.audioClips) {
            if (!clip.blob) continue;
            const scheduled = audio.scheduleAudioClip(track, clip);
            if (scheduled) {
              audioIds.push(scheduled.id);
              audioPlayers.push(scheduled.player);
              // The route can leave before this run reaches Promise.all.
              void scheduled.ready.catch(() => undefined);
              audioReady.push(scheduled.ready);
            }
          }
          await yieldToBrowser();
        }

        if (!isCurrent()) {
          cleanupPending();
          return false;
        }

        // Solo is a project-wide decision; apply it once with the complete set
        // after every track voice exists so ordering cannot affect audibility.
        audio.refreshAllMutes(getStore().state.project.tracks);

        if (audioReady.length > 0) {
          let timeoutId: number | null = null;
          let onAbort!: () => void;
          try {
            await Promise.race([
              Promise.all(audioReady).then(() => undefined),
              new Promise<void>((resolve) => {
                onAbort = resolve;
                controller.signal.addEventListener("abort", onAbort, { once: true });
              }),
              new Promise<never>((_, reject) => {
                timeoutId = window.setTimeout(
                  () => reject(new Error("Audio preparation timed out.")),
                  15_000,
                );
              }),
            ]);
          } finally {
            if (timeoutId !== null) window.clearTimeout(timeoutId);
            controller.signal.removeEventListener("abort", onAbort);
          }
        }

        if (!isCurrent()) {
          cleanupPending();
          return false;
        }

        scheduledRef.current = { noteIds, audioPlayers, audioIds };
        preparedRevisionRef.current = revision;
        firstPlayMark("project-schedule:run:complete", {
          revision,
          noteIds: noteIds.length,
          audioIds: audioIds.length,
          audioPlayers: audioPlayers.length,
        });
        return true;
      } catch (error) {
        cleanupPending();
        throw error;
      }
    };

    const promise = run();
    preparationRef.current = { revision, generation, controller, promise };
    try {
      return await promise;
    } finally {
      if (preparationRef.current?.promise === promise) {
        preparationRef.current = null;
      }
    }
  }, []);

  const play = useCallback(async () => {
    const endTiming = startPerfTimer("transport-play");
    const startedAt = performance.now();
    const intentGeneration = ++transportIntentGenerationRef.current;
    const intentIsCurrent = () =>
      transportIntentGenerationRef.current === intentGeneration;
    const silenceGeneration = audio.getSilenceGeneration();
    firstPlayMark("useTransport.play:start", {
      audioUnlocked,
      transportState: audio.state,
      playbackState: audio.getPlaybackState(),
    });
    try {
      await ensureUnlocked(intentIsCurrent);
      if (
        !intentIsCurrent() ||
        audio.getSilenceGeneration() !== silenceGeneration
      )
        return;
      firstPlayMark("useTransport.play:before-engine-play", {
        transportState: audio.state,
        playbackState: audio.getPlaybackState(),
      });
      const prepared = await prepareProjectSchedules();
      if (!intentIsCurrent()) return;
      if (!prepared) {
        getStore().setStatus(
          "Playback changed while preparing. Press Play again.",
          "warn",
        );
        return;
      }
      if (audio.getSilenceGeneration() !== silenceGeneration) {
        clearProjectSchedules();
        return;
      }
      if (!intentIsCurrent()) return;
      const started = audio.play();
      firstPlayMark("useTransport.play:after-engine-play", {
        started,
        transportState: audio.state,
        playbackState: audio.getPlaybackState(),
      });
      if (started) {
        getStore().set({ isPlaying: true });
      } else {
        getStore().setStatus(
          "Audio is still starting. Try Play again in a moment.",
          "warn",
        );
      }
    } catch (error) {
      if (!intentIsCurrent()) return;
      const message = error instanceof Error ? error.message : String(error);
      firstPlayMark("useTransport.play:error", { message });
      getStore().setStatus(`Playback preparation failed: ${message}`, "error");
    } finally {
      firstPlayMeasure("useTransport.play", startedAt, performance.now(), {
        transportState: audio.state,
        playbackState: audio.getPlaybackState(),
      });
      endTiming();
    }
  }, [
    audioUnlocked,
    clearProjectSchedules,
    ensureUnlocked,
    prepareProjectSchedules,
  ]);

  const stop = useCallback(async () => {
    // Revoke pending async Play/Record work before Stop itself awaits recorder
    // finalization. Also detach any in-flight preparation generation so a new
    // user action can start a fresh run without inheriting the cancelled one.
    transportIntentGenerationRef.current += 1;
    if (preparationRef.current) {
      preparationGenerationRef.current += 1;
      preparedRevisionRef.current = null;
      preparationRef.current.controller.abort();
    }
    const endTiming = startPerfTimer("transport-stop");
    try {
      const store = getStore();
      const { countingIn, countInTimers: timers, projectLoadRevision } = store.state;
      clearCountInTimers(timers);

      // One Stop owns the take commit. Either encoder can finish after the
      // user starts playback again, changes projects or uses Panic.
      const vocalOwner = vocalRecorder.getTrackId();
      if (vocalOwner && !vocalFinalizationRef.current) {
        const silenceGeneration = audio.getSilenceGeneration();
        vocalFinalizationRef.current = vocalRecorder.stop().then((result) => {
          if (
            !result ||
            store.state.projectLoadRevision !== projectLoadRevision ||
            audio.getSilenceGeneration() !== silenceGeneration
          ) return;
          const ownerTrack = store.state.project.tracks.find((track) => track.id === vocalOwner);
          if (!ownerTrack) return;
          const recordedClipId = makeId();
          const take = {
            id: recordedClipId,
            start: result.startBeat,
            durationSec: result.durationSec,
            blob: result.blob,
            recording: result.recording,
          };
          if (!result.punched || !store.punchAudioTake(ownerTrack.id, take)) {
            // The user may have restarted playback before the flush. Preserve
            // the take without replacing any of the current track's regions.
            store.addAudioClip(ownerTrack.id, take, "Record audio take");
            if (result.punched) store.setStatus("Playback changed. Kept the punch as a separate overlapping clip.", "warn");
          }
          store.set({
            pendingSample: {
              blob: result.blob,
              defaultName: `${ownerTrack.name} ${result.recording.pcmWarning ? "partial take" : "take"} ${new Date().toLocaleTimeString()}`,
              recordedTrackId: ownerTrack.id,
              recordedClipId,
            },
          });
        }).finally(() => {
          vocalFinalizationRef.current = null;
        });
      }

      // Read the last note positions before the engine resets its playhead.
      const noteOwner = noteRecorder.getTrackId();
      const notes = noteRecorder.stop();
      audio.stop();
      if (countingIn) audio.setMetronome(store.state.project.metronome);
      if (noteOwner && notes?.events.length && store.state.project.tracks.some((track) => track.id === noteOwner)) {
        store.addNoteClip(noteOwner, {
          id: makeId(),
          start: notes.startBeat,
          length: Math.max(notes.lengthBeats, 1),
          notes: notes.events,
        }, "Record notes");
      }
      store.set({
        isPlaying: false,
        isRecording: false,
        countingIn: false,
        countInBeat: 0,
        countInTimers: { interval: null, timeout: null },
      });
      await vocalFinalizationRef.current;
    } finally {
      endTiming();
    }
  }, []);

  const pause = useCallback(() => {
    if (vocalRecorder.isPcm()) {
      void stop();
      return;
    }
    audio.pause();
    getStore().set({ isPlaying: false });
  }, [stop]);

  const record = useCallback(async () => {
    const state = getStore().state;
    if (
      state.isRecording ||
      state.countingIn ||
      noteRecorder.isActive() ||
      vocalRecorder.isBusy()
    ) {
      getStore().setStatus(
        "Recording is already active. Press Stop or Panic first.",
        "warn",
      );
      return;
    }
    const intentGeneration = ++transportIntentGenerationRef.current;
    const intentIsCurrent = () =>
      transportIntentGenerationRef.current === intentGeneration;
    const silenceGeneration = audio.getSilenceGeneration();
    try {
      await ensureUnlocked(intentIsCurrent);
    } catch (error) {
      if (intentIsCurrent() && audio.getSilenceGeneration() === silenceGeneration) {
        const message = error instanceof Error ? error.message : String(error);
        getStore().setStatus(`Audio could not start: ${message}`, "error");
      }
      return;
    }
    if (
      !intentIsCurrent() ||
      audio.getSilenceGeneration() !== silenceGeneration
    )
      return;
    const proj = getStore().state.project;
    const armed = proj.tracks.find((t) => t.armed && !t.reference);
    if (!armed) {
      getStore().setStatus(
        "Arm a track (record dot on the channel) to record.",
        "warn",
      );
      return;
    }
    try {
      const prepared = await prepareProjectSchedules();
      if (!intentIsCurrent()) return;
      if (!prepared) {
        getStore().setStatus(
          "Project changed while preparing to record. Try again.",
          "warn",
        );
        return;
      }
      if (audio.getSilenceGeneration() !== silenceGeneration) {
        clearProjectSchedules();
        return;
      }
    } catch (error) {
      if (!intentIsCurrent()) return;
      const message = error instanceof Error ? error.message : String(error);
      getStore().setStatus(`Recording preparation failed: ${message}`, "error");
      return;
    }

    const startRecording = async () => {
      if (
        !intentIsCurrent() ||
        audio.getSilenceGeneration() !== silenceGeneration
      )
        return;
      if (armed.kind === "vocals") {
        try {
          const dev = getStore().state.vocalDeviceId ?? undefined;
          const { inputLatencyCompensationMs, recordingInputChannels } = getSettings();
          await vocalRecorder.start(armed.id, dev, (audioTime) => {
            const transport = Tone.getTransport();
            const startBeat = ticksToQuarterNotes(transport.getTicksAtTime(audioTime), transport.PPQ);
            const beats = (inputLatencyCompensationMs * transport.bpm.getValueAtTime(audioTime)) / 60_000;
            // Keep the entire source when compensation reaches project zero.
            return Math.max(0, startBeat - beats);
          }, recordingInputChannels);
          if (audio.getSilenceGeneration() !== silenceGeneration) return;
          if (!intentIsCurrent()) {
            vocalRecorder.cancel();
            return;
          }
        } catch (err) {
          if (!intentIsCurrent() || audio.getSilenceGeneration() !== silenceGeneration) return;
          if (err instanceof DOMException && err.name === "AbortError") return;
          getStore().setStatus(
            `Audio recording could not start: ${(err as Error).message}`,
            "error",
          );
          return;
        }
      } else {
        if (
          !intentIsCurrent() ||
          audio.getSilenceGeneration() !== silenceGeneration
        )
          return;
        if (!noteRecorder.start(armed.id, audio.positionBeats())) {
          getStore().setStatus("A note recording is already active.", "warn");
          return;
        }
      }
      if (!intentIsCurrent()) return;
      getStore().set({ isRecording: true });
    };

    if (state.pcmPlan && state.pcmPlan.trackId !== armed.id &&
      proj.tracks.some(t => t.armed && t.id === state.pcmPlan?.trackId)) {
      getStore().setStatus("Disarm the earlier track before recording the PCM input.", "warn");
      return;
    }
    const plan = state.pcmPlan?.trackId === armed.id && armed.kind === "vocals" ? state.pcmPlan : null;
    let pcmReady = false;
    if (plan) {
      const { punch } = plan;
      if (state.isPlaying || audio.state === "started") {
        getStore().setStatus("Stop playback before starting PCM capture.", "warn");
        return;
      }
      const cursor = proj.countIn ? 0 : audio.positionBeats();
      if (punch && (!Number.isFinite(punch.startBeat) || !Number.isFinite(punch.endBeat)
        || punch.startBeat < cursor || punch.endBeat - punch.startBeat < 0.25
        || punch.endBeat > (proj.loopEnabled ? proj.loopEndBeat : proj.bars * 4))) {
        getStore().setStatus("Put the playhead before punch in. Allow at least ¼ beat and end within the loop or song.", "warn");
        return;
      }
      try {
        const { recordingInputChannels } = getSettings();
        pcmReady = await vocalRecorder.preparePcm(
          armed.id, state.vocalDeviceId ?? undefined, recordingInputChannels,
          (warning) => {
            if (warning) getStore().setStatus(warning, "warn");
            if (vocalRecorder.isPcm() && !vocalFinalizationRef.current) void stop();
          },
        );
        if (audio.getSilenceGeneration() !== silenceGeneration || !intentIsCurrent()) {
          if (pcmReady) vocalRecorder.cancel();
          return;
        }
        const current = getStore().state;
        if (current.transportScheduleRevision !== state.transportScheduleRevision || current.pcmPlan !== plan ||
          current.project.tracks.find(t => t.armed && !t.reference)?.id !== armed.id) {
          vocalRecorder.cancel();
          getStore().setStatus("Recording setup changed. Press Record again.", "warn");
          return;
        }
        if (!pcmReady) {
          if (punch) {
            getStore().setStatus("Punch needs AudioWorklet. Switch to browser recording for a free take.", "warn");
            return;
          }
          if (typeof MediaRecorder === "undefined") {
            getStore().setStatus("PCM and browser recording are unavailable on this device.", "warn");
            return;
          }
          getStore().setStatus("PCM is unavailable. Recording with the browser encoder.", "warn");
        }
      } catch (error) {
        if (intentIsCurrent() && audio.getSilenceGeneration() === silenceGeneration) {
          getStore().setStatus("Could not prepare recording. " + (error as Error).message, "error");
        }
        return;
      }
    }

    const rollAndRecord = async () => {
      const store = getStore();
      try {
        let scheduled = false;
        const started = audio.play(pcmReady ? (time) => {
          const current = store.state;
          if (current.project.bpm !== proj.bpm || current.pcmPlan !== plan ||
            current.project.tracks.find(t => t.armed && !t.reference)?.id !== armed.id) {
            throw new Error("Recording setup changed. Press Record again.");
          }
          const beat = audio.positionBeats();
          if (plan?.punch && beat > plan.punch.startBeat) throw new Error("Move the playhead before punch in.");
          vocalRecorder.armPcm(time, beat, proj.bpm, getSettings().inputLatencyCompensationMs, plan?.punch);
          scheduled = true;
        } : undefined);
        if (!started || (pcmReady && !scheduled)) throw new Error("Stop playback and try Record again.");
        if (pcmReady) {
          store.set({ isPlaying: true, isRecording: true });
        } else {
          store.set({ isPlaying: true });
          await startRecording();
        }
      } catch (error) {
        if (pcmReady) vocalRecorder.cancel();
        audio.stop();
        store.set({ isPlaying: false, isRecording: false });
        store.setStatus((error as Error).message, "error");
      }
    };

    if (proj.countIn) {
      // 1 or 2 bars of metronome accent at current bpm, then start
      audio.setMetronome(true);
      const wasMet = proj.metronome;
      const bpm = proj.bpm;
      const beatMs = (60 / bpm) * 1000;
      const countInBeats = (proj.countInBars ?? 1) * 4;
      let started = false;
      try {
        started = audio.play();
      } catch {
        // The failure path below releases the granted input.
      }
      if (!started) {
        if (pcmReady) vocalRecorder.cancel();
        audio.setMetronome(wasMet);
        getStore().setStatus(
          "Audio is still starting. Try Record again in a moment.",
          "warn",
        );
        return;
      }
      let n = 0;
      const intervalId = window.setInterval(() => {
        n++;
        getStore().set({ countInBeat: n % 4 });
      }, beatMs);
      const timeoutId = Tone.getContext().setTimeout(async () => {
        const cur = getStore().state.countInTimers;
        // if stop() already cleared us, abort
        if (cur.timeout !== timeoutId) {
          window.clearInterval(intervalId);
          audio.setMetronome(getStore().state.project.metronome);
          return;
        }
        if (
          !intentIsCurrent() ||
          audio.getSilenceGeneration() !== silenceGeneration
        ) {
          window.clearInterval(intervalId);
          if (pcmReady) vocalRecorder.cancel();
          getStore().set({
            countingIn: false,
            countInBeat: 0,
            countInTimers: { interval: null, timeout: null },
          });
          audio.setMetronome(getStore().state.project.metronome);
          return;
        }
        window.clearInterval(intervalId);
        getStore().set({
          countingIn: false,
          countInBeat: 0,
          countInTimers: { interval: null, timeout: null },
        });
        if (!wasMet) audio.setMetronome(false);
        // re-zero transport position before recording
        audio.stop();
        await rollAndRecord();
      }, (beatMs * countInBeats) / 1_000);
      getStore().set({
        isPlaying: true,
        countingIn: true,
        countInBeat: 0,
        countInTimers: { interval: intervalId, timeout: timeoutId },
      });
    } else {
      await rollAndRecord();
    }
  }, [clearProjectSchedules, ensureUnlocked, prepareProjectSchedules, stop]);

  useEffect(() => {
    if (panicRevision !== handledPanicRevisionRef.current) {
      handledPanicRevisionRef.current = panicRevision;
      clearProjectSchedules();
      firstPlayMark("project-schedule:panic-reset");
    }
  }, [clearProjectSchedules, panicRevision]);

  // A scheduling-relevant edit invalidates captured callbacks. Preparation is
  // intentionally deferred until the next Play so fader/UI activity stays
  // light and playback never rebuilds graphs in the middle of a callback.
  useEffect(() => {
    if (preparedRevisionRef.current !== scheduleRevision) {
      preparationGenerationRef.current += 1;
      preparedRevisionRef.current = null;
    }
  }, [scheduleRevision]);

  useLayoutEffect(() => () => {
    // The engine and store outlive this route. Retire this owner's work before
    // another Studio mount can reuse them.
    transportIntentGenerationRef.current += 1;
    const store = getStore();
    clearCountInTimers(store.state.countInTimers);
    cancelAllRecorders();
    clearProjectSchedules();
    audio.panicStopAll();
    audio.setMetronome(false);
    store.set({
      isPlaying: false,
      isRecording: false,
      countingIn: false,
      countInBeat: 0,
      countInTimers: { interval: null, timeout: null },
    });
  }, [clearProjectSchedules]);

  // Apply mute/solo to engine only when those flags actually change.
  useEffect(() => {
    audio.refreshAllMutes(getStore().state.project.tracks);
  }, [muteKey]);

  return useMemo(
    () => ({ play, pause, stop, record }),
    [pause, play, record, stop],
  );
}

/** Owns the sole project scheduler for the mounted Studio. All desktop,
 * mobile, keyboard, and MIDI controls consume the same action instance. */
export function TransportProvider({ children }: { children: ReactNode }) {
  const actions = useTransportController();
  return createElement(TransportContext.Provider, { value: actions }, children);
}

export function useTransport(): TransportActions {
  const actions = useContext(TransportContext);
  if (!actions) {
    throw new Error("useTransport must be used within TransportProvider");
  }
  return actions;
}
