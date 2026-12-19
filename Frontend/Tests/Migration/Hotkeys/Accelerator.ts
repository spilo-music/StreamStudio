const Modifiers = new Set(['Ctrl', 'Alt', 'Shift', 'Meta'])
const NamedKeys: Record<string, string> = {
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  ' ': 'Space',
  Escape: 'Esc',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
  Home: 'Home',
  End: 'End',
  Insert: 'Insert',
  Delete: 'Delete',
  Enter: 'Return',
  Tab: 'Tab'
}

function isKey(part: string): boolean {
  return (
    /^[A-Z0-9]$/.test(part) ||
    /^F([1-9]|1[0-9]|2[0-4])$/.test(part) ||
    Object.values(NamedKeys).includes(part)
  )
}

export function toAccelerator(combo: string): string | null {
  const parts = combo.split('+')
  const key = parts.pop()
  if (key === undefined || key === '') {
    return null
  }
  const mapped = NamedKeys[key] ?? key
  if (!isKey(mapped) || parts.length > 3) {
    return null
  }
  if (parts.length === 0 && !/^F\d+$/.test(mapped)) {
    return null
  }
  if (!parts.every((part) => Modifiers.has(part)) || new Set(parts).size !== parts.length) {
    return null
  }
  return [...parts.map((part) => (part === 'Ctrl' ? 'CommandOrControl' : part)), mapped].join('+')
}
