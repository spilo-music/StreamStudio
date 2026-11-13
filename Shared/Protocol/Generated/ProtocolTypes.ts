export const ProtocolVersion = 1

export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue }

export const ErrorCodeValues = ['InvalidMessage', 'UnknownCommand', 'InvalidPayload', 'InvalidState', 'NotFound', 'AlreadyExists', 'ObsFailure', 'Unauthorized', 'Internal'] as const
export type ErrorCode = (typeof ErrorCodeValues)[number]

export const StreamStateValues = ['Idle', 'Starting', 'Live', 'Reconnecting', 'Stopping', 'Failed'] as const
export type StreamState = (typeof StreamStateValues)[number]

export const StreamProtocolValues = ['Rtmp', 'Srt'] as const
export type StreamProtocol = (typeof StreamProtocolValues)[number]

export const PreviewModeValues = ['SharedTexture', 'FrameStream', 'Unavailable'] as const
export type PreviewMode = (typeof PreviewModeValues)[number]

export const AudioDeviceKindValues = ['Input', 'Output'] as const
export type AudioDeviceKind = (typeof AudioDeviceKindValues)[number]

export const PropertyTypeValues = ['Bool', 'Int', 'Float', 'Text', 'Multiline', 'Path', 'Color', 'List'] as const
export type PropertyType = (typeof PropertyTypeValues)[number]

export const VideoEncoderValues = ['Auto', 'X264', 'Nvenc', 'Amf'] as const
export type VideoEncoder = (typeof VideoEncoderValues)[number]

export const ScaleFilterValues = ['Bilinear', 'Bicubic', 'Lanczos', 'Area'] as const
export type ScaleFilter = (typeof ScaleFilterValues)[number]

export const DestinationStateValues = ['Starting', 'Live', 'Reconnecting', 'Failed', 'Stopped'] as const
export type DestinationState = (typeof DestinationStateValues)[number]

export interface SceneInfo {
  name: string
  isActive: boolean
}

export interface AudioChannelInfo {
  name: string
  volume: number
  muted: boolean
  deviceId: string
  kind: AudioDeviceKind
  monitoring: boolean
  syncOffsetMs: number
}

export interface AudioFilterInfo {
  kind: string
  enabled: boolean
  values: JsonValue
}

export interface AudioDeviceInfo {
  id: string
  name: string
  kind: AudioDeviceKind
  isMonitor: boolean
}

export interface AudioLevel {
  name: string
  peakDb: number
  rmsDb: number
}

export interface StatsSnapshot {
  fps: number
  totalFrames: number
  droppedFrames: number
  bitrateKbps: number
  cpuUsagePercent: number
  gpuUsagePercent: number
  streamState: StreamState
  isRecording: boolean
  uptimeSeconds: number
  laggedFrames: number
  networkDroppedFrames: number
  congestion: number
}

export interface PropertyOption {
  value: JsonValue
  label: string
}

export interface PropertyDefinition {
  key: string
  label: string
  type: PropertyType
  group: string
  description: string
  min: number
  max: number
  step: number
  suffix: string
  options: PropertyOption[]
  allowCustomValue: boolean
  defaultValue: JsonValue
  showWhenKey: string
  showWhenValue: JsonValue
  hidden: boolean
  disabled: boolean
}

export interface SourceInfo {
  name: string
  kind: string
  visible: boolean
  locked: boolean
}

export interface SourceLayoutItem {
  name: string
  x: number
  y: number
  width: number
  height: number
  rotation: number
  visible: boolean
  locked: boolean
}

export interface StreamDestination {
  id: string
  protocol: StreamProtocol
  url: string
  key: string
}

export interface DestinationStatus {
  id: string
  state: DestinationState
  reason: string
}

export interface StreamStateChanged {
  state: StreamState
  reason: string
}

export interface SceneListChanged {
  scenes: SceneInfo[]
}

