import {
  closeSync,
  createReadStream,
  createWriteStream,
  fstatSync,
  openSync,
  readSync
} from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { dirname, resolve, sep } from 'node:path'
import { pipeline } from 'node:stream/promises'
import yauzl from 'yauzl'
import type { Readable } from 'node:stream'
import type { Extractor } from './InstallEngine'

export const PayloadMagic = Buffer.from('SSPAYLOAD1\0\0\0\0\0\0', 'latin1')
const FooterSize = 8 + PayloadMagic.length

export interface PayloadLocation {
  offset: number
  length: number
}

export function locatePayload(path: string): PayloadLocation | null {
  let descriptor = -1
  try {
    descriptor = openSync(path, 'r')
    const size = fstatSync(descriptor).size
    if (size < FooterSize) {
      return null
    }
    const footer = Buffer.alloc(FooterSize)
    readSync(descriptor, footer, 0, FooterSize, size - FooterSize)
    if (footer.subarray(8).equals(PayloadMagic)) {
      const length = Number(footer.readBigUInt64LE(0))
      if (length > 0 && length <= size - FooterSize) {
        return { offset: size - FooterSize - length, length }
      }
      return null
    }
    const head = Buffer.alloc(4)
    readSync(descriptor, head, 0, 4, 0)
    return head.readUInt32LE(0) === 0x04034b50 ? { offset: 0, length: size } : null
  } catch {
    return null
  } finally {
    if (descriptor >= 0) {
      closeSync(descriptor)
    }
  }
}

class SliceReader extends yauzl.RandomAccessReader {
  public constructor(
    private readonly path: string,
    private readonly offset: number
  ) {
    super()
  }

  public override _readStreamForRange(start: number, end: number): Readable {
    return createReadStream(this.path, {
      start: this.offset + start,
      end: this.offset + end - 1
    })
  }
}

function openArchive(path: string, location: PayloadLocation): Promise<yauzl.ZipFile> {
  return new Promise((resolvePromise, reject) => {
    yauzl.fromRandomAccessReader(
      new SliceReader(path, location.offset),
      location.length,
      { lazyEntries: true, autoClose: true },
      (error, zipfile) => {
        if (error !== null) {
          reject(error)
        } else {
          resolvePromise(zipfile)
        }
      }
    )
  })
}

function openEntry(zipfile: yauzl.ZipFile, entry: yauzl.Entry): Promise<Readable> {
  return new Promise((resolvePromise, reject) => {
    zipfile.openReadStream(entry, (error, stream) => {
      if (error !== null) {
        reject(error)
      } else {
        resolvePromise(stream)
      }
    })
  })
}

function nextEntry(zipfile: yauzl.ZipFile): Promise<yauzl.Entry | null> {
  return new Promise((resolvePromise, reject) => {
    const onEntry = (entry: yauzl.Entry): void => {
      zipfile.off('end', onEnd)
      zipfile.off('error', onError)
      resolvePromise(entry)
    }
    const onEnd = (): void => {
      zipfile.off('entry', onEntry)
      zipfile.off('error', onError)
      resolvePromise(null)
    }
    const onError = (error: Error): void => {
      zipfile.off('entry', onEntry)
      zipfile.off('end', onEnd)
      reject(error)
    }
    zipfile.once('entry', onEntry)
    zipfile.once('end', onEnd)
    zipfile.once('error', onError)
    zipfile.readEntry()
  })
}

export function safeTarget(root: string, name: string): string | null {
  const base = resolve(root)
  const target = resolve(base, name)
  return target === base || target.startsWith(base + sep) ? target : null
}

export const zipExtractor: Extractor = async (archive, target, onProgress) => {
  const location = locatePayload(archive)
  if (location === null) {
    throw new Error('The installer data is damaged.')
  }
  const zipfile = await openArchive(archive, location)
  const total = zipfile.entryCount
  let count = 0
  for (let entry = await nextEntry(zipfile); entry !== null; entry = await nextEntry(zipfile)) {
    const destination = safeTarget(target, entry.fileName)
    if (destination === null) {
      zipfile.close()
      throw new Error('The installer data contains an unsafe path.')
    }
    if (entry.fileName.endsWith('/')) {
      await mkdir(destination, { recursive: true })
    } else {
      await mkdir(dirname(destination), { recursive: true })
      await pipeline(await openEntry(zipfile, entry), createWriteStream(destination))
    }
    count += 1
    if (count % 25 === 0 || count === total) {
      onProgress(total === 0 ? 1 : count / total, entry.fileName)
    }
  }
  onProgress(1, 'Done')
}
