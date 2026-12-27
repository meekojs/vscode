import assert from 'node:assert/strict'
import { join } from 'node:path'
import { test } from 'node:test'

import { usesEslintPlugin, validateWithMeeko } from '../../../../src/features/eslint/validate-setting'
import { writeFiles } from '../../../host/files.ts'
import { temporaryFolder } from '../../../support/temporary.ts'

test('eslint.validate gets meeko without losing the languages that ESLint already checked', () => {
	const cases: [current: unknown, expected: undefined | unknown[]][] = [
		[null, ['javascript', 'javascriptreact', 'typescript', 'typescriptreact', 'meeko']],
		[undefined, ['javascript', 'javascriptreact', 'typescript', 'typescriptreact', 'meeko']],
		[['typescript'], ['typescript', 'meeko']],
		[
			['vue', { autoFix: true, language: 'typescript' }],
			['vue', { autoFix: true, language: 'typescript' }, 'meeko'],
		],
		[['typescript', 'meeko'], undefined],
		[[{ language: 'meeko' }], undefined],
	]
	for (const [current, expected] of cases) assert.deepEqual(validateWithMeeko(current), expected, JSON.stringify(current))
})

test('the plugin counts from the package.json of the file up to that of the workspace folder', (context) => {
	const plugin = JSON.stringify({ devDependencies: { '@meekojs/eslint-plugin': '^2.0.0' } })
	const root = writeFiles(temporaryFolder(context), {
		'monorepo/apps/web/package.json': '{"private":true}',
		'monorepo/broken/package.json': '{',
		'monorepo/package.json': plugin,
		'package.json': plugin,
		'plain/package.json': '{"dependencies":{"@meekojs/meeko":"^2.0.0"}}',
	})
	const uses = (file: string, folder: string): boolean => usesEslintPlugin(join(root, file), join(root, folder))
	assert.equal(uses('monorepo/apps/web/app/pages/index.meeko', 'monorepo'), true)
	assert.equal(uses('monorepo/broken/App.meeko', 'monorepo'), true)
	assert.equal(uses('monorepo/apps/web/App.meeko', 'monorepo/apps/web'), false)
	assert.equal(uses('plain/App.meeko', 'plain'), false)
})
