import { describe, expect, test } from 'bun:test'
import {
  appendSample,
  assessHealth,
  MaximumHistory,
  sparklinePoints
} from '../Source/Renderer/Services/StreamHealth'
import type { HealthSample } from '../Source/Renderer/Services/StreamHealth'

function sample(index: number, change: Partial<HealthSample> = {}): HealthSample {
  return {
    time: index * 1000,
    totalFrames: index * 60,
    laggedFrames: 0,
    networkDroppedFrames: 0,
    congestion: 0,
    bitrateKbps: 6000,
    fps: 60,
    cpu: 30,
    ...change
  }
}

function series(count: number, change: (index: number) => Partial<HealthSample>): HealthSample[] {
  return Array.from({ length: count }, (_, index) => sample(index, change(index)))
}

const targets = { bitrateKbps: 6000, fps: 60 }

describe('stream health', () => {
  test('waits for a few samples before judging', () => {
    expect(assessHealth([sample(0), sample(1)], targets).level).toBe('waiting')
    expect(assessHealth([], targets).level).toBe('waiting')
  })

  test('a clean stream is excellent', () => {
    const report = assessHealth(
      series(10, () => ({})),
      targets
    )
    expect(report.level).toBe('excellent')
    expect(report.tips).toEqual([])
  })

  test('dropped network frames lower the rating and advise on the connection', () => {
    const slight = assessHealth(
      series(10, (index) => ({ networkDroppedFrames: index * 2 })),
      targets
    )
    expect(slight.level).toBe('poor')
    expect(slight.tips.join(' ')).toContain('connection')
    const heavy = assessHealth(
      series(10, (index) => ({ networkDroppedFrames: index * 10 })),
      targets
    )
    expect(heavy.level).toBe('bad')
    expect(heavy.networkDropPercent).toBeGreaterThan(5)
  })

  test('congestion alone is enough to warn', () => {
    expect(
      assessHealth(
        series(10, () => ({ congestion: 0.3 })),
        targets
      ).level
    ).toBe('poor')
    expect(
      assessHealth(
        series(10, () => ({ congestion: 0.7 })),
        targets
      ).level
    ).toBe('bad')
  })

  test('skipped frames point at the computer, not the network', () => {
    const report = assessHealth(
      series(10, (index) => ({ laggedFrames: index })),
      targets
    )
    expect(report.level).toBe('poor')
    expect(report.tips.join(' ')).toContain('computer')
    expect(report.tips.join(' ')).not.toContain('connection')
  })

  test('a low frame rate or a starved bitrate is reported', () => {
    expect(
      assessHealth(
        series(10, () => ({ fps: 40 })),
        targets
      ).level
    ).toBe('bad')
    const starved = assessHealth(
      series(10, () => ({ bitrateKbps: 2000 })),
      targets
    )
    expect(starved.level).toBe('poor')
    expect(starved.tips.join(' ')).toContain('bitrate')
  })

  test('an overloaded processor is reported', () => {
    expect(
      assessHealth(
        series(10, () => ({ cpu: 99 })),
        targets
      ).level
    ).toBe('poor')
  })

  test('keeps a bounded history and starts over when the counters restart', () => {
    let history: HealthSample[] = []
    for (let index = 0; index < MaximumHistory + 20; index += 1) {
      history = appendSample(history, sample(index))
    }
    expect(history).toHaveLength(MaximumHistory)
    history = appendSample(history, sample(0))
    expect(history).toHaveLength(1)
  })

  test('builds a sparkline scaled to the largest value', () => {
    expect(sparklinePoints([1], 100, 20)).toBe('')
    expect(sparklinePoints([0, 10], 100, 20)).toBe('0.0,20.0 100.0,0.0')
  })
})
