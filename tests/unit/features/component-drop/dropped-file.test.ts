import assert from 'node:assert/strict'
import { test } from 'node:test'

import { droppedComponent } from '../../../../src/features/component-drop/dropped-file'

test('only a single dropped .meeko file is a component', () => {
	const card = 'file:///app/components/Card.meeko'
	const cases: [string, string | undefined][] = [
		[card, card],
		[`# from the explorer\r\n${card}\r\n`, card],
		[`${card}\r\nfile:///app/components/List.meeko`, undefined],
		['file:///app/utils/format.ts', undefined],
		['', undefined],
	]
	for (const [uriList, expected] of cases) assert.equal(droppedComponent(uriList), expected, JSON.stringify(uriList))
})
