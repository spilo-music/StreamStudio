import { constants } from 'node:os'
import { describe, expect, test } from 'bun:test'
import { isAppPreferences, ProcessPriorities } from '../Source/Common/AppPreferences'
import { priorityLevel } from '../Source/Main/ProcessPriority'

describe('app preferences', () => {
  test('accepts a complete, valid set and rejects anything else', () => {
    const valid = {
      language: 'hu',
      confirmExit: true,
      showTrayIcon: false,
      processPriority: 'High'
    }
    expect(isAppPreferences(valid)).toBe(true)
    expect(isAppPreferences({ ...valid, processPriority: 'Realtime' })).toBe(false)
    expect(isAppPreferences({ ...valid, confirmExit: 'yes' })).toBe(false)
    expect(isAppPreferences({ ...valid, language: 'xx' })).toBe(false)
    expect(isAppPreferences({ confirmExit: true })).toBe(false)
    expect(isAppPreferences(null)).toBe(false)
  })

  test('maps every priority name to a distinct operating system level', () => {
    const levels = ProcessPriorities.map((name) => priorityLevel(name))
    expect(new Set(levels).size).toBe(ProcessPriorities.length)
    expect(priorityLevel('Normal')).toBe(constants.priority.PRIORITY_NORMAL)
    expect(priorityLevel('High')).toBeLessThan(priorityLevel('Normal'))
    expect(priorityLevel('Idle')).toBeGreaterThan(priorityLevel('Below Normal'))
  })
})
