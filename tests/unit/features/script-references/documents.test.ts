import assert from 'node:assert/strict'
import { test } from 'node:test'

import { unsavedScripts } from '../../../../src/features/script-references/documents'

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
