// Read only the persisted hint. Loading React or the store here would initialize
// Tone before we can install the single native context.
export function audioLatencyHint(read = () => localStorage.getItem("studio.settings.v1")): AudioContextLatencyCategory | number {
  try {
    const mode = JSON.parse(read() || "{}")?.latencyMode;
    if (mode === "dense") return .08;
    if (mode === "low") return "interactive";
    if (mode === "playback") return "playback";
  } catch { /* Private storage and corrupt settings fall back to the UI default. */ }
  return "balanced";
}
