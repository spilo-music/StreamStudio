import type { Component } from 'vue'
import {
  AppWindow,
  Camera,
  Film,
  Gamepad2,
  Globe,
  Image,
  Layers,
  Mic,
  Monitor,
  Square,
  Tv,
  Type,
  Volume2
} from 'lucide-vue-next'

export const XboxSourceKind = 'xbox_console'
export const SceneSourceKind = 'scene'

export interface SourceKindDefinition {
  kind: string
  label: string
  icon: Component
}

const FallbackKind: SourceKindDefinition = {
  kind: 'monitor_capture',
  label: 'Display Capture',
  icon: Monitor
}

export const SourceCatalog: readonly SourceKindDefinition[] = [
  { kind: 'monitor_capture', label: 'Display Capture', icon: Monitor },
  { kind: 'window_capture', label: 'Window Capture', icon: AppWindow },
  { kind: 'game_capture', label: 'Game Capture', icon: Gamepad2 },
  { kind: XboxSourceKind, label: 'Xbox Console', icon: Tv },
  { kind: 'dshow_input', label: 'Video Capture Device', icon: Camera },
  { kind: 'ffmpeg_source', label: 'Media Source', icon: Film },
  { kind: 'image_source', label: 'Image (logo)', icon: Image },
  { kind: 'text_gdiplus', label: 'Text', icon: Type },
  { kind: 'browser_source', label: 'Browser', icon: Globe },
  { kind: SceneSourceKind, label: 'Scene', icon: Layers },
  { kind: 'color_source_v3', label: 'Color Source (lower third)', icon: Square },
  { kind: 'wasapi_input_capture', label: 'Audio Input Capture', icon: Mic },
  { kind: 'wasapi_output_capture', label: 'Audio Output Capture', icon: Volume2 }
]

export function findSourceKind(kind: string): SourceKindDefinition {
  return SourceCatalog.find((entry) => entry.kind === kind) ?? FallbackKind
}
