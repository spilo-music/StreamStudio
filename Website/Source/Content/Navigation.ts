import type { FooterColumn, NavigationItem } from '@Site/Types/Content'

export const NavigationItems: NavigationItem[] = [
  {
    label: 'Stream',
    target: '#multistream',
    groups: [
      {
        title: 'Go live',
        links: [
          {
            label: 'Multistream',
            description: 'One encode, every platform',
            target: '#multistream'
          },
          {
            label: 'Accounts',
            description: 'Titles pushed for you',
            target: '#accounts'
          }
        ]
      },
      {
        title: 'Studio',
        links: [
          {
            label: 'Scenes',
            description: 'Switch and rename fast',
            target: '#studio'
          },
          {
            label: 'Audio mixer',
            description: 'Volume for every scene',
            target: '#studio'
          }
        ]
      }
    ]
  },
  { label: 'Studio', target: '#studio', groups: [] },
  { label: 'Accounts', target: '#accounts', groups: [] },
  { label: 'Included', target: '#included', groups: [] },
  { label: 'Questions', target: '#faq', groups: [] }
]

export const FooterColumns: FooterColumn[] = [
  {
    title: 'Stream',
    links: [{ label: 'Multistream', target: '#multistream' }]
  },
  {
    title: 'Studio',
    links: [{ label: 'Scenes and mixer', target: '#studio' }]
  },
  {
    title: 'Accounts',
    links: [{ label: 'Twitch and YouTube', target: '#accounts' }]
  },
  {
    title: 'More',
    links: [
      { label: 'Included', target: '#included' },
      { label: 'Questions', target: '#faq' }
    ]
  }
]
