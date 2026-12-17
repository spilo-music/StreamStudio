import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const ffmpeg = process.env.FFMPEG || Bun.which('ffmpeg')
if (!ffmpeg) throw Error('Install FFmpeg or set FFMPEG to its executable path.')
const root = mkdtempSync(join(tmpdir(), 'StudioOutputs-'))
console.log('Output checks:', root)
function decode(path: string) {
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
    !meta.match(/Video: h264.*1920x1080/) ||
    !meta.match(/Audio: aac.*48000 Hz/) ||
    !(frames >= 160)
  ) {
    throw Error(path + ' failed decoding: ' + meta.slice(-1400))
  }
  console.log(path.split('/').pop(), frames, 'frames', level, 'dB')
}
for (const first of ['Record', 'Stream']) {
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
  const flv = join(dir, 'Receiver.flv')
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
    { stderr: Bun.file(join(dir, 'Receiver.log')), timeout: 35000, killSignal: 'SIGKILL' }
  )
  try {
    await Bun.sleep(500)
    if (receiver.exitCode !== null) throw Error('Receiver failed to start')
    const app = Bun.spawn(['target/debug/StreamStudio', '--ui-test'], {
      env: {
        ...process.env,
        STREAMSTUDIO_UI_DIR: dir,
        STREAMSTUDIO_UI_PORT: String(port),
        STREAMSTUDIO_RECORD_FIRST: first === 'Record' ? '1' : undefined
      },
      stdout: 'pipe',
      stderr: 'inherit',
      timeout: 33000
    })
    const output = await new Response(app.stdout).text()
    if ((await app.exited) !== 0 || !output.includes('StreamStudio UI checks passed'))
      throw Error(first + ' first failed')
    if ((await receiver.exited) !== 0) throw Error('Receiver failed')
    const files = readdirSync(dir).filter((name) => name.endsWith('.mp4'))
    if (files.length !== 1) throw Error('Expected one MP4')
    decode(join(dir, files[0]))
    decode(flv)
  } finally {
    if (receiver.exitCode === null) receiver.kill('SIGKILL')
  }
}
rmSync(root, { recursive: true })
console.log('Both UI output orders passed')
