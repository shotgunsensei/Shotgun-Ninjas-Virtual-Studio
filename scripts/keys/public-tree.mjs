// Compare the committed media with the exact local browser deployment.
// The public-origin test remains a separate, post-publication requirement.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  publicationMedia,
  releaseBytes,
} from "../../artifacts/studio/scripts/publication-media.mjs";
import { readDeployment } from "../../artifacts/studio/scripts/static-release-server.mjs";

const repo = resolve(import.meta.dirname, "../..");
const run = (...args) =>
  execFileSync("git", args, {
    cwd: repo,
    encoding: "utf8",
    maxBuffer: 4 * 1024 * 1024,
  });
const head = run("rev-parse", "HEAD").trim();
const tree = run("ls-tree", "-rlz", head + ":artifacts/studio/public");
const inventory = JSON.parse(
  run("show", head + ":docs/evidence/qualification/inventory.json"),
);
const media = publicationMedia(
  tree,
  ["keys/manifest.json", "keys/README.md", "keys/LICENSE"],
  inventory,
);
const deployment = readDeployment(
  readFileSync(join(repo, ".replit"), "utf8"),
  repo,
);
for (const [path, expected] of media.files) {
  releaseBytes(
    path,
    readFileSync(join(repo, "artifacts/studio/public", path)),
    expected,
  );
  releaseBytes(path, readFileSync(join(deployment.publicDir, path)), expected);
}
console.log(
  JSON.stringify(
    {
      head,
      files: media.files.size,
      recordings: media.recordings,
      recordingBytes: media.deliveredBytes,
      demos: media.demos,
      inventories: Object.keys(inventory.inventories).length,
    },
    null,
    2,
  ),
);
