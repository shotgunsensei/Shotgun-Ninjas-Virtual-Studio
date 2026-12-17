/** Works even before the Studio, its audio engine or storage code has loaded. */
export async function refreshStartupFiles() {
  const timeout = new AbortController();
  const timer = window.setTimeout(() => timeout.abort(), 15000);
  try {
    // A failed WebKit preload may be shared across tabs and missing from
    // Resource Timing. Refresh only this document's hashed build files.
    const links = document.querySelectorAll<HTMLLinkElement>('link[rel="modulepreload"],link[rel="stylesheet"]');
    const urls = new Set(Array.from(links, link => link.href));
    for (const href of urls) {
      const url = new URL(href, location.href);
      if (url.origin !== location.origin || url.search || url.hash || url.username || url.password ||
          !/^\/assets\/[\w.-]+-[\w-]{8}\.(js|css)$/.test(url.pathname)) continue;
      // Read through the worker even on a Cache Storage hit. WebKit can
      // retain a failed preload after the worker has recovered its bytes.
      const response = await fetch(url, {
        mode: "same-origin", redirect: "error", cache: "reload", signal: timeout.signal,
      });
      const mime = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
      if (response.status !== 200 || !(url.pathname.endsWith(".css") ? mime === "text/css"
        : /^(text|application)\/(java|ecma)script$/.test(mime ?? ""))) throw Error("File unavailable");
      await response.arrayBuffer();
    }
  } finally {
    window.clearTimeout(timer);
  }
}
