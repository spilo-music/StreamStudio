export interface ReportInputs {
  generatedAt: string
  appVersion: string
  versions: Record<string, string>
  system: Record<string, string>
  install: string
  updates: string
  backend: string
  logTail: string
  homeDirectory: string
}

const LongToken = /[A-Za-z0-9_\-./+=]{32,}/g
const StreamUrl = /rtmps?:\/\/\S+/gi

export function redact(text: string, homeDirectory: string): string {
  let result = text
  if (homeDirectory !== '') {
    result = result.split(homeDirectory).join('~')
    const user = homeDirectory.split(/[\\/]/).pop() ?? ''
    if (user.length >= 3) {
      result = result.split(user).join('<user>')
    }
  }
  return result.replace(StreamUrl, '<stream address>').replace(LongToken, '<hidden>')
}

function section(title: string, lines: string[]): string {
  return [`== ${title} ==`, ...lines, ''].join('\n')
}

export function buildReport(inputs: ReportInputs): string {
  const pairs = (record: Record<string, string>): string[] =>
    Object.entries(record).map(([key, value]) => `${key}: ${value}`)
  const body = [
    'StreamStudio diagnostic report',
    `Created: ${inputs.generatedAt}`,
    '',
    section('App', [`Version: ${inputs.appVersion}`, ...pairs(inputs.versions)]),
    section('Computer', pairs(inputs.system)),
    section('Install', [inputs.install]),
    section('Updates', [inputs.updates]),
    section('Backend', [inputs.backend]),
    section('Backend log (last lines)', [inputs.logTail === '' ? '(empty)' : inputs.logTail]),
    'Passwords, tokens and stream keys are not included. Nothing was sent anywhere.'
  ].join('\n')
  return redact(body, inputs.homeDirectory)
}

export function lastLines(text: string, count: number): string {
  const lines = text.split(/\r?\n/).filter((line) => line.trim() !== '')
  return lines.slice(-count).join('\n')
}
