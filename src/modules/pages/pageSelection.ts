/**
 * Thumbnail selection rules (pure): click selects one, Ctrl/⌘ toggles,
 * Shift extends from the anchor. Returns the new selection and anchor.
 */
export function nextPageSelection(
  order: string[],
  selected: ReadonlySet<string>,
  anchor: string | null,
  clicked: string,
  mods: { toggle: boolean; range: boolean },
): { selected: Set<string>; anchor: string } {
  if (mods.range && anchor && order.includes(anchor)) {
    const a = order.indexOf(anchor)
    const b = order.indexOf(clicked)
    const [from, to] = a < b ? [a, b] : [b, a]
    const range = order.slice(from, to + 1)
    const next = mods.toggle ? new Set([...selected, ...range]) : new Set(range)
    return { selected: next, anchor }
  }
  if (mods.toggle) {
    const next = new Set(selected)
    if (next.has(clicked)) next.delete(clicked)
    else next.add(clicked)
    return { selected: next, anchor: clicked }
  }
  return { selected: new Set([clicked]), anchor: clicked }
}

/** Index in the list of remaining pages where moved pages land, for a drop before `beforeIndex` of the full list. */
export function dropIndexAmongRest(order: string[], moving: ReadonlySet<string>, beforeIndex: number): number {
  let n = 0
  for (let i = 0; i < Math.min(beforeIndex, order.length); i++) if (!moving.has(order[i])) n++
  return n
}
