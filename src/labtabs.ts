/**
 * The tabs of Full Lab: one tab for each section, one section shown at a time.
 * The page shows and hides the sections; this module only decides which tab is
 * the current one, where the arrow keys go, and what the "Your setup" line says.
 */

/** The tab a first visitor finds Full Lab on. */
export const FIRST_TAB = "set";

/**
 * The current tab: the one saved as `saved` if it is among the tabs that are
 * shown, otherwise the first of those, and Settings when none is shown.
 */
export function tabOf(saved: unknown, shown: readonly string[]): string {
  if (typeof saved === "string" && shown.includes(saved)) return saved;
  return shown[0] ?? FIRST_TAB;
}

/**
 * The tab a key moves to from `current`, among the tabs that are shown, or
 * null for a key that does not move: right and left go round the ends, Home
 * and End to the first and the last. From a tab that is not shown, right goes
 * to the first tab and left to the last.
 */
export function nextTab(shown: readonly string[], current: string, key: string): string | null {
  const first = shown[0];
  const last = shown[shown.length - 1];
  if (first === undefined || last === undefined) return null;
  if (key === "Home") return first;
  if (key === "End") return last;
  if (key !== "ArrowRight" && key !== "ArrowLeft") return null;
  const at = shown.indexOf(current);
  if (at < 0) return key === "ArrowRight" ? first : last;
  const step = key === "ArrowRight" ? 1 : -1;
  return shown[(at + step + shown.length) % shown.length] ?? first;
}

/** What the "Your setup" line is made of, as the page's own words for them. */
export interface Setup {
  /** The imaging transducer. */
  readonly imaging: string;
  /** The second imaging transducer, or an empty text for none. */
  readonly second: string;
  /** The live sonar transducer, or an empty text when the live sonar is not ticked. */
  readonly live: string;
  /** The depth with its unit. */
  readonly depth: string;
}

/** The line that says what the visitor has set up, with what is not chosen left out. */
export function setupLine(setup: Setup): string {
  const imaging = setup.imaging.trim();
  const second = setup.second.trim();
  const live = setup.live.trim();
  const depth = setup.depth.trim();
  const parts: string[] = [];
  if (imaging) parts.push(second ? `${imaging} + ${second}` : imaging);
  if (live) parts.push(live);
  if (depth) parts.push(`depth ${depth}`);
  return parts.join(" · ");
}
