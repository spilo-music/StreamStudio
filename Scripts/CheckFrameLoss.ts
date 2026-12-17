// Check one uninterrupted 60 Hz layer probe with simultaneous RTMP and MP4.
import { readFileSync } from "node:fs";

const logs = process.argv.slice(2);
if (!logs.length)
  throw new Error("Usage: bun Scripts/CheckFrameLoss.ts Probe.log [...]");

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
  const count = (name: string) =>
    Array.from(log.matchAll(new RegExp(`\\b${name}=(\\d+)/`, "g"))).reduce(
      (total, match) => total + Number(match[1]),
      0,
    );
  const screens = count("Screen");
  if (screens) {
    console.log(
      `ScreenCaptureKit buffers=${screens} screen_reuse=${count("ScreenReuse")}`,
    );
  }
  const recorder = summary("Recorder:");
  const network = summary("Network video ");
  const slots = recorder("output");
  const held = recorder("held_slots");
  const repeats = recorder("repeats");
  const input = recorder("video_drops");
  const skipped = network("skipped");
  // A full queue can produce a hold or repeat for the same missing image.
  // Count that interval once, then include any additional network skips.
  const missing =
    Math.max(input, held + repeats, slots - recorder("samples")) + skipped;
  const complete =
    slots >= 1800 &&
    network("frames") + skipped === slots - held &&
    recorder("audio_blocks") === slots &&
    recorder("audio_drops") === 0;
  const passed = complete && missing * 1000 < slots;
  console.log(
    `${path} ${passed ? "PASS" : "FAIL"} ${missing}/${slots} (${((100 * missing) / slots).toFixed(4)}%) input=${input} held=${held} repeats=${repeats} skipped=${skipped} complete=${complete}`,
  );
  if (!passed) process.exitCode = 1;
}
