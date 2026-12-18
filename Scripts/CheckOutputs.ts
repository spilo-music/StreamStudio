import { interruptingProxy } from './LocalTls'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const ffmpeg = process.env.FFMPEG || Bun.which('ffmpeg')
if (!ffmpeg) throw Error('Install FFmpeg or set FFMPEG to its executable path.')
const root = mkdtempSync(join(tmpdir(), 'StudioOutputs-'))
console.log('Output checks:', root)
let gapsDetected = false
function decode(path: string, size: string, fps: number) {
  const result = Bun.spawnSync(
    [
      ffmpeg!,
      '-hide_banner',
      '-xerror',
      '-i',
      path,
      '-map',
      '0:v:0',
      '-map',
      '0:a:0',
      ...(profiles ? ['-vf', 'showinfo=checksum=0', '-fps_mode', 'passthrough'] : []),
      '-af',
      'volumedetect',
      '-progress',
      'pipe:1',
      '-f',
      'null',
      '-'
    ],
    { timeout: 20000 }
  )
  const meta = result.stderr.toString()
  const progress = result.stdout.toString()
  const frames = Number([...progress.matchAll(/^frame=(\d+)/gm)].at(-1)?.[1])
  const level = Number(meta.match(/mean_volume: ([-.0-9]+) dB/)?.[1])
  if (
    !(level > -50) ||
    result.exitCode !== 0 ||
    !meta.split('\n').some((line) => line.includes('Video: h264') && line.includes(size)) ||
    !meta.match(/Audio: aac.*48000 Hz/) ||
    !(frames >= (profiles ? fps * 3 : outage ? 65 : 160))
  ) {
    throw Error(path + ' failed decoding: ' + meta.slice(0, 1000) + meta.slice(-450))
  }
  if (profiles) {
    // FLV may only advertise a guessed tbr. Verify every decoded timestamp
    // against the rational clock, allowing microsecond display rounding and the FLV millisecond time base.
    const times = Array.from(meta.matchAll(/pts_time:([0-9.]+)/g), (m) => Number(m[1]))
    const rate = Number.isInteger(fps) ? fps : (Math.round(fps) * 1000) / 1001
    let previous = -1
    if (times.length !== frames) throw Error('Missing frame times: ' + times.length + '/' + frames)
    for (const time of times) {
      const seconds = time - times[0]
      const index = Math.round(seconds * rate)
      if (
        index <= previous ||
        Math.abs(index / rate - seconds) > (path.endsWith('.mp4') ? 0.0001 : 0.0012)
      )
        throw Error('Invalid ' + size + ' cadence at ' + time)
      previous = index
    }
    const slots = previous + 1
    const missing = slots - frames
    gapsDetected ||= missing > 0
    console.log(
      size,
      fps,
      'missing slots',
      missing,
      'of',
      slots,
      '(' + ((missing / slots) * 100).toFixed(2) + '%)'
    )
  }
  console.log(path.split('/').pop(), frames, 'frames', level, 'dB')
  return frames
}
const uhd = process.argv.includes('--uhd60')
const profiles = uhd || process.argv.includes('--profiles')
const outage = process.argv.includes('--outage')
const tls = outage || process.argv.includes('--tls')
const scenarios = uhd
  ? [{ first: 'Stream', streamSize: '1920x1080', fileSize: '3840x2160', fps: 60 }]
  : profiles
    ? [
        { first: 'Record', streamSize: '1280x720', fileSize: '2560x1440', fps: 59.94 },
        { first: 'Stream', streamSize: '1920x1080', fileSize: '3840x2160', fps: 29.97 },
        { first: 'Stream', streamSize: '2560x1440', fileSize: '1280x720', fps: 23.976 }
      ]
    : (tls ? ['Record'] : ['Record', 'Stream']).map((first) => ({
        first,
        streamSize: outage ? '960x540' : '1920x1080',
        fileSize: outage ? '960x540' : '1920x1080',
        fps: outage ? 25 : 60
      }))
