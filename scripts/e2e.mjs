#!/usr/bin/env node
// Usage: pnpm test:e2e [playwright args]
//
// On Linux, runs Playwright inside a virtual X display when `xvfb-run` is installed, so the app
// windows do not take over the screen (and the real mouse cannot disturb a test).
// Set E2E_HEADED=1 to watch them.
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'

const playwright = createRequire(import.meta.url).resolve('@playwright/test/cli')
const command = [process.execPath, playwright, 'test', ...process.argv.slice(2)]
const env = { ...process.env }

if (process.platform === 'linux' && !env.E2E_HEADED) {
  if (spawnSync('xvfb-run', ['--help'], { stdio: 'ignore' }).error) {
    console.warn('xvfb-run not found: the test windows will show (install the `xvfb` package).')
  } else {
    command.unshift('xvfb-run', '--auto-servernum')
    // Electron would otherwise open on the real Wayland session.
    delete env.WAYLAND_DISPLAY
    env.XDG_SESSION_TYPE = 'x11'
  }
}

const [file, ...args] = command
const { status, error } = spawnSync(file, args, { stdio: 'inherit', env })
if (error) console.error(error.message)
process.exit(status ?? 1)
