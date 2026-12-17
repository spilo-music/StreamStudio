import { invoke } from '@tauri-apps/api/core'

// User-initiated only. Limit both native buffering and Web Audio scheduling.
export class AudioMonitor {
  private output: AudioContext | null = null
  private timer = 0
  private next = 0
  public async start(onError: (e: unknown) => void, route: () => number) {
    const audio = new AudioContext({ latencyHint: 'interactive' })
    this.output = audio
    this.next = 0
    try {
      await audio.resume()
    } catch (e) {
      this.stop()
      throw e
    }
    const read = async () => {
      if (this.output !== audio) return
      try {
        const inputs = route()
        const pcm = new Int16Array(
          await invoke<ArrayBuffer>('monitor_pcm', { enabled: true, inputs })
        )
        if (this.output !== audio) return
        if (inputs === route() && pcm.length && this.next < audio.currentTime + 0.12) {
          const buffer = audio.createBuffer(2, pcm.length / 2, 48000)
          for (let channel = 0; channel < 2; channel++) {
            const data = buffer.getChannelData(channel)
            for (let i = 0; i < data.length; i++) data[i] = (pcm[2 * i + channel] ?? 0) / 32768
          }
          const source = audio.createBufferSource()
          source.buffer = buffer
          const gain = audio.createGain()
          gain.gain.value = 0.25
          source.connect(gain).connect(audio.destination)
          this.next = Math.max(this.next, audio.currentTime + 0.025)
          source.start(this.next)
          this.next += buffer.duration
        }
        this.timer = window.setTimeout(() => void read(), 25)
      } catch (e) {
        if (this.output === audio) {
          this.stop()
          onError(e)
        }
      }
    }
    void read()
  }
  public stop() {
    window.clearTimeout(this.timer)
    const current = this.output
    this.output = null
    if (current) {
      void current.close().catch(() => undefined)
      void invoke('monitor_pcm', { enabled: false }).catch(() => undefined)
    }
  }
}
