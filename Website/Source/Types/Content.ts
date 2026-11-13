export type PlatformKind = 'twitch' | 'youtube' | 'kick'

export interface NavigationLink {
  label: string
  description: string
  target: string
}

export interface NavigationGroup {
  title: string
  links: NavigationLink[]
}

export interface NavigationItem {
  label: string
  target: string
  groups: NavigationGroup[]
}

export interface FooterColumn {
  title: string
  links: { label: string; target: string }[]
}

export interface FaqEntry {
  question: string
  answer: string
}

export interface FeatureRow {
  name: string
  text: string
}

export interface PlatformRow {
  kind: PlatformKind | null
  name: string
  text: string
}
