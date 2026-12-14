export interface PackageNotice {
  name: string
  version: string
  license: string
  author: string
  text: string
}

export const BUNDLED_DEV_DEPENDENCIES: string[]
export function collectPackages(projectDir: string): PackageNotice[]
export function thirdPartyNotices(packages: PackageNotice[]): string
export function renderMetainfo(template: string, changelog: string, repositoryUrl: string): string
