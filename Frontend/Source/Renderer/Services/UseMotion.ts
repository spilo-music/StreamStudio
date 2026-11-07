import { inject } from 'vue'
import type { InjectionKey } from 'vue'
import type { MotionService } from './MotionService'

export const MotionKey: InjectionKey<MotionService> = Symbol('MotionService')

export function useMotion(): MotionService {
  const motion = inject(MotionKey)
  if (motion === undefined) {
    throw new Error('MotionService is not provided')
  }
  return motion
}
