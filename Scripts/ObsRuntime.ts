import { cpSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'

const projectRoot = resolve(import.meta.dir, '..')

interface LocalSettings {
  obsDirectory?: string
}

export class ObsRuntime {
  static readonly plugins = [
    'image-source',
    'obs-ffmpeg',
    'obs-browser',
    'obs-filters',
    'obs-nvenc',
    'obs-outputs',
    'obs-text',
    'obs-transitions',
    'obs-x264',
    'rtmp-services',
    'text-freetype2',
    'win-capture',
    'win-dshow',
    'win-wasapi'
  ]

  static readonly skippedLibraries = [/^Qt6(?!Core|Gui|Widgets)/i, /^obs-scripting/i, /^lua51/i]

  static obsDirectory(): string | null {
    const fromEnvironment = process.env['STREAMSTUDIO_OBS_DIR']
    if (fromEnvironment !== undefined && fromEnvironment !== '') {
      return fromEnvironment
    }
    const settingsFile = join(projectRoot, 'obs.local.json')
    if (existsSync(settingsFile)) {
      const settings = JSON.parse(readFileSync(settingsFile, 'utf8')) as LocalSettings
      return settings.obsDirectory ?? null
    }
    return null
  }

  static rundir(obsDirectory: string): string {
    return join(obsDirectory, 'build_x64', 'rundir', 'RelWithDebInfo')
  }

  static cmakeArguments(): string[] {
    const directory = ObsRuntime.obsDirectory()
    return directory === null ? [] : [`-DSTREAMSTUDIO_OBS_DIR=${directory}`]
  }

  static stage(): void {
    const directory = ObsRuntime.obsDirectory()
    if (directory === null) {
      console.warn('OBS Studio directory not configured; the backend keeps the simulated gateway.')
      return
    }
    const source = ObsRuntime.rundir(directory)
    if (!existsSync(join(source, 'bin', '64bit', 'obs.dll'))) {
      console.warn(`No built OBS Studio found in ${source}; skipping the runtime staging.`)
      return
    }

    const target = join(projectRoot, 'Frontend', 'Resources', 'Backend')
    const marker = join(target, '.obs-runtime')
    const stamp = String(statSync(join(source, 'bin', '64bit', 'obs.dll')).mtimeMs)
    if (existsSync(marker) && readFileSync(marker, 'utf8') === stamp) {
      return
    }

    console.log('Staging the OBS runtime...')
    const binTarget = join(target, 'bin', '64bit')
    mkdirSync(binTarget, { recursive: true })
    cpSync(join(source, 'bin', '64bit'), binTarget, {
      recursive: true,
      filter: (path) => {
        const name = basename(path)
        if (name.endsWith('.pdb') || name === 'obs64.exe') {
          return false
        }
        if (/^(iconengines|imageformats|platforms|styles)$/.test(name)) {
          return false
        }
        return !ObsRuntime.skippedLibraries.some((pattern) => pattern.test(name))
      }
    })

    for (const plugin of ObsRuntime.plugins) {
      const pluginSource = join(source, 'core', plugin)
      if (existsSync(pluginSource)) {
        cpSync(pluginSource, join(target, 'core', plugin), {
          recursive: true,
          filter: (path) => !path.endsWith('.pdb')
        })
      }
    }
    cpSync(join(source, 'data', 'libobs'), join(target, 'data', 'libobs'), { recursive: true })
    writeFileSync(marker, stamp)
  }
}
