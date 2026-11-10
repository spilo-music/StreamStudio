import { existsSync } from "node:fs";
import { Shell } from "./Shell";

await Shell.run(["bun", "run", "lint"], Shell.path("Frontend"));
await Shell.run(["bun", "run", "lint"], Shell.path("Installer"));
await Shell.run(["bun", "run", "lint"], Shell.path("Server"));
await Shell.run(["bun", "run", "lint"], Shell.path("Website"));

const clangFormat = Bun.which("clang-format");
if (clangFormat === null) {
  console.warn("clang-format not found on PATH; skipping C++ format check");
} else {
  const sources = new Bun.Glob("{Source,Include,Tests}/**/*.{cpp,hpp}");
  const files: string[] = [];
  for await (const file of sources.scan({ cwd: Shell.path("Backend") })) {
    if (
      !file.includes("Generated") &&
      existsSync(Shell.path("Backend", file))
    ) {
      files.push(file);
    }
  }
  await Shell.run(
    [clangFormat, "--dry-run", "--Werror", ...files],
    Shell.path("Backend"),
  );
}
