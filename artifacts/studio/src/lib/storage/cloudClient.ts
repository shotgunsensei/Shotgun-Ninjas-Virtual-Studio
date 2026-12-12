const secureOrigin = (value: unknown) => {
  try {
    const url = new URL(String(value));
    if (url.pathname === "/" && !url.username && !url.password && !url.hash && !url.search &&
        (url.protocol === "https:" || url.protocol === "http:" && (url.hostname === "127.0.0.1" || url.hostname === "localhost"))) return url.origin;
  } catch { /* Optional integration uses no network when unconfigured. */ }
  return undefined;
};

const apiOrigin = secureOrigin(import.meta.env.VITE_STUDIO_CLOUD_API_ORIGIN);
const authOrigin = secureOrigin(import.meta.env.VITE_STUDIO_CLOUD_AUTH_ORIGIN);
const publicKey = import.meta.env.VITE_STUDIO_CLOUD_AUTH_PUBLIC_KEY as string | undefined;
export const cloudAvailable = Boolean(apiOrigin && authOrigin && publicKey?.startsWith("sb_publishable_"));

export type Role = "owner" | "editor" | "contributor" | "listener";
export interface Workspace {
  id: string; title: string; revision: number; role: Role; canCopy: boolean; updatedAt: string;
}
export interface Account { actor: { id: string; email: string }; projects: Workspace[]; maxAssetBytes: number }
export interface Activity extends Workspace {
  online: { userId: string; trackId: string | null; beat: number | null }[];
  messages: { id: string; authorId: string | null; body: string; trackId: string | null; clipId: string | null; beat: number | null }[];
  revisions: { revision: number; authorId: string | null; createdAt: string; revertedRevision: number | null }[];
}

export class CloudRequestError extends Error {
  constructor(public status: number, message: string, public detail?: unknown) { super(message); }
}

let session: { access_token: string; refresh_token: string; expires_at?: number } | undefined;
let refresh: Promise<string> | undefined;
export function hasCloudSession() { return Boolean(session); }

async function authRequest(path: string, body: object, authorization?: string) {
  if (!cloudAvailable) throw new Error("Studio cloud is unavailable.");
  const response = await fetch(`${authOrigin}/auth/v1/${path}`, {
    method: "POST", headers: { apikey: publicKey!, "Content-Type": "application/json", ...(authorization ? { Authorization: `Bearer ${authorization}` } : {}) },
    body: JSON.stringify(body), credentials: "omit", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) {
    const message = response.status === 429 ? "Too many sign-in attempts. Wait and retry." : "Cloud sign-in was rejected. Request a new code or try again later.";
    throw new CloudRequestError(response.status, message);
  }
  if (response.status === 204) return undefined;
  return response.json();
}

export async function requestCode(email: string) { await authRequest("otp", { email, create_user: true }); }

export async function signInCloud(email: string, code: string) {
  session = await authRequest("verify", { email, token: code, type: "email" });
  if (!session?.access_token) { session = undefined; throw new Error("Cloud sign-in did not return a session."); }
}

export async function signOutCloud() {
  const token = session?.access_token;
  session = undefined;
  if (token) await authRequest("logout?scope=local", {}, token);
}

async function accessToken() {
  const previous = session;
  if (!previous) throw new CloudRequestError(401, "Sign in to Studio cloud.");
  if (!previous.expires_at || previous.expires_at * 1000 > Date.now() + 30_000) return previous.access_token;
  return refresh ??= (async () => {
    try {
      const next = await authRequest("token?grant_type=refresh_token", { refresh_token: previous.refresh_token });
      if (session !== previous || !next?.access_token) throw new Error("Cloud session expired.");
      session = next;
      return next.access_token as string;
    } catch (cause) {
      if (cause instanceof CloudRequestError && cause.status < 500 && cause.status !== 429 && session === previous) session = undefined;
      throw cause;
    } finally { refresh = undefined; }
  })();
}

export async function cloudFetch(path: string, options: RequestInit = {}, timeout = 20_000): Promise<Response> {
  if (!cloudAvailable) throw new Error("Studio cloud is unavailable.");
  const token = await accessToken();
  const headers = new Headers(options.headers);
  headers.set("Authorization", `Bearer ${token}`);
  const deadline = AbortSignal.timeout(timeout);
  const signal = options.signal && typeof AbortSignal.any === "function" ? AbortSignal.any([options.signal, deadline]) : options.signal ?? deadline;
  let response: Response;
  try {
    response = await fetch(`${apiOrigin}/api/cloud/v1${path}`, {
      ...options, headers, credentials: "omit", cache: "no-store", redirect: "error", signal,
    });
  } catch (cause) {
    if (options.signal?.aborted) throw cause;
    throw new CloudRequestError(503, "Cloud connection unavailable. Your local project is still available.");
  }
  if (response.ok) return response;
  if (response.status === 401 && session?.access_token === token) session = undefined;
  const cause = await response.json().catch(() => ({})) as { error?: string; detail?: unknown };
  throw new CloudRequestError(response.status, cause.error ?? `Cloud request failed (${response.status}).`, cause.detail);
}

export async function cloudJson<T>(path: string, method = "GET", body?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await cloudFetch(path, { method, headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body === undefined ? undefined : JSON.stringify(body), signal });
  return response.json() as Promise<T>;
}
