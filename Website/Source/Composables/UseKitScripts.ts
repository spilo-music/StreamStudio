const KitScripts = [
  '/assets/system.js',
  '/assets/motion/motion.js',
  '/assets/layout/layout.js'
] as const

function load(source: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.type = 'module'
    script.src = source
    script.addEventListener('load', () => {
      resolve()
    })
    script.addEventListener('error', () => {
      reject(new Error(`The page script ${source} did not load`))
    })
    document.body.append(script)
  })
}

export async function loadKitScripts(): Promise<void> {
  for (const source of KitScripts) {
    await load(source)
  }
}
