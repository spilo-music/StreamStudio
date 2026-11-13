import { resolve } from "node:path";
import { ObsRuntime } from "./ObsRuntime";
import { ObsSdk } from "./ObsSdk";

export class Shell {
  static readonly root = resolve(import.meta.dir, "..");

  static async run(
    command: string[],
    workingDirectory: string = Shell.root,
  ): Promise<void> {
    const process = Bun.spawn(command, {
      cwd: workingDirectory,
      stdout: "inherit",
      stderr: "inherit",
      stdin: "inherit",
    });
    const exitCode = await process.exited;
    if (exitCode !== 0) {
      throw new Error(`Command failed (${exitCode}): ${command.join(" ")}`);
    }
  }

  static path(...segments: string[]): string {
    return resolve(Shell.root, ...segments);
  }
}

export class BuildTarget {
  static readonly presetFor = (configuration: string): string =>
    configuration === "Release" ? "windows-release" : "windows-debug";

  static async configureBackend(configuration: string): Promise<void> {
    if (ObsRuntime.obsDirectory() === null) {
      await ObsSdk.ensure();
    }
    await Shell.run(
      [
        "cmake",
        "--preset",
        BuildTarget.presetFor(configuration),
        ...ObsRuntime.cmakeArguments(),
      ],
      Shell.path("Backend"),
    );
  }

  static async buildBackend(configuration: string): Promise<void> {
    await BuildTarget.configureBackend(configuration);
    await Shell.run(
      ["cmake", "--build", "--preset", BuildTarget.presetFor(configuration)],
      Shell.path("Backend"),
    );
    ObsRuntime.stage();
  }
}
