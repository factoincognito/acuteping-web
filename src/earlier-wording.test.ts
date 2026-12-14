/**
 * `asEarlier` puts three texts of the presets back as the recordings of the legacy page hold them,
 * and hides nothing else.
 */
import { asEarlier, EARLIER_WORDING } from "./earlier-wording";
import { IMG, LIVE } from "./presets";

/** The three texts of the presets that the pairs are about, as the page holds them now. */
const TEXTS = [IMG.lowrance.note, IMG.lowrance_nose.note, LIVE.at2.srcW];

describe("the three texts put back as the recordings hold them", () => {
  it("has three pairs, one for each text, and each pair differs by the one qualifier", () => {
    expect(EARLIER_WORDING).toHaveLength(3);
    for (const { now, earlier } of EARLIER_WORDING) {
      expect(now).not.toBe(earlier);
      expect(now.toLowerCase().replace("as far as could be found, ", "")).toBe(
        earlier.toLowerCase(),
      );
    }
  });

  it.each(EARLIER_WORDING.map((pair, i) => [pair.text, pair, TEXTS[i] ?? ""] as const))(
    "finds %s as the page holds it now, once, and gives the earlier words",
    (_text, { now, earlier }, text) => {
      expect(text.split(now)).toHaveLength(2);
      expect(asEarlier(text)).toBe(text.replace(now, earlier));
      expect(asEarlier(text)).toContain("Lowrance publishes ");
      expect(asEarlier(text)).not.toMatch(/as far as could be found/i);
    },
  );

  it("leaves every other text as it is, the earlier wording included", () => {
    for (const text of ["", "Lowrance publishes no beam angles.", IMG.hb_xm920.note]) {
      expect(asEarlier(text)).toBe(text);
    }
    for (const { earlier } of EARLIER_WORDING) {
      expect(asEarlier(earlier)).toBe(earlier);
    }
  });

  it("does not hide a difference in any of the three texts or anywhere else", () => {
    for (const [i, text] of TEXTS.entries()) {
      const { now, earlier } = EARLIER_WORDING[i] ?? { now: "", earlier: "" };
      const changed = [
        text.replace(now, `${now}x`),
        text.replace(now, now.replace("As far", "as far").replace("Lowrance", "Lowrances")),
        text.replace(now, now.replace("could be found", "could be found!")),
        `${text} `,
        `x${text}`,
      ];
      for (const one of changed) {
        expect(one).not.toBe(text);
        expect(asEarlier(one)).not.toBe(asEarlier(text));
      }
      expect(asEarlier(text.replace(now, earlier))).toBe(text.replace(now, earlier));
    }
  });

  it("maps a text as the address of a mail holds it, percent-encoded, and nothing near it", () => {
    for (const { now, earlier } of EARLIER_WORDING) {
      const mail = (words: string): string => `?subject=Dispute&body=${encodeURIComponent(words)}`;
      expect(asEarlier(mail(now))).toBe(mail(earlier));
      expect(asEarlier(mail(`${now}x`))).toBe(mail(`${earlier}x`));
      expect(asEarlier(mail(now.replace("could", "should")))).toBe(
        mail(now.replace("could", "should")),
      );
    }
  });

  it("maps a text that holds two of the three, and holds the texts of a larger string", () => {
    const [a, b, c] = EARLIER_WORDING;
    const joined = `${a?.now}|${b?.now}|${c?.now}`;
    expect(asEarlier(joined)).toBe(`${a?.earlier}|${b?.earlier}|${c?.earlier}`);
  });
});
