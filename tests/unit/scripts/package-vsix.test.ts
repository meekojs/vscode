import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

import { resolveManifestVersions } from '../../../scripts/lib/manifest-versions.ts'
import { projectRoot, readJson } from '../../../scripts/lib/project.ts'
import { stagedFiles, stagedFolders } from '../../../scripts/package-vsix.ts'

interface Manifest {
	contributes: {
		grammars: Array<{ path: string }>
		languages: Array<{ configuration?: string }>
		snippets: Array<{ path: string }>
	}
}

const manifest = readJson<Manifest>(join(projectRoot, 'package.json'))
const script = readFileSync(join(projectRoot, 'scripts/package-vsix.ts'), 'utf8')

test('every file that contributes declares is copied into the VSIX', () => {
	const { grammars, languages, snippets } = manifest.contributes
	const paths = [...grammars.map((item) => item.path), ...snippets.map((item) => item.path), ...languages.flatMap((item) => item.configuration ?? [])]
	assert.ok(paths.length >= 4, `Expected the grammar, the two snippet files and the language configuration: ${paths.join(', ')}`)
	const staged = [...stagedFiles, ...stagedFolders]
	for (const path of paths) {
		const first = path.replace(/^\.\//, '').split('/')[0]!
		assert.ok(staged.includes(first), `${path} is declared in contributes but package-vsix.ts does not copy ${first}`)
	}
})

test('the manifest translations and the l10n bundles are copied into the VSIX', () => {
	const translations = readdirSync(projectRoot).filter((name) => /^package\.nls(?:\.[\w-]+)?\.json$/.test(name))
	assert.deepEqual(translations.sort(), ['package.nls.es.json', 'package.nls.json'])
	for (const name of translations) assert.ok(stagedFiles.includes(name), `package-vsix.ts does not copy ${name}`)
	const bundles = (manifest as unknown as { l10n?: string }).l10n
	assert.equal(bundles, './l10n')
	assert.ok(stagedFolders.includes('l10n'), 'package-vsix.ts does not copy l10n')
	assert.ok(readdirSync(join(projectRoot, 'l10n')).includes('bundle.l10n.es.json'))
	// .vscodeignore excludes sources and tests, never the translations.
	const ignored = readFileSync(join(projectRoot, '.vscodeignore'), 'utf8').split(/\r?\n/)
	assert.deepEqual(
		ignored.filter((line) => /^(?:l10n|package\.nls)/.test(line)),
		[],
	)
	assert.match(script, /que necesita la localización/)
})

test('the staged manifest has no package manager protocols that npm and vsce reject', () => {
	assert.match(script, /lib\/manifest-versions\.ts/)
	// npm would resolve the development dependencies too, and none of them ships in the VSIX.
	assert.match(script, /delete staged\['devDependencies'\]/)
	// This repository has no catalog: a protocol would only come back by hand, and the staging still replaces it.
	assert.doesNotMatch(JSON.stringify(manifest), /"(?:catalog|workspace):/)
	const staged = structuredClone(manifest) as unknown as Record<string, unknown>
	;(staged['dependencies'] as Record<string, string>)['typescript'] = 'catalog:'
	const resolved = resolveManifestVersions(staged, (name) => `0.0.0-${name}`)
	assert.deepEqual(resolved, ['typescript'])
	assert.doesNotMatch(JSON.stringify(staged), /"(?:catalog|workspace):/)
	assert.equal((staged['dependencies'] as Record<string, string>)['typescript'], '0.0.0-typescript')
})

test('the packaging fails if a contributed file is missing from the VSIX', () => {
	assert.match(script, /extensionManifest\(\)\.contributes/)
	assert.match(script, /que declara contributes/)
})

test('the release script packages every platform with the Node script', () => {
	assert.match(readFileSync(join(projectRoot, 'scripts/package-vsix-matrix.ps1'), 'utf8'), /'package-vsix\.ts'\) --target \$target --skip-build/)
})
