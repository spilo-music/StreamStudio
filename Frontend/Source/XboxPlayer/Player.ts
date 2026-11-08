import {
  clientMetadataPacket,
  configurationMessages,
  controlAuthorization,
  expandRemoteCandidates,
  gamepadChanged,
  handshakeMessage,
  hasH264,
  keyframeRequest,
  metadataPacket,
  orderCodecs,
  parseRemoteCandidates,
  stereoSdp,
  transactionComplete
} from './PlayerProtocol'
import type { MetadataFrame } from './PlayerProtocol'
import { VideoEnhancer, parseEnhance, sharpnessFor } from './Enhance'

const params = new URLSearchParams(location.search)
const consoleId = params.get('console') ?? ''
const quality = params.get('quality') === '720' ? 720 : 1080
const enhanceLevel = parseEnhance(params.get('enhance'))
const RetryDelayMs = 5000
const DisconnectGraceMs = 6000
const MetadataBatch = 6
const StallAfterMs = 700
const StallCheckMs = 500

const statusBox = document.getElementById('status')
const statusText = document.getElementById('statusText')
const video = document.getElementById('video') as HTMLVideoElement
const audio = document.getElementById('audio') as HTMLAudioElement
const enhancedCanvas = document.getElementById('enhanced') as HTMLCanvasElement

const enhancer =
  enhanceLevel === 'off'
    ? null
    : VideoEnhancer.create(video, enhancedCanvas, sharpnessFor(enhanceLevel))
if (enhancer !== null) {
  enhancedCanvas.hidden = false
  video.classList.add('enhanced')
  const paint = (): void => {
    enhancer.draw()
    video.requestVideoFrameCallback(paint)
  }
  video.requestVideoFrameCallback(paint)
}

function setStatus(text: string): void {
  if (statusText !== null) {
    statusText.textContent = text
  }
  statusBox?.classList.toggle('hidden', text === '')
}

class SessionEnded extends Error {}

async function post<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  })
  const data = (await response.json()) as T & { error?: string }
  if (!response.ok) {
    throw new Error(data.error ?? 'The request failed')
  }
  return data
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolvePromise) => setTimeout(resolvePromise, milliseconds))
}

function gatherCandidates(connection: RTCPeerConnection): Promise<RTCIceCandidate[]> {
  return new Promise((resolvePromise) => {
    const found: RTCIceCandidate[] = []
    const finish = (): void => {
      resolvePromise(found)
    }
    connection.addEventListener('icecandidate', (event) => {
      if (event.candidate === null) {
        finish()
      } else {
        found.push(event.candidate)
      }
    })
    if (connection.iceGatheringState === 'complete') {
      finish()
    }
    setTimeout(finish, 4000)
  })
}

