import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, join, resolve } from "node:path";
import { ObsSdk } from "./ObsSdk";

const projectRoot = resolve(import.meta.dir, "..");

interface LocalSettings {
  obsDirectory?: string;
}

export class ObsRuntime {
  static readonly plugins = [
    "image-source",
    "obs-ffmpeg",
    "obs-browser",
    "obs-filters",
    "obs-nvenc",
    "obs-outputs",
    "obs-text",
    "obs-transitions",
    "obs-x264",
    "rtmp-services",
    "text-freetype2",
    "win-capture",
    "win-dshow",
    "win-wasapi",
  ];

  static readonly skippedLibraries = [
    /^Qt6(?!Core|Gui|Widgets)/i,
    /^obs-scripting/i,
    /^lua51/i,
  ];

  static obsDirectory(): string | null {
    const fromEnvironment = process.env["STREAMSTUDIO_OBS_DIR"];
    if (
      fromEnvironment !== undefined &&
      fromEnvironment !== "" &&
      existsSync(fromEnvironment)
    ) {
      return fromEnvironment;
    }
    const settingsFile = join(projectRoot, "obs.local.json");
    if (existsSync(settingsFile)) {
      const settings = JSON.parse(
        readFileSync(settingsFile, "utf8"),
      ) as LocalSettings;
      const configured = settings.obsDirectory;
      return configured !== undefined && existsSync(configured)
        ? configured
        : null;
    }
    return null;
  }

  static rundir(obsDirectory: string): string {
    return join(obsDirectory, "build_x64", "rundir", "RelWithDebInfo");
  }

  static cmakeArguments(): string[] {
    const directory = ObsRuntime.obsDirectory();
    return directory === null ? [] : [`-DSTREAMSTUDIO_OBS_DIR=${directory}`];
  }

  static crtDirectory(): string | null {
    const vswhere = join(
      process.env["ProgramFiles(x86)"] ?? "C:/Program Files (x86)",
      "Microsoft Visual Studio",
      "Installer",
      "vswhere.exe",
    );
    if (!existsSync(vswhere)) {
      return null;
    }
    const result = Bun.spawnSync([
      vswhere,
      "-latest",
      "-products",
      "*",
      "-property",
      "installationPath",
    ]);
    const installation =
      result.stdout
        .toString()
        .trim()
        .split(String.fromCharCode(10))[0]
        ?.trim() ?? "";
    const redist = join(installation, "VC", "Redist", "MSVC");
    if (installation === "" || !existsSync(redist)) {
      return null;
    }
    const versions = readdirSync(redist)
      .filter((name) => /^\d+\.\d+\.\d+$/.test(name))
      .sort((left, right) =>
        left.localeCompare(right, undefined, { numeric: true }),
      )
      .reverse();
    for (const version of versions) {
      const x64 = join(redist, version, "x64");
      if (!existsSync(x64)) {
        continue;
      }
      const crt = readdirSync(x64).find((name) =>
        /^Microsoft\.VC\d+\.CRT$/.test(name),
      );
      if (crt !== undefined) {
        return join(x64, crt);
      }
    }
    return null;
  }

  static stageCrt(target: string): void {
    const crt = ObsRuntime.crtDirectory();
    if (crt === null) {
      console.warn(
        "The Visual C++ runtime was not found, so it is not bundled with the backend.",
      );
      return;
    }
    const binTarget = join(target, "bin", "64bit");
    mkdirSync(binTarget, { recursive: true });
    for (const name of readdirSync(crt)) {
      if (name.toLowerCase().endsWith(".dll")) {
        cpSync(join(crt, name), join(binTarget, name));
      }
    }
  }

  static stage(): void {
    ObsRuntime.stageCrt(join(projectRoot, "Frontend", "Resources", "Backend"));
    const directory = ObsRuntime.obsDirectory();
    if (directory === null && !ObsSdk.isReady()) {
      console.warn(
        "No OBS SDK available; the backend keeps the simulated gateway.",
      );
      return;
    }
    const source =
      directory === null ? ObsSdk.runtime : ObsRuntime.rundir(directory);
    if (!existsSync(join(source, "bin", "64bit", "obs.dll"))) {
      console.warn(
        `No built OBS Studio found in ${source}; skipping the runtime staging.`,
      );
      return;
    }

    const target = join(projectRoot, "Frontend", "Resources", "Backend");
    const marker = join(target, ".obs-runtime");
    const stamp = String(
      statSync(join(source, "bin", "64bit", "obs.dll")).mtimeMs,
    );
    if (existsSync(marker) && readFileSync(marker, "utf8") === stamp) {
      return;
    }

    console.log("Staging the OBS runtime...");
    const binTarget = join(target, "bin", "64bit");
    mkdirSync(binTarget, { recursive: true });
    cpSync(join(source, "bin", "64bit"), binTarget, {
      recursive: true,
      filter: (path) => {
        const name = basename(path);
        if (name.endsWith(".pdb") || name === "obs64.exe") {
          return false;
        }
        if (/^(iconengines|imageformats|platforms|styles)$/.test(name)) {
          return false;
        }
        return !ObsRuntime.skippedLibraries.some((pattern) =>
          pattern.test(name),
        );
      },
    });

    for (const plugin of ObsRuntime.plugins) {
      const pluginSource = join(source, "core", plugin);
      if (existsSync(pluginSource)) {
        cpSync(pluginSource, join(target, "core", plugin), {
          recursive: true,
          filter: (path) => !path.endsWith(".pdb"),
        });
      }
    }
    cpSync(join(source, "data", "libobs"), join(target, "data", "libobs"), {
      recursive: true,
    });
    writeFileSync(marker, stamp);
  }
}
