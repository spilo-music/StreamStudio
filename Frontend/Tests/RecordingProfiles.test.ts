import { test, expect } from 'bun:test'
import { recordingTarget, validFolder } from '../Source/Renderer/Services/RecordingProfiles'

test('recording targets remain independent of adaptive streaming and migrated presets', () => {
  expect(recordingTarget('High Quality')).toBe(12000)
  expect(recordingTarget('Indistinguishable Quality')).toBe(24000)
  expect(recordingTarget('Same as stream')).toBe(12000)
})

test('recordings use one named subfolder of Movies', () => {
  expect(validFolder('My Clips')).toBe(true)
  for (const name of ['', '..', '../Clips', 'D:\\Videos', '/tmp', 'hidden\nfolder'])
    expect(validFolder(name)).toBe(false)
})
