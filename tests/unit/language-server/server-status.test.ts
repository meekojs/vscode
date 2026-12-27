import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

import type { ResolvedLanguageServer } from '../../../src/language-server/server-resolution'

import { projectRoot, readJson } from '../../../scripts/lib/project.ts'
import { restartCommand, serverLabel, serverStatus, showOutputCommand } from '../../../src/language-server/server-status'

const workspace: ResolvedLanguageServer = { module: '/repo/node_modules/@meekojs/meeko/dist/language-server/main.js', source: 'workspace', version: '1.8.0' }
const bundled: ResolvedLanguageServer = { module: '/extension/dist/server.js', reason: 'the @meekojs/meeko package was not found in the workspace', source: 'bundled' }

test('the label names the workspace version or the bundled server', () => {
	assert.equal(serverLabel(workspace), 'workspace 1.8.0')
	assert.equal(serverLabel({ module: workspace.module, source: 'workspace' }), 'workspace')
	assert.equal(serverLabel(bundled), 'bundled')
})

test('a running workspace server shows its version and restarts on click', () => {
	assert.deepEqual(serverStatus({ folder: 'site', resolution: workspace, state: 'running' }), {
		busy: false,
		command: { command: restartCommand, title: 'Restart' },
		detail: '@meekojs/meeko server of the "site" project',
		severity: 'information',
		text: 'Meeko: workspace 1.8.0',
	})
})

test('the bundled server explains why the workspace one is not used', () => {
	const status = serverStatus({ folder: 'site', resolution: bundled, state: 'running' })
	assert.equal(status.text, 'Meeko: bundled')
	assert.equal(status.detail, bundled.reason)
	assert.equal(status.severity, 'information')
})

test('a starting server is busy', () => {
	const status = serverStatus({ folder: 'site', resolution: workspace, state: 'starting' })
	assert.equal(status.text, 'Meeko: workspace 1.8.0')
	assert.equal(status.busy, true)
})

test('a server that did not start is an error that opens the output', () => {
	assert.deepEqual(serverStatus({ error: 'spawn ENOENT', folder: 'site', resolution: bundled, state: 'failed' }), {
		busy: false,
		command: { command: showOutputCommand, title: 'Show Output' },
		detail: 'The language server for "site" failed to start: spawn ENOENT',
		severity: 'error',
		text: 'Meeko: error (bundled)',
	})
	assert.equal(serverStatus({ folder: 'site', resolution: bundled, state: 'failed' }).detail, 'The language server for "site" failed to start')
})

test('a server that started and then stopped is not reported as one that failed to start', () => {
	assert.deepEqual(serverStatus({ folder: 'site', resolution: workspace, state: 'stopped' }), {
		busy: false,
		command: { command: restartCommand, title: 'Restart' },
		detail: 'The language server for "site" stopped unexpectedly',
		severity: 'error',
		text: 'Meeko: error (workspace 1.8.0)',
	})
})

test('a document without a server says so', () => {
	const status = serverStatus(undefined)
	assert.equal(status.text, 'Meeko: no server')
	assert.equal(status.severity, 'information')
	assert.equal(status.command.command, restartCommand)
})

test('the commands of the status are contributed in the Meeko category', () => {
	const manifest = JSON.parse(readFileSync(join(projectRoot, 'package.json'), 'utf8')) as { contributes: { commands: Array<{ category?: string; command: string; title: string }> } }
	const english = readJson<Record<string, string>>(join(projectRoot, 'package.nls.json'))
	const spanish = readJson<Record<string, string>>(join(projectRoot, 'package.nls.es.json'))
	const titles = (texts: Record<string, string>): Map<string, string> => new Map(manifest.contributes.commands.map((command) => [command.command, `${command.category}: ${texts[command.title.slice(1, -1)]}`]))
	assert.equal(titles(english).get(restartCommand), 'Meeko: Restart Language Server')
	assert.equal(titles(english).get(showOutputCommand), 'Meeko: Show Output')
	assert.equal(titles(spanish).get(restartCommand), 'Meeko: Reiniciar servidor de lenguaje')
	assert.equal(titles(spanish).get(showOutputCommand), 'Meeko: Mostrar salida')
})
