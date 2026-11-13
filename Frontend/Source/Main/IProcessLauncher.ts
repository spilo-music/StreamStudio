export interface ManagedProcess {
  readonly pid?: number
  onExit(listener: (exitCode: number | null) => void): void
  kill(): void
}

export interface LaunchSpecification {
  executable: string
  args: string[]
  environment?: Record<string, string>
}

export interface IProcessLauncher {
  launch(specification: LaunchSpecification): ManagedProcess
}
