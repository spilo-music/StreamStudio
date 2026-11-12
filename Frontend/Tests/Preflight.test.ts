import { describe, expect, test } from 'bun:test'
import type { DestinationConfig, DestinationKind } from '../Source/Renderer/Models/SettingsModel'
import { blocking, liveIssue, localChecks } from '../Source/Renderer/Services/Preflight'
import type { PreflightInput } from '../Source/Renderer/Services/Preflight'

function destination(change: Partial<DestinationConfig> = {}): DestinationConfig {
  return {
    id: 'custom-1',
    kind: 'custom',
    name: 'My server',
    enabled: true,
    protocol: 'Rtmp',
    url: 'rtmp://live.example.test/app',
    key: 'secret-key',
    info: {
      title: '',
      category: '',
      categoryId: '',
      description: '',
      privacy: 'public',
      latency: 'low'
    },
    ...change
  }
}

function input(change: Partial<PreflightInput> = {}): PreflightInput {
  return {
    engineConnected: true,
    networkOnline: true,
    streaming: false,
    destinations: [destination()],
    isLinked: () => false,
    visibleSources: 2,
    microphoneMuted: false,
    desktopMuted: false,
    bitrateKbps: 6000,
    ...change
  }
}

function ids(issues: { id: string }[]): string[] {
  return issues.map((issue) => issue.id)
}

describe('local go live checks', () => {
  test('a healthy setup has nothing to report', () => {
    expect(localChecks(input())).toEqual([])
  })

  test('blocks when the engine or the internet is missing, or you are already live', () => {
    const issues = localChecks(
      input({ engineConnected: false, networkOnline: false, streaming: true })
    )
    expect(ids(issues)).toEqual(['engine', 'network', 'streaming'])
    expect(blocking(issues)).toBe(true)
  })

  test('blocks when no destination is on or a destination is incomplete', () => {
    expect(ids(localChecks(input({ destinations: [] })))).toContain('destinations')
    const missingKey = localChecks(
      input({ destinations: [destination({ id: 'kick-1', kind: 'kick', name: 'Kick', key: '' })] })
    )
    expect(ids(missingKey)).toEqual(['destination-kick-1'])
    expect(missingKey[0]?.title).toContain('stream key is missing')
  })

  test('a linked account needs no stream key', () => {
    const issues = localChecks(
      input({
        destinations: [
          destination({ id: 'twitch-1', kind: 'twitch', name: 'Twitch', key: '', url: '' })
        ],
        isLinked: (kind: DestinationKind) => kind === 'twitch'
      })
    )
    expect(issues).toEqual([])
  })

  test('blocks two destinations that stream to the same place', () => {
    const same = localChecks(
      input({
        destinations: [destination({ id: 'a', name: 'A' }), destination({ id: 'b', name: 'B' })]
      })
    )
    expect(ids(same)).toEqual(['duplicate-a-b'])
    const differentKeys = localChecks(
      input({
        destinations: [
          destination({ id: 'a', name: 'A' }),
          destination({ id: 'b', name: 'B', key: 'other-key' })
        ]
      })
    )
    expect(differentKeys).toEqual([])
    const twoLinkedTwitch = localChecks(
      input({
        destinations: [
          destination({ id: 'a', kind: 'twitch', name: 'Twitch', key: '' }),
          destination({ id: 'b', kind: 'twitch', name: 'Twitch 2', key: '' })
        ],
        isLinked: () => true
      })
    )
    expect(ids(twoLinkedTwitch)).toEqual(['duplicate-a-b'])
  })

  test('only warns about a missing picture, muted sound and a high Twitch bitrate', () => {
    const empty = localChecks(input({ visibleSources: 0 }))
    expect(ids(empty)).toEqual(['empty-scene'])
    expect(blocking(empty)).toBe(false)
    expect(ids(localChecks(input({ microphoneMuted: true })))).toEqual(['microphone'])
    expect(ids(localChecks(input({ microphoneMuted: true, desktopMuted: true })))).toEqual([
      'silent'
    ])
    expect(ids(localChecks(input({ desktopMuted: true })))).toEqual([])
    const twitchHigh = localChecks(
      input({
        destinations: [destination({ kind: 'twitch', url: 'rtmp://live.twitch.tv/app' })],
        bitrateKbps: 10000
      })
    )
    expect(ids(twitchHigh)).toEqual(['bitrate'])
    expect(ids(localChecks(input({ bitrateKbps: 10000 })))).toEqual([])
  })
})

describe('platform live check', () => {
  test('warns, with the running title, when the channel is already live', () => {
    const issue = liveIssue(destination({ id: 'twitch-1', name: 'Twitch' }), {
      live: true,
      detail: 'Speedrun night'
    })
    expect(issue?.severity).toBe('warning')
    expect(issue?.title).toContain('Twitch says the channel is already live')
    expect(issue?.detail).toContain('Speedrun night')
  })

  test('says nothing when the channel is free', () => {
    expect(liveIssue(destination(), { live: false, detail: '' })).toBeNull()
  })
})
