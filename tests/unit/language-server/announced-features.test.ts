import assert from 'node:assert/strict'
import { test } from 'node:test'

import { AnnouncedProvider, announces } from '../../../src/language-server/announced-features'

test('a server announces only the features set to true in capabilities.experimental.meeko', () => {
	const cases: [unknown, boolean][] = [
		[{ meeko: { scriptRename: true } }, true],
		[{ meeko: { scriptRename: false } }, false],
		[{ meeko: { scriptReferences: true } }, false],
		[{ meeko: true }, false],
		[undefined, false],
	]
	for (const [experimental, expected] of cases) assert.equal(announces({ experimental }, 'scriptRename'), expected, JSON.stringify(experimental))
	assert.equal(announces(undefined, 'scriptRename'), false)
})

/** An announced provider whose registrations are written to `log`. */
function loggedProvider() {
	const log: string[] = []
	const state = { keys: [] as string[] }
	const provider = new AnnouncedProvider(
		() => state.keys.map((key) => ({ key })),
		(scopes) => {
			const keys = scopes.map((scope) => scope.key).join('+')
			log.push(`register ${keys}`)
			return { dispose: () => log.push(`dispose ${keys}`) }
		},
	)
	const update = (...keys: string[]): void => {
		state.keys = keys
		provider.update()
	}
	return { log, provider, update }
}

test('a provider is never registered while no server announces its feature', () => {
	const { log, provider, update } = loggedProvider()
	update()
	provider.dispose()
	assert.deepEqual(log, [])
})

test('a provider is registered for the servers that announce its feature and follows their changes', () => {
	const { log, update } = loggedProvider()
	update('a')
	update('a')
	update('a', 'b')
	update()
	assert.deepEqual(log, ['register a', 'dispose a', 'register a+b', 'dispose a+b'])
})