for (const { first, streamSize, fileSize, fps } of scenarios) {
  const dir = mkdtempSync(join(root, first))
  const fixture = Bun.spawnSync(
    [
      ffmpeg,
      '-hide_banner',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=480x270:rate=30',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=880:sample_rate=48000',
      '-t',
      '2',
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-c:a',
      'aac',
      join(dir, 'Fixture.mov')
    ],
    { timeout: 15000 }
  )
  if (fixture.exitCode !== 0) throw Error(fixture.stderr.toString().slice(-600))
  const receivers = Array.from({ length: tls ? 2 : 1 }, (_, index) => {
    const flv = join(dir, 'Receiver' + index + '.flv')
    const socket = Bun.listen({ hostname: '127.0.0.1', port: 0, socket: { data() {} } })
    const port = socket.port
    socket.stop(true)
    const receiver = Bun.spawn(
      [
        ffmpeg,
        '-hide_banner',
        '-listen',
        '1',
        '-i',
        'rtmp://127.0.0.1:' + port + '/live/fixture',
        '-map',
        '0',
        '-c',
        'copy',
        flv
      ],
      {
        stderr: Bun.file(join(dir, 'Receiver' + index + '.log')),
        timeout: 55000,
        killSignal: 'SIGKILL'
      }
    )
    return { port, receiver, flv }
  })
  let proxy: Awaited<ReturnType<typeof interruptingProxy>> | undefined
  try {
    if (tls)
      proxy = await interruptingProxy(
        dir,
        receivers.map((r) => r.port),
        outage
      )
    const port = proxy?.port ?? receivers[0].port
    await Bun.sleep(500)
    if (receivers.some((r) => r.receiver.exitCode !== null)) throw Error('Receiver failed to start')
    const app = Bun.spawn(['target/debug/StreamStudio', '--ui-test'], {
      env: {
        ...process.env,
        STREAMSTUDIO_UI_DIR: dir,
        STREAMSTUDIO_UI_PROFILE: profiles
          ? [...streamSize.split('x'), ...fileSize.split('x'), Math.round(fps * 1000)].join(',')
          : undefined,
        STREAMSTUDIO_UI_OUTAGE: outage ? '1' : undefined,
        STREAMSTUDIO_UI_TLS: tls ? '1' : undefined,
        STREAMSTUDIO_UI_PORT: String(port),
        STREAMSTUDIO_RECORD_FIRST: first === 'Record' ? '1' : undefined
      },
      stdout: 'pipe',
      stderr: 'inherit',
      timeout: tls || profiles ? 48000 : 33000
    })
    const output = await new Response(app.stdout).text()
    if ((await app.exited) !== 0 || !output.includes('StreamStudio UI checks passed'))
      throw Error(
        first + ' first failed ' + (app.signalCode ?? app.exitCode) + ' ' + output.slice(-300)
      )
    if (proxy && proxy.connections() !== (outage ? 4 : 2))
      throw Error('Unexpected TLS session count')
    for (const { receiver } of receivers)
      if ((await receiver.exited) !== 0) throw Error('Receiver failed')
    const recordings = join(dir, outage ? 'Test Clips' : 'StreamStudio')
    const files = readdirSync(recordings).filter((name) => name.endsWith('.mp4'))
    if (files.length !== 1) throw Error('Expected one MP4')
    if (profiles)
      console.log(
        first,
        'first',
        fileSize,
        streamSize,
        fps,
        output
          .split('\n')
          .filter((line) => /Recorder:|Network video|VideoToolbox/.test(line))
          .join('\n')
      )
    const recorded = decode(join(recordings, files[0]), fileSize, fps)
    const received = receivers.map(({ flv }) => decode(flv, streamSize, fps))
    // The local recording spans both connections plus the two-second retry delay.
    // Allow one second of variation in encoder startup and UI scheduling.
    if (tls && recorded < received[0] + received[1] + (outage ? 25 : 60))
      throw Error('Recording did not span the outage')
  } finally {
    proxy?.close()
    for (const { receiver } of receivers) if (receiver.exitCode === null) receiver.kill('SIGKILL')
  }
}
rmSync(root, { recursive: true })
console.log(
  outage
    ? 'Retry exhaustion and manual restart passed'
    : tls
      ? 'RTMPS reconnect passed'
      : profiles
        ? gapsDetected
          ? 'Outputs decoded with gaps in frame timestamps'
          : 'Outputs decoded without gaps in frame timestamps'
        : 'Both UI output orders passed'
)
