import assert from 'node:assert/strict'
import { test } from 'node:test'

import { renameOutcome } from '../../../../src/features/script-references/rename-outcome'

const failure = (code: number, message: string): Promise<never> => Promise.reject(Object.assign(new Error(message), { code }))

test('the edit of the server is applied', async () => {
	assert.deepEqual(await renameOutcome(Promise.resolve({ changes: {} })), { kind: 'edit', edit: { changes: {} } })
})

test('TypeScript renames when no .meeko changes or the server cannot be asked', async () => {
	assert.deepEqual(await renameOutcome(Promise.resolve(null)), { kind: 'yield' })
	for (const code of [-32601, -32097, -32096]) assert.deepEqual(await renameOutcome(failure(code, 'unavailable')), { kind: 'yield' }, String(code))
})

test('a rename that the server cannot complete is refused with its message instead of left to TypeScript', async () => {
	assert.deepEqual(await renameOutcome(failure(-32803, 'Card.meeko does not compile')), { kind: 'refuse', message: 'Card.meeko does not compile' })
})