export interface AudioLevelsUpdated {
  levels: AudioLevel[]
}

export interface DestinationsChanged {
  destinations: DestinationStatus[]
}

export type SystemPingRequest = Record<string, never>

export interface SystemPingResponse {
  serverTimeMs: number
}

export type SystemGetInfoRequest = Record<string, never>

export interface SystemGetInfoResponse {
  backendVersion: string
  protocolVersion: number
  obsAvailable: boolean
}

export type SystemShutdownRequest = Record<string, never>

export type SystemShutdownResponse = Record<string, never>

export type SceneListRequest = Record<string, never>

export interface SceneListResponse {
  scenes: SceneInfo[]
}

export interface SceneCreateRequest {
  name: string
}

export type SceneCreateResponse = Record<string, never>

export interface SceneRemoveRequest {
  name: string
}

export type SceneRemoveResponse = Record<string, never>

export interface SceneActivateRequest {
  name: string
}

export type SceneActivateResponse = Record<string, never>

export interface SceneRenameRequest {
  name: string
  newName: string
}

export type SceneRenameResponse = Record<string, never>

export interface SceneSetOrderRequest {
  names: string[]
}

export type SceneSetOrderResponse = Record<string, never>

export interface SourceAddRequest {
  sceneName: string
  sourceName: string
  kind: string
}

export type SourceAddResponse = Record<string, never>

export interface SourceRenameRequest {
  sceneName: string
  sourceName: string
  newName: string
}

export type SourceRenameResponse = Record<string, never>

export interface SourceRemoveRequest {
  sceneName: string
  sourceName: string
}

export type SourceRemoveResponse = Record<string, never>

export interface StreamStartRequest {
  protocol: StreamProtocol
  url: string
  key: string
  bitrateKbps: number
}

export type StreamStartResponse = Record<string, never>

export type StreamStopRequest = Record<string, never>

export type StreamStopResponse = Record<string, never>

export interface RecordingStartRequest {
  path: string
}

export type RecordingStartResponse = Record<string, never>

export type RecordingStopRequest = Record<string, never>

export type RecordingStopResponse = Record<string, never>

export type AudioListRequest = Record<string, never>

export interface AudioListResponse {
  channels: AudioChannelInfo[]
}

export interface AudioSetVolumeRequest {
  name: string
  volume: number
}

export type AudioSetVolumeResponse = Record<string, never>

export interface AudioSetMutedRequest {
  name: string
  muted: boolean
}

export type AudioSetMutedResponse = Record<string, never>

export type AudioListDevicesRequest = Record<string, never>

export interface AudioListDevicesResponse {
  devices: AudioDeviceInfo[]
}

export interface AudioSetDeviceRequest {
  name: string
  deviceId: string
}

export type AudioSetDeviceResponse = Record<string, never>

export type PreviewGetInfoRequest = Record<string, never>

export interface PreviewGetInfoResponse {
  mode: PreviewMode
  active: boolean
}

export interface SourceListRequest {
  sceneName: string
}

export interface SourceListResponse {
  sources: SourceInfo[]
}

export interface SourceGetPropertiesRequest {
  sceneName: string
  sourceName: string
}

export interface SourceGetPropertiesResponse {
  kind: string
  definitions: PropertyDefinition[]
  values: JsonValue
}

export interface SourceSetPropertiesRequest {
  sceneName: string
  sourceName: string
  values: JsonValue
}

export interface SourceSetPropertiesResponse {
  values: JsonValue
}

export interface SourceSetFlagsRequest {
  sceneName: string
  sourceName: string
  visible: boolean
  locked: boolean
}

export type SourceSetFlagsResponse = Record<string, never>

export interface PreviewStartRequest {
  width: number
  fps: number
}

export interface PreviewStartResponse {
  frameWidth: number
  frameHeight: number
}

export type PreviewStopRequest = Record<string, never>

export type PreviewStopResponse = Record<string, never>

