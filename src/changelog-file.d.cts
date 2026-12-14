/** The path of the changelog text under `root`; throws an Error that names both paths when there is none. */
export function changelogFile(root: string): string;

/** The text of the changelog under `root`; throws an Error that names the path when it cannot be read as UTF-8 text. */
export function readChangelog(root: string): string;
