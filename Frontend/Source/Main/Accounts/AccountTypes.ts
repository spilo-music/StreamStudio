import type {
  AccountProvider,
  AccountStatus,
  CategoryMatch,
  LiveStatus,
  PendingLink,
  StreamInfoInput,
  StreamPreparation
} from '@Common/AccountContract'

export type {
  AccountProvider,
  AccountStatus,
  CategoryMatch,
  LiveStatus,
  PendingLink,
  StreamInfoInput,
  StreamPreparation
}

export interface ProviderConfig {
  clientId: string
  clientSecret?: string
  desktopClientId?: string
}

export interface TikTokProvider {
  signIn(): Promise<{ id: string; name: string } | null>
  isSignedIn(): Promise<boolean>
  fetchStream(): Promise<StreamPreparation | null>
  cancel(): void
  signOut(): Promise<void>
}

export interface OAuthConfig {
  twitch: ProviderConfig | null
  youtube: ProviderConfig | null
}

export interface Endpoints {
  twitchId: string
  twitchApi: string
  googleOAuth: string
  googleAuth: string
  googleApi: string
  tokenGateway: string
  twitchGateway: string
}

export const DefaultEndpoints: Endpoints = {
  twitchId: 'https://id.twitch.tv',
  twitchApi: 'https://api.twitch.tv/helix',
  googleOAuth: 'https://oauth2.googleapis.com',
  googleAuth: 'https://accounts.google.com/o/oauth2/v2/auth',
  googleApi: 'https://www.googleapis.com/youtube/v3',
  tokenGateway: 'https://updates.strmstudio.hu/api/youtube',
  twitchGateway: 'https://updates.strmstudio.hu/api/twitch'
}

export interface StoredAccount {
  accessToken: string
  refreshToken: string
  expiresAt: number
  userId: string
  displayName: string
  via?: 'desktop'
}

export type StoredAccounts = Partial<Record<AccountProvider, StoredAccount>>

export interface SecretVault {
  load(): Promise<StoredAccounts>
  save(accounts: StoredAccounts): Promise<void>
}

export class AccountError extends Error {}
