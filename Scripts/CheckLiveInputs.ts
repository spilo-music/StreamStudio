import { openSync, closeSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const args = process.argv.slice(2);
if (args.length && (args.length !== 1 || args[0] !== "--hardware"))
  throw Error("Usage: bun run check:live-inputs [--hardware]");
const source = args.length ? "hardware" : "generated";
const ffmpeg = process.env.FFMPEG || Bun.which("ffmpeg");
if (!ffmpeg)
  throw Error("Set FFMPEG to an FFmpeg executable with RTMP support.");
const root = mkdtempSync(join(tmpdir(), "StudioLoad-"));
console.log("Source", source, "logs", root);
const cargo = [
  "cargo",
  "test",
  "--locked",
  "-p",
  "studio-macos",
  "four_live_inputs",
];
const build = Bun.spawnSync([...cargo, "--no-run"], { stderr: "inherit" });
if (build.exitCode !== 0) throw Error("Load test build failed");

async function run(mode: string, port = 0) {
  const log = join(root, mode + ".log");
  const fd = openSync(log, "w");
  const child = Bun.spawn([...cargo, "--", "--ignored", "--nocapture"], {
    env: {
      ...process.env,
      STUDIO_LOAD_MODE: mode,
      STUDIO_LOAD_SOURCE: source,
      STUDIO_LOAD_FILE: join(root, mode + ".mp4"),
      STREAMSTUDIO_FRAME_TIMINGS: "1",
      STREAMSTUDIO_RTMP_TEST_PORT: String(port),
    },
    stdout: fd,
    stderr: fd,
    timeout: 125000,
  });
  closeSync(fd);
  const code = await child.exited;
  const text = await Bun.file(log).text();
  for (const line of text.split("\n"))
    if (
      /^(Available cameras|Load |Recorder:|Network video |Scene GPU)/.test(line)
    )
      console.log(line);
  if (code !== 0 || !text.includes("1 passed"))
    throw Error(mode + " failed, see " + log);
}

function decode(file: string) {
  const check = Bun.spawnSync(
    [
      ffmpeg!,
      "-hide_banner",
      "-xerror",
      "-i",
      file,
      "-map",
      "0:v:0",
      "-map",
      "0:a:0",
      "-vsync",
      "0",
      "-progress",
      "pipe:1",
      "-f",
      "null",
      "-",
    ],
    { timeout: 30000 },
  );
  const meta = check.stderr.toString();
  const frames = Number(
    [...check.stdout.toString().matchAll(/^frame=\s*(\d+)/gm)].at(-1)?.[1],
  );
  if (
    check.exitCode !== 0 ||
    !/Video: h264.*1920x1080/.test(meta) ||
    !/Audio: aac.*48000 Hz/.test(meta) ||
    !(frames > 0)
  )
    throw Error("Failed to decode " + file + " " + meta.slice(-800));
  console.log(file.split("/").pop(), "decoded", frames);
}

if (source === "hardware") await run("inventory");
for (const mode of ["preview", "record", "stream", "dual"]) {
  const stream = mode === "stream" || mode === "dual";
  const record = mode === "record" || mode === "dual";
  const mp4 = join(root, mode + ".mp4");
  const flv = join(root, mode + ".flv");
  const socket = Bun.listen({
    hostname: "127.0.0.1",
    port: 0,
    socket: { data() {} },
  });
  const port = socket.port;
  socket.stop(true);
  const receiver = stream
    ? Bun.spawn(
        [
          ffmpeg,
          "-hide_banner",
          "-listen",
          "1",
          "-i",
          "rtmp://127.0.0.1:" + port + "/live/fixture",
          "-map",
          "0",
          "-c",
          "copy",
          flv,
        ],
        {
          stderr: Bun.file(join(root, mode + "Receiver.log")),
          timeout: 130000,
          killSignal: "SIGKILL",
        },
      )
    : null;
  try {
    if (receiver) await Bun.sleep(400);
    await run(mode, port);
    if (receiver && (await receiver.exited) !== 0)
      throw Error(mode + " receiver failed");
    if (record) decode(mp4);
    if (stream) decode(flv);
  } finally {
    if (receiver && receiver.exitCode === null) receiver.kill();
    for (const file of [mp4, flv, mp4 + ".pending"])
      rmSync(file, { force: true });
  }
}
