import { mixerChannels, saveMixer } from './MixerPreferences'
import { FilterProfiles } from './FilterProfiles'
import type { StreamStartMultiRequest, StreamState } from '@Protocol/ProtocolTypes'
import { sceneLayers } from './SceneLayers'
import { Channel, invoke } from '@tauri-apps/api/core'
import type { DesktopBridge } from '@Common/BridgeContract'
import type {
  AudioChannelInfo,
  CommandMap,
  CommandName,
  EventMap,
  EventName,
  SourceInfo
} from '@Protocol/ProtocolTypes'
import type { ConnectionState, IIpcClient } from './IIpcClient'
import type { ServiceContainer } from './ServiceContainer'
import { computed, ref } from 'vue'
import { SceneCollection, DisplayKind, WindowKind, CameraKind, layerRect } from './SceneCollection'
export const collection = new SceneCollection(
  typeof window === 'undefined' ? undefined : window.localStorage
)

const unavailable = () => Promise.reject(new Error('This feature is pending in the macOS preview.'))
const noop = () => undefined
const ignore = () => Promise.resolve()
const subscribe = () => noop
const hotkeyListeners = new Set<(action: string) => void>()
export const desktop: DesktopBridge = {
  pickFile: () => invoke<string | null>('pick_movie'),
  setCaptureProtection: (enabled) => invoke('protect_window', { enabled }),
  setAppPreferences: ({ confirmExit, showTrayIcon, processPriority }) =>
    invoke('set_app_preferences', { confirmExit, showTrayIcon, processPriority }),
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
  setGlobalHotkeys: (bindings) => {
    const events = new Channel<string>((action) => {
      for (const listener of hotkeyListeners) listener(action)
    })
    return invoke<string[]>('set_global_hotkeys', { bindings, events })
  },
  onGlobalHotkey(listener) {
    hotkeyListeners.add(listener)
    return () => {
      hotkeyListeners.delete(listener)
    }
  },
  copyDiagnostics: () => invoke<number>('copy_diagnostics')
}