export interface SourceGetLayoutRequest {
  sceneName: string
}

export interface SourceGetLayoutResponse {
  canvasWidth: number
  canvasHeight: number
  items: SourceLayoutItem[]
}

export interface SourceSetGeometryRequest {
  sceneName: string
  sourceName: string
  x: number
  y: number
  width: number
  height: number
}

export type SourceSetGeometryResponse = Record<string, never>

export interface AudioSetMonitoringRequest {
  name: string
  enabled: boolean
}

export type AudioSetMonitoringResponse = Record<string, never>

export interface AudioGetFiltersRequest {
  name: string
}

export interface AudioGetFiltersResponse {
  filters: AudioFilterInfo[]
}

export interface AudioSetFilterRequest {
  name: string
  kind: string
  enabled: boolean
  values: JsonValue
}

export type AudioSetFilterResponse = Record<string, never>

export type SceneGetTransitionRequest = Record<string, never>

export interface SceneGetTransitionResponse {
  kind: string
  durationMs: number
}

export interface SceneSetTransitionRequest {
  kind: string
  durationMs: number
}

export type SceneSetTransitionResponse = Record<string, never>

export interface AudioSetSyncOffsetRequest {
  name: string
  offsetMs: number
}

export type AudioSetSyncOffsetResponse = Record<string, never>

export interface SourceSetOrderRequest {
  sceneName: string
  sourceNames: string[]
}

export type SourceSetOrderResponse = Record<string, never>

export interface OutputConfigureRequest {
  encoder: VideoEncoder
  audioBitrateKbps: number
  keyframeSeconds: number
  recordingFormat: string
  recordingBitrateKbps: number
  reconnectEnabled: boolean
  reconnectDelaySeconds: number
  reconnectMaxAttempts: number
  recordingQp: number
}

export type OutputConfigureResponse = Record<string, never>

export interface VideoConfigureRequest {
  baseWidth: number
  baseHeight: number
  outputWidth: number
  outputHeight: number
  fps: number
  downscaleFilter: ScaleFilter
}

export interface VideoConfigureResponse {
  canvasWidth: number
  canvasHeight: number
  previewReset: boolean
}

export type PreviewStartSharedRequest = Record<string, never>

export interface PreviewStartSharedResponse {
  width: number
  height: number
  pixelFormat: string
  handles: JsonValue
}

export type PreviewStopSharedRequest = Record<string, never>

export type PreviewStopSharedResponse = Record<string, never>

export interface StreamStartMultiRequest {
  bitrateKbps: number
  destinations: StreamDestination[]
}

export type StreamStartMultiResponse = Record<string, never>

