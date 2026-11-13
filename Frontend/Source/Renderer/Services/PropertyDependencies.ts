import type { JsonValue, PropertyDefinition } from '@Protocol/ProtocolTypes'

interface Dependency {
  controller: string
  customValue: JsonValue
}

const Dependencies: Record<string, Dependency> = {
  resolution: { controller: 'res_type', customValue: 1 },
  frame_interval: { controller: 'res_type', customValue: 1 }
}

export interface ControllerPromotion {
  key: string
  value: JsonValue
}

export function controllerPromotion(
  key: string,
  definitions: readonly PropertyDefinition[],
  values: Readonly<Record<string, JsonValue>>
): ControllerPromotion | null {
  const dependency = Dependencies[key]
  if (dependency === undefined || values[dependency.controller] === dependency.customValue) {
    return null
  }
  const controller = definitions.find((definition) => definition.key === dependency.controller)
  const hasCustomOption =
    controller?.options.some((option) => option.value === dependency.customValue) ?? false
  return hasCustomOption ? { key: dependency.controller, value: dependency.customValue } : null
}
