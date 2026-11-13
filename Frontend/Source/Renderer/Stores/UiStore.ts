import { defineStore } from 'pinia'

export type DialogKind =
  | 'AddScene'
  | 'RenameScene'
  | 'RenameSource'
  | 'AddSource'
  | 'Settings'
  | 'ConfirmStopStream'
  | 'SourceProperties'
  | 'StartStream'
  | 'AudioChannel'
  | 'WhatsNew'

export type NoticeTone = 'info' | 'error'

export interface Notice {
  text: string
  tone: NoticeTone
}

interface UiStoreState {
  dialog: DialogKind | null
  propertiesSource: string | null
  audioChannel: string | null
  renamingScene: string | null
  renamingSource: string | null
  notice: Notice | null
  noticeTimer: ReturnType<typeof setTimeout> | null
}

export const useUiStore = defineStore('ui', {
  state: (): UiStoreState => ({
    dialog: null,
    propertiesSource: null,
    audioChannel: null,
    renamingScene: null,
    renamingSource: null,
    notice: null,
    noticeTimer: null
  }),
  actions: {
    openDialog(dialog: DialogKind): void {
      this.dialog = dialog
    },
    openSourceProperties(sourceName: string): void {
      this.propertiesSource = sourceName
      this.dialog = 'SourceProperties'
    },
    openRenameScene(sceneName: string): void {
      this.renamingScene = sceneName
      this.dialog = 'RenameScene'
    },
    openRenameSource(sourceName: string): void {
      this.renamingSource = sourceName
      this.dialog = 'RenameSource'
    },
    openAudioChannel(channelName: string): void {
      this.audioChannel = channelName
      this.dialog = 'AudioChannel'
    },
    closeDialog(): void {
      this.dialog = null
    },
    notify(text: string, tone: NoticeTone = 'info'): void {
      if (this.noticeTimer !== null) {
        clearTimeout(this.noticeTimer)
      }
      this.notice = { text, tone }
      this.noticeTimer = setTimeout(() => {
        this.notice = null
        this.noticeTimer = null
      }, 6000)
    },
    reportError(error: unknown): void {
      this.notify(error instanceof Error ? error.message : String(error), 'error')
    }
  }
})
