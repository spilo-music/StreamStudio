import { BrowserWindow } from 'electron'
import { mt } from '../MainI18n'

function page(): string {
  return `<!doctype html>
<html><head><meta charset="utf-8"><style>
html,body{margin:0;height:100%;background:#0a0b0c;color:#e6e8eb;font-family:'Segoe UI',sans-serif;overflow:hidden}
body{display:flex;flex-direction:column;justify-content:center;padding:0 28px;box-sizing:border-box;-webkit-app-region:drag;user-select:none}
h1{font-size:15px;font-weight:600;margin:0 0 4px}
p{font-size:12px;color:#9aa0a6;margin:0 0 14px}
.track{height:6px;border-radius:3px;background:#23262b;overflow:hidden}
.bar{height:100%;width:0;background:#6ee7a1;transition:width .2s}
</style></head><body>
<h1 id="title">${mt('Downloading the update')}</h1>
<p id="detail">${mt('StreamStudio restarts by itself when it is ready.')}</p>
<div class="track"><div class="bar" id="bar"></div></div>
<script>
function setProgress(value){document.getElementById('bar').style.width=Math.round(value*100)+'%'}
function setText(title,detail){document.getElementById('title').textContent=title;document.getElementById('detail').textContent=detail}
</script></body></html>`
}

export class UpdateProgressWindow {
  private window: BrowserWindow | null = null

  public show(): void {
    const window = new BrowserWindow({
      width: 420,
      height: 150,
      resizable: false,
      minimizable: false,
      maximizable: false,
      frame: false,
      show: false,
      alwaysOnTop: true,
      backgroundColor: '#0a0b0c',
      title: 'StreamStudio',
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true }
    })
    this.window = window
    window.once('ready-to-show', () => {
      window.show()
    })
    window.on('closed', () => {
      this.window = null
    })
    void window.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(page())}`)
  }

  public progress(fraction: number): void {
    this.run(`setProgress(${String(Math.max(0, Math.min(1, fraction)))})`)
  }

  public message(title: string, detail: string): void {
    this.run(`setText(${JSON.stringify(title)}, ${JSON.stringify(detail)})`)
  }

  public close(): void {
    if (this.window !== null && !this.window.isDestroyed()) {
      this.window.close()
    }
    this.window = null
  }

  private run(script: string): void {
    if (this.window !== null && !this.window.isDestroyed()) {
      void this.window.webContents.executeJavaScript(script).catch(() => undefined)
    }
  }
}
