import assert from "node:assert/strict";
import test from "node:test";
import {
  MAX_INPUT_LATENCY_COMPENSATION_MS,
  getSettings,
  normalizeStoredSettings,
  resetSettings,
  setSettings,
} from "../src/lib/settings";

test("vocal input compensation defaults to zero and normalizes stored values", () => {
  assert.equal(normalizeStoredSettings({ latencyOffsetMs: 25 }).inputLatencyCompensationMs, 0);
  for (const [value, expected] of [
    [123.4, 123], [123.6, 124], [-10, 0], [900, MAX_INPUT_LATENCY_COMPENSATION_MS],
    ["200", 0], [Infinity, 0], [NaN, 0], [null, 0],
  ]) {
    assert.equal(normalizeStoredSettings({ inputLatencyCompensationMs: value }).inputLatencyCompensationMs, expected);
  }
});

test("setting vocal input compensation keeps the separate scheduler offset intact", () => {
  resetSettings();
  try {
    setSettings({ latencyOffsetMs: 50, inputLatencyCompensationMs: 800 });
    assert.equal(getSettings().inputLatencyCompensationMs, MAX_INPUT_LATENCY_COMPENSATION_MS);
    assert.equal(getSettings().latencyOffsetMs, 50);
    setSettings({ inputLatencyCompensationMs: 120 });
    assert.equal(getSettings().inputLatencyCompensationMs, 120);
    assert.equal(getSettings().latencyOffsetMs, 50);
  } finally {
    resetSettings();
  }
});
