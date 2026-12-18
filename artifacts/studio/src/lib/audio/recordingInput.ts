import type { RecordingInputChannels } from "../settings";

// Leave room for WAV headers and the final short block inside the sample
// reviewer's existing 50 MiB per-file guard.
export const PCM_TAKE_MIB = 48;

/** Prefer the desired channel count and allow the browser to use the device's supported format. */
export function recordingConstraints(deviceId: string | undefined, channels: RecordingInputChannels): MediaStreamConstraints {
  const audio: MediaTrackConstraints = {};
  if (deviceId) audio.deviceId = { exact: deviceId };
  if (channels !== "device") audio.channelCount = { ideal: channels === "mono" ? 1 : 2 };
  return { audio: deviceId || channels !== "device" ? audio : true };
}

export function readRecordingSource(stream: MediaStream): { inputSampleRate?: number; inputChannels?: number } {
  const input = stream.getAudioTracks?.()[0]?.getSettings?.();
  const sampleRate = input?.sampleRate;
  const channels = input?.channelCount;
  return {
    inputSampleRate: sampleRate && Number.isFinite(sampleRate) && sampleRate > 0 ? sampleRate : undefined,
    inputChannels: channels && Number.isInteger(channels) && channels > 0 ? channels : undefined,
  };
}
