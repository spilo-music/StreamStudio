import type { IBackoffPolicy } from './IBackoffPolicy'

export class ExponentialBackoffPolicy implements IBackoffPolicy {
  private attempt = 0

  public constructor(
    private readonly initialDelayMs: number,
    private readonly maxDelayMs: number
  ) {}

  public nextDelayMs(): number {
    const delay = Math.min(this.initialDelayMs * 2 ** this.attempt, this.maxDelayMs)
    this.attempt += 1
    return delay
  }

  public reset(): void {
    this.attempt = 0
  }
}
