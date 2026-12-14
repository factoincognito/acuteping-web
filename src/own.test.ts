/**
 * The one way the page looks a name up among a record's own entries. Written
 * for this repository; nothing here is compared with the earlier page.
 */
import { hasOwn, ownEntry } from "./own";

const INHERITED = ["constructor", "toString", "__proto__", "hasOwnProperty", "valueOf"] as const;

describe("hasOwn: whether a record itself has an entry", () => {
  it("is true for an entry of the record, whatever its value", () => {
    expect(hasOwn({ a: 1 }, "a")).toBe(true);
    expect(hasOwn({ a: undefined }, "a")).toBe(true);
    expect(hasOwn({ a: false }, "a")).toBe(true);
  });

  it("is false for a name the record does not have", () => {
    expect(hasOwn({ a: 1 }, "b")).toBe(false);
    expect(hasOwn({}, "")).toBe(false);
  });

  it.each(INHERITED)("is false for %s, which every object has", (name) => {
    expect(hasOwn({}, name)).toBe(false);
    expect(hasOwn({ a: 1 }, name)).toBe(false);
  });

  it("is true for such a name when the record holds it itself", () => {
    expect(hasOwn({ toString: 1 }, "toString")).toBe(true);
    expect(hasOwn(JSON.parse('{"__proto__": 1}'), "__proto__")).toBe(true);
  });

  it("finds no entry of an object whose prototype has it", () => {
    const parent = { inherited: 1 };
    expect(hasOwn(Object.create(parent), "inherited")).toBe(false);
  });

  it("works for a record that has no prototype and for one that hides hasOwnProperty", () => {
    expect(hasOwn(Object.assign(Object.create(null), { a: 1 }), "a")).toBe(true);
    expect(hasOwn({ hasOwnProperty: () => false, a: 1 }, "a")).toBe(true);
  });
});

// The browsers of the specification's baseline (Samsung Internet 16.2) have no `Object.hasOwn`;
// a page that called it would throw at the first lookup and not start. The built page of main has
// no call of it, and neither may this one.
describe("a browser without Object.hasOwn", () => {
  const original = Object.hasOwn;

  beforeEach(() => {
    Object.defineProperty(Object, "hasOwn", {
      value: undefined,
      configurable: true,
      writable: true,
    });
  });

  afterEach(() => {
    Object.defineProperty(Object, "hasOwn", {
      value: original,
      configurable: true,
      writable: true,
    });
  });

  it("has the property taken away for these rows", () => {
    expect(Object.hasOwn).toBeUndefined();
  });

  it("hasOwn still finds an own entry and refuses an inherited name", () => {
    expect(hasOwn({ a: 1 }, "a")).toBe(true);
    expect(hasOwn({ a: 1 }, "b")).toBe(false);
    for (const name of INHERITED) expect(hasOwn({}, name)).toBe(false);
  });

  it("ownEntry still finds an own entry and refuses an inherited name", () => {
    expect(ownEntry({ a: 1 }, "a")).toBe(1);
    expect(ownEntry({ a: 1 }, "b")).toBeUndefined();
    for (const name of INHERITED) expect(ownEntry({ a: 1 }, name)).toBeUndefined();
  });
});

describe("ownEntry: the entry of a record under a name", () => {
  it("is the entry for a name the record has", () => {
    expect(ownEntry({ a: 1, b: 2 }, "b")).toBe(2);
  });

  it("is undefined for a name the record does not have", () => {
    expect(ownEntry({ a: 1 }, "b")).toBeUndefined();
    expect(ownEntry({ a: 1 }, "")).toBeUndefined();
  });

  it.each(INHERITED)("is undefined for %s, which every object has", (name) => {
    expect(ownEntry({ a: 1 }, name)).toBeUndefined();
  });

  it("is the entry for such a name when the record holds it itself", () => {
    expect(ownEntry({ constructor: "x" }, "constructor")).toBe("x");
  });
});
