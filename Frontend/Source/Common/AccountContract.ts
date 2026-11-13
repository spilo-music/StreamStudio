export type AccountProvider = 'twitch' | 'youtube' | 'tiktok'

export interface PendingLink {
  userCode: string
  verificationUri: string
  expiresIn: number
}

export interface AccountStatus {
  provider: AccountProvider
  configured: boolean
  linked: boolean
  displayName: string
  pending: PendingLink | null
  error: string
}

export interface StreamInfoInput {
  title: string
  category: string
  categoryId: string
  description: string
  privacy: 'public' | 'unlisted' | 'private'
  latency: 'normal' | 'low' | 'ultraLow'
}

export interface LiveStatus {
  live: boolean
  detail: string
}

export interface StreamPreparation {
  url: string
  key: string
}

export interface CategoryMatch {
  id: string
  name: string
  imageUrl: string
}
