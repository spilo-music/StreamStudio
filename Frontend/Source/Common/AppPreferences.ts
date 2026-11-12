export const ProcessPriorities = ['High', 'Above Normal', 'Normal', 'Below Normal', 'Idle'] as const

export type ProcessPriority = (typeof ProcessPriorities)[number]

export interface AppPreferences {
  confirmExit: boolean
  showTrayIcon: boolean
  processPriority: ProcessPriority
}

export function isAppPreferences(value: unknown): value is AppPreferences {
  if (typeof value !== 'object' || value === null) {
    return false
  }
  const record = value as Record<string, unknown>
  return (
    typeof record['confirmExit'] === 'boolean' &&
    typeof record['showTrayIcon'] === 'boolean' &&
    typeof record['processPriority'] === 'string' &&
    (ProcessPriorities as readonly string[]).includes(record['processPriority'])
  )
}
