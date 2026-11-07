import { describe, expect, test } from 'bun:test'
import { ExponentialBackoffPolicy } from '../Source/Main/ExponentialBackoffPolicy'

describe('ExponentialBackoffPolicy', () => {
  test('doubles until the cap', () => {
    const policy = new ExponentialBackoffPolicy(100, 500)
    expect([
      policy.nextDelayMs(),
      policy.nextDelayMs(),
      policy.nextDelayMs(),
      policy.nextDelayMs()
    ]).toEqual([100, 200, 400, 500])
  })

  test('reset restarts the sequence', () => {
    const policy = new ExponentialBackoffPolicy(100, 500)
    policy.nextDelayMs()
    policy.nextDelayMs()
    policy.reset()
    expect(policy.nextDelayMs()).toBe(100)
  })
})
