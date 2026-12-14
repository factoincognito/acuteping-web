/**
 * Where the changelog text of the version history is read (docs/SPEC.md 5.6 item 2): in this
 * repository the stub of the publisher, `publish/stubs/CHANGELOG.md`; in the public source, which has
 * no `publish/` folder, the root `CHANGELOG.md` that `publish/build.sh` writes from the stub. The root
 * `CHANGELOG.md` of this repository is another file and is read only where there is no stub.
 * `vite.config.mts` reads this file when it builds and the Jest test reads it. CommonJS with its types
 * in `changelog-file.d.cts`, for the reason `features.cjs` gives.
 */

"use strict";

const { existsSync, readFileSync } = require("node:fs");
const { join } = require("node:path");

/** The path of the file under `root`, or an Error that names both paths. */
function changelogFile(root) {
  const stub = join(root, "publish", "stubs", "CHANGELOG.md");
  if (existsSync(stub)) return stub;
  const own = join(root, "CHANGELOG.md");
  if (existsSync(own)) return own;
  throw new Error(`no changelog to read: neither ${stub} nor ${own} exists`);
}

/** The text of that file, or an Error that names the path when it cannot be read as UTF-8 text. */
function readChangelog(root) {
  const path = changelogFile(root);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(readFileSync(path));
  } catch (error) {
    throw new Error(`cannot read ${path} as UTF-8 text: ${error.message}`);
  }
}

module.exports = { changelogFile, readChangelog };
