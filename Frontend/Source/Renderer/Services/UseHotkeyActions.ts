import { useAudioStore } from '@Renderer/Stores/AudioStore'
import { useOutputStore } from '@Renderer/Stores/OutputStore'
import { useSceneStore } from '@Renderer/Stores/SceneStore'
import type { HotkeyAction } from '@Renderer/Models/SettingsModel'

export const MicrophoneChannel = 'Microphone'

export function neighbourScene(
  names: readonly string[],
  active: string | null,
  step: 1 | -1
): string | null {
  if (names.length < 2) {
    return null
  }
  const index = active === null ? -1 : names.indexOf(active)
  const next = (index + step + names.length) % names.length
  return names[next] ?? null
}

export function useHotkeyActions(): { run: (action: HotkeyAction) => void } {
  const output = useOutputStore()
  const audio = useAudioStore()
  const scenes = useSceneStore()

  function run(action: HotkeyAction): void {
    switch (action) {
      case 'StartStreaming':
        void output.startFromHotkey()
        break
      case 'StopStreaming':
        void output.stopStream()
        break
      case 'StartRecording':
        void output.startRecording()
        break
      case 'StopRecording':
        void output.stopRecording()
        break
      case 'ToggleMicrophone':
        void audio.toggleMuted(MicrophoneChannel)
        break
      case 'NextScene':
      case 'PreviousScene': {
        const target = neighbourScene(
          scenes.scenes.map((scene) => scene.name),
          scenes.activeSceneName,
          action === 'NextScene' ? 1 : -1
        )
        if (target !== null) {
          void scenes.activate(target)
        }
        break
      }
    }
  }

  return { run }
}
