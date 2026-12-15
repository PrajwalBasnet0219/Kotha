import type { OpeningKind, OpeningStyle } from '../blueprint/types';
import { uid } from './store';

export type CustomOpeningType = {
  id: string;
  name: string;
  kind: OpeningKind;
  width: number;
  height: number;
  sill: number;
  style: OpeningStyle;
  panels: number;
};

const KEY = 'kotha:opening-types:v1';

export const DOOR_STYLES: Array<{ value: OpeningStyle; label: string }> = [
  { value: 'single', label: 'Single swing' },
  { value: 'double', label: 'Double swing' },
  { value: 'sliding', label: 'Sliding' },
  { value: 'folding', label: 'Folding' },
  { value: 'pocket', label: 'Pocket' },
  { value: 'opening', label: 'Opening, no leaf' },
];

export const WINDOW_STYLES: Array<{ value: OpeningStyle; label: string }> = [
  { value: 'fixed', label: 'Fixed' },
  { value: 'casement', label: 'Casement' },
  { value: 'sliding', label: 'Sliding' },
  { value: 'bay', label: 'Bay' },
  { value: 'arched', label: 'Arched' },
];

export function styleLabel(kind: OpeningKind, style: OpeningStyle | undefined): string {
  const list = kind === 'door' ? DOOR_STYLES : WINDOW_STYLES;
  return list.find((entry) => entry.value === style)?.label ?? list[0]?.label ?? 'Standard';
}

export function readOpeningTypes(): CustomOpeningType[] {
  try {
    const raw = window.localStorage.getItem(KEY);
    const parsed = raw ? (JSON.parse(raw) as CustomOpeningType[]) : [];
    return Array.isArray(parsed) ? parsed.filter((entry) => entry && entry.id && entry.kind) : [];
  } catch {
    return [];
  }
}

function write(types: CustomOpeningType[]): CustomOpeningType[] {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(types));
  } catch {
    /* keep working in memory */
  }
  try { window.dispatchEvent(new CustomEvent('kotha:ui-preference')); } catch { /* non-browser */ }
  try { window.dispatchEvent(new CustomEvent('kotha:opening-types-changed')); } catch { /* non-browser */ }
  return types;
}

/** Replace the saved types wholesale (used when applying synced settings). */
export function replaceOpeningTypes(types: CustomOpeningType[]): CustomOpeningType[] {
  return write(Array.isArray(types) ? types.filter((entry) => entry && entry.id && entry.kind) : []);
}

export function saveOpeningType(
  input: Omit<CustomOpeningType, 'id'> & { id?: string },
): CustomOpeningType[] {
  const types = readOpeningTypes();
  const entry: CustomOpeningType = { ...input, id: input.id ?? uid('otype') };
  const next = input.id
    ? types.map((type) => (type.id === input.id ? entry : type))
    : [...types, entry];
  return write(next);
}

export function removeOpeningType(id: string): CustomOpeningType[] {
  return write(readOpeningTypes().filter((entry) => entry.id !== id));
}
