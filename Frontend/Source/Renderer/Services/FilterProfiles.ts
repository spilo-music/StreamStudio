import type { AudioFilterInfo } from '@Protocol/ProtocolTypes'
import { FilterDescriptions, numericValue } from './AudioFilters'
import { defaults, nativeFilters } from './NativeFilters'
import { readProfile, writeProfile } from './ProfileStorage'
import type { StoragePort } from './ProfileStorage'

export const key = 'streamstudio.filters.v1'
export function validate(input: AudioFilterInfo[][]) {
  if (!Array.isArray(input) || input.length !== 2) throw new Error('Invalid channel count')
  for (const list of input) {
    if (!Array.isArray(list) || list.length !== FilterDescriptions.length)
      throw new Error('Invalid filters')
    for (const description of FilterDescriptions) {
      const filter = list.find((f) => f.kind === description.kind)
      if (!filter || typeof filter.enabled !== 'boolean') throw new Error('Invalid filter')
      for (const slider of description.sliders) {
        const value = numericValue(filter, slider.key, NaN)
        if (!Number.isFinite(value) || value < slider.min || value > slider.max)
          throw new Error('Invalid filter value')
      }
    }
  }
  return input
}

export class FilterProfiles {
  private lists: AudioFilterInfo[][]
  private pending = Promise.resolve()

  public constructor(private readonly storage?: StoragePort) {
    const initial = [defaults(), defaults()]
    this.lists = storage
      ? readProfile(
          storage,
          key,
          (raw) => validate(JSON.parse(raw) as AudioFilterInfo[][]),
          initial
        )
      : initial
  }

  public get(index: number) {
    return structuredClone(this.lists[index] ?? [])
  }
  public settings() {
    return this.lists.map(nativeFilters)
  }

  // A voice preset changes several filters together. Queue writes so an older reply cannot overwrite a later slider change.
  public change(
    index: number,
    update: AudioFilterInfo,
    apply: (filters: ReturnType<typeof nativeFilters>[]) => Promise<void>
  ) {
    const operation = this.pending.then(async () => {
      const next = structuredClone(this.lists)
      const filter = next[index]?.find((f) => f.kind === update.kind)
      if (!filter) throw new Error('Unknown filter')
      filter.enabled = update.enabled
      filter.values = JSON.parse(JSON.stringify(update.values)) as AudioFilterInfo['values']
      validate(next)
      if (this.storage)
        writeProfile(this.storage, key, this.lists, next, (value) => JSON.stringify(value))
      try {
        await apply(next.map(nativeFilters))
      } catch (error) {
        this.storage?.setItem(key, JSON.stringify(this.lists))
        throw error
      }
      this.lists = next
    })
    this.pending = operation.catch(() => undefined)
    return operation
  }
}
