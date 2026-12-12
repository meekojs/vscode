import assert from 'node:assert/strict'
import { test } from 'node:test'

import { LatestRequests } from '../../../src/shared/latest-requests'

test('the most recent request of a key wins', () => {
	const requests = new LatestRequests()
	const first = requests.begin('a')
	assert.ok(requests.isCurrent('a', first))
	const second = requests.begin('a')
	assert.ok(!requests.isCurrent('a', first), 'An older request is discarded')
	assert.ok(requests.isCurrent('a', second))
})

test('requests of different keys do not discard each other', () => {
	const requests = new LatestRequests()
	const a = requests.begin('a')
	const b = requests.begin('b')
	assert.ok(requests.isCurrent('a', a))
	assert.ok(requests.isCurrent('b', b))
	assert.ok(!requests.isCurrent('b', a))
	assert.equal(requests.size, 2)
})

test('forgetting a key frees it and discards its request in flight, also after the key is used again', () => {
	const requests = new LatestRequests()
	const beforeClose = requests.begin('a')
	const other = requests.begin('b')
	requests.forget('a')
	assert.equal(requests.size, 1, 'A closed document keeps no entry')
	assert.ok(!requests.isCurrent('a', beforeClose), 'The request of a closed document is discarded')
	assert.ok(requests.isCurrent('b', other))
	// Reopened: the first request of the new life must not be confused with the one before closing.
	const reopened = requests.begin('a')
	assert.notEqual(reopened, beforeClose)
	assert.ok(!requests.isCurrent('a', beforeClose))
	assert.ok(requests.isCurrent('a', reopened))
	requests.clear()
	assert.equal(requests.size, 0)
	assert.ok(!requests.isCurrent('a', reopened))
})
