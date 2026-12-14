/**
 * Why this exists: the recordings of the legacy page in `fixtures/legacy/` are never edited, and 84
 * of their files still hold the sentence "Lowrance publishes no beam angles" (and "Lowrance
 * publishes none") in the three texts that now say "as far as could be found" before it. The tests
 * that hold the page's current output against a recording, or against a digest of the earlier
 * output, map those three texts back to the earlier wording with `asEarlier` and compare then. The
 * three pairs below are the only difference it hides; they are whole strings, with the words around
 * the sentence that place each one, and no pattern, so a text that differs in any other way still
 * fails the comparison. The tests of the new wording itself do not use it.
 */

/** One text of a preset: the words of the page now, and the words the recordings hold. */
export interface EarlierPair {
  /** Which preset text it is. */
  readonly text: string;
  /** The words of the page now. */
  readonly now: string;
  /** The words of the recordings. */
  readonly earlier: string;
}

/** The three texts, in the order of the presets. */
export const EARLIER_WORDING: readonly EarlierPair[] = [
  {
    text: "the note of the Active Imaging HD 3-in-1 (Medium/High)",
    now: "all four DownScan and SideScan frequencies as CHIRP. As far as could be found, Lowrance publishes no beam angles. 2D is a forum estimate;",
    earlier:
      "all four DownScan and SideScan frequencies as CHIRP. Lowrance publishes no beam angles. 2D is a forum estimate;",
  },
  {
    text: "the note of the Active Imaging 3-in-1 (Recon nosecone)",
    now: "DownScan and SideScan 455/800 kHz. As far as could be found, Lowrance publishes no beam angles. The 2D angles are a forum estimate",
    earlier:
      "DownScan and SideScan 455/800 kHz. Lowrance publishes no beam angles. The 2D angles are a forum estimate",
  },
  {
    text: "the source of the ActiveTarget 2's fan width",
    now: "Bass Pro Shops article on ActiveTarget 2 (Scout); as far as could be found, Lowrance publishes none",
    earlier: "Bass Pro Shops article on ActiveTarget 2 (Scout); Lowrance publishes none",
  },
];

/**
 * A text with each of the three texts of the page now put back as the recordings hold it, where the
 * text stands as written and where it stands in the address of a mail (percent-encoded as the
 * dialog of a figure writes it).
 */
export function asEarlier(text: string): string {
  let result = text;
  for (const { now, earlier } of EARLIER_WORDING) {
    result = result.split(now).join(earlier);
    result = result.split(encodeURIComponent(now)).join(encodeURIComponent(earlier));
  }
  return result;
}
