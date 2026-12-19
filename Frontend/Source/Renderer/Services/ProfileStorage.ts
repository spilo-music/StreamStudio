export type StoragePort = Pick<Storage, 'getItem' | 'setItem'>

export function readProfile<T>(
  storage: StoragePort,
  key: string,
  decode: (raw: string) => T,
  fallback: T,
  archiveInvalid = false
): T {
  for (const name of [key, key + '.previous']) {
    let raw: string | null
    try {
      raw = storage.getItem(name)
    } catch {
      return fallback
    }
    if (raw === null) continue
    try {
      return decode(raw)
    } catch {
      if (archiveInvalid && name === key) {
        try {
          storage.setItem(key + '.invalid.latest', raw)
        } catch {
          // A full store must not prevent recovery from the previous copy.
        }
      }
    }
  }
  return fallback
}

export function writeProfile<T>(
  storage: StoragePort,
  key: string,
  current: T,
  next: T,
  encode: (data: T) => string
) {
  const serialized = encode(next)
  storage.setItem(key + '.previous', encode(current))
  storage.setItem(key, serialized)
}
