import { cp, mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const output = resolve(root, 'Dist', 'XboxPlayer')
await mkdir(output, { recursive: true })
for (const file of ['Index.html', 'Player.css']) {
  await cp(resolve(root, 'Source', 'XboxPlayer', file), resolve(output, file))
}
