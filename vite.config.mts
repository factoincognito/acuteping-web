import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";
import { readChangelog } from "./src/changelog-file.cjs";
import { applyRegions, FEATURES, featureValues } from "./src/features.cjs";
import { parseChangelog, serializeHistory } from "./src/history.cjs";

/**
 * Makes the page's script what the calculator's page has always had: a plain
 * script at the end of the body, which runs as the browser reaches it. Vite
 * moves the script of the entry into the head and leaves it a module script,
 * which runs only when the whole page has been read. By then the browser has
 * sent the toggle events of the cards that the markup has open, and the script
 * would never hear them: the saved state would not note those cards as open.
 */
function plainScriptAtEndOfBody(): Plugin {
  return {
    name: "plain-script-at-end-of-body",
    transformIndexHtml: {
      order: "post",
      handler(html) {
        const tag = /<script type="module" crossorigin src="([^"]+)"><\/script>\s*/.exec(html);
        if (!tag) throw new Error("the built page has no module script to move");
        if (!html.includes("</body>")) throw new Error("the built page has no end of body");
        return html
          .replace(tag[0], "")
          .replace("</body>", `<script src="${tag[1]}"></script>\n</body>`);
      },
    },
  };
}

/**
 * Writes the version of `package.json` where `index.html` has `__VERSION__`, so
 * that the footer shows the version of the release the page was built from and
 * the number is written in one place only. A page with no `__VERSION__`, or a
 * `package.json` with no version, stops the build.
 */
function versionInPage(): Plugin {
  const { version } = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"));
  if (typeof version !== "string" || !/^\d+\.\d+\.\d+$/.test(version)) {
    throw new Error("package.json has no version of the form 1.2.3");
  }
  return {
    name: "version-in-page",
    transformIndexHtml: {
      order: "pre",
      handler(html) {
        if (!html.includes("__VERSION__")) throw new Error("the page has no __VERSION__ to fill");
        return html.replaceAll("__VERSION__", version);
      },
    },
  };
}

/**
 * Keeps the regions of `index.html` that belong to the features that are on in this build, and
 * removes the others with their markers (`src/features.cjs`). A region of a feature that is not in
 * the list stops the build.
 */
function featureRegions(mode: string): Plugin {
  const values = featureValues(mode);
  const on = new Set(FEATURES.filter((f) => values[f.constant]).map((f) => f.name));
  return {
    name: "feature-regions",
    transformIndexHtml: {
      order: "pre",
      handler: (html) =>
        applyRegions(
          html,
          on,
          FEATURES.map((f) => f.name),
        ),
    },
  };
}

/**
 * The changelog as the list of entries that the page shows as its version history (docs/SPEC.md
 * 5.6), as the text of the constant `__HISTORY__`. It is read in every build, so that a version
 * with no entry in the changelog, or a changelog that the grammar refuses, stops the build with a
 * message that names the line.
 */
function historyConstant(): string {
  const { version } = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"));
  const root = fileURLToPath(new URL(".", import.meta.url));
  return serializeHistory(parseChangelog(readChangelog(root), version));
}

export default defineConfig(({ mode }) => ({
  // The mode comes from the command line (`vite build --mode preview`), so no variable of the
  // environment and no committed `.env` file can turn a feature on in the build of the release.
  // Each constant is tested by `main.ts` only (docs/design/live-data-providers.md 8, item 2).
  define: {
    ...Object.fromEntries(
      Object.entries(featureValues(mode)).map(([constant, on]) => [constant, JSON.stringify(on)]),
    ),
    __HISTORY__: historyConstant(),
  },
  build: {
    // The style of `index.html` is kept as it is written. A minifier rewrites
    // the values of its custom properties (`#ffffff` to `#fff`, the quotes of
    // the font names) and adds properties of its own, and the script reads
    // those values and draws with them.
    cssMinify: false,
    // No module preloading: the page is one file, and a plain script has no
    // module to preload.
    modulePreload: false,
    // One function that runs at once, so that the script is no module and
    // none of its names is the window's; strict, as the modules are written.
    rollupOptions: { output: { format: "iife", banner: '"use strict";' } },
  },
  plugins: [featureRegions(mode), versionInPage(), plainScriptAtEndOfBody(), viteSingleFile()],
}));
