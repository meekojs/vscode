import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

import { codeCli, findVSCode, isWindowsCodeInWsl, pickCodeCli } from '../../../scripts/lib/vscode-cli.ts'
import { temporaryFolder } from '../../support/temporary.ts'

const windowsCode = '/mnt/c/Users/Dev/AppData/Local/Programs/Microsoft VS Code/bin/code'
const serverCli = '/home/dev/.vscode-server/bin/abc123/bin/code-server'
const wsl = { WSL_DISTRO_NAME: 'Ubuntu' }

test('prefers the VS Code server over the Windows CLI inside WSL', () => {
	// The Windows CLI installs into WSL but --locate-extension answers with the Windows extensions.
	assert.equal(pickCodeCli(windowsCode, serverCli, wsl), serverCli)
	assert.equal(pickCodeCli(windowsCode, undefined, wsl), windowsCode)
})

test('keeps code from PATH outside WSL and for a Linux CLI inside WSL', () => {
	assert.equal(pickCodeCli(windowsCode, serverCli, {}), windowsCode)
	const remoteCli = '/home/dev/.vscode-server/bin/abc123/bin/remote-cli/code'
	assert.equal(pickCodeCli(remoteCli, serverCli, wsl), remoteCli)
})

test('falls back to the newest VS Code server when code is not on PATH', (context) => {
	const home = temporaryFolder(context)
	const server = join(home, '.vscode-server', 'bin', 'abc123', 'bin', 'code-server')
	mkdirSync(join(server, '..'), { recursive: true })
	writeFileSync(server, '')
	assert.equal(codeCli(undefined, { PATH: '' }, home), server)
	assert.equal(codeCli(undefined, { PATH: '' }, join(home, 'missing')), undefined)
})

test('finds VS Code: explicit path, MEEKO_HOST_VSCODE and PATH', { skip: process.platform === 'win32' }, (context) => {
	const base = temporaryFolder(context)
	const native = join(base, 'native')
	mkdirSync(native)
	writeFileSync(join(native, 'code'), '')
	const explicit = join(base, 'explicit')
	writeFileSync(explicit, '')

	assert.equal(findVSCode(explicit, { MEEKO_HOST_VSCODE: join(native, 'code') }, 'linux'), explicit)
	assert.throws(() => findVSCode(join(base, 'missing'), {}, 'linux'), /No se encontró el ejecutable de VS Code indicado/)
	assert.equal(findVSCode(undefined, { MEEKO_HOST_VSCODE: join(native, 'code'), PATH: join(base, 'nothing') }, 'linux'), join(native, 'code'))
	assert.equal(findVSCode(undefined, { PATH: native }, 'linux'), join(native, 'code'))
	assert.equal(findVSCode(undefined, { PATH: join(base, 'nothing') }, 'linux'), undefined)
})

test('recognises the Windows code that WSL mounts under /mnt', () => {
	// It would open VS Code for Windows, not a Linux host.
	assert.equal(isWindowsCodeInWsl('/mnt/c/Users/Dev/AppData/Local/Programs/Microsoft VS Code/bin/code', { WSL_DISTRO_NAME: 'Ubuntu' }), true)
	assert.equal(isWindowsCodeInWsl('/mnt/c/Users/Dev/bin/code', {}), false)
	assert.equal(isWindowsCodeInWsl('/usr/bin/code', { WSL_DISTRO_NAME: 'Ubuntu' }), false)
})
