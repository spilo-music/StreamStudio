import { BuildTarget, Shell } from "./Shell";

await Shell.run(["bun", "Scripts/GenerateProtocol.ts"]);
await BuildTarget.buildBackend("Debug");
await Shell.run(["ctest", "--preset", "windows-debug"], Shell.path("Backend"));
await Shell.run(["bun", "run", "test"], Shell.path("Frontend"));
await Shell.run(["bun", "run", "test"], Shell.path("Installer"));
await Shell.run(["bun", "run", "test"], Shell.path("Server"));
await Shell.run(["bun", "run", "test"], Shell.path("Website"));
