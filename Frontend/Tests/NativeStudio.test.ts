import { expect, test } from 'bun:test'
import {
  capture,
  hasDisplay,
  nativeServices,
  publish
} from '../Source/Renderer/Services/NativeStudio'

test('native studio keeps display choices per scene and rejects hidden sources', async () => {
  const { ipcClient: client } = nativeServices()
  client.connect()
  expect(client.state).toBe('Connected')
  capture.display.value = 11
  await client.request('Scene.Create', { name: 'Second' })
  await client.request('Scene.Activate', { name: 'Second' })
  expect(capture.display.value).toBeUndefined()
  expect(hasDisplay()).toBeFalse()
  const src = { sceneName: 'Second', sourceName: 'Desktop' }
  await client.request('Source.Add', { ...src, kind: 'monitor_capture' })
  expect(hasDisplay()).toBeTrue()
  await client.request('Source.SetFlags', { ...src, visible: false, locked: false })
  expect(hasDisplay()).toBeFalse()
  await client.request('Scene.Activate', { name: 'Scene' })
  expect(capture.display.value).toBe(11)
  expect(hasDisplay()).toBeTrue()
  await client.request('Scene.Remove', { name: 'Second' })
  client.disconnect()
})

test('native studio starts muted and does not open a new input during recording', async () => {
  const { ipcClient: client } = nativeServices()
  const { channels } = await client.request('Audio.List', {})
  expect(channels.map((c) => c.muted)).toEqual([true, true])
  capture.recording.value = true
  try {
    const result = await client
      .request('Audio.SetMuted', { name: 'Microphone', muted: false })
      .catch((e: unknown) => String(e))
    expect(result).toContain('before recording')
  } finally {
    capture.recording.value = false
  }
})

test('meter events are scoped to active subscriptions', () => {
  let peak = -100
  const off = nativeServices().ipcClient.onEvent('Audio.LevelsUpdated', ({ levels }) => {
    peak = levels[0]?.peakDb ?? -100
  })
  publish('Audio.LevelsUpdated', { levels: [{ name: 'Microphone', peakDb: -5, rmsDb: -11 }] })
  off()
  publish('Audio.LevelsUpdated', { levels: [] })
  expect(peak).toBe(-5)
})

test('stream-only sessions keep the input lock when recording stops', async () => {
  const client = nativeServices().ipcClient
  capture.destinationId.value = 'Loopback'
  try {
    capture.recording.value = true
    expect(capture.encoding.value).toBe(true)
    capture.recording.value = false
    expect(capture.encoding.value).toBe(true)
    const result = await client
      .request('Audio.SetMuted', { name: 'Microphone', muted: false })
      .catch((e: unknown) => String(e))
    expect(result).toContain('before recording or streaming')
  } finally {
    capture.destinationId.value = ''
    capture.recording.value = false
  }
  expect(capture.encoding.value).toBe(false)
})

test('headphone routing requires an active input and combines only selected channels', async () => {
  const client = nativeServices().ipcClient
  const route = (name: string, enabled: boolean) =>
    client.request('Audio.SetMonitoring', { name, enabled })
  const previous = capture.monitor
  const enabled = capture.enabled
  const masks: number[] = []
  capture.monitor = (mask) => {
    masks.push(mask)
    return Promise.resolve()
  }
  try {
    expect(await route('Microphone', true).catch((error: unknown) => String(error))).toContain(
      'Enable this input'
    )
    capture.recording.value = true
    capture.enabled = new Set(['Desktop Audio', 'Microphone'])
    await route('Microphone', true)
    await route('Desktop Audio', true)
    await route('Microphone', false)
    await route('Desktop Audio', false)
    expect(masks).toEqual([2, 3, 1, 0])
  } finally {
    capture.recording.value = false
    capture.enabled = enabled
    capture.monitor = previous
  }
})

test('microphone changes are locked during output and desktop uses the system mix', async () => {
  const client = nativeServices().ipcClient
  const select = (name: string, deviceId: string) =>
    client.request('Audio.SetDevice', { name, deviceId })
  await select('Microphone', 'default')
  expect(await select('Desktop Audio', 'other').catch((error: unknown) => String(error))).toContain(
    'Microphone unavailable'
  )
  capture.recording.value = true
  try {
    expect(await select('Microphone', 'other').catch((error: unknown) => String(error))).toContain(
      'Stop recording'
    )
  } finally {
    capture.recording.value = false
  }
})
