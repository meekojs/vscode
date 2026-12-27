import assert from 'node:assert/strict'
import { test } from 'node:test'

import type { TagCloseResponse } from '../../../../src/features/auto-close/trigger'

import { tagCloseApplies, tagClosePosition, tagCloseTrigger } from '../../../../src/features/auto-close/trigger'

const typed = (text: string, rangeLength = 0) => ({ rangeLength, text })

test('typing > or / in a .meeko document asks for the closing tag', () => {
	const close = typed('>')
	assert.equal(tagCloseTrigger({ changes: [close], languageId: 'meeko', reason: undefined }), close)
	const slash = typed('/')
	assert.equal(tagCloseTrigger({ changes: [slash], languageId: 'meeko', reason: undefined }), slash)
})

test('only the last change of the event decides', () => {
	const last = typed('>')
	assert.equal(tagCloseTrigger({ changes: [typed('a'), last], languageId: 'meeko', reason: undefined }), last)
	assert.equal(tagCloseTrigger({ changes: [typed('>'), typed('a')], languageId: 'meeko', reason: undefined }), undefined)
})

test('other languages, empty events and other text never ask', () => {
	assert.equal(tagCloseTrigger({ changes: [typed('>')], languageId: 'html', reason: undefined }), undefined)
	assert.equal(tagCloseTrigger({ changes: [], languageId: 'meeko', reason: undefined }), undefined)
	for (const text of ['', 'a', '<', '</', '>>', '>\n', ' ']) {
		assert.equal(tagCloseTrigger({ changes: [typed(text)], languageId: 'meeko', reason: undefined }), undefined, JSON.stringify(text))
	}
})

test('replacing a selection with > does not ask', () => {
	assert.equal(tagCloseTrigger({ changes: [typed('>', 3)], languageId: 'meeko', reason: undefined }), undefined)
	assert.equal(tagCloseTrigger({ changes: [typed('/', 1)], languageId: 'meeko', reason: undefined }), undefined)
})

test('undo and redo do not ask, even when they restore a >', () => {
	assert.equal(tagCloseTrigger({ changes: [typed('>')], languageId: 'meeko', reason: 'undo' }), undefined)
	assert.equal(tagCloseTrigger({ changes: [typed('/')], languageId: 'meeko', reason: 'redo' }), undefined)
})

test('the request position is right after the typed character', () => {
	assert.deepEqual(tagClosePosition({ character: 7, line: 4 }), { character: 8, line: 4 })
	assert.deepEqual(tagClosePosition({ character: 0, line: 0 }), { character: 1, line: 0 })
})

const response = (overrides: Partial<TagCloseResponse> = {}): TagCloseResponse => ({
	currentVersion: 12,
	cursor: { character: 8, line: 4 },
	requestedPosition: { character: 8, line: 4 },
	requestedVersion: 12,
	sameDocument: true,
	snippet: '$0</div>',
	...overrides,
})

test('the closing tag is inserted when nothing moved since the request', () => {
	assert.equal(tagCloseApplies(response()), true)
})

test('an empty answer inserts nothing', () => {
	assert.equal(tagCloseApplies(response({ snippet: null })), false)
	assert.equal(tagCloseApplies(response({ snippet: undefined })), false)
	assert.equal(tagCloseApplies(response({ snippet: '' })), false)
})

test('the answer is dropped when typing went on, the cursor moved or the editor changed', () => {
	assert.equal(tagCloseApplies(response({ currentVersion: 13 })), false)
	assert.equal(tagCloseApplies(response({ cursor: { character: 9, line: 4 } })), false)
	assert.equal(tagCloseApplies(response({ cursor: { character: 8, line: 5 } })), false)
	assert.equal(tagCloseApplies(response({ cursor: undefined })), false)
	assert.equal(tagCloseApplies(response({ sameDocument: false })), false)
})
