/* PWA runtime helpers — service worker registration, install prompt
 * capture, update detection, and a tiny store so React components can
 * subscribe without pulling in a full state library. */
import { useSyncExternalStore } from "react";

type Listener = () => void;

export type PwaState = {
  /** SW is registered and the app shell is cached for offline use. */
  offlineReady: boolean;
  /** A worker is waiting or another tab has activated a newer controller. */
  updateAvailable: boolean;
  updateBusy: boolean;
  updateError: string | null;
  /** True when beforeinstallprompt has fired and we can prompt. */
  installAvailable: boolean;
  /** True when the page is running standalone (installed). */
  installed: boolean;
  /** iOS Safari — beforeinstallprompt doesn't fire so we show the hint. */
  iosInstallHint: boolean;
};

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

let state: PwaState = {
  offlineReady: false,
  updateAvailable: false,
  updateBusy: false,
  updateError: null,
  installAvailable: false,
  installed: false,
  iosInstallHint: false,
};

const listeners = new Set<Listener>();
const emit = () => listeners.forEach((l) => l());

function patch(next: Partial<PwaState>) {
  state = { ...state, ...next };
  emit();
}

let deferredInstallPrompt: BeforeInstallPromptEvent | null = null;
let registration: ServiceWorkerRegistration | null = null;
let initialController: ServiceWorker | null = null;
let pwaAbortController: AbortController | null = null;
let updatePollId: number | null = null;

function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  if (window.matchMedia?.("(display-mode: standalone)").matches) return true;
  // iOS Safari quirk: navigator.standalone is non-standard but reliable.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (window.navigator as any).standalone === true;
}

function isIos(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  // iPadOS 13+ reports as Mac; detect by touch points too.
  const iPadDesktop =
    /Macintosh/i.test(ua) && (navigator.maxTouchPoints ?? 0) > 1;
  return /iPhone|iPad|iPod/i.test(ua) || iPadDesktop;
}

function controllerChanged() {
  const controller = navigator.serviceWorker.controller;
  return controller !== null && initialController !== null && controller !== initialController;
}

function refreshUpdateAvailable() {
  const updateAvailable = controllerChanged() || (
    navigator.serviceWorker.controller !== null && registration?.waiting?.state === "installed"
  );
  if (state.updateAvailable !== updateAvailable) patch({ updateAvailable });
}

function waitForActivatedController(waitingWorker?: ServiceWorker | null): Promise<void> {
  const workers = navigator.serviceWorker;
  return new Promise((resolve, reject) => {
    let observedController: ServiceWorker | null = null;
    const timeout = window.setTimeout(() => {
      cleanUp();
      if (controllerChanged() && workers.controller?.state === "activated") resolve();
      else reject(new Error("The update is taking longer than expected. Try again."));
    }, 15_000);
    function cleanUp() {
      window.clearTimeout(timeout);
      workers.removeEventListener("controllerchange", checkController);
      observedController?.removeEventListener("statechange", checkController);
    }
    function checkController() {
      const controller = workers.controller;
      if (controller !== observedController) {
        observedController?.removeEventListener("statechange", checkController);
        observedController = controller;
        observedController?.addEventListener("statechange", checkController);
      }
      // WebKit can hand off control before the worker's activate event settles.
      // Reloading at that point can leave the replacement stuck in activating.
      if (!controllerChanged() || controller?.state !== "activated") return;
      cleanUp();
      resolve();
    }
    workers.addEventListener("controllerchange", checkController);
    checkController();
    try {
      if (!controllerChanged()) waitingWorker?.postMessage({ type: "SKIP_WAITING", reloadOnAlreadyActive: false });
    } catch (error) {
      if (controllerChanged()) checkController();
      else {
        cleanUp();
        reject(error);
      }
    }
  });
}

/** The user accepts the update in this tab only. Save before navigating. */
export async function applyUpdate(prepareReload: () => Promise<void>) {
  if (!state.updateAvailable || state.updateBusy) return;
  patch({ updateBusy: true, updateError: null });
  try {
    const worker = registration?.waiting;
    if (!controllerChanged() && !worker) throw new Error("The update is still being prepared. Try again.");
    await waitForActivatedController(worker);
    await prepareReload();
    window.location.reload();
  } catch (error) {
    patch({
      updateBusy: false,
      updateError: error instanceof Error ? error.message : "Update failed. Try again.",
    });
  }
}

/** Trigger the install prompt captured from beforeinstallprompt. */
export async function promptInstall(): Promise<"accepted" | "dismissed" | "unavailable"> {
  if (!deferredInstallPrompt) return "unavailable";
  const evt = deferredInstallPrompt;
  deferredInstallPrompt = null;
  patch({ installAvailable: false });
  try {
    await evt.prompt();
    const choice = await evt.userChoice;
    return choice.outcome;
  } catch {
    return "dismissed";
  }
}

