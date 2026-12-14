/**
 * Looking a name up among a record's own entries. A plain object also answers
 * for the names every object has (`constructor`, `toString`, `__proto__`,
 * `hasOwnProperty`, `valueOf`), so a name that is read from the page, from a
 * saved state or from markup is looked up here and nowhere else: only an entry
 * the record itself holds is found.
 */

/**
 * Whether the record itself, not its prototype, has an entry under the name.
 * Written with `Object.prototype.hasOwnProperty.call` and not `Object.hasOwn`,
 * which the browsers of the specification's baseline (Samsung Internet 16.2
 * among them) do not have: the page would not start.
 */
export function hasOwn(record: object, name: string): boolean {
  // biome-ignore lint/suspicious/noPrototypeBuiltins: its fix is `Object.hasOwn`, which the baseline browsers lack (see above)
  return Object.prototype.hasOwnProperty.call(record, name);
}

/** The entry of the record under the name, or undefined where the record has none of its own. */
export function ownEntry<T>(record: Readonly<Record<string, T>>, name: string): T | undefined {
  return hasOwn(record, name) ? record[name] : undefined;
}
