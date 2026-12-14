import { readChangelog } from "./changelog-file.cjs";
import {
  compareVersions,
  type HistoryEntry,
  isVersion,
  parseChangelog,
  serializeHistory,
  whatOpens,
} from "./history.cjs";

// The project's TypeScript does not load the Node types (tsconfig `types`), so the part of Node this
// test needs is described here.
interface FileSystem {
  readFileSync(path: string, encoding: "utf8"): string;
}
const { readFileSync } = jest.requireActual<FileSystem>("node:fs");

// The version history of docs/SPEC.md 5.6: the changelog text to a list of entries, the versions, the
// decision of what opens by itself, and the text the build writes into the page.

const entry = (version: string, lines: string[] = ["A line."]): HistoryEntry => ({
  version,
  date: "2026-12-01",
  lines,
});

const file = (...parts: string[]): string => parts.join("\n");

describe("isVersion (item 3)", () => {
  test.each(["0.3.0", "1.10.0", "10.20.30", "0.0.0", "01.2.3"])("%s is a version", (v) => {
    expect(isVersion(v)).toBe(true);
  });

  test.each([
    "",
    " ",
    "v0.3.0",
    "0.3.0 ",
    " 0.3.0",
    "0.3.0-rc.1",
    "0.3",
    "0.3.0.1",
    "1.2.x",
    "0.3.0\n",
    "-1.0.0",
  ])("%j is not a version", (v) => {
    expect(isVersion(v)).toBe(false);
  });

  test.each([null, undefined, 3, {}, []])("a %p is not a version", (v) => {
    expect(isVersion(v)).toBe(false);
  });
});

describe("compareVersions (item 3)", () => {
  test("compares number by number, so 0.10.0 is above 0.9.0", () => {
    expect(compareVersions("0.10.0", "0.9.0")).toBe(1);
    expect(compareVersions("0.9.0", "0.10.0")).toBe(-1);
    expect(compareVersions("1.0.0", "0.99.99")).toBe(1);
    expect(compareVersions("0.3.1", "0.3.0")).toBe(1);
  });

  test("equal versions are equal, and leading zeros do not count", () => {
    expect(compareVersions("0.3.0", "0.3.0")).toBe(0);
    expect(compareVersions("01.2.3", "1.2.3")).toBe(0);
  });

  test("a number longer than any integer is compared as digits", () => {
    const big = "99999999999999999999999";
    const bigger = "100000000000000000000000";
    expect(compareVersions(`${bigger}.0.0`, `${big}.0.0`)).toBe(1);
    expect(compareVersions(`${big}.0.0`, `${bigger}.0.0`)).toBe(-1);
    expect(compareVersions(`0.${big}.0`, `0.${big}.0`)).toBe(0);
  });

  test("a text that is no version throws", () => {
    expect(() => compareVersions("v1.0.0", "1.0.0")).toThrow(TypeError);
    expect(() => compareVersions("1.0.0", "")).toThrow(TypeError);
  });
});

