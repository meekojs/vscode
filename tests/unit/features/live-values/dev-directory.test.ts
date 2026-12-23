import type { TestContext } from 'node:test'

import assert from 'node:assert/strict'
import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { test } from 'node:test'

import { DevDirectory } from '../../../../src/features/live-values/dev-directory'
import { temporaryFolder } from '../../../support/temporary'

/** La extensión sólo usa este observador en Linux. */
const options = { skip: process.platform !== 'linux', timeout: 10_000 }

/** Una carpeta `.meeko` vigilada; `next()` devuelve el siguiente aviso como `+archivo` o `-archivo`. */
function watched(context: TestContext) {
	const directory = join(temporaryFolder(context), '.meeko')
	const dev = join(directory, 'dev')
	mkdirSync(directory)
	const events: string[] = []
	const waiting: ((event: string) => void)[] = []
	const push = (event: string): void => {
		const resolve = waiting.shift()
		if (resolve) resolve(event)
		else events.push(event)
	}
	const watcher = new DevDirectory(directory, { found: (path) => push(`+${basename(path)}`), gone: (path) => push(`-${basename(path)}`) })
	context.after(() => watcher.dispose())
	return {
		directory,
		dev,
		events,
		watcher,
		next: async (): Promise<string> => events.shift() ?? new Promise((resolve) => waiting.push(resolve)),
		/** Como `meeko dev`: escribe un temporal y lo renombra. */
		write: (name: string, text = '{}'): void => {
			writeFileSync(join(dev, `${name}.tmp`), text)
			renameSync(join(dev, `${name}.tmp`), join(dev, name))
		},
	}
}

test('avisa de un descriptor creado, reescrito y borrado en una carpeta dev/ nueva', options, async (context) => {
	const { dev, next, write } = watched(context)
	mkdirSync(dev)
	write('editor-bridge-1.json')
	assert.equal(await next(), '+editor-bridge-1.json')
	write('editor-bridge-1.json', '{"token":"other"}')
	assert.equal(await next(), '+editor-bridge-1.json')
	rmSync(join(dev, 'editor-bridge-1.json'))
	assert.equal(await next(), '-editor-bridge-1.json')
})

test('sigue vigilando dev/ si se borra y se vuelve a crear', options, async (context) => {
	const { dev, next, write } = watched(context)
	mkdirSync(dev)
	write('server.json')
	assert.equal(await next(), '+server.json')
	rmSync(dev, { recursive: true })
	assert.equal(await next(), '-server.json')
	mkdirSync(dev)
	write('server.json')
	assert.equal(await next(), '+server.json')
})

test('leer dos veces lo mismo avisa una sola vez', options, async (context) => {
	const { dev, events, next, watcher, write } = watched(context)
	mkdirSync(dev)
	write('editor-bridge-1.json')
	assert.equal(await next(), '+editor-bridge-1.json')
	watcher.refresh()
	await watcher.scan()
	write('editor-bridge-2.json')
	assert.equal(await next(), '+editor-bridge-2.json')
	assert.deepEqual(events, [])
})
