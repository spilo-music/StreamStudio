import { sleep, spawnSync } from "bun";

// Device-wide macOS counters. These include other apps and the window server.
const samples = Number(process.argv[2] ?? 60);
if (
  process.platform !== "darwin" ||
  !Number.isSafeInteger(samples) ||
  samples < 1
)
  throw new Error("Usage on macOS: bun Scripts/SampleGpu.ts [sample-count]");

function readAccelerators(text: string) {
  const values = new Map<string, number>();
  let id: string | undefined;
  for (const line of text.split("\n")) {
    if (line.includes("<class ")) {
      id = line.match(/\bid (0x[\da-f]+)/i)?.[1];
      continue;
    }
    // A registry service may occur in multiple branches. Never add duplicate
    // percentages or mix the cumulative statistics into the current sample.
    if (!id || values.has(id) || !line.includes('"PerformanceStatistics" ='))
      continue;
    const match = line.match(/"Device Utilization %"=(\d+)\b/);
    if (match && Number(match[1]) <= 100) values.set(id, Number(match[1]));
  }
  return values;
}

console.log("unix_ms,registry_id,device_utilization_pct");
const start = performance.now();
for (let i = 0; i < samples; i++) {
  if (i) await sleep(Math.max(0, start + i * 1000 - performance.now()));
  const result = spawnSync([
    "/usr/sbin/ioreg",
    "-r",
    "-c",
    "IOAccelerator",
    "-d",
    "1",
    "-w",
    "0",
  ]);
  if (!result.success) throw new Error("Could not read IOAccelerator counters");
  const values = readAccelerators(result.stdout.toString());
  if (!values.size)
    throw new Error("This driver did not expose Device Utilization %");
  const timestamp = Date.now();
  for (const [id, value] of values) console.log(`${timestamp},${id},${value}`);
}
