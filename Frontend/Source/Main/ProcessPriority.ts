import { constants, setPriority } from 'node:os'
import type { ProcessPriority } from '@Common/AppPreferences'

export function priorityLevel(priority: ProcessPriority): number {
  switch (priority) {
    case 'High':
      return constants.priority.PRIORITY_HIGH
    case 'Above Normal':
      return constants.priority.PRIORITY_ABOVE_NORMAL
    case 'Below Normal':
      return constants.priority.PRIORITY_BELOW_NORMAL
    case 'Idle':
      return constants.priority.PRIORITY_LOW
    default:
      return constants.priority.PRIORITY_NORMAL
  }
}

export function applyPriority(processId: number, priority: ProcessPriority): boolean {
  try {
    setPriority(processId, priorityLevel(priority))
    return true
  } catch {
    return false
  }
}
