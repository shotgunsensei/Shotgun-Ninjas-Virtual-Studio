import { readFileSync, writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, "..");
const publicDir = resolve(root, "dist/public");
const serverEntry = resolve(root, "dist/server/entry-server.js");

const { render } = await import(pathToFileURL(serverEntry).href);

let template = readFileSync(resolve(publicDir, "index.html"), "utf-8");

const appHtml = render("/");

// The static host also serves index.html for /studio. Suppress the landing
// snapshot before layout there, so its lazy preview cannot start a download
// while the app module is loading. React replaces both snapshot nodes.
const html = template.replace("</head>", `
  <style>
    #studio-start { display: none }
    .direct-studio #studio-start { display: block; padding: 2rem }
    .direct-studio #landing-snapshot { display: none }
  </style>
  <script>if (location.pathname.replace(/\\/+$/, "").endsWith("/studio")) document.documentElement.classList.add("direct-studio");</script>
</head>`).replace(
  '<div id="root"></div>',
  `<div id="root"><div id="studio-start" role="status">Loading Studio…</div><div id="landing-snapshot">${appHtml}</div></div>`,
);

writeFileSync(resolve(publicDir, "index.html"), html);
console.log("Pre-rendered landing page injected into index.html");
