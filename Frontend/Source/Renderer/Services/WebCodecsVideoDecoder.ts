import { parseAvcCodec, toAvcSample } from './AvcCodec'
import type { IVideoDecoder, PreviewFrameData } from './IFrameClient'

const MaximumQueuedChunks = 10

function fingerprint(codec: string, description: Uint8Array): string {
  return `${codec}:${description.join(',')}`
}

export class WebCodecsVideoDecoder implements IVideoDecoder {
  private decoder: VideoDecoder | null = null
  private configuredKey = ''
  private waitingForKeyframe = true

  public constructor(private readonly onFrame: (frame: PreviewFrameData) => void) {}

  public decode(data: Uint8Array, keyframe: boolean, timestampUs: number): void {
    if (!keyframe && this.waitingForKeyframe) {
      return
    }
    const sample = toAvcSample(data)
    if (keyframe) {
      if (sample.description === null) {
        return
      }
      this.ensureDecoder(parseAvcCodec(data), sample.description)
      this.waitingForKeyframe = false
    }
    const decoder = this.decoder
    if (decoder?.state !== 'configured' || sample.data.length === 0) {
      this.waitingForKeyframe = true
      return
    }
    if (decoder.decodeQueueSize > MaximumQueuedChunks) {
      this.waitingForKeyframe = true
      return
    }
    decoder.decode(
      new EncodedVideoChunk({
        type: keyframe ? 'key' : 'delta',
        timestamp: timestampUs,
        data: sample.data
      })
    )
  }

  public reset(): void {
    this.waitingForKeyframe = true
    this.discard()
  }

  public close(): void {
    this.discard()
  }

  private ensureDecoder(codec: string, description: Uint8Array): void {
    const key = fingerprint(codec, description)
    if (this.decoder?.state === 'configured' && this.configuredKey === key) {
      return
    }
    this.discard()
    const decoder = new VideoDecoder({
      output: (frame) => {
        this.onFrame({
          kind: 'video',
          width: frame.displayWidth,
          height: frame.displayHeight,
          frame
        })
      },
      error: () => {
        this.waitingForKeyframe = true
        this.discard()
      }
    })
    decoder.configure({
      codec,
      description,
      optimizeForLatency: true,
      hardwareAcceleration: 'prefer-hardware'
    })
    this.decoder = decoder
    this.configuredKey = key
  }

  private discard(): void {
    const decoder = this.decoder
    this.decoder = null
    this.configuredKey = ''
    if (decoder !== null && decoder.state !== 'closed') {
      decoder.close()
    }
  }
}
