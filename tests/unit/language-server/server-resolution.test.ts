import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { resolveLanguageServer } from '../../../src/language-server/server-resolution'

function workspace(manifest?: object, withServer = true): string {
	const root = mkdtempSync(join(tmpdir(), 'meeko-server-resolution-'))
	const project = join(root, 'app')
	mkdirSync(project, { recursive: true })
	if (manifest) {
		const meeko = join(root, 'node_modules', '@meekojs', 'meeko')
		mkdirSync(join(meeko, 'dist', 'language-server'), { recursive: true })
		writeFileSync(join(meeko, 'package.json'), JSON.stringify(manifest))
		if (withServer) writeFileSync(join(meeko, 'dist', 'language-server', 'main.js'), '')
	}
	return root
}

test('prefers the workspace language server found in an ancestor node_modules', () => {
	const root = workspace({ bin: { meeko: 'dist/cli.js', 'meeko-language-server': 'dist/language-server/main.js' }, version: '1.0.0' })
	try {
		const resolved = resolveLanguageServer({ bundled: 'bundled.js', folders: [join(root, 'app')], preferWorkspace: true })
		assert.equal(resolved.source, 'workspace')
		assert.equal(resolved.version, '1.0.0')
		assert.equal(resolved.module, join(root, 'node_modules', '@meekojs', 'meeko', 'dist', 'language-server', 'main.js'))
	} finally {
		rmSync(root, { force: true, recursive: true })
	}
})

test('falls back to the bundled server for older packages, missing files or untrusted workspaces', () => {
	const older = workspace({ bin: { meeko: 'dist/cli.js' }, version: '0.1.0' })
	const missing = workspace({ bin: { 'meeko-language-server': 'dist/language-server/main.js' }, version: '1.0.0' }, false)
	const empty = workspace()
	try {
		const fromOlder = resolveLanguageServer({ bundled: 'bundled.js', folders: [join(older, 'app')], preferWorkspace: true })
		assert.deepEqual([fromOlder.source, fromOlder.module], ['bundled', 'bundled.js'])
		assert.match(fromOlder.reason ?? '', /0\.1\.0/)
		assert.equal(resolveLanguageServer({ bundled: 'bundled.js', folders: [join(missing, 'app')], preferWorkspace: true }).source, 'bundled')
		assert.equal(resolveLanguageServer({ bundled: 'bundled.js', folders: [join(empty, 'app')], preferWorkspace: true }).source, 'bundled')
		const trustedOnly = workspace({ bin: { 'meeko-language-server': 'dist/language-server/main.js' }, version: '1.0.0' })
		try {
			const untrusted = resolveLanguageServer({ bundled: 'bundled.js', folders: [join(trustedOnly, 'app')], preferWorkspace: false })
			assert.equal(untrusted.source, 'bundled')
		} finally {
			rmSync(trustedOnly, { force: true, recursive: true })
		}
	} finally {
		for (const root of [older, missing, empty]) rmSync(root, { force: true, recursive: true })
	}
})