describe("parseChangelog (item 2)", () => {
  const stub = file(
    "# Changelog",
    "",
    "Some words before the first entry.",
    "",
    "## 0.3.0 - 2026-12-01",
    "",
    "- First item",
    "  continued here.",
    "- Second item.",
    "",
    "## 0.2.2 - 2026-11-28",
    "",
    "- Older item.",
    "",
  );

  test("reads the entries newest first, an item continued over lines as one line", () => {
    expect(parseChangelog(stub, "0.3.0")).toEqual([
      {
        version: "0.3.0",
        date: "2026-12-01",
        lines: ["First item continued here.", "Second item."],
      },
      { version: "0.2.2", date: "2026-11-28", lines: ["Older item."] },
    ]);
  });

  test("reads the real changelog (the stub here, the root file in the public source): the first entry is the version of package.json", () => {
    const { version } = JSON.parse(readFileSync("package.json", "utf8")) as { version: string };
    const entries = parseChangelog(readChangelog("."), version);
    expect(entries[0]?.version).toBe(version);
    expect(entries.length).toBeGreaterThanOrEqual(1);
    for (const e of entries) {
      expect(isVersion(e.version)).toBe(true);
      expect(e.lines.length).toBeGreaterThan(0);
    }
  });

  test("a CRLF file reads as an LF file does", () => {
    expect(parseChangelog(stub.replaceAll("\n", "\r\n"), "0.3.0")).toEqual(
      parseChangelog(stub, "0.3.0"),
    );
  });

  test("blank lines between items count for nothing, a blank line may hold spaces and tabs", () => {
    const text = file("## 1.0.0 - 2026-01-02", "", "- A", " \t", "- B", "");
    expect(parseChangelog(text, "1.0.0")[0]?.lines).toEqual(["A", "B"]);
  });

  test("each part of a continued item is trimmed and the parts are joined by one space", () => {
    const text = file("## 1.0.0 - 2026-01-02", "- A  ", "   b   ", "  c");
    expect(parseChangelog(text, "1.0.0")[0]?.lines).toEqual(["A b c"]);
  });

  test("text before the first entry heading is ignored, even a line the grammar would refuse", () => {
    const text = file(
      "# Title",
      "stuff that is no item",
      "### Odd",
      "## 1.0.0 - 2026-01-02",
      "- A",
    );
    expect(parseChangelog(text, "1.0.0")).toHaveLength(1);
  });

  test("a leap day is a date, and the 29th of February of another year is not", () => {
    expect(parseChangelog(file("## 1.0.0 - 2028-02-29", "- A"), "1.0.0")[0]?.date).toBe(
      "2028-02-29",
    );
    expect(() => parseChangelog(file("## 1.0.0 - 2027-02-29", "- A"), "1.0.0")).toThrow(/date/);
    expect(() => parseChangelog(file("## 1.0.0 - 2026-02-30", "- A"), "1.0.0")).toThrow(/date/);
    expect(() => parseChangelog(file("## 1.0.0 - 2026-13-01", "- A"), "1.0.0")).toThrow(/date/);
    expect(() => parseChangelog(file("## 1.0.0 - 2026-00-10", "- A"), "1.0.0")).toThrow(/date/);
  });

  test("a line holds a < and a backtick as written", () => {
    const text = file("## 1.0.0 - 2026-01-02", "- Use `<b>` and <img src=x onerror=1>.");
    expect(parseChangelog(text, "1.0.0")[0]?.lines).toEqual([
      "Use `<b>` and <img src=x onerror=1>.",
    ]);
  });

  describe("refused, with a message that names the line and the cause", () => {
    test.each([
      ["a heading with no date", "## 1.0.0\n- A", /line 1.*heading/],
      ["a heading with a date of another form", "## 1.0.0 - 01.02.2026\n- A", /line 1.*date/],
      ["a heading with the hyphen unspaced", "## 1.0.0 -2026-01-02\n- A", /line 1.*heading/],
      ["a heading with two spaces", "## 1.0.0  - 2026-01-02\n- A", /line 1.*heading/],
      ["a version that is no version", "## v1.0.0 - 2026-01-02\n- A", /line 1.*version/],
      ["a version of four numbers", "## 1.0.0.1 - 2026-01-02\n- A", /line 1.*version/],
      ["a stray line", "## 1.0.0 - 2026-01-02\nplain words\n- A", /line 2/],
      ["a continuation with no item", "## 1.0.0 - 2026-01-02\n  words\n- A", /line 2.*continu/],
      ["a dash with no text", "## 1.0.0 - 2026-01-02\n- \n- A", /line 2.*item/],
      ["a bare dash", "## 1.0.0 - 2026-01-02\n-\n- A", /line 2.*item/],
      ["a deeper heading in an entry", "## 1.0.0 - 2026-01-02\n### Fixed\n- A", /line 2/],
      ["a title line in an entry", "## 1.0.0 - 2026-01-02\n# Title\n- A", /line 2/],
    ])("%s", (_name, text, pattern) => {
      expect(() => parseChangelog(text, "1.0.0")).toThrow(pattern);
    });

    test("an entry with no item", () => {
      const text = file("## 1.1.0 - 2026-02-01", "", "## 1.0.0 - 2026-01-02", "- A");
      expect(() => parseChangelog(text, "1.1.0")).toThrow(/1\.1\.0.*no item/);
    });

    test("an entry at the end of the file with no item", () => {
      expect(() => parseChangelog("## 1.0.0 - 2026-01-02\n\n", "1.0.0")).toThrow(/no item/);
    });

    test("two entries with the same version", () => {
      const text = file("## 1.0.0 - 2026-02-01", "- A", "## 1.0.0 - 2026-01-02", "- B");
      expect(() => parseChangelog(text, "1.0.0")).toThrow(/same version|twice|1\.0\.0/);
    });

    test("versions not in descending order", () => {
      const text = file("## 1.0.0 - 2026-01-02", "- A", "## 1.1.0 - 2026-02-01", "- B");
      expect(() => parseChangelog(text, "1.0.0")).toThrow(/order/);
    });

    test("0.10.0 above 0.9.0 is in order and 0.9.0 above 0.10.0 is not", () => {
      const ok = file("## 0.10.0 - 2026-02-01", "- A", "## 0.9.0 - 2026-01-02", "- B");
      expect(parseChangelog(ok, "0.10.0")).toHaveLength(2);
      const bad = file("## 0.9.0 - 2026-02-01", "- A", "## 0.10.0 - 2026-01-02", "- B");
      expect(() => parseChangelog(bad, "0.9.0")).toThrow(/order/);
    });

    test("a file with no entry", () => {
      expect(() => parseChangelog("# Changelog\n\nNothing yet.\n", "1.0.0")).toThrow(/no entry/);
      expect(() => parseChangelog("", "1.0.0")).toThrow(/no entry/);
    });

    test("a first entry that is not the version of package.json", () => {
      expect(() => parseChangelog("## 0.3.0 - 2026-12-01\n- A", "0.4.0")).toThrow(/0\.4\.0/);
    });
  });

  test("a version given as the package version that is no version throws", () => {
    expect(() => parseChangelog("## 0.3.0 - 2026-12-01\n- A", "v0.3.0")).toThrow(TypeError);
  });
});

