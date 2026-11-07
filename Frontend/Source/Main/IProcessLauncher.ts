export interface ManagedProcess {
  onExit(listener: (exitCode: number | null) => void): void
  kill(): void
}

export interface LaunchSpecification {
  executable: string
  args: string[]
}

export interface IProcessLauncher {
  launch(specification: LaunchSpecification): ManagedProcess
}