export interface CommandMap {
  'System.Ping': { request: SystemPingRequest; response: SystemPingResponse }
  'System.GetInfo': { request: SystemGetInfoRequest; response: SystemGetInfoResponse }
  'System.Shutdown': { request: SystemShutdownRequest; response: SystemShutdownResponse }
  'Scene.List': { request: SceneListRequest; response: SceneListResponse }
  'Scene.Create': { request: SceneCreateRequest; response: SceneCreateResponse }
  'Scene.Remove': { request: SceneRemoveRequest; response: SceneRemoveResponse }
  'Scene.Activate': { request: SceneActivateRequest; response: SceneActivateResponse }
  'Scene.Rename': { request: SceneRenameRequest; response: SceneRenameResponse }
  'Scene.SetOrder': { request: SceneSetOrderRequest; response: SceneSetOrderResponse }
  'Source.Add': { request: SourceAddRequest; response: SourceAddResponse }
  'Source.Rename': { request: SourceRenameRequest; response: SourceRenameResponse }
  'Source.Remove': { request: SourceRemoveRequest; response: SourceRemoveResponse }
  'Stream.Start': { request: StreamStartRequest; response: StreamStartResponse }
  'Stream.Stop': { request: StreamStopRequest; response: StreamStopResponse }
  'Recording.Start': { request: RecordingStartRequest; response: RecordingStartResponse }
  'Recording.Stop': { request: RecordingStopRequest; response: RecordingStopResponse }
  'Audio.List': { request: AudioListRequest; response: AudioListResponse }
  'Audio.SetVolume': { request: AudioSetVolumeRequest; response: AudioSetVolumeResponse }
  'Audio.SetMuted': { request: AudioSetMutedRequest; response: AudioSetMutedResponse }
  'Audio.ListDevices': { request: AudioListDevicesRequest; response: AudioListDevicesResponse }
  'Audio.SetDevice': { request: AudioSetDeviceRequest; response: AudioSetDeviceResponse }
  'Preview.GetInfo': { request: PreviewGetInfoRequest; response: PreviewGetInfoResponse }
  'Source.List': { request: SourceListRequest; response: SourceListResponse }
  'Source.GetProperties': { request: SourceGetPropertiesRequest; response: SourceGetPropertiesResponse }
  'Source.SetProperties': { request: SourceSetPropertiesRequest; response: SourceSetPropertiesResponse }
  'Source.SetFlags': { request: SourceSetFlagsRequest; response: SourceSetFlagsResponse }
  'Preview.Start': { request: PreviewStartRequest; response: PreviewStartResponse }
  'Preview.Stop': { request: PreviewStopRequest; response: PreviewStopResponse }
  'Source.GetLayout': { request: SourceGetLayoutRequest; response: SourceGetLayoutResponse }
  'Source.SetGeometry': { request: SourceSetGeometryRequest; response: SourceSetGeometryResponse }
  'Audio.SetMonitoring': { request: AudioSetMonitoringRequest; response: AudioSetMonitoringResponse }
  'Audio.GetFilters': { request: AudioGetFiltersRequest; response: AudioGetFiltersResponse }
  'Audio.SetFilter': { request: AudioSetFilterRequest; response: AudioSetFilterResponse }
  'Scene.GetTransition': { request: SceneGetTransitionRequest; response: SceneGetTransitionResponse }
  'Scene.SetTransition': { request: SceneSetTransitionRequest; response: SceneSetTransitionResponse }
  'Audio.SetSyncOffset': { request: AudioSetSyncOffsetRequest; response: AudioSetSyncOffsetResponse }
  'Source.SetOrder': { request: SourceSetOrderRequest; response: SourceSetOrderResponse }
  'Output.Configure': { request: OutputConfigureRequest; response: OutputConfigureResponse }
  'Video.Configure': { request: VideoConfigureRequest; response: VideoConfigureResponse }
  'Preview.StartShared': { request: PreviewStartSharedRequest; response: PreviewStartSharedResponse }
  'Preview.StopShared': { request: PreviewStopSharedRequest; response: PreviewStopSharedResponse }
  'Stream.StartMulti': { request: StreamStartMultiRequest; response: StreamStartMultiResponse }
}

export type CommandName = keyof CommandMap

export interface EventMap {
  'Stats.Updated': StatsSnapshot
  'Stream.StateChanged': StreamStateChanged
  'Scene.ListChanged': SceneListChanged
  'Audio.LevelsUpdated': AudioLevelsUpdated
  'Stream.DestinationsChanged': DestinationsChanged
}

export type EventName = keyof EventMap

export interface RequestEnvelope<TName extends CommandName = CommandName> {
  version: number
  id: string
  type: 'request'
  command: TName
  payload: CommandMap[TName]["request"]
}

export interface ErrorBody {
  code: ErrorCode
  message: string
}

export interface ResponseEnvelope {
  version: number
  id: string
  type: 'response'
  ok: boolean
  payload?: unknown
  error?: ErrorBody
}

export interface EventEnvelope<TName extends EventName = EventName> {
  version: number
  type: 'event'
  event: TName
  payload: EventMap[TName]
}
