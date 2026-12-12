import assert from 'node:assert/strict'
import { mkdirSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

import { compileCacheFolder, removeStaleCompileCaches } from '../../../src/language-server/compile-cache'
import { temporaryFolder } from '../../support/temporary.ts'

test('only the compile cache of the current version survives', async (context) => {
	const storage = temporaryFolder(context)
	for (const version of ['1.8.0', '2.0.0', '2.1.0']) mkdirSync(compileCacheFolder(storage, version), { recursive: true })
	mkdirSync(join(storage, 'other'))

	await removeStaleCompileCaches(storage, '2.1.0')

	assert.deepEqual(readdirSync(join(storage, 'compile-cache')), ['2.1.0'])
	assert.ok(readdirSync(storage).includes('other'), 'Nothing outside the cache is removed')
})

test('a first run without a storage folder does not fail', async (context) => {
	await removeStaleCompileCaches(join(temporaryFolder(context), 'missing'), '2.1.0')
})