export function getPwaState(): PwaState {
  return state;
}

export function subscribePwa(l: Listener): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function usePwa(): PwaState {
  return useSyncExternalStore(subscribePwa, getPwaState, getPwaState);
}

let initialized = false;
/** Call once at startup. Safe to call repeatedly. */
export function initPwa() {
  if (initialized || typeof window === "undefined") return;
  initialized = true;
  pwaAbortController = new AbortController();
  const { signal } = pwaAbortController;

  patch({ installed: isStandalone() });
  if (isIos() && !isStandalone()) patch({ iosInstallHint: true });

  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredInstallPrompt = e as BeforeInstallPromptEvent;
    patch({ installAvailable: true, iosInstallHint: false });
  }, { signal });

  window.addEventListener("appinstalled", () => {
    deferredInstallPrompt = null;
    patch({ installAvailable: false, installed: true, iosInstallHint: false });
  }, { signal });

  if (!("serviceWorker" in navigator)) return;

  // Only register the SW in production builds. Registering in `vite dev`
  // would fight HMR and is unnecessary for offline verification, which is
  // done against the built/preview output per the task spec.
  if (!(import.meta.env?.PROD ?? false)) return;

  // The SW lives at the artifact base path so its scope matches the app.
  const swUrl = `${import.meta.env?.BASE_URL ?? "/"}sw.js`;
  const swScope = import.meta.env?.BASE_URL || "/";
  const workers = navigator.serviceWorker;
  initialController = workers.controller;
  workers.addEventListener("controllerchange", () => {
    initialController ??= workers.controller;
    refreshUpdateAvailable();
  }, { signal });

  workers
    .register(swUrl, { scope: swScope })
    .then((reg) => {
      if (signal.aborted) return;
      registration = reg;
      const watchInstalling = () => {
        reg.installing?.addEventListener("statechange", refreshUpdateAvailable, { signal });
      };
      reg.addEventListener("updatefound", watchInstalling, { signal });
      watchInstalling();
      refreshUpdateAvailable();
    })
    .catch((err) => {
      console.warn("[pwa] service worker registration failed", err);
    });

  // Periodically poll for an updated SW so long-lived sessions discover
  // new builds without requiring a manual reload.
  const POLL_MS = 60 * 60 * 1000; // 1 hour
  let lastCheck = 0;
  const checkForUpdates = () => {
    const now = Date.now();
    if (now - lastCheck < 60_000) return;
    lastCheck = now;
    registration?.update().catch(() => undefined);
  };
  updatePollId = window.setInterval(checkForUpdates, POLL_MS);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") checkForUpdates();
  }, { signal });
}

// A direct, first visit to /studio often loads the editor *before* the worker
// claims the tab. Ask the active worker to fill only the missed code and CSS.
// A landing-page visit, sample files and unopened editors are never included.
export function confirmStudioCache() {
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
  let disposed = false;
  let timer: number | undefined;
  let channel: MessageChannel | undefined;
  const workers = navigator.serviceWorker;
  function schedule() {
    clearTimeout(timer);
    timer = window.setTimeout(() => {
      const worker = workers.controller;
      if (!worker || disposed || controllerChanged()) return;
      const urls = new Set(performance.getEntriesByType("resource")
        .map(entry => entry.name)
        .filter(name => name.startsWith(location.origin + "/") && /\/(?:assets)\/[\w.-]+-[\w-]{8}\.(?:js|css)$/.test(name)));
      if (![...urls].some(url => url.includes("/App-") && url.endsWith(".js"))) return;
      channel?.port1.close();
      channel = new MessageChannel();
      channel.port1.onmessage = event => {
        if (!disposed && workers.controller === worker) patch({offlineReady: event.data === true});
        channel?.port1.close();
      };
      try {
        worker.postMessage({ type: "CHECK_STUDIO_CACHE", urls: [...urls] }, [channel.port2]);
      } catch { channel.port1.close(); }
    }, 750);
  }
  workers.addEventListener("controllerchange", schedule);
  window.addEventListener("online", schedule);
  schedule();
  return () => {
    disposed = true;
    clearTimeout(timer);
    channel?.port1.close();
    workers.removeEventListener("controllerchange", schedule);
    window.removeEventListener("online", schedule);
    patch({ offlineReady: false });
  };
}

export function disposePwaRuntime() {
  pwaAbortController?.abort();
  pwaAbortController = null;
  registration = null;
  if (updatePollId !== null) {
    window.clearInterval(updatePollId);
    updatePollId = null;
  }
  initialized = false;
}
