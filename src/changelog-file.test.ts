import { changelogFile, readChangelog } from "./changelog-file.cjs";

// The project's TypeScript does not load the Node types (tsconfig `types`), so the parts of Node
// this test needs are described here.
declare const __dirname: string;
interface FileSystem {
  mkdirSync(path: string, options: { recursive: boolean }): void;
  mkdtempSync(prefix: string): string;
  rmSync(path: string, options: { recursive: boolean; force: boolean }): void;
  writeFileSync(path: string, data: string | Uint8Array): void;
}
const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = jest.requireActual<FileSystem>("node:fs");
const { tmpdir } = jest.requireActual<{ tmpdir(): string }>("node:os");
const { join, resolve } = jest.requireActual<{
  join(...p: string[]): string;
  resolve(...p: string[]): string;
}>("node:path");

// Where the changelog text is read (docs/SPEC.md 5.6 item 2): in this repository the stub of the
// publisher, in the public source the root CHANGELOG.md.

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "acuteping-changelog-"));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const stub = (text: string | Uint8Array): void => {
  mkdirSync(join(root, "publish", "stubs"), { recursive: true });
  writeFileSync(join(root, "publish", "stubs", "CHANGELOG.md"), text);
};

describe("changelogFile", () => {
  test("is the stub of the publisher when it exists, though a root CHANGELOG.md exists too", () => {
    stub("## 1.0.0 - 2026-01-02\n- stub\n");
    writeFileSync(join(root, "CHANGELOG.md"), "# the repository's own file\n");
    expect(changelogFile(root)).toBe(join(root, "publish", "stubs", "CHANGELOG.md"));
  });

  test("is the root CHANGELOG.md when there is no stub, as in the public source", () => {
    writeFileSync(join(root, "CHANGELOG.md"), "## 1.0.0 - 2026-01-02\n- A\n");
    expect(changelogFile(root)).toBe(join(root, "CHANGELOG.md"));
  });

  test("stops with the paths it looked at when neither file exists", () => {
    expect(() => changelogFile(root)).toThrow(join(root, "CHANGELOG.md"));
    expect(() => changelogFile(root)).toThrow(join(root, "publish", "stubs", "CHANGELOG.md"));
  });

  test("the real repository has a file to read", () => {
    expect(changelogFile(resolve(__dirname, ".."))).toMatch(/CHANGELOG\.md$/);
  });
});

describe("readChangelog", () => {
  test("reads the text of the file", () => {
    stub("## 1.0.0 - 2026-01-02\n- Ärlig rad\n");
    expect(readChangelog(root)).toBe("## 1.0.0 - 2026-01-02\n- Ärlig rad\n");
  });

  test("stops with the path when the file is not UTF-8 text", () => {
    stub(new Uint8Array([0xff, 0xfe, 0x23, 0x23]));
    expect(() => readChangelog(root)).toThrow(join(root, "publish", "stubs", "CHANGELOG.md"));
  });

  test("stops with the path when the file cannot be read", () => {
    mkdirSync(join(root, "publish", "stubs", "CHANGELOG.md"), { recursive: true });
    expect(() => readChangelog(root)).toThrow(join(root, "publish", "stubs", "CHANGELOG.md"));
  });
});
