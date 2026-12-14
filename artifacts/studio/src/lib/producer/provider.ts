// The optional companion serves its own copy of Studio. A public deployment
// never probes the user's machine and never has a provider credential.
const companion = "http://127.0.0.1:18426";
export type Provider = "local" | "cloud";
export interface ProviderStatus {
  local: boolean;
  cloud: boolean;
  usedCents: number;
  limitCents: number;
  requests: number;
}

function isCompanion() {
  return typeof location !== "undefined" && location.origin === companion;
}

async function send(path: "status" | "plan", payload: object, signal: AbortSignal) {
  if (!isCompanion()) throw new Error("Open Studio from the local companion link to use a model.");
  const response = await fetch("/api/producer/" + path, {
    method: "POST",
    mode: "same-origin",
    credentials: "same-origin",
    cache: "no-store",
    redirect: "error",
    headers: { "Content-Type": "application/json", "X-Studio-Producer": "1" },
    body: JSON.stringify(payload),
    signal,
  });
  if (response.status === 403) throw new Error("Open the companion’s new pairing link.");
  if (response.status === 409) throw new Error("The companion is already handling a request.");
  if (response.status === 422)
    throw new Error("The model could not identify a supported instruction. Try a simpler description.");
  if (response.status === 429) throw new Error("The companion’s external spending limit has been reached.");
  if (!response.ok || !response.headers.get("Content-Type")?.startsWith("application/json")) {
    throw new Error("The selected model is unavailable. Try local rules or check the companion.");
  }
  return response.json();
}

export async function providerStatus(signal: AbortSignal): Promise<ProviderStatus> {
  if (!isCompanion())
    return {
      local: false,
      cloud: false,
      usedCents: 0,
      limitCents: 0,
      requests: 0,
    };
  const status = await send("status", {}, signal);
  if (
    typeof status?.local !== "boolean" ||
    typeof status.cloud !== "boolean" ||
    !Number.isFinite(status.usedCents) ||
    status.usedCents < 0 ||
    !Number.isSafeInteger(status.limitCents) ||
    status.limitCents < 0 ||
    !Number.isSafeInteger(status.requests) ||
    status.requests < 0
  ) {
    throw new Error("The companion did not return a valid status.");
  }
  return status;
}

/** Only the instruction field is sent. Do not augment it with project state. */
export async function requestPlan(
  provider: Provider,
  prompt: string,
  consent: boolean,
  signal: AbortSignal,
): Promise<string> {
  if (consent !== true || (provider !== "local" && provider !== "cloud")) {
    throw new Error("Confirm sending this instruction to the selected model.");
  }
  if (typeof prompt !== "string" || !prompt.trim() || new TextEncoder().encode(prompt).length > 640) {
    throw new Error("Enter a short text instruction of at most 640 UTF-8 bytes.");
  }
  const result = await send("plan", { provider, prompt, consent }, signal);
  // The deterministic planner must still parse and validate this plain intent.
  if (typeof result?.intent !== "string" || !/^[A-Za-z0-9# -]{1,100}$/.test(result.intent)) {
    throw new Error("The model returned an invalid instruction.");
  }
  return result.intent;
}
