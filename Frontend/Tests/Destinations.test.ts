import { describe, expect, test } from 'bun:test'
import { createDefaultSettings } from '../Source/Renderer/Models/SettingsModel'
import {
  buildStartPayload,
  createDestination,
  enabledDestinations,
  infoFields,
  migrateLegacyStream,
  validateDestination,
  validateUrl
} from '../Source/Renderer/Services/Destinations'

describe('Destinations', () => {
  test('creates presets with unique ids and names', () => {
    const first = createDestination('twitch', [])
    expect(first.id).toBe('twitch-1')
    expect(first.name).toBe('Twitch')
    expect(first.url).toBe('rtmp://live.twitch.tv/app')
    const second = createDestination('twitch', [first])
    expect(second.id).toBe('twitch-2')
    expect(second.name).toBe('Twitch 2')
    expect(createDestination('youtube', [first]).name).toBe('YouTube')
  })

  test('each platform has its own info fields', () => {
    expect(infoFields('twitch')).toEqual(['title', 'category'])
    expect(infoFields('youtube')).toEqual(['title', 'description', 'privacy', 'latency'])
    expect(infoFields('custom')).toEqual([])
  })

  test('validates the server address by protocol', () => {
    const destination = createDestination('custom', [])
    expect(validateUrl(destination)).toContain('missing')
    destination.url = 'http://example.com'
    expect(validateUrl(destination)).toContain('rtmp://')
    destination.url = 'rtmps://example.com/live'
    expect(validateUrl(destination)).toBeNull()
    destination.protocol = 'Srt'
    expect(validateUrl(destination)).toContain('srt://')
    destination.url = 'srt://example.com:9000'
    expect(validateUrl(destination)).toBeNull()
  })

  test('requires a stream key for platform presets only', () => {
    const twitch = createDestination('twitch', [])
    expect(validateDestination(twitch)).toContain('key')
    twitch.key = ' live_123 '
    expect(validateDestination(twitch)).toBeNull()
    const custom = createDestination('custom', [])
    custom.url = 'rtmp://example.com/live'
    expect(validateDestination(custom)).toBeNull()
  })

  test('builds the start payload from the enabled destinations only', () => {
    const settings = createDefaultSettings()
    const twitch = createDestination('twitch', [])
    twitch.key = 'abc'
    const youtube = createDestination('youtube', [twitch])
    youtube.enabled = false
    settings.stream.destinations = [twitch, youtube]
    settings.stream.bitrateKbps = 5000
    expect(enabledDestinations(settings).map((item) => item.id)).toEqual(['twitch-1'])
    expect(buildStartPayload(settings)).toEqual({
      bitrateKbps: 5000,
      destinations: [
        { id: 'twitch-1', protocol: 'Rtmp', url: 'rtmp://live.twitch.tv/app', key: 'abc' }
      ]
    })
  })

  test('migrates a legacy single stream setting', () => {
    expect(migrateLegacyStream(undefined)).toEqual([])
    expect(migrateLegacyStream({ url: 'rtmp://localhost/live' })).toEqual([])
    const migrated = migrateLegacyStream({ url: 'rtmp://example.com/app', protocol: 'Rtmp' })
    expect(migrated).toHaveLength(1)
    expect(migrated[0]?.url).toBe('rtmp://example.com/app')
    expect(migrated[0]?.kind).toBe('custom')
  })
})
