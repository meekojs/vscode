import assert from 'node:assert/strict'
import { test } from 'node:test'

import { loopbackBridgeUrl, maxSseFrameBytes, SseParser } from '../../../../src/features/live-values/bridge-protocol'

test('sólo acepta URLs del puente en loopback', () => {
	assert.equal(loopbackBridgeUrl('http://127.0.0.1:4173/__meeko/editor-bridge')?.port, '4173')
	assert.ok(loopbackBridgeUrl('http://[::1]:4173/__meeko/editor-bridge'))
	assert.ok(loopbackBridgeUrl('http://localhost:4173/x'))
	assert.equal(loopbackBridgeUrl('http://192.168.1.4:4173/x'), undefined)
	assert.equal(loopbackBridgeUrl('https://127.0.0.1/x'), undefined)
	assert.equal(loopbackBridgeUrl('http://user:pass@127.0.0.1/x'), undefined)
	assert.equal(loopbackBridgeUrl('http://127.0.0.1.evil.example/x'), undefined)
	assert.equal(loopbackBridgeUrl(3), undefined)
})

test('lee eventos SSE partidos en trozos y omite comentarios', () => {
	const events: Array<[string, string]> = []
	const parser = new SseParser((event, data) => events.push([event, data]))
	parser.push(': ping\n\nevent: hel')
	parser.push('lo\ndata: {"a":1}\r\n\r\n')
	parser.push('data: x\ndata: y\n\n')
	assert.deepEqual(events, [
		['hello', '{"a":1}'],
		['message', 'x\ny'],
	])
})

test('limita cada evento SSE y descarta definitivamente el búfer excesivo', () => {
	assert.equal(maxSseFrameBytes, 4 * 1024 * 1024)
	const events: string[] = []
	const parser = new SseParser((_event, data) => events.push(data), 10)
	assert.equal(parser.push('data: a\n\ndata: b\n\n'), true, 'varios eventos pequeños pueden llegar juntos')
	assert.deepEqual(events, ['a', 'b'])
	assert.equal(parser.push('data: 😀'), true)
	assert.equal(parser.push('x'), false, 'se cuenta UTF-8, no sólo caracteres JavaScript')
	assert.equal(parser.push('\n\ndata: later\n\n'), false, 'no reanuda después del límite')
	assert.deepEqual(events, ['a', 'b'])
	const complete = new SseParser(() => assert.fail('No debe entregar el evento excesivo'), 10)
	assert.equal(complete.push('data: 12345\n\n'), false, 'también rechaza eventos completos excesivos')
})
