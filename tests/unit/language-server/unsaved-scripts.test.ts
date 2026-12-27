import assert from 'node:assert/strict'
import { test } from 'node:test'

import { unsavedScripts, withUnsavedScripts } from '../../../src/language-server/unsaved-scripts'

const open = (uri: string, isDirty = true) => ({ getText: () => `text of ${uri}`, isDirty, uri: new URL(uri) })
const adapt = ({ getText, isDirty, uri }: ReturnType<typeof open>) => ({ getText, isDirty, uri: { path: uri.pathname, scheme: uri.protocol.slice(0, -1), toString: () => uri.href } })

test('only the scripts of the workspace with unsaved changes are sent with their text', () => {
	const documents = ['file:///site/a.ts', 'file:///site/b.mjs', 'file:///site/Card.meeko', 'file:///site/data.json', 'file:///elsewhere/c.ts', 'untitled:/site/d.ts'].map((uri) => adapt(open(uri)))
	documents.push(adapt(open('file:///site/saved.ts', false)))
	assert.deepEqual(
		unsavedScripts(documents, ({ uri }) => uri.path.startsWith('/site/')),
		[
			{ text: 'text of file:///site/a.ts', uri: 'file:///site/a.ts' },
			{ text: 'text of file:///site/b.mjs', uri: 'file:///site/b.mjs' },
		],
	)
})

test('the requests that read scripts carry the unsaved ones, and only when there are any', () => {
	const params = { newName: 'welcome' }
	const documents = [{ text: 'unsaved', uri: 'file:///site/a.ts' }]
	for (const method of ['meeko/scriptReferences', 'meeko/scriptRename', 'textDocument/references', 'textDocument/rename', 'workspace/willRenameFiles']) {
		assert.deepEqual(
			withUnsavedScripts(method, params, () => documents),
			{ ...params, documents },
			method,
		)
	}
	assert.equal(
		withUnsavedScripts('textDocument/rename', params, () => []),
		params,
	)
	assert.equal(
		withUnsavedScripts('textDocument/hover', params, () => assert.fail('the scripts are not read')),
		params,
	)
})
