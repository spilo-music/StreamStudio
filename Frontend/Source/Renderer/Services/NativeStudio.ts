import { invoke } from '@tauri-apps/api/core'
import type { DesktopBridge } from '@Common/BridgeContract'
import type {
  AudioChannelInfo,
  CommandMap,
  CommandName,
  EventMap,
  EventName,
  SceneInfo,
  SourceInfo
} from '@Protocol/ProtocolTypes'
import type { ConnectionState, IIpcClient } from './IIpcClient'
import type { ServiceContainer } from './ServiceContainer'
import { ref } from 'vue'

const unavailable = () => Promise.reject(new Error('This feature is pending in the macOS preview.'))
const noop = () => undefined
const ignore = () => Promise.resolve()
const subscribe = () => noop
export const desktop: DesktopBridge = {
  getBackendEndpoint: unavailable,
  getSupervisorStatus: () =>
    Promise.resolve({ state: 'Running', restartCount: 0, lastExitCode: null }),
  pickFile: unavailable,
  setCaptureProtection: (enabled) => invoke('protect_window', { enabled }),
  setAppPreferences: ignore,
  onSupervisorStatus: subscribe,
  importPreviewSurface: unavailable,
  releasePreviewSurface: ignore,
  drawPreviewSurface: () => false,
  getAccounts: () => Promise.resolve([]),
  linkAccount: unavailable,
  cancelAccountLink: unavailable,
  openOAuthConfig: unavailable,
  unlinkAccount: unavailable,
  prepareStream: unavailable,
  searchCategories: unavailable,
  checkLive: unavailable,
  onAccountsChanged: subscribe,
  getHardware: unavailable,
  measureNetwork: unavailable,
  cancelNetworkTest: unavailable,
  onNetworkProgress: subscribe,
  getXbox: () =>
    Promise.resolve({
      configured: false,
      linked: false,
      gamertag: '',
      pending: null,
      error: '',
      consoles: [],
      consolesLoading: false,
      diagnostics: [],
      playerUrl: ''
    }),
  linkXbox: unavailable,
  cancelXboxLink: unavailable,
  unlinkXbox: unavailable,
  refreshXbox: unavailable,
  xboxSourceUrl: unavailable,
  onXboxChanged: subscribe,
  getUpdates: () =>
    Promise.resolve({
      supported: false,
      phase: 'idle',
      currentVersion: '2.0.0-alpha.1',
      availableVersion: '',
      notes: '',
      progress: 0,
      error: '',
      installerUrl: '',
      lastCheckedAt: 0,
      lastResult: ''
    }),
  checkForUpdates: unavailable,
  applyUpdate: unavailable,
  setUpdateChecks: ignore,
  getWhatsNew: () => Promise.resolve(null),
  dismissWhatsNew: ignore,
  onUpdatesChanged: subscribe,
  setGlobalHotkeys: (bindings) => Promise.resolve(bindings.map((b) => b.action)),
  onGlobalHotkey: subscribe,
  copyDiagnostics: unavailable
}

