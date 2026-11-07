export interface IBackendClient {
  ping(url: string, timeoutMs: number): Promise<boolean>
  requestShutdown(url: string, timeoutMs: number): Promise<boolean>
}
