import assert from 'node:assert/strict'
import { test } from 'node:test'

import { freeSlot, globalKey, insideFolder, planClients, reconcileClients } from '../../../src/language-server/client-plan'

const outer = 'file:///work/repo'
const inner = 'file:///work/repo/apps/site'
const sibling = 'file:///work/repository'

test('a folder contains its documents, not those of a folder whose name starts like it', () => {
	assert.ok(insideFolder(inner, `${inner}/app/pages/index.meeko`))
	assert.ok(insideFolder(outer, `${inner}/app/pages/index.meeko`))
	assert.ok(!insideFolder(inner, `${outer}/apps/site-two/App.meeko`))
	assert.ok(!insideFolder(outer, `${sibling}/App.meeko`))
})

test('a folder contains itself with or without the final slash', () => {
	assert.ok(insideFolder(outer, outer))
	assert.ok(insideFolder(`${outer}/`, outer))
	assert.ok(insideFolder(outer, `${outer}/`))
	assert.ok(!insideFolder(outer, sibling))
	assert.ok(!insideFolder(inner, outer))
})

test('on Windows a nested folder is found whatever the case of its file path', () => {
	const upper = 'file:///c%3A/Work/Repo'
	const nested = 'file:///c%3A/work/repo/apps/site'
	assert.ok(insideFolder(upper, nested, true))
	assert.ok(!insideFolder(upper, nested, false))
	assert.ok(!insideFolder(upper, 'file:///c%3A/work/repository', true))
	assert.deepEqual(planClients({ folders: [upper, nested], looseDocuments: false, ignoreCase: true }), [
		{ key: upper, folder: upper, excluded: [nested] },
		{ key: nested, folder: nested, excluded: [] },
	])
	assert.deepEqual(planClients({ folders: [upper, nested], looseDocuments: false, ignoreCase: false })[0]?.excluded, [])
	// Only file paths lose their case: another scheme may tell `Repo` from `repo`.
	assert.ok(!insideFolder('memfs:/Work/Repo', 'memfs:/work/repo/apps', true))
})

test('without folders the only client is the global one', () => {
	assert.deepEqual(planClients({ folders: [], looseDocuments: false }), [{ key: globalKey, excluded: [] }])
})

test('the global client exists only while documents outside the folders are open', () => {
	const keys = (looseDocuments: boolean): string[] => planClients({ folders: [outer], looseDocuments }).map((client) => client.key)
	assert.deepEqual(keys(false), [outer])
	assert.deepEqual(keys(true), [outer, globalKey])
})

test('an outer folder excludes the folders nested in it and the global client excludes them all', () => {
	const deepest = `${inner}/packages/ui`
	const planned = planClients({ folders: [outer, inner, sibling, deepest], looseDocuments: true })
	assert.deepEqual(planned, [
		{ key: outer, folder: outer, excluded: [inner, deepest] },
		{ key: inner, folder: inner, excluded: [deepest] },
		{ key: sibling, folder: sibling, excluded: [] },
		{ key: deepest, folder: deepest, excluded: [] },
		{ key: globalKey, excluded: [outer, inner, sibling, deepest] },
	])
})

test('reconciling keeps the clients whose folder and signature did not change', () => {
	const running = new Map([
		[outer, 'bundled'],
		[inner, 'workspace 1.8.0'],
		[sibling, 'bundled'],
	])
	const wanted = new Map([
		[outer, 'bundled'],
		[inner, 'workspace 1.9.0'],
		['file:///work/new', 'bundled'],
	])
	assert.deepEqual(reconcileClients(running, wanted), {
		stop: [inner, sibling],
		start: [inner, 'file:///work/new'],
		keep: [outer],
	})
})

test('reconciling without changes does nothing, also for a client that failed to start', () => {
	// The failed client keeps its signature: it is retried when its options change or on demand.
	const clients = new Map([
		[outer, 'bundled'],
		[inner, 'workspace 1.8.0'],
	])
	assert.deepEqual(reconcileClients(clients, new Map(clients)), { stop: [], start: [], keep: [outer, inner] })
})

test('a forced reconciliation restarts every wanted client and stops the rest', () => {
	const running = new Map([
		[outer, 'bundled'],
		[sibling, 'bundled'],
	])
	const wanted = new Map([
		[outer, 'bundled'],
		[inner, 'bundled'],
	])
	assert.deepEqual(reconcileClients(running, wanted, true), { stop: [outer, sibling], start: [outer, inner], keep: [] })
})

test('the first start of every folder is a start without stops', () => {
	assert.deepEqual(reconcileClients(new Map(), new Map([[outer, 'bundled']])), { stop: [], start: [outer], keep: [] })
})

test('each client takes the lowest free debug slot', () => {
	assert.equal(freeSlot([]), 0)
	assert.equal(freeSlot([0, 1, 2]), 3)
	assert.equal(freeSlot([0, 2]), 1)
	assert.equal(freeSlot([1, 2]), 0)
})
