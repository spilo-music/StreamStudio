import { mkdirSync, readdirSync } from 'node:fs'
import { basename, extname, join, resolve } from 'node:path'
import sharp from 'sharp'

const root = resolve(import.meta.dirname, '..')
const source = Bun.argv[2]
const target = join(root, 'Source', 'Assets', 'Screens')
const width = 2400

if (source === undefined) {
  throw new Error('Pass the folder that holds the app screenshots (PNG)')
}

mkdirSync(target, { recursive: true })

for (const file of readdirSync(source)) {
  if (extname(file).toLowerCase() !== '.png') {
    continue
  }
  const name = basename(file, extname(file))
  const output = join(target, `${name}.webp`)
  const info = await sharp(join(source, file))
    .resize({ width, withoutEnlargement: true })
    .webp({ quality: 84, effort: 5 })
    .toFile(output)
  console.log(
    `${name}.webp ${String(info.width)}x${String(info.height)} ${String(Math.round(info.size / 1024))} KB`
  )
}
