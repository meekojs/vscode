import assert from 'node:assert/strict'
import { test } from 'node:test'

import { bridgeDescriptorGlob, bridgeOffFromRecord, devServerRecordGlob, isWorkspaceBridgeDescriptor, isWorkspaceDevServerRecord, isWorkspaceMeekoDirectory } from '../../../../src/features/live-values/dev-files'

test('sólo se conecta a los descriptores de proyectos del workspace', () => {
	assert.equal(bridgeDescriptorGlob, '**/.meeko/dev/editor-bridge-*.json')
	for (const path of ['.meeko/dev/editor-bridge-4173.json', 'apps/web/.meeko/dev/editor-bridge-5173.json', 'apps\\web\\.meeko\\dev\\editor-bridge-1.json']) {
		assert.ok(isWorkspaceBridgeDescriptor(path), path)
	}
	for (const path of [
		'node_modules/@meekojs/meeko/.meeko/editor-bridge-x/.meeko/dev/editor-bridge-50705.json',
		'node_modules/@meekojs/meeko/.claude/worktrees/a/.meeko/tmp/dev-watch-y/.meeko/dev/editor-bridge-1.json',
		'.meeko/tmp/dev-editor-bridge-z/.meeko/dev/editor-bridge-2.json',
		'apps\\web\\node_modules\\pkg\\.meeko\\dev\\editor-bridge-3.json',
		'.meeko/dev/editor-bridge.json',
		'.meeko/dev/other-4173.json',
	]) {
		assert.ok(!isWorkspaceBridgeDescriptor(path), path)
	}
})

test('el registro de meeko dev dice si se arrancó sin puente, sólo en proyectos del workspace', () => {
	assert.equal(devServerRecordGlob, '**/.meeko/dev/server.json')
	assert.equal(isWorkspaceDevServerRecord('.meeko/dev/server.json'), true)
	assert.equal(isWorkspaceDevServerRecord('apps/meeko/.meeko/dev/server.json'), true)
	assert.equal(isWorkspaceDevServerRecord('node_modules/@meekojs/meeko/.meeko/dev/server.json'), false)
	assert.equal(isWorkspaceDevServerRecord('.meeko/tmp/app/.meeko/dev/server.json'), false)
	assert.equal(isWorkspaceDevServerRecord('.meeko/dev/editor-bridge-4173.json'), false)
	// Un meeko dev con puente, o anterior a 1.7.1, no escribe editorBridge.
	assert.equal(bridgeOffFromRecord(JSON.stringify({ pid: 42, startedAt: '2026-10-29T00:00:00.000Z' })), undefined)
	assert.deepEqual(bridgeOffFromRecord(JSON.stringify({ pid: 42, startedAt: 'x', editorBridge: false, editorBridgeReason: 'MEEKO_EDITOR_BRIDGE=0' })), { pid: 42, reason: 'MEEKO_EDITOR_BRIDGE=0' })
	assert.deepEqual(bridgeOffFromRecord(JSON.stringify({ pid: 42, editorBridge: false })), { pid: 42, reason: 'no reason recorded' })
	for (const invalid of ['', 'null', '{', JSON.stringify({ pid: -1, editorBridge: false }), JSON.stringify({ pid: '42', editorBridge: false })]) {
		assert.equal(bridgeOffFromRecord(invalid), undefined, invalid)
	}
})

test('sólo se vigilan las carpetas .meeko de proyectos del workspace', () => {
	for (const [path, expected] of [
		['.meeko', true],
		['apps/web/.meeko', true],
		['apps\\web\\.meeko', true],
		['.meeko/dev', false],
		['node_modules/pkg/.meeko', false],
		['.meeko/tmp/app/.meeko', false],
	] as const) {
		assert.equal(isWorkspaceMeekoDirectory(path), expected, path)
	}
})
