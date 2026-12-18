import { gsap } from 'gsap'

export class MotionService {
  public constructor(
    private readonly isEnabled: () => boolean,
    private readonly root: HTMLElement
  ) {}

  public apply(): void {
    this.root.classList.toggle('reduce-motion', !this.isEnabled())
  }

  public reveal(targets: gsap.TweenTarget): void {
    if (!this.isEnabled()) {
      return
    }
    gsap.from(targets, {
      opacity: 0,
      y: 16,
      duration: 0.5,
      ease: 'power3.out',
      stagger: 0.07,
      clearProps: 'opacity,transform'
    })
  }

  public enterItem(element: Element, done: () => void): void {
    if (!this.isEnabled()) {
      done()
      return
    }
    gsap.fromTo(
      element,
      { opacity: 0, x: -12 },
      {
        opacity: 1,
        x: 0,
        duration: 0.28,
        ease: 'power2.out',
        clearProps: 'opacity,transform',
        onComplete: done
      }
    )
  }

  public leaveItem(element: Element, done: () => void): void {
    if (!this.isEnabled()) {
      done()
      return
    }
    // A covered WKWebView can suspend animation frames while timers and
    // studio actions continue. Always finish Vue's removal in that case.
    const tween = gsap.to(element, {
      opacity: 0,
      x: 12,
      duration: 0.2,
      ease: 'power2.in',
      onComplete: () => {
        window.clearTimeout(deadline)
        done()
      }
    })
    const deadline = window.setTimeout(() => {
      tween.kill()
      done()
    }, 500)
  }

  // A background WebView can suspend animation frames while Vue waits for
  // an out-in transition. Finish the tween so GSAP also clears inline styles.
  private finishPage(tween: gsap.core.Tween, done: () => void): void {
    const deadline = window.setTimeout(() => {
      tween.progress(1)
    }, 500)
    tween.eventCallback('onComplete', () => {
      window.clearTimeout(deadline)
      done()
    })
    tween.eventCallback('onInterrupt', () => {
      window.clearTimeout(deadline)
    })
  }

  public enterPage(element: Element, done: () => void): void {
    if (!this.isEnabled()) {
      done()
      return
    }
    const tween = gsap.fromTo(
      element,
      { opacity: 0, y: 8 },
      {
        opacity: 1,
        y: 0,
        duration: 0.24,
        ease: 'power2.out',
        clearProps: 'opacity,transform'
      }
    )
    this.finishPage(tween, done)
  }

  public leavePage(element: Element, done: () => void): void {
    if (!this.isEnabled()) {
      done()
      return
    }
    this.finishPage(gsap.to(element, { opacity: 0, duration: 0.12, ease: 'power1.in' }), done)
  }

  public enterToast(element: Element, done: () => void): void {
    if (!this.isEnabled()) {
      done()
      return
    }
    gsap.fromTo(
      element,
      { opacity: 0, y: 14, scale: 0.97 },
      {
        opacity: 1,
        y: 0,
        scale: 1,
        duration: 0.3,
        ease: 'back.out(1.6)',
        clearProps: 'opacity,transform',
        onComplete: done
      }
    )
  }

  public leaveToast(element: Element, done: () => void): void {
    if (!this.isEnabled()) {
      done()
      return
    }
    gsap.to(element, { opacity: 0, y: 10, duration: 0.2, ease: 'power2.in', onComplete: done })
  }

  public pop(element: Element): void {
    if (!this.isEnabled()) {
      return
    }
    gsap.fromTo(
      element,
      { scale: 1.3 },
      { scale: 1, duration: 0.45, ease: 'elastic.out(1, 0.5)', clearProps: 'transform' }
    )
  }
}
