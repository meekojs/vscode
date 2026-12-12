import assert from 'node:assert/strict'
import { test } from 'node:test'

import { insideStyle, withoutCssCompletion } from '../../../src/language-server/css-completion'

test('the server always receives CSS completion turned off and the rest of each section unchanged', () => {
	const cases: [section: string | undefined, value: unknown, expected: unknown][] = [
		['meeko.classes', { completion: 'on', hover: 'auto' }, { completion: 'off', hover: 'auto' }],
		['meeko.cssVariables', { completion: true, rename: false }, { completion: false, rename: false }],
		['meeko.cssVariables', null, { completion: false }],
		['meeko.format', { indentSections: true }, { indentSections: true }],
		[undefined, 'value', 'value'],
	]
	for (const [section, value, expected] of cases) assert.deepEqual(withoutCssCompletion(section, value), expected, `${section}: ${JSON.stringify(value)}`)
})

test('only positions inside a <style> block count as style', () => {
	const source = '<template><p class=""></p></template>\n<style>\n.a { color: red; }\n</style>\n<script lang="ts">\n</script>'
	const cases: [marker: string, expected: boolean][] = [
		['color', true],
		['class="', false],
		['</script>', false],
	]
	for (const [marker, expected] of cases) assert.equal(insideStyle(source, source.indexOf(marker) + 1), expected, marker)
})
