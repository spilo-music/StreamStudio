import { createServer } from 'node:http'
import type { RedirectSession } from './AccountService'

const ListenHost = '127.0.0.1'
const DefaultTimeoutMs = 600_000
const ClosingDelayMs = 1000

export interface LoopbackTexts {
  title: string
  done: string
  failed: string
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => `&#${String(character.charCodeAt(0))};`)
}

function page(texts: LoopbackTexts, succeeded: boolean): string {
  const message = escapeHtml(succeeded ? texts.done : texts.failed)
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(texts.title)}</title><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{height:100%;margin:0}body{display:flex;align-items:center;justify-content:center;background:#0a0b0c;color:#e8eaed;font-family:Segoe UI,Arial,sans-serif}main{text-align:center;padding:2rem}h1{font-size:1.25rem;margin:0 0 .5rem}p{margin:0;color:#9aa0a6}</style></head><body><main><h1>${escapeHtml(texts.title)}</h1><p>${message}</p></main></body></html>`
}

export function startLoopbackRedirect(
  texts: LoopbackTexts,
  timeoutMs: number = DefaultTimeoutMs
): Promise<RedirectSession> {
  return new Promise<RedirectSession>((resolveSession, rejectSession) => {
    let settle: (target: string | null) => void = () => undefined
    const result = new Promise<string | null>((resolveResult) => {
      settle = resolveResult
    })
    let finished = false
    let port = 0
    const server = createServer((request, response) => {
      const url = new URL(request.url ?? '/', `http://${ListenHost}:${String(port)}`)
      const host = request.headers.host ?? ''
      const answer = (status: number, body: string): void => {
        response.writeHead(status, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
          'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
          Connection: 'close'
        })
        response.end(body)
      }
      const carriesAnswer = url.searchParams.has('code') || url.searchParams.has('error')
      if (
        request.method !== 'GET' ||
        host !== `${ListenHost}:${String(port)}` ||
        url.pathname !== '/' ||
        !carriesAnswer ||
        finished
      ) {
        answer(404, '')
        return
      }
      finished = true
      answer(200, page(texts, url.searchParams.has('code')))
      settle(`http://${ListenHost}:${String(port)}${request.url ?? '/'}`)
      setTimeout(close, ClosingDelayMs)
    })
    let timer: ReturnType<typeof setTimeout> | null = null
    function close(): void {
      if (timer !== null) {
        clearTimeout(timer)
        timer = null
      }
      if (server.listening) {
        server.close()
        server.closeAllConnections()
      }
      if (!finished) {
        finished = true
        settle(null)
      }
    }
    server.once('error', rejectSession)
    server.listen(0, ListenHost, () => {
      const address = server.address()
      if (address === null || typeof address === 'string') {
        rejectSession(new Error('The sign-in listener could not start'))
        return
      }
      port = address.port
      timer = setTimeout(close, timeoutMs)
      resolveSession({ redirectUri: `http://${ListenHost}:${String(port)}`, result, close })
    })
  })
}
