import assert from 'node:assert/strict'
import { test } from 'node:test'

import { lineBlocks } from '../../../../src/features/reactivity-dependencies/lines'

const range = (startLine: number, startCharacter: number, endLine: number, endCharacter: number) => ({ start: { line: startLine, character: startCharacter }, end: { line: endLine, character: endCharacter } })

test('the ranges of a value become blocks of lines, sorted and without repeats', () => {
	const cases: [string, ReturnType<typeof range>[], [number, number][]][] = [
		['two values on one line', [range(3, 1, 3, 5), range(3, 8, 3, 9)], [[3, 3]]],
		[
			'unsorted ranges',
			[range(7, 0, 7, 4), range(1, 0, 1, 4)],
			[
				[1, 1],
				[7, 7],
			],
		],
		['a range inside another', [range(2, 0, 6, 1), range(3, 0, 3, 4)], [[2, 6]]],
		['an end at column 0', [range(2, 0, 4, 0)], [[2, 3]]],
		['lines past the end of the document', [range(8, 0, 12, 1), range(20, 0, 20, 1)], [[8, 9]]],
		['no ranges', [], []],
	]
	for (const [name, ranges, expected] of cases) {
		assert.deepEqual(
			lineBlocks(ranges, 10).map(({ first, last }) => [first, last]),
			expected,
			name,
		)
	}
})
