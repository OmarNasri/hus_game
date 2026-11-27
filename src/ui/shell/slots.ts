/**
 * Named mount points of the UI shell. Other UI tasks mount their content into these
 * (`getSlot(root, 'leftPanel')`), they never create top-level containers themselves.
 */
export const SLOT_NAMES = ['topBar', 'leftPanel', 'rightPanel', 'bottomLog', 'overlay', 'canvasHost'] as const;
export type SlotName = (typeof SLOT_NAMES)[number];

/** Slots inside the top bar, left empty by T-006 for later tasks. */
export const TOP_BAR_SLOT_NAMES = ['rankBadge'] as const;
export type TopBarSlotName = (typeof TOP_BAR_SLOT_NAMES)[number];

export type AnySlotName = SlotName | TopBarSlotName;

export const SLOT_ATTR = 'data-slot';

/** CSS selector for a slot. */
export function slotSelector(name: AnySlotName): string {
  return `[${SLOT_ATTR}="${name}"]`;
}

/** Find a slot element under `root`; throws if the shell is not mounted there. */
export function getSlot(root: ParentNode, name: AnySlotName): HTMLElement {
  const el = root.querySelector<HTMLElement>(slotSelector(name));
  if (!el) throw new Error(`UI slot "${name}" not found (is the shell mounted?)`);
  return el;
}
