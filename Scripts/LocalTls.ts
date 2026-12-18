import { writeFileSync, readFileSync, unlinkSync } from 'node:fs'
import { connect } from 'node:net'
import { createServer } from 'node:tls'
import { join } from 'node:path'

export async function interruptingProxy(dir: string, ports: number[], outage = false) {
  const run = (...args: string[]) => {
    const openssl = Bun.spawnSync(['openssl', ...args], { cwd: dir })
    if (openssl.exitCode !== 0) throw Error(openssl.stderr.toString())
  }
  writeFileSync(
    join(dir, 'Local.cnf'),
    `[req]
distinguished_name=dn
[dn]
[root]
basicConstraints=critical,CA:TRUE
keyUsage=critical,keyCertSign,cRLSign
[server]
basicConstraints=critical,CA:FALSE
keyUsage=critical,digitalSignature,keyEncipherment
extendedKeyUsage=serverAuth
subjectAltName=IP:127.0.0.1
`
  )
  const req = ['-new', '-newkey', 'rsa:2048', '-nodes', '-sha256', '-config', 'Local.cnf']
  run(
    'req',
    ...req,
    '-x509',
    '-days',
    '1',
    '-extensions',
    'root',
    '-subj',
    '/CN=StreamStudio Test',
    '-keyout',
    'Root.key',
    '-out',
    'Root.pem'
  )
  run('req', ...req, '-subj', '/CN=127.0.0.1', '-keyout', 'Server.key', '-out', 'Server.csr')
  run(
    'x509',
    '-req',
    '-in',
    'Server.csr',
    '-CA',
    'Root.pem',
    '-CAkey',
    'Root.key',
    '-set_serial',
    '2',
    '-days',
    '1',
    '-sha256',
    '-extfile',
    'Local.cnf',
    '-extensions',
    'server',
    '-out',
    'Server.pem'
  )
  const key = readFileSync(join(dir, 'Server.key'))
  for (const name of ['Root.key', 'Server.key']) unlinkSync(join(dir, name))
  let count = 0
  const server = createServer({ key, cert: readFileSync(join(dir, 'Server.pem')) }, (client) => {
    count++
    if (outage && (count === 2 || count === 3)) return client.destroy()
    const port = ports[outage && count === 4 ? 1 : count - 1]
    if (!port) return client.destroy()
    const upstream = connect(port, '127.0.0.1')
    const close = () => {
      client.destroy()
      upstream.destroy()
    }
    client.on('error', close)
    upstream.on('error', close)
    client.once('close', () => upstream.destroy())
    upstream.once('close', () => client.destroy())
    client.pipe(upstream).pipe(client)
    if (count === 1) {
      const timer = setTimeout(close, 4200)
      client.once('close', () => clearTimeout(timer))
    }
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const address = server.address()
  if (!address || typeof address === 'string') throw Error('TLS listener unavailable')
  return { port: address.port, close: () => server.close(), connections: () => count }
}
