import { createHash, createPublicKey, verify } from 'node:crypto'
import { createReadStream } from 'node:fs'

export function verifyManifest(
  manifest: Buffer,
  signatureBase64: string,
  publicKeyDerBase64: string
): boolean {
  try {
    const signature = Buffer.from(signatureBase64.trim(), 'base64')
    if (signature.length !== 64) {
      return false
    }
    const key = createPublicKey({
      key: Buffer.from(publicKeyDerBase64, 'base64'),
      format: 'der',
      type: 'spki'
    })
    return verify(null, manifest, key, signature)
  } catch {
    return false
  }
}

export function sha512OfFile(path: string): Promise<string> {
  return new Promise((resolvePromise, reject) => {
    const hash = createHash('sha512')
    const input = createReadStream(path)
    input.on('error', reject)
    input.on('data', (chunk) => {
      hash.update(chunk)
    })
    input.on('end', () => {
      resolvePromise(hash.digest('hex'))
    })
  })
}
