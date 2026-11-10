import type { Directive } from 'vue'

const Hidden = ['opacity-0', 'translate-y-6']
const Shown = ['opacity-100', 'translate-y-0']
const Motion = ['transition-all', 'duration-700', 'ease-out']

interface RevealElement extends HTMLElement {
  revealObserver?: IntersectionObserver
}

function reducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export const vReveal: Directive<RevealElement, number | undefined> = {
  mounted(element, binding) {
    if (reducedMotion() || typeof IntersectionObserver === 'undefined') {
      return
    }
    element.classList.add(...Motion, ...Hidden)
    element.style.transitionDelay = `${String(binding.value ?? 0)}ms`
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          element.classList.remove(...Hidden)
          element.classList.add(...Shown)
          observer.disconnect()
        }
      },
      { threshold: 0.12 }
    )
    observer.observe(element)
    element.revealObserver = observer
  },
  unmounted(element) {
    element.revealObserver?.disconnect()
  }
}
