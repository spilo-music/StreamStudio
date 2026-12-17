import { test, expect } from 'bun:test'
import { recordingTarget } from '../Source/Renderer/Services/RecordingProfiles'

test('recording targets remain independent of adaptive streaming and migrated presets', () => {
  expect(recordingTarget('High Quality')).toBe(12000)
  expect(recordingTarget('Indistinguishable Quality')).toBe(24000)
  expect(recordingTarget('Same as stream')).toBe(12000)
})
