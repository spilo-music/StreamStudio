export type XboxQuality = 720 | 1080

export interface XboxConsole {
  id: string
  name: string
  powerState: string
  consoleType: string
}

export interface XboxPendingLink {
  userCode: string
  verificationUri: string
  expiresIn: number
}

export interface XboxStatus {
  configured: boolean
  linked: boolean
  gamertag: string
  pending: XboxPendingLink | null
  error: string
  consoles: XboxConsole[]
  consolesLoading: boolean
  diagnostics: string[]
  playerUrl: string
}
