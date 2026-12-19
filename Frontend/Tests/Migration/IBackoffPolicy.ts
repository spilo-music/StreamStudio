export interface IBackoffPolicy {
  nextDelayMs(): number
  reset(): void
}
