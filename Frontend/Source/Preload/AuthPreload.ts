import { webFrame } from 'electron'

const WithoutPasskeys = `(() => {
  try {
    Object.defineProperty(window, 'PublicKeyCredential', { value: undefined, configurable: true })
  } catch {}
  try {
    const refuse = () => Promise.reject(new DOMException('Not allowed', 'NotAllowedError'))
    if (navigator.credentials) {
      navigator.credentials.get = refuse
      navigator.credentials.create = refuse
    }
  } catch {}
  const started = Date.now()
  let submitted = false
  const timer = setInterval(() => {
    const field = document.getElementById('otc')
    const next = document.getElementById('idSIButton9')
    if (!submitted && field instanceof HTMLInputElement && field.value !== '' && next) {
      submitted = true
      next.click()
    }
    if (Date.now() - started > 20000) {
      clearInterval(timer)
      return
    }
    const buttons = Array.from(document.querySelectorAll('button'))
    const manage = document.querySelector('[data-a-target="consent-banner-manage-preferences"]')
    const reject = manage ? buttons[buttons.indexOf(manage) + 1] : undefined
    if (reject instanceof HTMLButtonElement) {
      clearInterval(timer)
      reject.click()
    }
  }, 250)
})()`

void webFrame.executeJavaScript(WithoutPasskeys)
