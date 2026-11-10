import { generateKeyPairSync } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

const privatePath =
  process.env['STREAMSTUDIO_UPDATE_KEY'] ?? join(homedir(), '.streamstudio', 'update-signing.pem')
const publicModule = resolve(
  import.meta.dirname,
  '../../Frontend/Source/Main/Updates/UpdatePublicKey.ts'
)

if (existsSync(privatePath)) {
  throw new Error(
    `A signing key already exists at ${privatePath}. Delete it only if you mean to replace it.`
  )
}

const { publicKey, privateKey } = generateKeyPairSync('ed25519')
mkdirSync(dirname(privatePath), { recursive: true })
writeFileSync(privatePath, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 })
try {
  chmodSync(privatePath, 0o600)
} catch {
  console.warn('Could not restrict the key file permissions.')
}

const der = publicKey.export({ type: 'spki', format: 'der' }).toString('base64')
writeFileSync(publicModule, `export const UpdatePublicKey = '${der}'\n`)
console.log(`Private key written to ${privatePath}. Back it up and never commit it.`)
console.log(`Public key written to ${publicModule}.`)
