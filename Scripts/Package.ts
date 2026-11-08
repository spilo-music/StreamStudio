import { Shell } from "./Shell";

await Shell.run(["bun", "Scripts/Build.ts", "Release"]);
await Shell.run(["bun", "install"], Shell.path("Installer"));
await Shell.run(["bun", "run", "build"], Shell.path("Installer"));
await Shell.run(["bun", "run", "package"], Shell.path("Frontend"));
await Shell.run(["bun", "run", "setup"], Shell.path("Installer"));
