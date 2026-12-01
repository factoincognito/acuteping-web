/**
 * Quick Boat and Full Lab: which view the page is in and which panels are
 * pinned to the Quick Boat stack. The page itself moves the panels; this
 * module only decides, from the saved text, what is pinned and in which order.
 */

/** The two views of the page. */
export type Mode = "quick" | "lab";

/** What a first visitor sees. */
export const DEFAULT_MODE: Mode = "quick";

/** The panels a first visitor has pinned: the SideScan hero card. */
export const FIRST_PINS = "hero-ss";

/** The view saved as `text`: Full Lab only for the text `lab`, Quick Boat for anything else. */
export function modeOf(text: unknown): Mode {
  return text === "lab" ? "lab" : "quick";
}

/**
 * The pins saved as `text`, in the order they were pinned. A panel the page
 * does not have, a repeat and an empty entry are left out. No saved text at all
 * is a first visit; saved empty text is a visitor who pinned nothing.
 */
export function pinsOf(text: unknown, known: readonly string[]): string[] {
  const saved = typeof text === "string" ? text : FIRST_PINS;
  const pins: string[] = [];
  for (const entry of saved.split(",")) {
    const key = entry.trim();
    if (key && known.includes(key) && !pins.includes(key)) pins.push(key);
  }
  return pins;
}

/** The text the pins are saved as. */
export function pinsText(pins: readonly string[]): string {
  return pins.join(",");
}

/** The pins with `key` added at the end of the stack, unless it is there. */
export function withPin(pins: readonly string[], key: string): string[] {
  return pins.includes(key) ? [...pins] : [...pins, key];
}

/** The pins without `key`, the others in their order. */
export function withoutPin(pins: readonly string[], key: string): string[] {
  return pins.filter((pin) => pin !== key);
}

/** How many panels the stack holds, in words. */
export function pinnedText(count: number): string {
  if (count <= 0) return "Nothing pinned";
  return count === 1 ? "1 panel pinned" : `${count} panels pinned`;
}

/** The shortest paragraph that is put behind a "?" button: below this it is a label, not prose. */
const LONG_PROSE = 90;

/** Where a sentence ends: a stop, a question or an exclamation mark, then a space and the start of the next. */
const SENTENCE_END = /[.!?]["')\]]*\s+(?=[A-Z(])/g;

/** Words that end in a stop without ending a sentence. */
const ABBREVIATION = /\b(?:e\.g|i\.e|vs|approx|etc)\.\s+(?=[A-Z(])/gi;

/**
 * Whether a paragraph is physics prose of several sentences, which Quick Boat
 * keeps behind a "?" button: at least two sentences and about ninety characters.
 */
export function isLongProse(text: string): boolean {
  const plain = text.replace(/\s+/g, " ").trim();
  if (plain.length < LONG_PROSE) return false;
  const stops = plain.replace(ABBREVIATION, "").match(SENTENCE_END);
  return (stops?.length ?? 0) >= 1;
}
