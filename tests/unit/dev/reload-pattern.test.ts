import assert from 'node:assert/strict'
import { matchesGlob } from 'node:path'
import { test } from 'node:test'

import { reloadPattern } from '../../../src/dev/reload-pattern'

test('watches the files VS Code reads only on reload and skips dependencies', () => {
	for (const path of ['package.json', 'language-configuration.json', 'syntaxes/meeko.tmLanguage.json', 'snippets/meeko.json', 'dist/extension.js', 'dist/server.js']) {
		assert.equal(matchesGlob(path, reloadPattern), true, path)
	}
	for (const path of ['node_modules/vscode-languageclient/package.json', 'dist/extension.js.map', 'src/extension.ts', 'tests/fixtures/package.json']) {
		assert.equal(matchesGlob(path, reloadPattern), false, path)
	}
})
