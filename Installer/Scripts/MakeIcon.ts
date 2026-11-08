import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { Resvg } from '@resvg/resvg-js'
import pngToIco from 'png-to-ico'

const assets = resolve(import.meta.dirname, '../Assets')
const svg = await Bun.file(resolve(assets, 'Icon.svg')).text()
await mkdir(assets, { recursive: true })

function render(size: number): Buffer {
  return new Resvg(svg, { fitTo: { mode: 'width', value: size } }).render().asPng()
}

const sizes = [16, 24, 32, 48, 64, 128, 256]
const frames = sizes.map((size) => render(size))
await Bun.write(resolve(assets, 'Icon.ico'), await pngToIco(frames))
await Bun.write(resolve(assets, 'Icon.png'), render(512))
console.log('Wrote Icon.ico and Icon.png')

function toBmp(width: number, height: number, rgba: Uint8Array): Buffer {
  const rowSize = Math.ceil((width * 3) / 4) * 4
  const header = Buffer.alloc(54)
  header.write('BM', 0, 'latin1')
  header.writeUInt32LE(54 + rowSize * height, 2)
  header.writeUInt32LE(54, 10)
  header.writeUInt32LE(40, 14)
  header.writeInt32LE(width, 18)
  header.writeInt32LE(height, 22)
  header.writeUInt16LE(1, 26)
  header.writeUInt16LE(24, 28)
  header.writeUInt32LE(rowSize * height, 34)
  const body = Buffer.alloc(rowSize * height)
  for (let y = 0; y < height; y += 1) {
    const target = (height - 1 - y) * rowSize
    for (let x = 0; x < width; x += 1) {
      const source = (y * width + x) * 4
      body[target + x * 3] = rgba[source + 2] ?? 0
      body[target + x * 3 + 1] = rgba[source + 1] ?? 0
      body[target + x * 3 + 2] = rgba[source] ?? 0
    }
  }
  return Buffer.concat([header, body])
}

const splash = new Resvg(await Bun.file(resolve(assets, 'Splash.svg')).text(), {
  fitTo: { mode: 'width', value: 480 }
}).render()
await Bun.write(resolve(assets, 'Splash.bmp'), toBmp(splash.width, splash.height, splash.pixels))
console.log('Wrote Splash.bmp')
