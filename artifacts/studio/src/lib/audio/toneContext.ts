// Import the context setter directly. Importing Tone's package root first
// eagerly reads getContext() for legacy singleton exports, which would create
// the standardized context before this bootstrap can replace it.
import { setContext } from "tone/build/esm/core/Global.js";
import { createAudioContext } from "tone/build/esm/core/context/AudioContext.js";

import { audioLatencyHint } from "./latency";

type StudioAudioWindow = Window & {
  webkitAudioContext?: typeof AudioContext;
  __SN_NATIVE_TONE_CONTEXT__?: AudioContext;
  __SN_WRAPPED_TONE_CONTEXT__?: AudioContext;
};

const listenerParams = [
  "positionX", "positionY", "positionZ",
  "forwardX", "forwardY", "forwardZ",
  "upX", "upY", "upZ",
] as const;

/**
 * Prefer a browser-owned AudioContext before constructing the studio graph.
 *
 * Tone's default context factory uses standardized-audio-context. That proxy
 * performs a recursive downstream cycle scan for every connection, which can
 * monopolize the main thread when dense transient and polyphonic voices are
 * created during playback. Supplying the native context keeps Tone's timing
 * and node abstractions while making its underlying graph browser-native.
 *
 * The user's Enable Audio gesture resumes the context. The window marker
 * keeps Vite HMR on the same context.
 */
export function installNativeToneContext(): AudioContext | null {
  if (typeof window === "undefined") return null;

  const studioWindow = window as StudioAudioWindow;
  const existing = studioWindow.__SN_NATIVE_TONE_CONTEXT__;
  if (existing && existing.state !== "closed") return existing;
  const wrapped = studioWindow.__SN_WRAPPED_TONE_CONTEXT__;
  if (wrapped && wrapped.state !== "closed") return null;

  const AudioContextConstructor =
    window.AudioContext ?? studioWindow.webkitAudioContext;
  if (!AudioContextConstructor) return null;

  // Tone initializes the listener even in a stereo mix and uses cancel/hold
  // for ramps. Use its standardized context when a browser needs either shim.
  const listenerPrototype = window.AudioListener?.prototype;
  const needsWrapper =
    !listenerPrototype ||
    !listenerParams.every((param) => param in listenerPrototype) ||
    typeof window.AudioParam?.prototype.cancelAndHoldAtTime !== "function";
  // Tone's implicit context always requests interactive latency. Pass the
  // same options through its compatibility factory before the first import.
  const create = needsWrapper ? createAudioContext :
    (options?: AudioContextOptions) => new AudioContextConstructor(options);

  const latencyHint = audioLatencyHint();
  const options: AudioContextOptions & { renderSizeHint?: number } = { latencyHint };
  // Dense Mix only. At 48 kHz five 768-frame blocks fit the requested
  // 80 ms buffer, reducing graph traversal while keeping the sample rate.
  if (latencyHint === 0.08) options.renderSizeHint = 768;
  let context: AudioContext;
  try {
    context = create(options);
  } catch {
    try {
      context = create({ latencyHint });
    } catch {
      // Older WebKit implementations expose AudioContext but reject options.
      context = create();
    }
  }

  setContext(context);
  if (needsWrapper) {
    // Native PCM consumers still need to resolve the underlying browser clock.
    studioWindow.__SN_WRAPPED_TONE_CONTEXT__ = context;
    return null;
  }
  studioWindow.__SN_NATIVE_TONE_CONTEXT__ = context;
  return context;
}

export const studioAudioContext = installNativeToneContext();
