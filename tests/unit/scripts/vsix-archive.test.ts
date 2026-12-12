import assert from 'node:assert/strict'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

import { extractVsix, setExecutable, zipEntries, zipEntry } from '../../../scripts/lib/vsix-archive.ts'
import { temporaryFolder } from '../../support/temporary.ts'
import { zip } from '../../support/zip.ts'

test('the VSIX reader lists entries, reads their content and marks the TypeScript binary executable', () => {
	const archive = zip([{ name: 'extension/node_modules/@typescript/typescript-linux-x64/lib/tsc', content: 'binary', mode: 0o644 }])
	const [entry] = zipEntries(archive)
	assert.equal(entry?.mode, 0o644)
	assert.equal(zipEntry(archive, entry!.name)?.toString(), 'binary')
	assert.equal(zipEntry(archive, 'missing'), undefined)
	setExecutable(archive, entry!.name)
	assert.equal(zipEntries(archive)[0]?.mode, 0o755)
	assert.throws(() => setExecutable(archive, 'missing'), /se esperaba una/)
})

test('extracts a VSIX with nested folders and keeps the executable bit', { skip: process.platform === 'win32' }, (context) => {
	const destination = join(temporaryFolder(context), 'vsix')
	extractVsix(
		zip([
			{ content: '', name: 'extension/' },
			{ content: '{"name":"meeko-language"}', mode: 0o644, name: 'extension/package.json' },
			{ content: 'binary', mode: 0o755, name: 'extension/node_modules/@typescript/typescript-linux-x64/lib/tsc' },
			{ content: 'no mode', name: '[Content_Types].xml' },
		]),
		destination,
	)
	assert.equal(readFileSync(join(destination, 'extension/package.json'), 'utf8'), '{"name":"meeko-language"}')
	assert.equal(statSync(join(destination, 'extension/node_modules/@typescript/typescript-linux-x64/lib/tsc')).mode & 0o777, 0o755)
	assert.equal(statSync(join(destination, 'extension/package.json')).mode & 0o777, 0o644)
	assert.equal(statSync(join(destination, '[Content_Types].xml')).mode & 0o777, 0o644)
})

test('refuses a VSIX entry that would be written outside the destination', (context) => {
	const base = temporaryFolder(context)
	assert.throws(() => extractVsix(zip([{ content: 'x', mode: 0o644, name: '../escaped.txt' }]), join(base, 'vsix')), /fuera de su carpeta/)
	assert.equal(existsSync(join(base, 'escaped.txt')), false)
})
