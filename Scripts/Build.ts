import { BuildTarget, Shell } from "./Shell";

const configuration = process.argv[2] === "Debug" ? "Debug" : "Release";

await Shell.run(["bun", "Scripts/GenerateProtocol.ts"]);
await BuildTarget.buildBackend(configuration);
await Shell.run(["bun", "run", "build"], Shell.path("Frontend"));
