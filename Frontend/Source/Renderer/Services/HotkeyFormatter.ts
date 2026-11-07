const ModifierKeys = new Set(['Control', 'Shift', 'Alt', 'Meta'])

export function formatHotkey(event: KeyboardEvent): string | null {
  if (ModifierKeys.has(event.key)) {
    return null
  }
  const parts: string[] = []
  if (event.ctrlKey) {
    parts.push('Ctrl')
  }
  if (event.altKey) {
    parts.push('Alt')
  }
  if (event.shiftKey) {
    parts.push('Shift')
  }
  if (event.metaKey) {
    parts.push('Meta')
  }
  parts.push(event.key.length === 1 ? event.key.toUpperCase() : event.key)
  return parts.join('+')
}
