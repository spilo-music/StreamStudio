import { cp, mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
await mkdir(resolve(root, 'Dist', 'Assets'), { recursive: true })
await cp(resolve(root, 'Assets', 'Icon.ico'), resolve(root, 'Dist', 'Assets', 'Icon.ico'))
