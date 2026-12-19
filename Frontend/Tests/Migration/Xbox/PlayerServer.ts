import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { IncomingMessage, Server, ServerResponse } from 'node:http'
import { join } from 'node:path'
import type { XboxQuality } from '@Common/XboxContract'
import { describeError } from './DescribeError'

export interface PlayerBackend {
  openSession(consoleId: string, quality: XboxQuality): Promise<void>
  exchangeSdp(offer: string): Promise<string>
  exchangeIce(candidates: string[]): Promise<unknown[]>
  closeSession(): Promise<void>
}

const PreferredPort = 47993
const MaxBodyBytes = 256 * 1024
const ConsoleId = /^[A-Za-z0-9_-]{1,64}$/

const StaticFiles: Record<string, { file: string; type: string }> = {
  '/xbox/player': { file: 'Index.html', type: 'text/html; charset=utf-8' },
  '/xbox/player.js': { file: 'Player.js', type: 'text/javascript; charset=utf-8' },
  '/xbox/player.css': { file: 'Player.css', type: 'text/css; charset=utf-8' }
}

const PageSecurity =
  "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; media-src 'self' blob:; connect-src 'self'"

export function isQuality(value: unknown): value is XboxQuality {
  return value === 720 || value === 1080
}

export class PlayerServer {
  private server: Server | null = null
  private activePort = 0

  public constructor(
    private readonly backend: PlayerBackend,
    private readonly staticDir: string
  ) {}

  public get port(): number {
    return this.activePort
  }

  public baseUrl(): string {
    return this.activePort === 0 ? '' : `http://127.0.0.1:${String(this.activePort)}/xbox/player`
  }

  public async start(preferredPort = PreferredPort): Promise<number> {
    try {
      this.activePort = await this.listen(preferredPort)
    } catch {
      this.activePort = await this.listen(0)
    }
    return this.activePort
  }

  private listen(port: number): Promise<number> {
    return new Promise((resolvePromise, reject) => {
      const server = createServer((request, response) => {
        void this.handle(request, response)
      })
      server.once('error', reject)
      server.listen(port, '127.0.0.1', () => {
        server.off('error', reject)
        this.server = server
        const address = server.address()
        resolvePromise(typeof address === 'object' && address !== null ? address.port : port)
      })
    })
  }

  public stop(): Promise<void> {
    return new Promise((resolvePromise) => {
      if (this.server === null) {
        resolvePromise()
        return
      }
      this.server.close(() => {
        resolvePromise()
      })
      this.server.closeAllConnections()
      this.server = null
    })
  }

  private hostAllowed(request: IncomingMessage): boolean {
    const host = request.headers.host ?? ''
    return (
      host === `127.0.0.1:${String(this.activePort)}` ||
      host === `localhost:${String(this.activePort)}`
    )
  }

  private send(
    response: ServerResponse,
    status: number,
    type: string,
    body: string | Buffer
  ): void {
    response.writeHead(status, {
      'Content-Type': type,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': PageSecurity
    })
    response.end(body)
  }

  private json(response: ServerResponse, status: number, body: unknown): void {
    this.send(response, status, 'application/json', JSON.stringify(body))
  }

  private readBody(request: IncomingMessage): Promise<unknown> {
    return new Promise((resolvePromise, reject) => {
      const chunks: Buffer[] = []
      let size = 0
      request.on('data', (chunk: Buffer) => {
        size += chunk.length
        if (size > MaxBodyBytes) {
          reject(new Error('The request is too large'))
          request.destroy()
          return
        }
        chunks.push(chunk)
      })
      request.on('end', () => {
        try {
          const text = Buffer.concat(chunks).toString('utf8')
          resolvePromise(text === '' ? {} : (JSON.parse(text) as unknown))
        } catch {
          reject(new Error('The request is not valid JSON'))
        }
      })
      request.on('error', reject)
    })
  }

  private async handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    if (!this.hostAllowed(request)) {
      this.send(response, 403, 'text/plain', 'Forbidden')
      return
    }
    const url = new URL(request.url ?? '/', 'http://127.0.0.1')
    if (request.method === 'GET') {
      const entry = StaticFiles[url.pathname]
      if (entry === undefined) {
        this.send(response, 404, 'text/plain', 'Not found')
        return
      }
      try {
        this.send(response, 200, entry.type, await readFile(join(this.staticDir, entry.file)))
      } catch {
        this.send(response, 404, 'text/plain', 'Not found')
      }
      return
    }
    if (request.method !== 'POST' || !url.pathname.startsWith('/xbox/api/')) {
      this.send(response, 404, 'text/plain', 'Not found')
      return
    }
    if (!(request.headers['content-type'] ?? '').startsWith('application/json')) {
      this.json(response, 415, { error: 'JSON only' })
      return
    }
    try {
      const body = await this.readBody(request)
      this.json(response, 200, await this.route(url.pathname, body))
    } catch (error) {
      this.json(response, 400, {
        error: describeError(error)
      })
    }
  }

  private async route(path: string, body: unknown): Promise<unknown> {
    const input = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {}
    switch (path) {
      case '/xbox/api/session': {
        const consoleId = input['consoleId']
        const quality = input['quality']
        if (typeof consoleId !== 'string' || !ConsoleId.test(consoleId) || !isQuality(quality)) {
          throw new Error('Invalid session request')
        }
        await this.backend.openSession(consoleId, quality)
        return { ok: true }
      }
      case '/xbox/api/sdp': {
        const sdp = input['sdp']
        if (typeof sdp !== 'string' || sdp === '') {
          throw new Error('Missing offer')
        }
        return { sdp: await this.backend.exchangeSdp(sdp) }
      }
      case '/xbox/api/ice': {
        const candidates = input['candidates']
        if (!Array.isArray(candidates) || !candidates.every((entry) => typeof entry === 'string')) {
          throw new Error('Invalid candidates')
        }
        return { candidates: await this.backend.exchangeIce(candidates) }
      }
      case '/xbox/api/stop':
        await this.backend.closeSession()
        return { ok: true }
      default:
        throw new Error('Unknown request')
    }
  }
}
