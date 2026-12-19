export type Unsubscribe = () => void

export interface RawPreviewFrame {
  kind: 'raw'
  width: number
  height: number
  pixels: Uint8ClampedArray<ArrayBuffer>
}

export interface VideoPreviewFrame {
  kind: 'video'
  width: number
  height: number
  frame: VideoFrame
}

export interface SignalPreviewFrame {
  kind: 'signal'
  index: number
}

export type PreviewFrameData = RawPreviewFrame | VideoPreviewFrame | SignalPreviewFrame

export interface IVideoDecoder {
  decode(data: Uint8Array, keyframe: boolean, timestampUs: number): void
  reset(): void
  close(): void
}

export type VideoDecoderFactory = (onFrame: (frame: PreviewFrameData) => void) => IVideoDecoder

export interface IFrameClient {
  connect(): void
  disconnect(): void
  onFrame(handler: (frame: PreviewFrameData) => void): Unsubscribe
}
