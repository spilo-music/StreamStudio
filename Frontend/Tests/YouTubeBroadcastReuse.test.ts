import { describe, expect, test } from 'bun:test'
import { YouTubeClient } from '../Source/Main/Accounts/ProviderClients'
import { DefaultEndpoints } from '../Source/Main/Accounts/AccountTypes'
import type { StreamInfoInput } from '../Source/Common/AccountContract'

function info(): StreamInfoInput {
  return {
    title: 'My stream',
    category: '',
    categoryId: '',
    description: '',
    privacy: 'public',
    latency: 'low'
  }
}

function json(body: unknown): Promise<Response> {
  return Promise.resolve(
    new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    })
  )
}

describe('YouTubeClient.prepare broadcast reuse', () => {
  test('reuses an existing upcoming broadcast instead of creating a new one', async () => {
    const calls: { url: string; method: string; body: string }[] = []
    const fetcher = (input: string, init?: RequestInit): Promise<Response> => {
      const url = input
      const method = init?.method ?? 'GET'
      calls.push({ url, method, body: typeof init?.body === 'string' ? init.body : '' })
      if (url.includes('/liveStreams?part=snippet,cdn&mine=true')) {
        return json({
          items: [
            {
              id: 'stream1',
              cdn: {
                ingestionType: 'rtmp',
                ingestionInfo: { ingestionAddress: 'rtmp://a', streamName: 'key1' }
              }
            }
          ]
        })
      }
      if (url.includes('/liveBroadcasts?part=status&broadcastStatus=upcoming')) {
        return json({ items: [{ id: 'broadcast1', status: { lifeCycleStatus: 'ready' } }] })
      }
      if (url.includes('/liveBroadcasts?part=snippet,status,contentDetails') && method === 'PUT') {
        return json({ id: 'broadcast1' })
      }
      if (url.includes('/liveBroadcasts/bind')) {
        return json({ id: 'broadcast1' })
      }
      throw new Error(`unexpected request: ${method} ${url}`)
    }
    const client = new YouTubeClient({ clientId: 'id' }, DefaultEndpoints, fetcher)
    const prepared = await client.prepare('token', info())
    expect(prepared).toEqual({ url: 'rtmp://a', key: 'key1' })
    const createCall = calls.find(
      (call) =>
        call.url.includes('/liveBroadcasts?part=snippet,status,contentDetails') &&
        call.method === 'POST'
    )
    expect(createCall).toBeUndefined()
    const updateCall = calls.find((call) => call.method === 'PUT')
    expect(updateCall).toBeDefined()
    const parsedBody = JSON.parse(updateCall?.body ?? '{}') as { id?: string }
    expect(parsedBody.id).toBe('broadcast1')
  })

  test('creates a new broadcast when nothing reusable exists', async () => {
    const calls: { url: string; method: string }[] = []
    const fetcher = (input: string, init?: RequestInit): Promise<Response> => {
      const url = input
      const method = init?.method ?? 'GET'
      calls.push({ url, method })
      if (url.includes('/liveStreams?part=snippet,cdn&mine=true')) {
        return json({
          items: [
            {
              id: 'stream1',
              cdn: {
                ingestionType: 'rtmp',
                ingestionInfo: { ingestionAddress: 'rtmp://a', streamName: 'key1' }
              }
            }
          ]
        })
      }
      if (url.includes('/liveBroadcasts?part=status&broadcastStatus=upcoming')) {
        return json({ items: [] })
      }
      if (url.includes('/liveBroadcasts?part=snippet,status,contentDetails') && method === 'POST') {
        return json({ id: 'broadcast2' })
      }
      if (url.includes('/liveBroadcasts/bind')) {
        return json({ id: 'broadcast2' })
      }
      throw new Error(`unexpected request: ${method} ${url}`)
    }
    const client = new YouTubeClient({ clientId: 'id' }, DefaultEndpoints, fetcher)
    const prepared = await client.prepare('token', info())
    expect(prepared).toEqual({ url: 'rtmp://a', key: 'key1' })
    expect(
      calls.some(
        (call) =>
          call.url.includes('/liveBroadcasts?part=snippet,status,contentDetails') &&
          call.method === 'POST'
      )
    ).toBe(true)
  })

  test('ignores a broadcast that is already live or complete when looking for one to reuse', async () => {
    const calls: { url: string; method: string }[] = []
    const fetcher = (input: string, init?: RequestInit): Promise<Response> => {
      const url = input
      const method = init?.method ?? 'GET'
      calls.push({ url, method })
      if (url.includes('/liveStreams?part=snippet,cdn&mine=true')) {
        return json({
          items: [
            {
              id: 'stream1',
              cdn: {
                ingestionType: 'rtmp',
                ingestionInfo: { ingestionAddress: 'rtmp://a', streamName: 'key1' }
              }
            }
          ]
        })
      }
      if (url.includes('/liveBroadcasts?part=status&broadcastStatus=upcoming')) {
        return json({ items: [{ id: 'liveOne', status: { lifeCycleStatus: 'live' } }] })
      }
      if (url.includes('/liveBroadcasts?part=snippet,status,contentDetails') && method === 'POST') {
        return json({ id: 'broadcast3' })
      }
      if (url.includes('/liveBroadcasts/bind')) {
        return json({ id: 'broadcast3' })
      }
      throw new Error(`unexpected request: ${method} ${url}`)
    }
    const client = new YouTubeClient({ clientId: 'id' }, DefaultEndpoints, fetcher)
    await client.prepare('token', info())
    expect(
      calls.some(
        (call) =>
          call.url.includes('/liveBroadcasts?part=snippet,status,contentDetails') &&
          call.method === 'POST'
      )
    ).toBe(true)
  })
})
