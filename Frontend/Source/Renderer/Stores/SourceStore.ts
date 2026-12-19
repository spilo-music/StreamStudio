import { collection, updateScenes } from '../Services/NativeStudio'
import { defineStore } from 'pinia'
import type { SourceInfo, SourceLayoutItem } from '@Protocol/ProtocolTypes'
import type { Rect } from '@Renderer/Services/PreviewGeometry'
import { useAudioStore } from './AudioStore'
import { useSceneStore } from './SceneStore'
import { useUiStore } from './UiStore'
import { t } from '@Renderer/Services/I18n'

interface SourceStoreState {
  entries: SourceInfo[]
  selectedName: string | null
  selection: string[]
  layout: SourceLayoutItem[]
  canvasWidth: number
  canvasHeight: number
}

export const useSourceStore = defineStore('sources', {
  state: (): SourceStoreState => ({
    entries: [],
    selectedName: null,
    selection: [],
    layout: [],
    canvasWidth: 1920,
    canvasHeight: 1080
  }),
  getters: {
    selected: (state): SourceInfo | undefined =>
      state.entries.find((entry) => entry.name === state.selectedName)
  },
  actions: {
    select(name: string | null, toggle = false): void {
      if (name === null) this.selection = []
      else if (toggle)
        this.selection = this.selection.includes(name)
          ? this.selection.filter((n) => n !== name)
          : [...this.selection, name]
      else this.selection = [name]
      this.selectedName = this.selection.at(-1) ?? null
    },
    async refreshLayout(): Promise<void> {
      const sceneName = useSceneStore().activeSceneName
      if (sceneName === null) {
        this.layout = []
        return
      }
      try {
        const response = await this.services.ipcClient.request('Source.GetLayout', { sceneName })
        this.layout = response.items
        this.canvasWidth = response.canvasWidth
        this.canvasHeight = response.canvasHeight
      } catch (error) {
        useUiStore().reportError(error)
      }
    },
    previewGeometry(name: string, rect: Rect): void {
      const index = this.layout.findIndex((item) => item.name === name)
      const item = this.layout[index]
      if (item !== undefined) {
        this.layout.splice(index, 1, { ...item, ...rect })
      }
    },
    async reorder(names: string[]): Promise<void> {
      const sceneName = useSceneStore().activeSceneName
      if (sceneName === null) {
        return
      }
      const previous = this.entries
      const byName = new Map(this.entries.map((entry) => [entry.name, entry]))
      const next: SourceInfo[] = []
      for (const name of names) {
        const entry = byName.get(name)
        if (entry !== undefined) {
          next.push(entry)
        }
      }
      if (
        next.length !== previous.length ||
        next.every((entry, index) => entry === previous[index])
      ) {
        return
      }
      this.entries = next
      try {
        await this.services.ipcClient.request('Source.SetOrder', { sceneName, sourceNames: names })
      } catch (error) {
        this.entries = previous
        useUiStore().reportError(error)
      }
    },
    async move(name: string, direction: 'up' | 'down' | 'top' | 'bottom'): Promise<void> {
      const names = this.entries.map((entry) => entry.name)
      const index = names.indexOf(name)
      if (index < 0) {
        return
      }
      names.splice(index, 1)
      const target = { up: index - 1, down: index + 1, top: 0, bottom: names.length }[direction]
      names.splice(Math.min(Math.max(target, 0), names.length), 0, name)
      await this.reorder(names)
    },
    async setGeometry(name: string, rect: Rect): Promise<void> {
      const sceneName = useSceneStore().activeSceneName
      if (sceneName === null) {
        return
      }
      try {
        await this.services.ipcClient.request('Source.SetGeometry', {
          sceneName,
          sourceName: name,
          x: rect.x,
          y: rect.y,
          width: rect.width,
          height: rect.height
        })
      } catch (error) {
        useUiStore().reportError(error)
        await this.refreshLayout()
      }
    },
    async refresh(): Promise<void> {
      const sceneName = useSceneStore().activeSceneName
      if (sceneName === null) {
        this.entries = []
        this.layout = []
        this.select(null)
        return
      }
      try {
        this.entries = (await this.services.ipcClient.request('Source.List', { sceneName })).sources
        this.selection = this.selection.filter((n) => this.entries.some((e) => e.name === n))
        if (!this.entries.some((entry) => entry.name === this.selectedName)) {
          this.select(null)
        }
      } catch (error) {
        useUiStore().reportError(error)
      }
      await this.refreshLayout()
      await useAudioStore().refreshChannels()
    },
    async add(kind: string, name: string): Promise<boolean> {
      const sceneName = useSceneStore().activeSceneName
      if (sceneName === null) {
        useUiStore().notify(t('You need to have at least 1 scene to add a source.'), 'error')
        return false
      }
      try {
        await this.services.ipcClient.request(
          'Source.Add',
          { sceneName, sourceName: name, kind },
          { timeoutMs: 60000 }
        )
      } catch (error) {
        useUiStore().reportError(error)
        return false
      }
      await this.refresh()
      this.select(name)
      return true
    },
    async addXbox(
      name: string,
      consoleId: string,
      quality: 720 | 1080,
      enhance: string
    ): Promise<boolean> {
      const sceneName = useSceneStore().activeSceneName
      if (sceneName === null) {
        useUiStore().notify(t('You need to have at least 1 scene to add a source.'), 'error')
        return false
      }
      let url = ''
      try {
        url = await this.services.desktop.xboxSourceUrl(consoleId, quality, enhance)
      } catch (error) {
        useUiStore().reportError(error)
        return false
      }
      if (!(await this.add('browser_source', name))) {
        return false
      }
      try {
        await this.services.ipcClient.request('Source.SetProperties', {
          sceneName,
          sourceName: name,
          values: {
            url,
            width: quality === 1080 ? 1920 : 1280,
            height: quality === 1080 ? 1080 : 720,
            fps_custom: true,
            fps: 60,
            reroute_audio: true,
            shutdown: true,
            css: 'body { background-color: #000; margin: 0; overflow: hidden; }'
          }
        })
      } catch (error) {
        useUiStore().reportError(error)
        return false
      }
      await this.refresh()
      return true
    },
    async rename(name: string, newName: string): Promise<boolean> {
      const sceneName = useSceneStore().activeSceneName
      const trimmed = newName.trim()
      if (sceneName === null || trimmed === '' || trimmed === name) {
        return trimmed === name
      }
      try {
        await this.services.ipcClient.request('Source.Rename', {
          sceneName,
          sourceName: name,
          newName: trimmed
        })
      } catch (error) {
        useUiStore().reportError(error)
        return false
      }
      await this.refresh()
      this.select(trimmed)
      return true
    },
    async removeSelected(): Promise<void> {
      const sceneName = useSceneStore().activeSceneName
      const target = this.selected
      if (sceneName === null || target === undefined) {
        return
      }
      try {
        updateScenes(() => {
          collection.removeLayers(this.selection)
        })
      } catch (error) {
        useUiStore().reportError(error)
        return
      }
      this.select(null)
      await this.refresh()
    },
    async toggleVisible(name: string): Promise<void> {
      await this.updateFlags(name, (entry) => ({ visible: !entry.visible, locked: entry.locked }))
    },
    async toggleLocked(name: string): Promise<void> {
      await this.updateFlags(name, (entry) => ({ visible: entry.visible, locked: !entry.locked }))
    },
    async updateFlags(
      name: string,
      next: (entry: SourceInfo) => { visible: boolean; locked: boolean }
    ): Promise<void> {
      const sceneName = useSceneStore().activeSceneName
      const entry = this.entries.find((candidate) => candidate.name === name)
      if (sceneName === null || entry === undefined) {
        return
      }
      const previous = { visible: entry.visible, locked: entry.locked }
      const flags = next(entry)
      entry.visible = flags.visible
      entry.locked = flags.locked
      try {
        await this.services.ipcClient.request('Source.SetFlags', {
          sceneName,
          sourceName: name,
          ...flags
        })
        await this.refresh()
      } catch (error) {
        entry.visible = previous.visible
        entry.locked = previous.locked
        useUiStore().reportError(error)
      }
    }
  }
})
