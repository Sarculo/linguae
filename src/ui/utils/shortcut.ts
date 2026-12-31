export const DEFAULT_ANNOTATE_PHRASE_SHORTCUT = 'Enter';

const MODIFIER_KEYS = new Set(['Control', 'Shift', 'Alt', 'Meta']);

function normalizeKeyName(key: string): string {
  if (key === ' ') {
    return 'Space';
  }
  if (key.length === 1 && /[a-z]/i.test(key)) {
    return key.toUpperCase();
  }
  return key;
}

export function normalizeShortcutString(raw: string | undefined): string {
  const trimmed = raw?.trim() ?? '';
  return trimmed.length > 0 ? trimmed : DEFAULT_ANNOTATE_PHRASE_SHORTCUT;
}

export function shortcutFromKeyboardEvent(
  e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'>,
): string | null {
  if (MODIFIER_KEYS.has(e.key) || e.key === 'Tab') {
    return null;
  }
  const parts: string[] = [];
  if (e.ctrlKey) parts.push('Ctrl');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');
  if (e.metaKey) parts.push('Meta');
  parts.push(normalizeKeyName(e.key));
  return parts.join('+');
}

export function matchesShortcut(
  e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'>,
  configured: string | undefined,
): boolean {
  const target = normalizeShortcutString(configured);
  const actual = shortcutFromKeyboardEvent(e);
  if (!actual) {
    return false;
  }
  return actual.toLowerCase() === target.toLowerCase();
}
