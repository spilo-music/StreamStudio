import { existsSync } from "node:fs";
import { BuildTarget, Shell } from "./Shell";

await Shell.run(["bun", "install"]);
await Shell.run(["bun", "install"], Shell.path("Frontend"));
if (
  !existsSync(Shell.path("Frontend", "node_modules", "electron", "path.txt"))
) {
  await Shell.run(
    ["bun", "node_modules/electron/install.js"],
    Shell.path("Frontend"),
  );
}
await Shell.run(["bun", "Scripts/GenerateProtocol.ts"]);
await BuildTarget.configureBackend("Debug");
