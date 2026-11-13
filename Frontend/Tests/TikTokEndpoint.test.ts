import { describe, expect, test } from 'bun:test'
import {
  findStreamEndpoint,
  pairFromFields,
  splitPushUrl
} from '../Source/Main/Accounts/TikTokEndpoint'

describe('splitPushUrl', () => {
  test('splits the server from the key', () => {
    expect(
      splitPushUrl('rtmp://push-rtmp-f5.tiktokcdn.com/game/stream-123?expire=9&sign=ab')
    ).toEqual({
      url: 'rtmp://push-rtmp-f5.tiktokcdn.com/game',
      key: 'stream-123?expire=9&sign=ab'
    })
  })

  test('decodes escaped ampersands', () => {
    expect(splitPushUrl('rtmp://host/game/key?a=1\\u0026b=2')?.key).toBe('key?a=1&b=2')
  })

  test('rejects text without a push address', () => {
    expect(splitPushUrl('nothing here')).toBeNull()
    expect(splitPushUrl('rtmp://host/')).toBeNull()
  })
})

describe('findStreamEndpoint', () => {
  test('reads a nested push url from a JSON answer', () => {
    const body = JSON.stringify({
      data: { stream_url: { rtmp_push_url: 'rtmp://push.example/game/abc123?x=1' } }
    })
    expect(findStreamEndpoint(body)).toEqual({ url: 'rtmp://push.example/game', key: 'abc123?x=1' })
  })

  test('returns null for an answer without a stream', () => {
    expect(findStreamEndpoint(JSON.stringify({ data: { title: 'hello' } }))).toBeNull()
  })

  test('falls back to scanning plain text', () => {
    expect(findStreamEndpoint('<p>rtmp://host/app/key99</p>')?.key).toBe('key99')
  })
})

describe('pairFromFields', () => {
  test('pairs a server field with a key field', () => {
    expect(pairFromFields(['rtmp://push.example/game', 'abcdef123456'])).toEqual({
      url: 'rtmp://push.example/game',
      key: 'abcdef123456'
    })
  })

  test('splits a server that already carries the key', () => {
    expect(pairFromFields(['rtmp://push.example/game/key-1?sign=z'])?.key).toBe('key-1?sign=z')
  })

  test('returns null without a server address', () => {
    expect(pairFromFields(['hello', 'world'])).toBeNull()
  })
})
