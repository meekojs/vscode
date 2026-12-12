import assert from 'node:assert/strict'
import { test } from 'node:test'

import { Debouncer } from '../../../src/shared/debouncer'

test('collapses a burst of calls into a single run', (context) => {
	context.mock.timers.enable({ apis: ['setTimeout'] })
	let runs = 0
	const debouncer = new Debouncer(300)

	debouncer.schedule(() => runs++)
	context.mock.timers.tick(200)
	debouncer.schedule(() => runs++)
	context.mock.timers.tick(299)
	assert.equal(runs, 0)
	context.mock.timers.tick(1)
	assert.equal(runs, 1)

	debouncer.schedule(() => runs++)
	context.mock.timers.tick(300)
	assert.equal(runs, 2)
})

test('cancels the pending run and ignores calls after dispose', (context) => {
	context.mock.timers.enable({ apis: ['setTimeout'] })
	let runs = 0
	const debouncer = new Debouncer(300)

	debouncer.schedule(() => runs++)
	debouncer.dispose()
	debouncer.schedule(() => runs++)
	context.mock.timers.tick(1000)
	assert.equal(runs, 0)
})