export const capture = {
  start: unavailable as () => Promise<void>,
  stop: unavailable as () => Promise<void>,
  active: ref(false),
  recording: ref(false),
  display: ref<number>(),
  busy: ref(false),
  enabled: new Set<string>()
}
export const channels: AudioChannelInfo[] = (['Output', 'Input'] as const).map((kind) => ({
  name: kind === 'Input' ? 'Microphone' : 'Desktop Audio',
  kind,
  muted: true,
  volume: 1,
  monitoring: false,
  deviceId: 'default',
  syncOffsetMs: 0
}))
const listeners = new EventTarget()
export function publish<K extends EventName>(name: K, detail: EventMap[K]) {
  listeners.dispatchEvent(new CustomEvent(name, { detail }))
}
const sceneList: SceneInfo[] = [{ name: 'Scene', isActive: true }]
const sources = new Map<string, SourceInfo>()
const displaySource = (name: string) => ({
  name,
  kind: 'monitor_capture',
  visible: true,
  locked: false
})
sources.set('Scene', displaySource('Display Capture'))
const screens = new Map<string, number>()
function saveDisplay() {
  const scene = sceneList.find((s) => s.isActive)
  if (scene && capture.display.value) screens.set(scene.name, capture.display.value)
}
function updateScenes() {
  publish('Scene.ListChanged', { scenes: sceneList.map((s) => ({ ...s })) })
}
export function hasDisplay() {
  return sources.get(sceneList.find((s) => s.isActive)?.name ?? '')?.visible === true
}
function editable() {
  if (capture.active.value || capture.busy.value)
    throw new Error('Stop capture before editing the scene.')
}
async function adjust(name: string, patch: Partial<AudioChannelInfo>) {
  const index = channels.findIndex((c) => c.name === name)
  const channel = channels[index]
  if (!channel) throw new Error('Unknown input')
  const next = { ...channel, ...patch }
  if (capture.recording.value) {
    if (!capture.enabled.has(name) && !next.muted)
      throw new Error('Enable this input before recording.')
    if (capture.enabled.has(name))
      await invoke('adjust_audio', {
        index,
        gain: next.muted ? 0 : next.volume,
        delay: next.syncOffsetMs
      })
  }
  Object.assign(channel, patch)
  return {}
}
type Commands = {
  [K in CommandName]?: (
    p: CommandMap[K]['request']
  ) => CommandMap[K]['response'] | Promise<CommandMap[K]['response']>
}
const commands: Commands = {
  'System.GetInfo': () => ({
    backendVersion: '2.0.0-alpha.1',
    protocolVersion: 1,
    obsAvailable: false
  }),
  'Audio.List': () => ({ channels: channels.map((c) => ({ ...c })) }),
  'Audio.GetFilters': () => ({ filters: [] }),
  'Audio.ListDevices': () => ({
    devices: channels.map((c) => ({
      id: 'default',
      name: 'System default',
      kind: c.kind,
      isMonitor: false
    }))
  }),
  'Audio.SetVolume': (p) => adjust(p.name, { volume: p.volume }),
  'Audio.SetMuted': (p) => adjust(p.name, { muted: p.muted }),
  'Audio.SetSyncOffset': (p) => adjust(p.name, { syncOffsetMs: p.offsetMs }),
  'Scene.List': () => ({ scenes: sceneList.map((s) => ({ ...s })) }),
  'Scene.GetTransition': () => ({ kind: 'cut', durationMs: 0 }),
  'Scene.Create': ({ name }) => {
    editable()
    if (sceneList.some((s) => s.name === name)) throw new Error('Scene already exists')
    sceneList.push({ name, isActive: false })
    updateScenes()
    return {}
  },
  'Scene.Activate': ({ name }) => {
    editable()
    if (!sceneList.some((s) => s.name === name)) throw new Error('Scene missing')
    saveDisplay()
    for (const s of sceneList) s.isActive = s.name === name
    capture.display.value = screens.get(name)
    updateScenes()
    return {}
  },
  'Scene.Remove': ({ name }) => {
    editable()
    const i = sceneList.findIndex((s) => s.name === name)
    if (i < 0 || sceneList.length === 1) throw new Error('Keep at least one scene')
    sources.delete(name)
    screens.delete(name)
    if (sceneList.splice(i, 1)[0]?.isActive && sceneList[0]) {
      sceneList[0].isActive = true
      capture.display.value = screens.get(sceneList[0].name)
    }
    updateScenes()
    return {}
  },
  'Scene.Rename': ({ name, newName }) => {
    editable()
    const s = sceneList.find((s) => s.name === name)
    if (!s || sceneList.some((item) => item.name === newName)) throw new Error('Invalid scene name')
    saveDisplay()
    const src = sources.get(name)
    const id = screens.get(name)
    if (src) sources.set(newName, src)
    if (id) screens.set(newName, id)
    sources.delete(name)
    screens.delete(name)
    s.name = newName
    updateScenes()
    return {}
  },
  'Source.List': ({ sceneName }) => {
    const src = sources.get(sceneName)
    return { sources: src ? [{ ...src }] : [] }
  },
  'Source.GetLayout': ({ sceneName }) => {
    const src = sources.get(sceneName)
    return {
      canvasWidth: 1920,
      canvasHeight: 1080,
      items: src ? [{ ...src, x: 0, y: 0, width: 1920, height: 1080, rotation: 0 }] : []
    }
  },
  'Source.Add': ({ kind, sceneName, sourceName }) => {
    editable()
    if (kind !== 'monitor_capture' || sources.has(sceneName))
      throw new Error('This build supports one Display Capture per scene.')
    sources.set(sceneName, displaySource(sourceName))
    return {}
  },
  'Source.Remove': ({ sceneName }) => {
    editable()
    sources.delete(sceneName)
    return {}
  },
  'Source.SetFlags': ({ sceneName, visible, locked }) => {
    editable()
    const src = sources.get(sceneName)
    if (src) Object.assign(src, { visible, locked })
    return {}
  },
  'Source.Rename': ({ sceneName, newName }) => {
    editable()
    const src = sources.get(sceneName)
    if (src) src.name = newName
    return {}
  },
  'Recording.Start': () => capture.start().then(() => ({})),
  'Recording.Stop': () => capture.stop().then(() => ({}))
}
export function nativeServices(): ServiceContainer {
  const handlers = new Set<(state: ConnectionState) => void>()
  function transition(state: ConnectionState) {
    client.state = state
    for (const h of handlers) h(state)
  }
  const client: IIpcClient & { state: ConnectionState } = {
    state: 'Disconnected',
    connect: () => {
      transition('Connected')
    },
    retryNow: () => {
      transition('Connected')
    },
    disconnect: () => {
      transition('Disconnected')
    },
    onStateChange(handler) {
      handlers.add(handler)
      return () => handlers.delete(handler)
    },
    onEvent(name, handler) {
      const receive = (e: Event) => {
        handler((e as CustomEvent<EventMap[typeof name]>).detail)
      }
      listeners.addEventListener(name, receive)
      return () => {
        listeners.removeEventListener(name, receive)
      }
    },
    async request<K extends CommandName>(name: K, payload: CommandMap[K]['request']) {
      const handle = commands[name]
      if (!handle) throw new Error(name + ' is pending in the macOS preview.')
      return await handle(payload)
    }
  }
  return {
    desktop,
    ipcClient: client,
    frameClient: { connect: noop, disconnect: noop, onFrame: subscribe }
  }
}