describe("whatOpens (item 4)", () => {
  const entries = [entry("0.4.0"), entry("0.3.1"), entry("0.3.0"), entry("0.2.0")];
  const versions = (e: HistoryEntry[]) => e.map((x) => x.version);

  test("a missing store opens nothing", () => {
    expect(whatOpens(null, "0.4.0", entries)).toEqual([]);
  });

  test.each(["", "v0.3.0", "0.3", "garbage", "0.3.0-rc.1"])("a stored %j opens nothing", (s) => {
    expect(whatOpens(s, "0.4.0", entries)).toEqual([]);
  });

  test("a stored version equal to the build's opens nothing", () => {
    expect(whatOpens("0.4.0", "0.4.0", entries)).toEqual([]);
  });

  test("a stored version above the build's opens nothing", () => {
    expect(whatOpens("0.5.0", "0.4.0", entries)).toEqual([]);
    expect(whatOpens("0.10.0", "0.9.0", [entry("0.9.0")])).toEqual([]);
  });

  test("a stored version below the build's opens the entries above it up to the build's, newest first", () => {
    expect(versions(whatOpens("0.3.0", "0.4.0", entries))).toEqual(["0.4.0", "0.3.1"]);
    expect(versions(whatOpens("0.2.0", "0.4.0", entries))).toEqual(["0.4.0", "0.3.1", "0.3.0"]);
    expect(versions(whatOpens("0.0.1", "0.4.0", entries))).toEqual([
      "0.4.0",
      "0.3.1",
      "0.3.0",
      "0.2.0",
    ]);
  });

  test("one entry between", () => {
    expect(versions(whatOpens("0.3.1", "0.4.0", entries))).toEqual(["0.4.0"]);
  });

  test("an entry above the build's version is not shown", () => {
    expect(versions(whatOpens("0.2.0", "0.3.1", entries))).toEqual(["0.3.1", "0.3.0"]);
  });

  test("with no entry between nothing opens", () => {
    expect(whatOpens("0.3.5", "0.3.6", entries)).toEqual([]);
    expect(whatOpens("0.1.0", "0.1.1", [])).toEqual([]);
  });

  test("a build version that is no version opens nothing", () => {
    expect(whatOpens("0.1.0", "x", entries)).toEqual([]);
  });

  test("the entries come back in the order given, not sorted by whatOpens", () => {
    const given = [entry("0.3.1"), entry("0.4.0")];
    expect(versions(whatOpens("0.3.0", "0.4.0", given))).toEqual(["0.3.1", "0.4.0"]);
  });
});

describe("serializeHistory (item 2)", () => {
  test("writes JSON that reads back as the entries", () => {
    const entries = [entry("0.3.0", ["A <b> line", "Another"]), entry("0.2.0")];
    expect(JSON.parse(serializeHistory(entries))).toEqual(entries);
  });

  test("writes no <, so the page's script cannot be closed by a line", () => {
    const text = serializeHistory([entry("0.3.0", ["</script><!-- <img src=x onerror=1>"])]);
    expect(text).not.toContain("<");
    expect(JSON.parse(text)[0].lines[0]).toBe("</script><!-- <img src=x onerror=1>");
  });
});
