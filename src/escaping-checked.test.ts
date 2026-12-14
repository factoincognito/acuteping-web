/**
 * The date of the checks is put into html in the source line of each figure; it is written as a
 * text, whatever it holds. The date is a constant of `sources.ts`, so the module is replaced here
 * by one with a date that holds `<`, `>`, `&`, `"` and `'`.
 */
import { dataView } from "./datacards";
import { createFormatter } from "./format";

const HOSTILE = `<u data-x="1">&amp; it's</u>`;
const AS_TEXT = `&lt;u data-x="1"&gt;&amp;amp; it's&lt;/u&gt;`;

jest.mock("./sources", () => ({
  ...jest.requireActual<object>("./sources"),
  CK: `<u data-x="1">&amp; it's</u>`,
}));

describe("the date of the checks in the source line of a figure", () => {
  const view = dataView({ fmt: createFormatter("en-US"), local: {} });
  const list = view["data-list"]?.html ?? "";

  it("is written as a text", () => {
    expect(list).not.toContain("<u");
    expect(list).toContain(`</a> · checked ${AS_TEXT}</span>`);
  });

  it("is written as it is where the element takes a text", () => {
    expect(Object.values(view).some((patch) => patch.text === HOSTILE)).toBe(true);
  });
});
