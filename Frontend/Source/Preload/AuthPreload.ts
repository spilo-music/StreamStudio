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
})()`

void webFrame.executeJavaScript(WithoutPasskeys)
