import { watch } from "node:fs";
import { BuildTarget, Shell } from "./Shell";

class DevelopmentSession {
  private readonly frontend = Shell.path("Frontend");
  private viteProcess: Bun.Subprocess | null = null;
  private electronProcess: Bun.Subprocess | null = null;
  private restartTimer: ReturnType<typeof setTimeout> | null = null;
  private stopping = false;

  public async run(): Promise<void> {
    await Shell.run(["bun", "Scripts/GenerateProtocol.ts"]);
    await BuildTarget.buildBackend("Release");
    await this.buildMainProcess();
    this.viteProcess = Bun.spawn(
      ["bunx", "--bun", "vite", "--port", "5173", "--strictPort"],
      {
        cwd: this.frontend,
        stdout: "inherit",
        stderr: "inherit",
      },
    );
    await this.waitForRenderer();
    this.launchElectron();
    for (const directory of [
      "Source/Main",
      "Source/Preload",
      "Source/Common",
    ]) {
      watch(`${this.frontend}/${directory}`, { recursive: true }, () =>
        this.scheduleRestart(),
      );
    }
    process.on("SIGINT", () => void this.shutdown());
    await new Promise<void>(() => undefined);
  }

  private async buildMainProcess(): Promise<void> {
    await Shell.run(["bun", "run", "build:main"], this.frontend);
    await Shell.run(["bun", "run", "build:preload"], this.frontend);
  }

  private async waitForRenderer(): Promise<void> {
    for (let attempt = 0; attempt < 100; attempt += 1) {
      try {
        const response = await fetch("http://localhost:5173/");
        if (response.ok) {
          return;
        }
      } catch {
        await Bun.sleep(200);
      }
    }
    throw new Error("Renderer dev server did not start");
  }

  private launchElectron(): void {
    const child = Bun.spawn(["bunx", "--bun", "electron", "."], {
      cwd: this.frontend,
      stdout: "inherit",
      stderr: "inherit",
      env: { ...process.env, VITE_DEV_SERVER_URL: "http://localhost:5173/" },
    });
    this.electronProcess = child;
    void child.exited.then(() => {
      if (!this.stopping && this.electronProcess === child) {
        void this.shutdown();
      }
    });
  }

  private scheduleRestart(): void {
    if (this.restartTimer !== null) {
      clearTimeout(this.restartTimer);
    }
    this.restartTimer = setTimeout(() => void this.restartElectron(), 300);
  }

  private async restartElectron(): Promise<void> {
    const previous = this.electronProcess;
    this.electronProcess = null;
    previous?.kill();
    await previous?.exited;
    await this.buildMainProcess();
    this.launchElectron();
  }

  private async shutdown(): Promise<void> {
    if (this.stopping) {
      return;
    }
    this.stopping = true;
    this.electronProcess?.kill();
    this.viteProcess?.kill();
    process.exit(0);
  }
}

await new DevelopmentSession().run();
