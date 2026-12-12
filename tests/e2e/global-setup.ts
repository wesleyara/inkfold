import { execFileSync } from 'node:child_process'

/**
 * The e2e suite always runs against the production build in `out/`.
 * Set E2E_BUILT=1 to reuse an existing build (for example in CI after a build step).
 */
export default function globalSetup(): void {
  if (process.env['E2E_BUILT'] === '1') return
  execFileSync('pnpm', ['exec', 'electron-vite', 'build'], { stdio: 'inherit' })
}
