import assert from 'node:assert/strict'
import test from 'node:test'

import type { ExecutionZoneItem, ExecutionZoneKind, ZoneDocumentLines } from '../../../../src/features/execution-zones/ranges'

import { executionZoneKinds, zoneDecorationRanges, zoneHover } from '../../../../src/features/execution-zones/ranges'

const source = ['<script server lang="ts">', 'export const route = 1', '</script>', '<script lang="ts">', 'const count = 0', 'onMounted(() => {})', '</script>', '<template><p>{count}</p></template>']

const lines = (text: readonly string[]): ZoneDocumentLines => ({ lineCount: text.length, lineLength: (line) => text[line]!.length })

const zone = (kind: ExecutionZoneKind, start: number, end: number, label: string = kind): ExecutionZoneItem => ({
	detail: `detalle de ${label}`,
	kind,
	label,
	range: { end: { character: 0, line: end }, start: { character: 0, line: start } },
	reason: 'test',
})

test('zones are decorated in a fixed order of kinds', () => {
	assert.deepEqual(executionZoneKinds, ['server', 'shared', 'browser'])
})

test('a zone of several lines has the hover on its first line and one range for the rest', () => {
	const ranges = zoneDecorationRanges([zone('server', 0, 2, 'Sólo servidor')], 'server', lines(source))
	assert.deepEqual(ranges, [
		{ endCharacter: source[0]!.length, endLine: 0, hover: '**Sólo servidor** · detalle de Sólo servidor', startCharacter: 0, startLine: 0 },
		{ endCharacter: source[2]!.length, endLine: 2, startCharacter: 0, startLine: 1 },
	])
	assert.ok(!('hover' in ranges[1]!), 'Only the first line explains the zone')
})

test('a zone of one line is a single range with its hover', () => {
	assert.deepEqual(zoneDecorationRanges([zone('browser', 5, 5)], 'browser', lines(source)), [{ endCharacter: source[5]!.length, endLine: 5, hover: zoneHover(zone('browser', 5, 5)), startCharacter: 0, startLine: 5 }])
})

test('only the zones of the requested kind produce ranges, in the order of the response', () => {
	const zones = [zone('server', 0, 2), zone('shared', 3, 4), zone('browser', 5, 5), zone('shared', 6, 6)]
	assert.deepEqual(
		zoneDecorationRanges(zones, 'shared', lines(source)).map((range) => [range.startLine, range.endLine, range.hover !== undefined]),
		[
			[3, 3, true],
			[4, 4, false],
			[6, 6, true],
		],
	)
	assert.equal(zoneDecorationRanges(zones, 'browser', lines(source)).length, 1)
	assert.deepEqual(zoneDecorationRanges([], 'server', lines(source)), [])
})

test('a zone that ends after the document is clipped to its last line', () => {
	const short = source.slice(0, 5)
	assert.deepEqual(zoneDecorationRanges([zone('shared', 3, 6)], 'shared', lines(short)), [
		{ endCharacter: short[3]!.length, endLine: 3, hover: zoneHover(zone('shared', 3, 6)), startCharacter: 0, startLine: 3 },
		{ endCharacter: short[4]!.length, endLine: 4, startCharacter: 0, startLine: 4 },
	])
})

test('a zone that starts after the document collapses onto its last line', () => {
	const short = source.slice(0, 2)
	// The response describes an older text: the document lost lines before the zones were applied.
	assert.deepEqual(zoneDecorationRanges([zone('browser', 5, 7)], 'browser', lines(short)), [{ endCharacter: short[1]!.length, endLine: 1, hover: zoneHover(zone('browser', 5, 7)), startCharacter: 0, startLine: 1 }])
	assert.deepEqual(zoneDecorationRanges([zone('browser', 5, 7)], 'browser', lines([''])), [{ endCharacter: 0, endLine: 0, hover: zoneHover(zone('browser', 5, 7)), startCharacter: 0, startLine: 0 }])
})

test('the hover joins the label and the detail of the zone', () => {
	assert.equal(zoneHover({ detail: 'Se ejecuta al montar.', label: 'Sólo navegador' }), '**Sólo navegador** · Se ejecuta al montar.')
})
