export function timeRulerTicks(beats: number, bpm: number, pixelsPerBeat: number) {
  const secondsPerBeat = 60 / bpm;
  const duration = beats * secondsPerBeat;
  const minimumStep = Math.max(1, 56 * secondsPerBeat / pixelsPerBeat);
  if (!Number.isFinite(duration) || !Number.isFinite(minimumStep) || duration < 0 || bpm <= 0 || pixelsPerBeat <= 0) return [];

  const unit = 10 ** Math.floor(Math.log10(minimumStep));
  const step = (minimumStep <= unit ? 1 : minimumStep <= 2 * unit ? 2 : minimumStep <= 5 * unit ? 5 : 10) * unit;
  return Array.from({ length: Math.floor(duration / step) + 1 }, (_, index) => {
    const seconds = index * step;
    const minutes = Math.floor(seconds / 60);
    const remainder = String(seconds % 60).padStart(2, "0");
    return { beat: seconds / secondsPerBeat, label: `${minutes}:${remainder}` };
  });
}
