import assert from 'node:assert/strict'
import { test } from 'node:test'

import { unsavedScripts, withUnsavedScripts } from '../../../src/language-server/unsaved-scripts'

const open = (uri: string, isDirty = true) => ({ uri: new URL(uri), isDirty, getText: () => `text of ${uri}` })
const adapt = ({ uri, isDirty, getText }: ReturnType<typeof open>) => ({ uri: { scheme: uri.protocol.slice(0, -1), path: uri.pathname, toString: () => uri.href }, isDirty, getText })

test('only the scripts of the workspace with unsaved changes are sent with their text', () => {
	const documents = ['file:///site/a.ts', 'file:///site/b.mjs', 'file:///site/Card.meeko', 'file:///site/data.json', 'file:///elsewhere/c.ts', 'untitled:/site/d.ts'].map((uri) => adapt(open(uri)))
	documents.push(adapt(open('file:///site/saved.ts', false)))
	assert.deepEqual(
		unsavedScripts(documents, ({ uri }) => uri.path.startsWith('/site/')),
		[
			{ uri: 'file:///site/a.ts', text: 'text of file:///site/a.ts' },
			{ uri: 'file:///site/b.mjs', text: 'text of file:///site/b.mjs' },
		],
	)
})

test('the requests that read scripts carry the unsaved ones, and only when there are any', () => {
	const params = { newName: 'welcome' }
	const documents = [{ uri: 'file:///site/a.ts', text: 'unsaved' }]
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
