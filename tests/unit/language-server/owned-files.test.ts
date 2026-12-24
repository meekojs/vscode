import type { FileRenameEvent, FileWillRenameEvent, Uri } from 'vscode'

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { ownedFiles } from '../../../src/language-server/owned-files'

const uri = (path: string): Uri => ({ path }) as Uri
/** The client of the folder `/site`. */
const files = ownedFiles(({ path }) => path.startsWith('/site/'))

/** Paths that reach the server when `paths` are renamed. */
async function renamed(paths: readonly [string, string][]): Promise<string[] | undefined> {
	let sent: string[] | undefined
	const event = { files: paths.map(([oldPath, newPath]) => ({ oldUri: uri(oldPath), newUri: uri(newPath) })) } as unknown as FileWillRenameEvent
	await files.willRenameFiles?.(event, ({ files: forwarded }) => {
		sent = forwarded.map(({ oldUri }) => oldUri.path)
		return Promise.resolve(undefined)
	})
	return sent
}

test('each client asks its server only about the renamed files whose old path it owns', async () => {
	assert.deepEqual(
		await renamed([
			['/site/a.ts', '/site/b.ts'],
			['/admin/a.ts', '/admin/b.ts'],
			['/site/c.ts', '/admin/c.ts'],
			['/admin/d.ts', '/site/d.ts'],
		]),
		['/site/a.ts', '/site/c.ts'],
	)
})

test('a server is not asked about a rename of files that belong to other clients', async () => {
	assert.equal(await renamed([['/admin/a.ts', '/admin/b.ts']]), undefined)
})

test('the notifications of file operations are filtered too', async () => {
	const sent: string[] = []
	const next = ({ files: forwarded }: FileRenameEvent): Promise<void> => {
		sent.push(...forwarded.map(({ oldUri }) => oldUri.path))
		return Promise.resolve()
	}
	await files.didRenameFiles?.({ files: [{ oldUri: uri('/admin/a.ts'), newUri: uri('/admin/b.ts') }] }, next)
	await files.didRenameFiles?.({ files: [{ oldUri: uri('/site/a.ts'), newUri: uri('/site/b.ts') }] }, next)
	assert.deepEqual(sent, ['/site/a.ts'])
})
