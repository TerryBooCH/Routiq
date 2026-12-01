/**
 * Three-way merge for a trip edited on two devices.
 *   base   = the version this device last loaded / saved
 *   mine   = this device's current version
 *   theirs = what another device saved since
 * Lists of things with an `id` (days, blocks, places, to-dos, lists, flights) are merged item by item:
 * additions from both sides are kept, an item deleted on either side stays deleted (unless the other
 * side changed it), and order follows `theirs` with this device's new items slotted in after their
 * neighbours. When both sides changed the same field, this device's value wins and is counted in `conflicts`.
 */
type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const hasIds = (a: unknown): a is { id: string }[] => Array.isArray(a) && a.length > 0 && a.every((x) => isObj(x) && typeof x.id === "string");
const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

export function merge3<T>(base: T, mine: T, theirs: T): { value: T; conflicts: number } {
  let conflicts = 0;
  const go = (b: unknown, m: unknown, t: unknown): unknown => {
    if (same(m, t)) return m;
    if (same(b, m)) return t;
    if (same(b, t)) return m;
    // both changed
    if (isObj(m) && isObj(t)) {
      const bo = isObj(b) ? b : {};
      const out: Obj = {};
      for (const k of new Set([...Object.keys(t), ...Object.keys(m)])) out[k] = go(bo[k], m[k], t[k]);
      return out;
    }
    const idList = (x: unknown) => hasIds(x) || (Array.isArray(x) && x.length === 0);
    if (idList(m) && idList(t) && (hasIds(m) || hasIds(t)) && (b === undefined || idList(b))) {
      const bl = (Array.isArray(b) ? b : []) as { id: string }[];
      const ml = m as { id: string }[], tl = t as { id: string }[];
      const bById = new Map(bl.map((x) => [x.id, x])), mById = new Map(ml.map((x) => [x.id, x])), tById = new Map(tl.map((x) => [x.id, x]));
      const out: { id: string }[] = [];
      for (const x of tl) {
        if (mById.has(x.id)) out.push(go(bById.get(x.id), mById.get(x.id), x) as { id: string });
        else if (!bById.has(x.id) || !same(bById.get(x.id), x)) out.push(x); // added there, or deleted here but changed there
        // else: deleted on this device
      }
      // this device's new items (and items deleted there but changed here), after the item before them
      ml.forEach((x, i) => {
        if (tById.has(x.id)) return;
        if (bById.has(x.id) && same(bById.get(x.id), x)) return; // deleted there, untouched here
        const prev = ml.slice(0, i).reverse().find((p) => out.some((o) => o.id === p.id));
        const at = prev ? out.findIndex((o) => o.id === prev.id) + 1 : 0;
        out.splice(at, 0, x);
      });
      return out;
    }
    conflicts++;
    return m;
  };
  return { value: go(base, mine, theirs) as T, conflicts };
}
