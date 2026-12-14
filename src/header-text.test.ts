/**
 * The text under the title (`index.html`, the paragraph of `<header>`) tells a
 * first visitor what the two views are. A first visitor gets Quick Boat, which
 * shows only the panels that are pinned (the SideScan hero card at first); every
 * section is behind the Full Lab switch, so the text says that all the views are
 * found in Full Lab. The text is written in the page's markup, so these tests
 * read the markup.
 *
 * The decision of 2026-12-05: the text explains in a few words what Quick Boat
 * and Full Lab are and that all the views are found in Full Lab.
 */

import { FIRST_PINS } from "./quickboat";

// The project's TypeScript does not load the Node types (tsconfig `types`), so
// what this test needs from Node is described here.
declare const __dirname: string;
interface FileSystem {
  readFileSync(path: string, encoding: "utf8"): string;
}
const { readFileSync } = jest.requireActual<FileSystem>("node:fs");

const MARKUP = readFileSync(`${__dirname}/../index.html`, "utf8");

/** The paragraph that follows the title in the header, as the page writes it. */
const INTRO = /<header>\s*<h1>[^<]*<\/h1>\s*<p>([^<]*)<\/p>/.exec(MARKUP)?.[1] ?? "";

/** The sentences of the text, each with its full stop, in order. */
const SENTENCES = INTRO.split(/(?<=\.) (?=[A-Z])/);

/** The words on the two buttons of the switch, as the page writes them. */
function buttonText(mode: "quick" | "lab"): string {
  const button = new RegExp(`<button[^>]*data-mode="${mode}"[^>]*>([^<]*)</button>`).exec(MARKUP);
  return button?.[1] ?? "";
}

describe("the text under the title", () => {
  it("is found in the header, under the title", () => {
    expect(INTRO).not.toBe("");
  });

  it("names the two buttons of the switch exactly as they read", () => {
    expect(buttonText("quick")).toBe("Quick Boat");
    expect(buttonText("lab")).toBe("Full Lab");
    expect(INTRO).toContain(buttonText("quick"));
    expect(INTRO).toContain(buttonText("lab"));
  });

  it("says that all the views are found in Full Lab", () => {
    expect(INTRO).toMatch(/Full Lab has all the views/);
  });

  it("says that the panels are pinned with a star, without saying how the tabs are arranged", () => {
    expect(INTRO).toMatch(/with a star on the panels to pin them to Quick Boat/);
    expect(INTRO).not.toContain("one tab each");
  });

  it("says that Quick Boat shows the panels that are pinned, with SideScan first", () => {
    expect(INTRO).toMatch(/Quick Boat shows only the panels you pin, SideScan to start with/);
  });

  it("names SideScan as what a first visitor finds in Quick Boat, and the page pins only that card first", () => {
    expect(FIRST_PINS).toBe("hero-ss");
    expect(MARKUP).toMatch(/<details[^>]*data-sub="hero-ss"/);
  });

  it("still says what the page is and where the setup is chosen", () => {
    expect(INTRO).toContain("Side imaging, down imaging, 2D and live sonar geometry in one place.");
    expect(INTRO).toMatch(/Pick your transducers, depth and beam angles once in Settings/);
  });

  it("is two or three sentences, and short", () => {
    expect(SENTENCES.length).toBeGreaterThanOrEqual(2);
    expect(SENTENCES.length).toBeLessThanOrEqual(3);
    expect(INTRO.length).toBeLessThanOrEqual(400);
  });
});
