export interface SiteConfig {
  name: string
  version: string
  downloadUrl: string
  sizeLabel: string
  sha256: string
  contactEmail: string
  updatedOn: string
}

export const site: SiteConfig = {
  name: 'StreamStudio',
  version: '0.3.8',
  downloadUrl: 'https://updates.strmstudio.hu/download/StreamStudio-Setup-0.3.8.exe',
  sizeLabel: 'about 500 MB',
  sha256: 'cf34045bb18759f74b1553d9c94c7b35eaa91d73f434b5bb1677a53daf8c136e',
  contactEmail: '',
  updatedOn: '10 November 2026'
}
