import { defineStore } from 'pinia'
import type { SceneGetTransitionResponse, SceneInfo } from '@Protocol/ProtocolTypes'
import type { Unsubscribe } from '@Renderer/Services/IIpcClient'
import { useUiStore } from './UiStore'

interface SceneStoreState {
  scenes: SceneInfo[]
  transition: SceneGetTransitionResponse
  subscriptions: Unsubscribe[]
}

export const useSceneStore = defineStore('scenes', {
  state: (): SceneStoreState => ({
    scenes: [],
    transition: { kind: 'cut', durationMs: 300 },
    subscriptions: []
  }),
  getters: {
    activeScene: (state): SceneInfo | undefined => state.scenes.find((scene) => scene.isActive),
    activeSceneName(): string | null {
      return this.activeScene?.name ?? null
    }
  },
  actions: {
    initialize(): void {
      if (this.subscriptions.length > 0) {
        return
      }
      this.subscriptions.push(
        this.services.ipcClient.onEvent('Scene.ListChanged', (change) => {
          this.scenes = change.scenes
        })
      )
    },
    async refresh(): Promise<void> {
      try {
        this.scenes = (await this.services.ipcClient.request('Scene.List', {})).scenes
        this.transition = await this.services.ipcClient.request('Scene.GetTransition', {})
      } catch (error) {
        useUiStore().reportError(error)
      }
    },
    async setTransition(kind: string, durationMs: number): Promise<void> {
      const previous = this.transition
      this.transition = { kind, durationMs }
      try {
        await this.services.ipcClient.request('Scene.SetTransition', { kind, durationMs })
      } catch (error) {
        this.transition = previous
        useUiStore().reportError(error)
      }
    },
    async create(name: string): Promise<boolean> {
      const created = await this.run(() =>
        this.services.ipcClient.request('Scene.Create', { name })
      )
      if (created) {
        await this.activate(name)
      }
      return created
    },
    async remove(name: string): Promise<boolean> {
      return this.run(() => this.services.ipcClient.request('Scene.Remove', { name }))
    },
    async rename(name: string, newName: string): Promise<boolean> {
      return this.run(() => this.services.ipcClient.request('Scene.Rename', { name, newName }))
    },
    async activate(name: string): Promise<boolean> {
      return this.run(() => this.services.ipcClient.request('Scene.Activate', { name }))
    },
    async reorder(names: string[]): Promise<void> {
      const previous = this.scenes
      const byName = new Map(this.scenes.map((scene) => [scene.name, scene]))
      const next: SceneInfo[] = []
      for (const name of names) {
        const scene = byName.get(name)
        if (scene !== undefined) {
          next.push(scene)
        }
      }
      if (
        next.length !== previous.length ||
        next.every((scene, index) => scene === previous[index])
      ) {
        return
      }
      this.scenes = next
      try {
        await this.services.ipcClient.request('Scene.SetOrder', { names })
      } catch (error) {
        this.scenes = previous
        useUiStore().reportError(error)
      }
    },
    async run(operation: () => Promise<unknown>): Promise<boolean> {
      try {
        await operation()
        return true
      } catch (error) {
        useUiStore().reportError(error)
        return false
      }
    },
    dispose(): void {
      for (const unsubscribe of this.subscriptions) {
        unsubscribe()
      }
      this.subscriptions = []
    }
  }
})
