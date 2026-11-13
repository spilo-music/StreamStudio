import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, join, resolve } from "node:path";

const projectRoot = resolve(import.meta.dir, "..");
const version = "33.0.1";
const root = join(projectRoot, "ThirdParty");
const downloads = join(root, "Downloads");
const sdk = join(root, "Obs");

const runtimeArchive = {
  file: `OBS-Studio-${version}-Windows-x64.zip`,
  url: `https://github.com/obsproject/obs-studio/releases/download/${version}/OBS-Studio-${version}-Windows-x64.zip`,
  sha256: "0d9436451c2d772b33428e3fdae9776f071895c335de17283176306fb72651d3",
};

const sourceArchive = {
  file: `obs-studio-${version}-source.zip`,
  url: `https://api.github.com/repos/obsproject/obs-studio/zipball/${version}`,
  sha256: "2b4f084bbc8cc999c602d135e129ae3a8e65e7da94abe749efff8e8cfce73032",
};

export class ObsSdk {
  static readonly include = join(sdk, "include");
  static readonly library = join(sdk, "lib", "obs.lib");
  static readonly runtime = join(sdk, "runtime");

  static isReady(): boolean {
    return (
      existsSync(ObsSdk.library) &&
      existsSync(join(ObsSdk.include, "obs.h")) &&
      existsSync(join(ObsSdk.runtime, "bin", "64bit", "obs.dll"))
    );
  }

  static async ensure(): Promise<void> {
    if (ObsSdk.isReady()) {
      return;
    }
    mkdirSync(downloads, { recursive: true });
    const runtimeZip = await ObsSdk.download(runtimeArchive);
    const sourceZip = await ObsSdk.download(sourceArchive);

    rmSync(sdk, { recursive: true, force: true });
    mkdirSync(ObsSdk.runtime, { recursive: true });
    console.log("Unpacking the OBS runtime...");
    ObsSdk.unpack(runtimeZip, ObsSdk.runtime);

    const scratch = join(root, "Scratch");
    rmSync(scratch, { recursive: true, force: true });
    mkdirSync(scratch, { recursive: true });
    console.log("Unpacking the OBS headers...");
    ObsSdk.unpack(sourceZip, scratch, ["*/libobs/*", "*/deps/w32-pthreads/*"]);
    const sourceRoot = join(
      scratch,
      readdirSync(scratch).find((name) => name.startsWith("obsproject-"))!,
    );
    ObsSdk.copyHeaders(sourceRoot);
    rmSync(scratch, { recursive: true, force: true });

    ObsSdk.makeImportLibrary();
    console.log("The OBS SDK is ready in ThirdParty/Obs.");
  }

  private static async download(archive: {
    file: string;
    url: string;
    sha256: string;
  }): Promise<string> {
    const target = join(downloads, archive.file);
    if (existsSync(target) && ObsSdk.hash(target) === archive.sha256) {
      return target;
    }
    console.log(`Downloading ${archive.file}...`);
    const response = await fetch(archive.url, { redirect: "follow" });
    if (!response.ok) {
      throw new Error(`Download failed (${response.status}): ${archive.url}`);
    }
    await Bun.write(target, response);
    if (ObsSdk.hash(target) !== archive.sha256) {
      rmSync(target, { force: true });
      throw new Error(`The checksum of ${archive.file} does not match.`);
    }
    return target;
  }

  private static hash(path: string): string {
    return createHash("sha256").update(readFileSync(path)).digest("hex");
  }

  private static unpack(archive: string, destination: string, patterns: string[] = []): void {
    const tar = join(process.env["SystemRoot"] ?? "C:/Windows", "System32", "tar.exe");
    const result = Bun.spawnSync([tar, "-xf", archive, "-C", destination, ...patterns]);
    if (result.exitCode !== 0) {
      throw new Error(`Unpacking ${archive} failed: ${result.stderr}`);
    }
  }

  private static copyHeaders(sourceRoot: string): void {
    const headerFilter = (path: string): boolean => {
      const name = basename(path);
      return !name.includes(".") || /\.(h|hpp)$/.test(name);
    };
    cpSync(join(sourceRoot, "libobs"), ObsSdk.include, {
      recursive: true,
      filter: headerFilter,
    });
    cpSync(
      join(sourceRoot, "deps", "w32-pthreads"),
      join(ObsSdk.include, "w32-pthreads"),
      { recursive: true, filter: headerFilter },
    );
    writeFileSync(
      join(ObsSdk.include, "obsconfig.h"),
      [
        "#pragma once",
        "#define OBS_RELEASE_CANDIDATE 0",
        "#define OBS_BETA 0",
        "",
      ].join("\n"),
    );
  }

  private static findVisualStudioTool(name: string): string {
    const vswhere = join(
      process.env["ProgramFiles(x86)"] ?? "C:/Program Files (x86)",
      "Microsoft Visual Studio",
      "Installer",
      "vswhere.exe",
    );
    const found = Bun.spawnSync([
      vswhere,
      "-latest",
      "-products",
      "*",
      "-find",
      `VC/Tools/MSVC/**/bin/Hostx64/x64/${name}`,
    ])
      .stdout.toString()
      .trim()
      .split(/\r?\n/)
      .filter((line) => line !== "")
      .sort()
      .pop();
    if (found === undefined) {
      throw new Error(`${name} was not found. Install the Visual Studio C++ workload.`);
    }
    return found;
  }

  private static makeImportLibrary(): void {
    const dumpbin = ObsSdk.findVisualStudioTool("dumpbin.exe");
    const lib = ObsSdk.findVisualStudioTool("lib.exe");
    const dll = join(ObsSdk.runtime, "bin", "64bit", "obs.dll");
    const exported = Bun.spawnSync([dumpbin, "/exports", dll]).stdout.toString();
    const names: string[] = [];
    for (const line of exported.split(/\r?\n/)) {
      const match = /^\s+\d+\s+[0-9A-F]+\s+[0-9A-F]{8}\s+(\S+)/.exec(line);
      if (match?.[1] !== undefined) {
        names.push(match[1]);
      }
    }
    if (names.length < 100) {
      throw new Error("Reading the exports of obs.dll failed.");
    }
    mkdirSync(join(sdk, "lib"), { recursive: true });
    const definition = join(sdk, "lib", "obs.def");
    writeFileSync(
      definition,
      ["LIBRARY obs", "EXPORTS", ...names.map((name) => `  ${name}`), ""].join(
        "\n",
      ),
    );
    const result = Bun.spawnSync([
      lib,
      `/def:${definition}`,
      "/machine:x64",
      `/out:${ObsSdk.library}`,
    ]);
    if (result.exitCode !== 0) {
      throw new Error(`lib.exe failed: ${result.stdout.toString()}`);
    }
  }
}

if (import.meta.main) {
  await ObsSdk.ensure();
}