async function runSession(): Promise<void> {
  const capabilities = RTCRtpReceiver.getCapabilities('video')?.codecs ?? []
  if (!hasH264(capabilities)) {
    throw new Error('This browser cannot decode H.264 video')
  }
  setStatus('Waking your Xbox...')
  await post('/xbox/api/session', { consoleId, quality })
  setStatus('Connecting to your Xbox...')

  const connection = new RTCPeerConnection({})
  connection.addTransceiver('audio', { direction: 'sendrecv' })
  const videoTransceiver = connection.addTransceiver('video', { direction: 'recvonly' })
  videoTransceiver.setCodecPreferences(orderCodecs(capabilities))

  const chat = connection.createDataChannel('chat', { protocol: 'chatV1', ordered: true })
  const control = connection.createDataChannel('control', { protocol: 'controlV1', ordered: true })
  const input = connection.createDataChannel('input', { protocol: '1.0', ordered: true })
  const message = connection.createDataChannel('message', { protocol: 'messageV1', ordered: true })
  chat.binaryType = 'arraybuffer'
  input.binaryType = 'arraybuffer'

  let finish: (reason: Error) => void = () => undefined
  const ended = new Promise<Error>((resolvePromise) => {
    finish = resolvePromise
  })

  let sequence = 0
  let pending: MetadataFrame[] = []
  let frameLoop = true

  const sendControl = (data: string): void => {
    if (control.readyState === 'open') {
      control.send(data)
    }
  }

  let lastFrameAt = performance.now()
  const stallWatch = setInterval(() => {
    if (video.srcObject !== null && performance.now() - lastFrameAt > StallAfterMs) {
      sendControl(keyframeRequest())
    }
  }, StallCheckMs)

  const onFrame: VideoFrameRequestCallback = (_now, metadata) => {
    if (!frameLoop) {
      return
    }
    lastFrameAt = performance.now()
    video.requestVideoFrameCallback(onFrame)
    pending.push({
      serverDataKey: metadata.rtpTimestamp ?? 0,
      arrivalMs: metadata.receiveTime ?? 0,
      submittedMs: metadata.receiveTime ?? 0,
      decodedMs: metadata.expectedDisplayTime,
      renderedMs: metadata.expectedDisplayTime
    })
    if (pending.length >= MetadataBatch && input.readyState === 'open') {
      sequence += 1
      input.send(metadataPacket(sequence, pending, performance.now()))
      pending = []
    } else if (pending.length > 30) {
      pending = []
    }
  }

  message.onopen = () => {
    message.send(handshakeMessage())
  }
  message.onmessage = (event: MessageEvent<string>) => {
    let data: { type?: string; target?: string; id?: string }
    try {
      data = JSON.parse(event.data) as typeof data
    } catch {
      return
    }
    if (data.type === 'HandshakeAck') {
      sendControl(controlAuthorization())
      sendControl(gamepadChanged(0, true))
      sendControl(gamepadChanged(0, false))
      if (input.readyState === 'open') {
        input.send(clientMetadataPacket(performance.now()))
      }
      for (const config of configurationMessages(() => crypto.randomUUID())) {
        message.send(config)
      }
      setTimeout(() => {
        sendControl(keyframeRequest())
      }, 1500)
    } else if (
      (data.type === 'TransactionStart' || data.type === 'Message') &&
      data.target === '/streaming/sessionLifetimeManagement/serverInitiatedDisconnect'
    ) {
      message.send(transactionComplete(data.id ?? '', ''))
      finish(new SessionEnded('The Xbox ended the stream'))
    }
  }

  connection.ontrack = (event) => {
    if (event.track.kind === 'video') {
      video.srcObject = new MediaStream([event.track])
      video.requestVideoFrameCallback(onFrame)
    } else if (event.track.kind === 'audio') {
      audio.srcObject = new MediaStream([event.track])
      void audio.play().catch(() => undefined)
    }
  }

  let disconnectTimer: ReturnType<typeof setTimeout> | null = null
  const clearDisconnectTimer = (): void => {
    if (disconnectTimer !== null) {
      clearTimeout(disconnectTimer)
      disconnectTimer = null
    }
  }
  connection.onconnectionstatechange = () => {
    const state = connection.connectionState
    clearDisconnectTimer()
    if (state === 'failed' || state === 'closed') {
      finish(new Error('The connection to the Xbox was lost'))
    } else if (state === 'disconnected') {
      disconnectTimer = setTimeout(() => {
        finish(new Error('The connection to the Xbox was lost'))
      }, DisconnectGraceMs)
    }
  }

  video.onplaying = () => {
    setStatus('')
  }

  try {
    const offer = await connection.createOffer({
      offerToReceiveAudio: true,
      offerToReceiveVideo: true
    })
    const local = { type: offer.type, sdp: stereoSdp(offer.sdp ?? '') }
    const candidates = gatherCandidates(connection)
    await connection.setLocalDescription(local)
    const answer = await post<{ sdp: string }>('/xbox/api/sdp', { sdp: local.sdp })
    await connection.setRemoteDescription({ type: 'answer', sdp: answer.sdp })
    const localCandidates = (await candidates).map((candidate) =>
      JSON.stringify({
        candidate: candidate.candidate,
        sdpMid: candidate.sdpMid,
        sdpMLineIndex: candidate.sdpMLineIndex,
        usernameFragment: candidate.usernameFragment
      })
    )
    const remote = await post<{ candidates: unknown[] }>('/xbox/api/ice', {
      candidates: localCandidates
    })
    for (const candidate of expandRemoteCandidates(parseRemoteCandidates(remote.candidates))) {
      await connection.addIceCandidate({
        candidate: candidate.candidate,
        sdpMid: candidate.sdpMid,
        sdpMLineIndex: candidate.sdpMLineIndex
      })
    }
    setStatus('Starting the picture...')
    const reason = await ended
    throw reason
  } finally {
    frameLoop = false
    clearInterval(stallWatch)
    clearDisconnectTimer()
    connection.close()
    video.srcObject = null
    audio.srcObject = null
    await post('/xbox/api/stop', {}).catch(() => undefined)
  }
}

async function main(): Promise<void> {
  if (consoleId === '') {
    setStatus('No Xbox was chosen for this source')
    return
  }
  for (;;) {
    try {
      await runSession()
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'The stream stopped'
      setStatus(`${reason}. Trying again in a few seconds...`)
      await delay(RetryDelayMs)
    }
  }
}

window.addEventListener('pagehide', () => {
  navigator.sendBeacon('/xbox/api/stop', new Blob(['{}'], { type: 'application/json' }))
})

void main()
