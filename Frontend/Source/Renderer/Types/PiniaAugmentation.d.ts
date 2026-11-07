import 'pinia'
import type { ServiceContainer } from '@Renderer/Services/ServiceContainer'

declare module 'pinia' {
  export interface PiniaCustomProperties {
    services: ServiceContainer
  }
}
