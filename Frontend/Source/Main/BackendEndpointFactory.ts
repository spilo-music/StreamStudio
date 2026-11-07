import { randomBytes } from 'node:crypto'
import { createServer } from 'node:net'

export interface BackendEndpointDescriptor {
  port: number
  framePort: number
  token: string
  url: string
  frameUrl: string
}

export class BackendEndpointFactory {
  public async create(): Promise<BackendEndpointDescriptor> {
    const port = await this.findFreePort()
    let framePort = await this.findFreePort()
    while (framePort === port) {
      framePort = await this.findFreePort()
    }
    const token = randomBytes(24).toString('hex')
    return {
      port,
      framePort,
      token,
      url: `ws://127.0.0.1:${String(port)}/?token=${token}`,
      frameUrl: `ws://127.0.0.1:${String(framePort)}/?token=${token}`
    }
  }

  private findFreePort(): Promise<number> {
    return new Promise<number>((resolve, reject) => {
      const probe = createServer()
      probe.once('error', reject)
      probe.listen(0, '127.0.0.1', () => {
        const address = probe.address()
        if (address === null || typeof address === 'string') {
          probe.close()
          reject(new Error('Unable to determine a free port'))
          return
        }
        probe.close(() => {
          resolve(address.port)
        })
      })
    })
  }
}
