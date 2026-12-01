import {
  DEFAULT_MODE,
  FIRST_PINS,
  isLongProse,
  modeOf,
  pinnedText,
  pinsOf,
  pinsText,
  withoutPin,
  withPin,
} from "./quickboat";

const KNOWN = ["hero-ss", "in-h", "err-h", "cond-h"];

describe("modeOf", () => {
  it("is Quick Boat for a first visitor and for anything it does not know", () => {
    expect(DEFAULT_MODE).toBe("quick");
    for (const saved of [undefined, null, "", "quick", "Lab", 3, {}]) {
      expect(modeOf(saved)).toBe("quick");
    }
  });

  it("is Full Lab only for the text lab", () => {
    expect(modeOf("lab")).toBe("lab");
  });
});

describe("pinsOf", () => {
  it("pins the SideScan hero card on a first visit", () => {
    expect(FIRST_PINS).toBe("hero-ss");
    expect(pinsOf(FIRST_PINS, KNOWN)).toEqual(["hero-ss"]);
  });

  it("keeps the order of the pins", () => {
    expect(pinsOf("err-h,hero-ss,in-h", KNOWN)).toEqual(["err-h", "hero-ss", "in-h"]);
  });

  it("drops a panel the page does not have, a repeat and an empty entry", () => {
    expect(pinsOf("in-h, nope ,in-h,,err-h,", KNOWN)).toEqual(["in-h", "err-h"]);
  });

  it("reads nothing pinned as nothing pinned, and no text as the first pins", () => {
    expect(pinsOf("", KNOWN)).toEqual([]);
    expect(pinsOf(undefined, KNOWN)).toEqual(["hero-ss"]);
    expect(pinsOf(42, KNOWN)).toEqual(["hero-ss"]);
    for (const saved of [null, ["in-h"], { pins: "in-h" }, true]) {
      expect(pinsOf(saved, KNOWN)).toEqual(["hero-ss"]);
    }
  });

  it("writes the pins back as the text it reads", () => {
    const pins = ["err-h", "hero-ss"];
    expect(pinsText(pins)).toBe("err-h,hero-ss");
    expect(pinsOf(pinsText(pins), KNOWN)).toEqual(pins);
    expect(pinsText([])).toBe("");
  });
});

describe("withPin and withoutPin", () => {
  it("add a new pin at the end of the stack", () => {
    expect(withPin(["hero-ss"], "in-h")).toEqual(["hero-ss", "in-h"]);
  });

  it("leave a pin that is there where it is", () => {
    expect(withPin(["hero-ss", "in-h"], "hero-ss")).toEqual(["hero-ss", "in-h"]);
  });

  it("take a pin away and leave the order of the others", () => {
    expect(withoutPin(["a", "b", "c"], "b")).toEqual(["a", "c"]);
    expect(withoutPin(["a"], "z")).toEqual(["a"]);
  });

  it("do not change the list they are given", () => {
    const pins = ["a"];
    withPin(pins, "b");
    withoutPin(pins, "a");
    expect(pins).toEqual(["a"]);
  });
});

describe("pinnedText", () => {
  it("counts the panels in the stack", () => {
    expect(pinnedText(0)).toBe("Nothing pinned");
    expect(pinnedText(1)).toBe("1 panel pinned");
    expect(pinnedText(3)).toBe("3 panels pinned");
  });
});

describe("isLongProse", () => {
  it("is true for a paragraph of several sentences", () => {
    expect(
      isLongProse(
        "Sound travels in a straight line at the speed your unit uses. A wrong depth offset shifts every distance. Check it first.",
      ),
    ).toBe(true);
  });

  it("is false for a single sentence, however long", () => {
    expect(
      isLongProse(
        "Pick your transducers and tick the sonars you use, and only the sections, beams and formulas for what you tick are shown.",
      ),
    ).toBe(false);
  });

  it("is false for two short sentences", () => {
    expect(isLongProse("Not a depth. Try again.")).toBe(false);
  });

  it("does not take a decimal for the end of a sentence", () => {
    expect(
      isLongProse(
        "Use 0.5 m, e.g. the keel depth, for a boat of that size on a very calm lake day.",
      ),
    ).toBe(false);
  });

  it("does not take an abbreviation before a capital for the end of a sentence", () => {
    const one =
      "Take the depth under the keel, as in e.g. The Keel Guide for a boat on a very calm lake in June";
    for (const abbreviation of ["e.g.", "i.e.", "vs.", "approx.", "etc.", "Etc."]) {
      const text = `${one.replace("e.g.", abbreviation)}.`;
      expect(text.length).toBeGreaterThan(90);
      expect(isLongProse(text)).toBe(false);
    }
    // The same text with a real end of a sentence in its place is prose.
    expect(isLongProse(one.replace("e.g.", "guide.").concat("."))).toBe(true);
  });

  it("ends a sentence at a question mark, an exclamation mark and a stop in a closing quote or bracket", () => {
    const tail =
      " The keel is what counts for a boat on a very calm lake in the early morning, not the hull.";
    for (const end of ["Is it deep?", "It is deep!", 'It is "deep."', "It is deep (very.)"]) {
      expect(isLongProse(end + tail)).toBe(true);
    }
  });

  it("puts the line at ninety characters", () => {
    const first = "Depth is read under the keel. ";
    const make = (length: number) => `${first}A${"x".repeat(length - first.length - 1)}`;
    expect(make(89)).toHaveLength(89);
    expect(isLongProse(make(89))).toBe(false);
    expect(isLongProse(make(90))).toBe(true);
  });

  it("is false for no text", () => {
    expect(isLongProse("")).toBe(false);
  });
});
