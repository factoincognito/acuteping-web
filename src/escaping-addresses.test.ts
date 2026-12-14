/**
 * The address of a source goes into the `href` of a link as the value of an
 * attribute: `&` as `&amp;`, a double quote as `&quot;`, `<` and `>` as texts.
 * The link a visitor follows is the same address (a parser reads the value
 * back), and the page's own addresses hold none of these characters.
 */
import { dataView, disputeView, esc } from "./datacards";
import { createFormatter, escAttr } from "./format";
import { SRC } from "./sources";
import type { DataRow } from "./types";

const ADDRESS = `https://x/?a=1&b="2"&c='3'<u>`;
const AS_VALUE = `https://x/?a=1&amp;b=&quot;2&quot;&amp;c='3'&lt;u&gt;`;

describe("the address of a source", () => {
  afterEach(() => jest.restoreAllMocks());

  it("is written as the value of an attribute in the list of figures", () => {
    jest.replaceProperty(SRC.aihd as { u: string }, "u", ADDRESS);
    const input = {
      local: { "img-p": "lowrance", "img-s": "", "live-p": "at2" },
      fmt: createFormatter("en-US"),
    };
    const html = dataView(input)["data-list"]?.html ?? "";
    expect(html).toContain(`<a href="${AS_VALUE}" target="_blank" rel="noopener">`);
    expect(html).not.toContain("<u>");
  });

  it("is written as the value of an attribute in the dispute dialog", () => {
    const row: DataRow = {
      who: "W",
      name: "N",
      val: "1",
      c: 3,
      text: "T",
      source: { t: "S", u: ADDRESS },
      noDispute: false,
      helpKey: undefined,
      helpValue: undefined,
    };
    expect(disputeView(row)["dsp-src"]?.html).toBe(
      `T<br><a href="${AS_VALUE}" target="_blank" rel="noopener">S</a>`,
    );
  });

  it("reads back as the address the visitor is to follow, in every address of the page", () => {
    const addresses = Object.values(SRC).map((source) => source.u);
    expect(addresses.length).toBeGreaterThan(10);
    for (const address of addresses) {
      expect(escAttr(address)).toBe(address);
      expect(address).toMatch(/^https:\/\/[^\s"'<>&]+$/);
    }
  });

  it("keeps the escaping of the texts of a card, which also writes a double quote", () => {
    expect(esc(`<"a">&'`)).toBe(escAttr(`<"a">&'`));
  });
});
