/**
 * The tabs of Full Lab: which tab the page opens on, how the arrow keys move
 * between the tabs that are shown, and the line that says what the visitor has
 * set up. The page itself shows and hides the sections; this module decides.
 */
import { FIRST_TAB, nextTab, setupLine, tabOf } from "./labtabs";

const SHOWN = ["set", "ls", "ss", "vs", "at", "cmp", "db", "data", "math"];

describe("tabOf", () => {
  it("opens on Settings for a visitor who has no saved tab", () => {
    expect(FIRST_TAB).toBe("set");
    for (const saved of [undefined, null, "", 3, {}, "nope"]) {
      expect(tabOf(saved, SHOWN)).toBe("set");
    }
  });

  it("opens on the tab the visitor last used", () => {
    expect(tabOf("ss", SHOWN)).toBe("ss");
    expect(tabOf("math", SHOWN)).toBe("math");
  });

  it("falls to the first tab that is shown when the saved one is not", () => {
    // A visitor who unticked every sonar of a section: its tab is gone.
    expect(tabOf("ss", ["set", "ls", "data", "math"])).toBe("set");
    expect(tabOf("set", ["ls", "data"])).toBe("ls");
    expect(tabOf("ls", ["ss", "db"])).toBe("ss");
  });

  it("is Settings when no tab is shown at all", () => {
    expect(tabOf("ss", [])).toBe("set");
  });
});

describe("nextTab", () => {
  it("moves one tab right and left, and round the ends", () => {
    expect(nextTab(SHOWN, "ls", "ArrowRight")).toBe("ss");
    expect(nextTab(SHOWN, "ss", "ArrowLeft")).toBe("ls");
    expect(nextTab(SHOWN, "math", "ArrowRight")).toBe("set");
    expect(nextTab(SHOWN, "set", "ArrowLeft")).toBe("math");
  });

  it("goes to the first and the last tab with Home and End", () => {
    expect(nextTab(SHOWN, "ss", "Home")).toBe("set");
    expect(nextTab(SHOWN, "ss", "End")).toBe("math");
  });

  it("skips the tabs that are not shown", () => {
    const some = ["set", "ss", "math"];
    expect(nextTab(some, "set", "ArrowRight")).toBe("ss");
    expect(nextTab(some, "ss", "ArrowRight")).toBe("math");
  });

  it("starts from the first tab when the current one is not in the list", () => {
    expect(nextTab(["ls", "ss"], "set", "ArrowRight")).toBe("ls");
    expect(nextTab(["ls", "ss"], "set", "ArrowLeft")).toBe("ss");
  });

  it("answers nothing to a key that does not move", () => {
    expect(nextTab(SHOWN, "ss", "Enter")).toBeNull();
    expect(nextTab(SHOWN, "ss", "a")).toBeNull();
    expect(nextTab([], "ss", "ArrowRight")).toBeNull();
  });
});

describe("setupLine", () => {
  it("names the transducers, the live sonar and the depth", () => {
    expect(
      setupLine({
        imaging: "Humminbird Mega SI",
        second: "Recon nosecone",
        live: "ActiveTarget 2",
        depth: "10.0 m",
      }),
    ).toBe("Humminbird Mega SI + Recon nosecone · ActiveTarget 2 · depth 10.0 m");
  });

  it("leaves out what is not chosen", () => {
    expect(setupLine({ imaging: "Mega SI", second: "", live: "", depth: "32.8 ft" })).toBe(
      "Mega SI · depth 32.8 ft",
    );
    expect(setupLine({ imaging: "", second: "", live: "Live", depth: "" })).toBe("Live");
  });

  it("does not name a second transducer without a first", () => {
    expect(setupLine({ imaging: "", second: "Recon", live: "", depth: "5 m" })).toBe("depth 5 m");
  });

  it("is empty when nothing is chosen", () => {
    expect(setupLine({ imaging: "", second: "", live: "", depth: "" })).toBe("");
  });

  it("trims what it is given", () => {
    expect(setupLine({ imaging: "  A ", second: " ", live: "", depth: "1 m " })).toBe(
      "A · depth 1 m",
    );
  });
});
