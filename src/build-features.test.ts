/**
 * The built page, one build for each of the two kinds (docs/design/live-data-providers.md 8): what
 * a visitor of the released page gets, and what the preview build adds. The test runs the build, as
 * `npm run build` and `npm run build:preview` do, and reads the page it writes. For each feature it
 * looks for strings of the feature in the default build, where there must be none, and in the
 * preview build, where there must be some: the second look is the positive control, without which a
 * test that finds nothing would pass on a page it could not read.
 */

import { FEATURES, PREVIEW_MODE } from "./features.cjs";

// The project's TypeScript does not load the Node types (tsconfig `types`), so the parts of Node
// this test needs are described here.
declare const __dirname: string;
interface FileSystem {
  mkdtempSync(prefix: string): string;
  readFileSync(path: string, encoding: "utf8"): string;
  rmSync(path: string, options: { recursive: boolean; force: boolean }): void;
}
interface ChildProcess {
  execFileSync(file: string, args: string[], options: { cwd: string; stdio: "pipe" }): unknown;
}
const { mkdtempSync, readFileSync, rmSync } = jest.requireActual<FileSystem>("node:fs");
const { execFileSync } = jest.requireActual<ChildProcess>("node:child_process");
const { tmpdir } = jest.requireActual<{ tmpdir(): string }>("node:os");
const { join, resolve } = jest.requireActual<{
  join(...p: string[]): string;
  resolve(...p: string[]): string;
}>("node:path");

const ROOT = resolve(__dirname, "..");

/** What a feature leaves in the page: strings of its markup and of its script, found in the preview build and in no other. */
interface Marks {
  /** Found in the markup or the style of the preview build (outside the script). */
  readonly page: readonly string[];
  /** Found in the script of the preview build. */
  readonly script: readonly string[];
  /** Found nowhere in the default build, in any letter case. */
  readonly nowhere: readonly string[];
}

const MARKS: Readonly<Record<string, Marks>> = {
  signalk: {
    page: ['id="sk-group"', 'id="sk-addr"', "Signal K address", ".sk-line"],
    script: ["signalk"],
    nowhere: ["signal k", "signalk", "sk-group", "sk-addr", "sk-line", "sk-dot"],
  },
  "beam-help": {
    page: ['id="sec-beam"', 'id="tab-beam"', "Measure your own beams", 'data-tab-link="beam"'],
    script: ["data-tab-link"],
    nowhere: ["sec-beam", "tab-beam", "measure your own beams", "data-tab-link", "beam-help"],
  },
  replay: {
    page: [],
    script: ["replay-script"],
    nowhere: ["replay"],
  },
};

/** Builds the page in the Vite mode and returns the single file's text. */
function buildPage(mode: string | undefined): string {
  const out = mkdtempSync(join(tmpdir(), "acuteping-build-"));
  try {
    const args = [
      join(ROOT, "node_modules/vite/bin/vite.js"),
      "build",
      "--outDir",
      out,
      "--emptyOutDir",
    ];
    if (mode !== undefined) args.push("--mode", mode);
    execFileSync("node", args, { cwd: ROOT, stdio: "pipe" });
    return readFileSync(join(out, "index.html"), "utf8");
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}

/** The text inside the page's script elements, and the rest of the page. */
function split(html: string): { script: string; rest: string } {
  const scripts: string[] = [];
  const rest = html.replace(/<script\b[^>]*>([\s\S]*?)<\/script>/g, (_, body: string) => {
    scripts.push(body);
    return "";
  });
  return { script: scripts.join("\n"), rest };
}

let released = "";
let preview = "";

beforeAll(() => {
  released = buildPage(undefined);
  preview = buildPage(PREVIEW_MODE);
}, 120_000);

test("the table above has an entry for each feature of the list, and for no other", () => {
  expect(Object.keys(MARKS).sort()).toEqual(FEATURES.map((f) => f.name).sort());
});

describe.each(Object.entries(MARKS))("the feature %s", (name, marks) => {
  test("the preview build has it (the positive control)", () => {
    const { script, rest } = split(preview);
    expect(marks.page.length + marks.script.length).toBeGreaterThan(0);
    for (const text of marks.page) expect(rest).toContain(text);
    for (const text of marks.script) expect(script).toContain(text);
  });

  test("the default build has nothing of it, in any letter case", () => {
    const lower = released.toLowerCase();
    for (const text of marks.nowhere)
      expect([name, text, lower.includes(text)]).toEqual([name, text, false]);
  });

  test("the markers of the source are in neither build", () => {
    expect(released).not.toContain("feature:");
    expect(preview).not.toContain("feature:");
  });
});

describe("the two builds", () => {
  test("both are one page with one plain script at the end of the body", () => {
    for (const html of [released, preview]) {
      expect(html.match(/<script\b/g)).toHaveLength(1);
      expect(html.indexOf("<script")).toBeGreaterThan(html.indexOf("<body"));
      expect(html.trimEnd().endsWith("</html>")).toBe(true);
    }
  });

  test("the preview build is the larger one, since it holds what the default build lacks", () => {
    expect(preview.length).toBeGreaterThan(released.length);
  });
});