const recording = ref(false)
const destinationId = ref('')
export const capture = {
  start: unavailable as (request?: StreamStartMultiRequest) => Promise<void>,
  monitor: unavailable as (mask: number) => Promise<void>,
  pendingTransforms: new Set<Promise<void>>(),
  rate: ref(0),
  stop: unavailable as (stream?: boolean) => Promise<void>,
  destinationId,
  encoding: computed(() => recording.value || !!destinationId.value),
  active: ref(false),
  recording,
  paused: ref(false),
  display: collection.display,
  busy: ref(false),
  enabled: new Set<string>()
}
const mixerStorage = typeof window === 'undefined' ? undefined : window.localStorage
export const channels = mixerChannels(mixerStorage)
export const filters = new FilterProfiles(
  typeof window === 'undefined' ? undefined : window.localStorage
)
export function filterSettings() {
  return filters.settings()
}
export function broadcastState(id: string, state: StreamState, reason = '') {
  publish('Stream.StateChanged', { state, reason })
  publish('Stream.DestinationsChanged', {
    destinations: state === 'Idle' || state === 'Stopping' ? [] : [{ id, state, reason }]
  })
}
const listeners = new EventTarget()
export function publish<K extends EventName>(name: K, detail: EventMap[K]) {
  listeners.dispatchEvent(new CustomEvent(name, { detail }))
}
export function updateScenes(op: () => void) {
  editable()
  op()
  publish('Scene.ListChanged', { scenes: collection.list() })
  return {}
}
export function hasDisplay() {
  return collection.video.value === DisplayKind
}
function editSource(scene: string, op: () => void) {
  editable()
  if (scene !== collection.current.value.name) throw new Error('Scene changed')
  op()
  return {}
}
function info({ name, kind, visible, locked }: SourceInfo) {
  return { name, kind, visible, locked }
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
  const live = capture.encoding.value && capture.enabled.has(name)
  if (capture.encoding.value && !live && !next.muted)
    throw new Error('Enable this input before recording or streaming.')
  if (
    !next.muted &&
    channel.muted &&
    next.deviceId !== 'default' &&
    !(await microphones()).some(([id]) => id === next.deviceId)
  )
    throw new Error('Saved microphone unavailable. Select another device in Audio settings.')
  const apply = (value: AudioChannelInfo) =>
    invoke('adjust_audio', {
      index,
      gain: value.muted ? 0 : value.volume,
      delay: value.syncOffsetMs
    })
  if (live) await apply(next)
  try {
    if (
      mixerStorage &&
      (patch.volume !== undefined ||
        patch.syncOffsetMs !== undefined ||
        patch.deviceId !== undefined)
    )
      saveMixer(mixerStorage, channels, index, next)
  } catch (error) {
    if (live) await apply(channel)
    throw error
  }
  Object.assign(channel, patch)
  return {}
}
type Commands = {
  [K in CommandName]?: (
    p: CommandMap[K]['request']
  ) => CommandMap[K]['response'] | Promise<CommandMap[K]['response']>
}
const microphones = () => invoke<[string, string][]>('microphones')
const commands: Commands = {
  'System.GetInfo': () => ({
    backendVersion: '2.0.0-alpha.1',
    protocolVersion: 1,
    obsAvailable: false
  }),
  'Audio.List': () => ({ channels: channels.map((c) => ({ ...c })) }),
  'Audio.GetFilters': (p) => ({
    filters: filters.get(channels.findIndex((c) => c.name === p.name))
  }),
  'Audio.SetFilter': async (p) => {
    await filters.change(
      channels.findIndex((c) => c.name === p.name),
      p,
      async (next) => {
        if (capture.encoding.value) await invoke('set_filters', { filters: next })
      }
    )
    return {}
  },
  'Stream.StartMulti': async (request) => {
    if (request.destinations.length !== 1 || request.destinations[0]?.protocol !== 'Rtmp')
      throw new Error('Enable exactly one RTMP or RTMPS destination.')
    if (!request.destinations[0].key.trim()) throw new Error('Enter a separate stream key.')
    if (capture.busy.value) throw new Error('Output busy')
    await capture.start(request)
    return {}
  },
  'Stream.Stop': () => capture.stop(true).then(() => ({})),
  'Audio.SetMonitoring': async ({ name, enabled }) => {
    const channel = channels.find((c) => c.name === name)
    if (!channel) throw new Error('Unknown input')
    if (enabled && (!capture.encoding.value || !capture.enabled.has(name)))
      throw new Error('Enable this input before recording or streaming.')
    const mask = channels.reduce(
      (bits, c, i) => bits | ((c === channel ? enabled : c.monitoring) ? 1 << i : 0),
      0
    )
    await capture.monitor(mask)
    channel.monitoring = enabled
    return {}
  },
  'Audio.SetDevice': async ({ name, deviceId }) => {
    const channel = channels.find((c) => c.name === name)
    if (!channel) throw new Error('Unknown input')
    if (capture.encoding.value || capture.busy.value)
      throw new Error('Stop recording and streaming before changing inputs.')
    if (
      deviceId !== 'default' &&
      (channel.kind !== 'Input' || !(await microphones()).some(([id]) => id === deviceId))
    )
      throw new Error('Microphone unavailable')
    return adjust(name, { deviceId })
  },
  'Audio.ListDevices': async () => ({
    devices: [
      ...channels.map((c) => ({
        id: 'default',
        name: 'System default',
        kind: c.kind,
        isMonitor: false
      })),
      ...(await microphones()).map(([id, name]) => ({
        id,
        name,
        kind: 'Input' as const,
        isMonitor: false
      }))
    ]
  }),
  'Audio.SetVolume': (p) => adjust(p.name, { volume: p.volume }),
  'Audio.SetMuted': (p) => adjust(p.name, { muted: p.muted }),
  'Audio.SetSyncOffset': (p) => adjust(p.name, { syncOffsetMs: p.offsetMs }),
  'Scene.List': () => ({ scenes: collection.list() }),
  'Scene.GetTransition': () => collection.transition(),
  'Scene.SetTransition': (p) => {
    collection.setTransition(p.kind, p.durationMs)
    return {}
  },
  'Scene.Create': (p) =>
    updateScenes(() => {
      collection.create(p.name)
    }),
  'Scene.Activate': async (p) => {
    if (!capture.active.value)
      return updateScenes(() => {
        collection.activate(p.name)
      })
    if (capture.busy.value) throw new Error('Capture busy')
    if (p.name === collection.current.value.name) return {}
    const scene = collection.scene(p.name)
    const screen = scene.layers.find(
      (l) => l.visible && [DisplayKind, WindowKind].includes(l.kind)
    )?.kind
    if (
      screen !== collection.video.value ||
      screen === WindowKind ||
      (screen === DisplayKind && scene.display !== collection.current.value.display)
    )
      throw new Error('Stop capture to change screen or window')
    const transition = collection.transition()
    capture.busy.value = true
    try {
      await collection.switchLive(p.name, () =>
        invoke('scene_action', {
          action: {
            kind: 'Switch',
            layers: sceneLayers(collection.composite(scene)),
            transition: transition.kind,
            duration: transition.durationMs
          }
        })
      )
      capture.paused.value = false
      publish('Scene.ListChanged', { scenes: collection.list() })
      return {}
    } finally {
      capture.busy.value = false
    }
  },
  'Scene.Remove': (p) =>
    updateScenes(() => {
      collection.remove(p.name)
    }),
  'Scene.Rename': (p) =>
    updateScenes(() => {
      collection.rename(p.name, p.newName)
    }),
  'Scene.SetOrder': (p) =>
    updateScenes(() => {
      collection.order(p.names)
    }),
  'Source.List': (p) => ({ sources: collection.scene(p.sceneName).layers.map(info) }),
  'Source.GetLayout': (p) => ({
    canvasWidth: 1920,
    canvasHeight: 1080,
    items: collection.scene(p.sceneName).layers.map((l) => {
      return { ...info(l), ...layerRect(l), rotation: l.effects?.rotation ?? 0 }
    })
  }),
  'Source.Add': (p) =>
    editSource(p.sceneName, () => {
      collection.add(p.kind, p.sourceName)
    }),
  'Source.Remove': (p) =>
    editSource(p.sceneName, () => {
      collection.removeLayer(p.sourceName)
    }),
  'Source.SetFlags': (p) =>
    editSource(p.sceneName, () => {
      collection.update(p.sourceName, { visible: p.visible, locked: p.locked })
    }),
  'Source.Rename': (p) =>
    editSource(p.sceneName, () => {
      collection.update(p.sourceName, { name: p.newName })
    }),
  'Source.SetOrder': (p) =>
    editSource(p.sceneName, () => {
      collection.orderLayers(p.sourceNames)
    }),
  'Source.SetGeometry': async (p) => {
    if (p.sceneName !== collection.current.value.name) throw new Error('Scene changed')
    const { x, y, width, height } = p
    const rect = { x, y, width, height }
    collection.geometry(p.sourceName, rect)
    if (capture.active.value) await invoke('move_layer', { name: p.sourceName, rect })
    return {}
  },
  'Source.GetProperties': async (p) => {
    const result = collection.properties(p.sourceName)
    if (result.kind === CameraKind && result.definitions[0]) {
      const cameras = await invoke<{ id: string; name: string }[]>('cameras')
      result.definitions[0].options = [
        { label: cameras.length ? 'Select camera' : 'No cameras available', value: '' },
        ...cameras.map((c) => ({ label: c.name, value: c.id }))
      ]
    }
    return result
  },
  'Source.SetProperties': (p) => {
    editSource(p.sceneName, () => collection.setProperties(p.sourceName, p.values))
    return { values: collection.properties(p.sourceName).values }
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
    ipcClient: client
  }
}
