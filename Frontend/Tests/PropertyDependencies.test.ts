import { describe, expect, test } from 'bun:test'
import { controllerPromotion } from '../Source/Renderer/Services/PropertyDependencies'
import type { PropertyDefinition } from '@Protocol/ProtocolTypes'

function listDefinition(key: string, values: number[]): PropertyDefinition {
  return {
    key,
    label: key,
    type: 'List',
    group: 'Source',
    description: '',
    min: 0,
    max: 0,
    step: 0,
    suffix: '',
    options: values.map((value) => ({ value, label: String(value) })),
    allowCustomValue: false,
    defaultValue: values[0] ?? 0,
    showWhenKey: '',
    showWhenValue: null,
    hidden: false,
    disabled: false
  }
}

describe('controllerPromotion', () => {
  const definitions = [listDefinition('res_type', [0, 1]), listDefinition('resolution', [0])]

  test('switches the device-default controller to custom when a dependent field is set', () => {
    expect(controllerPromotion('resolution', definitions, { res_type: 0 })).toEqual({
      key: 'res_type',
      value: 1
    })
  })

  test('does nothing once the controller is already custom', () => {
    expect(controllerPromotion('resolution', definitions, { res_type: 1 })).toBeNull()
  })

  test('does nothing for a field with no dependency', () => {
    expect(controllerPromotion('video_device_id', definitions, { res_type: 0 })).toBeNull()
  })

  test('does nothing when the controller field is missing from this source kind', () => {
    expect(controllerPromotion('resolution', [listDefinition('resolution', [0])], {})).toBeNull()
  })

  test('does nothing when the controller has no matching custom option', () => {
    const noCustomOption = [listDefinition('res_type', [0, 2]), listDefinition('resolution', [0])]
    expect(controllerPromotion('resolution', noCustomOption, { res_type: 0 })).toBeNull()
  })

  test('also promotes the frame rate field', () => {
    expect(controllerPromotion('frame_interval', definitions, { res_type: 0 })).toEqual({
      key: 'res_type',
      value: 1
    })
  })
})
