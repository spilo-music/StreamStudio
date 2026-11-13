import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { handleTwitchRequest } from './TwitchGateway'
import { handleGatewayRequest, MaximumBodyBytes } from './YoutubeGateway'
import type { GatewayConfig } from './YoutubeGateway'

const configPath = process.env['STREAMSTUDIO_GATEWAY_CONFIG'] ?? '/etc/streamstudio/gateway.json'
const port = Number(process.env['STREAMSTUDIO_GATEWAY_PORT'] ?? '47200')

interface FullConfig {
  youtube: GatewayConfig
  youtubeDesktop: GatewayConfig | null
  twitch: GatewayConfig | null
}

function credentials(parsed: unknown, name: string): GatewayConfig | null {
  const section =
    typeof parsed === 'object' && parsed !== null
      ? (parsed as Record<string, unknown>)[name]
      : undefined
  const record =
    typeof section === 'object' && section !== null ? (section as Record<string, unknown>) : {}
  const clientId = record['clientId']
  const clientSecret = record['clientSecret']
  if (
    typeof clientId !== 'string' ||
    clientId === '' ||
    typeof clientSecret !== 'string' ||
    clientSecret === ''
  ) {
    return null
  }
  return { clientId, clientSecret }
}

function loadConfig(): FullConfig {
  const parsed: unknown = JSON.parse(readFileSync(configPath, 'utf8'))
  const youtube = credentials(parsed, 'youtube')
  if (youtube === null) {
    throw new Error('The gateway configuration needs youtube.clientId and youtube.clientSecret')
  }
  return {
    youtube,
    youtubeDesktop: credentials(parsed, 'youtubeDesktop'),
    twitch: credentials(parsed, 'twitch')
  }
}

const config = loadConfig()

const server = createServer((request, response) => {
  const chunks: Buffer[] = []
  let size = 0
  let rejected = false
  request.on('data', (chunk: Buffer) => {
    size += chunk.length
    if (size > MaximumBodyBytes && !rejected) {
      rejected = true
      response.writeHead(413, { 'Content-Type': 'application/json', Connection: 'close' })
      response.end('{"error":"payload_too_large"}')
      request.destroy()
      return
    }
    chunks.push(chunk)
  })
  request.on('end', () => {
    if (rejected) {
      return
    }
    const path = (request.url ?? '').split('?')[0] ?? ''
    const fetcher = (url: string, init: RequestInit): Promise<Response> => fetch(url, init)
    const body = Buffer.concat(chunks).toString('utf8')
    const contentType = request.headers['content-type'] ?? ''
    const method = request.method ?? ''
    let answer: Promise<{ status: number; body: string }>
    if (path.startsWith('/api/twitch/')) {
      answer =
        config.twitch === null
          ? Promise.resolve({ status: 404, body: '{"error":"not_found"}' })
          : handleTwitchRequest({ config: config.twitch, fetcher }, method, path, contentType, body)
    } else {
      answer = handleGatewayRequest(
        { config: config.youtube, desktop: config.youtubeDesktop, fetcher },
        method,
        path,
        contentType,
        body
      )
    }
    void answer.then((result) => {
      console.log(`${request.method ?? ''} ${path} ${String(result.status)}`)
      response.writeHead(result.status, {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff'
      })
      response.end(result.body)
    })
  })
  request.on('error', () => {
    response.destroy()
  })
})

server.requestTimeout = 15_000
server.headersTimeout = 10_000
server.listen(port, '127.0.0.1', () => {
  console.log(`Gateway listening on 127.0.0.1:${String(port)}`)
})
