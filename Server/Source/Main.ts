import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { handleGatewayRequest, MaximumBodyBytes } from './YoutubeGateway'
import type { GatewayConfig } from './YoutubeGateway'

const configPath = process.env['STREAMSTUDIO_GATEWAY_CONFIG'] ?? '/etc/streamstudio/gateway.json'
const port = Number(process.env['STREAMSTUDIO_GATEWAY_PORT'] ?? '47200')

function loadConfig(): GatewayConfig {
  const parsed: unknown = JSON.parse(readFileSync(configPath, 'utf8'))
  const youtube =
    typeof parsed === 'object' && parsed !== null
      ? (parsed as Record<string, unknown>)['youtube']
      : undefined
  const record =
    typeof youtube === 'object' && youtube !== null ? (youtube as Record<string, unknown>) : {}
  const clientId = record['clientId']
  const clientSecret = record['clientSecret']
  if (
    typeof clientId !== 'string' ||
    clientId === '' ||
    typeof clientSecret !== 'string' ||
    clientSecret === ''
  ) {
    throw new Error('The gateway configuration needs youtube.clientId and youtube.clientSecret')
  }
  return { clientId, clientSecret }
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
    void handleGatewayRequest(
      { config, fetcher: (url, init) => fetch(url, init) },
      request.method ?? '',
      path,
      request.headers['content-type'] ?? '',
      Buffer.concat(chunks).toString('utf8')
    ).then((result) => {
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
