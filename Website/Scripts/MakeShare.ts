import { join, resolve } from 'node:path'
import sharp from 'sharp'

const root = resolve(import.meta.dirname, '..')
const source = join(root, 'Source', 'Assets', 'Screens', 'studio.webp')
const target = join(root, 'public', 'share.jpg')

const info = await sharp(source)
  .resize({ width: 1200, height: 630, fit: 'cover', position: 'left top' })
  .jpeg({ quality: 86, mozjpeg: true })
  .toFile(target)

console.log(
  `share.jpg ${String(info.width)}x${String(info.height)} ${String(Math.round(info.size / 1024))} KB`
)
