// Check uninterrupted 60 Hz layer probes. Require both outputs unless explicitly isolated.
import { readFileSync } from "node:fs";

const logs = process.argv.slice(2);
const mode = logs[0]?.startsWith("--") ? logs.shift() : undefined;
if (
  !logs.length ||
  (mode && mode !== "--file-only" && mode !== "--stream-only")
)
  throw new Error(
    "Usage: bun Scripts/CheckFrameLoss.ts [--file-only|--stream-only] Probe.log [...]",
  );

for (const path of logs) {
  const log = readFileSync(path, "utf8");
  function summary(prefix: string) {
    const lines = log.split("\n").filter((line) => line.startsWith(prefix));
    if (lines.length !== 1)
      throw new Error(`${path}: expected one ${prefix} summary`);
    return (field: string) => {
      const match = lines[0].match(new RegExp(`\\b${field}=(\\d+)\\b`));
      if (!match) throw new Error(`${path}: missing ${field}`);
      return Number(match[1]);
    };
  }
  const stages = new Map<
    string,
    { count: number; total: number; peak: number; slow: number }
  >();
  for (const line of log.split("\n")) {
    if (!line.startsWith("Timing frame=")) continue;
    for (const [, name, count, total, peak, slow] of line.matchAll(
      /\b(\w+)=(\d+)\/(\d+)\/(\d+)\/(\d+)\b/g,
    )) {
      const stage = stages.get(name) ?? {
        count: 0,
        total: 0,
        peak: 0,
        slow: 0,
      };
      stage.count += Number(count);
      stage.total += Number(total);
      stage.peak = Math.max(stage.peak, Number(peak));
      stage.slow += Number(slow);
      stages.set(name, stage);
    }
  }
  const screens = stages.get("Screen")?.count;
  if (screens) {
    console.log(
      `ScreenCaptureKit buffers=${screens} screen_reuse=${stages.get("ScreenReuse")?.count ?? 0}`,
    );
  }
  for (const name of [
    "LateWake",
    "Sources",
    "Render",
    "RenderSubmit",
    "RenderHandoff",
    "SceneGpu",
    "PreviewGpu",
    "ColorQueue",
    "Convert",
    "Queue",
    "FileEncode",
    "StreamQueue",
    "StreamEncode",
  ]) {
    const stage = stages.get(name);
    if (!stage?.count) continue;
    console.log(
      `${name} avg_ms=${(stage.total / stage.count / 1000).toFixed(3)} peak_ms=${(stage.peak / 1000).toFixed(3)} over_budget=${stage.slow}/${stage.count}`,
    );
  }
  const recorder = summary("Recorder:");
  const network = mode === "--file-only" ? null : summary("Network video ");
  const file = /^Live preview: .*\.mp4\s*$/m.test(log);
  if (
    file !== (mode !== "--stream-only") ||
    (mode === "--file-only" && /^Network video /m.test(log))
  ) {
    throw new Error(`${path}: unexpected outputs for ${mode ?? "dual output"}`);
  }
  const slots = recorder("output");
  const held = recorder("held_slots");
  const repeats = recorder("repeats");
  const input = recorder("video_drops");
  const skipped = network?.("skipped") ?? 0;
  // A full queue can produce a hold or repeat for the same missing image.
  // Count that interval once, then include any additional network skips.
  const missing =
    Math.max(input, held + repeats, slots - recorder("samples")) + skipped;
  const complete =
    slots >= 1800 &&
    (!network || network("frames") + skipped === slots - held) &&
    recorder("audio_blocks") === slots &&
    recorder("audio_drops") === 0;
  const passed = complete && missing * 1000 < slots;
  console.log(
    `${path} ${passed ? "PASS" : "FAIL"} ${missing}/${slots} (${((100 * missing) / slots).toFixed(4)}%) input=${input} held=${held} repeats=${repeats} skipped=${skipped} complete=${complete}`,
  );
  if (!passed) process.exitCode = 1;
}
