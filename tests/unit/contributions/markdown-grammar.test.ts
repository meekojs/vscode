import type { IRawGrammar } from 'vscode-textmate'

import assert from 'node:assert/strict'
import { test } from 'node:test'
import textmate from 'vscode-textmate'

import { loadMarkdownGrammar, loadMeekoGrammar, type Token, tokenize } from '../../support/grammar.ts'

const { parseRawGrammar } = textmate

const fixture = (scopeName: string, grammar: object) => [scopeName, parseRawGrammar(JSON.stringify({ scopeName, ...grammar }), `${scopeName}.json`)] as const

/** Markdown mínimo: encabezados, listas, comentarios y un bloque de otro lenguaje, con las reglas `begin`/`while` del de VS Code. */
const markdownFixture = {
	patterns: [{ include: '#block' }],
	repository: {
		block: {
			patterns: [
				{ name: 'comment.block.html', begin: '<!--', end: '-->' },
				{ name: 'markup.heading.markdown', match: '(^|\\G)#{1,6} .*$' },
				{ name: 'markup.list.markdown', begin: '(^|\\G)( *)([-*]) ', while: '(^|\\G)( {2,}|$)', patterns: [{ include: '#block' }] },
				{
					name: 'markup.fenced_code.block.markdown',
					begin: '(^|\\G)(\\s*)(`{3,}|~{3,}).*$',
					end: '(^|\\G)(\\2|\\s{0,3})(\\3)\\s*$',
					patterns: [{ begin: '(^|\\G)(\\s*)(.*)', while: '(^|\\G)(?!\\s*([`~]{3,})\\s*$)', contentName: 'meta.embedded.block.other' }],
				},
			],
		},
	},
}

/** Con reglas `begin`/`end` que pueden quedar abiertas. */
const embeddedGrammars = new Map<string, IRawGrammar>([
	fixture('text.html.markdown', markdownFixture),
	fixture('source.ts', {
		patterns: [
			{ name: 'comment.block.ts', begin: '/\\*', end: '\\*/' },
			{ name: 'string.template.ts', begin: '`', end: '`' },
			{ name: 'keyword.control.ts', match: '\\bconst\\b' },
		],
		repository: { type: { patterns: [] } },
	}),
	fixture('text.html.basic', { patterns: [] }),
	fixture('source.css', { patterns: [{ name: 'support.type.property-name.css', match: '\\bcolor\\b' }] }),
])

const load = () => loadMarkdownGrammar((scope) => embeddedGrammars.get(scope))
const block = 'meta.embedded.block.meeko'
const has = (tokens: Token[], line: number, text: string, scope: string) => tokens.some((token) => token.line === line && token.text.trim() === text && token.scopes.includes(scope))
const isMeeko = (token: Token) => token.scopes.some((scope) => scope === block || scope.endsWith('.meeko'))

test('a meeko block colors its three sections and ends at its fence', async () => {
	const grammar = await load()
	for (const [open, close] of [
		['```meeko', '```'],
		['~~~meeko', '~~~'],
		['```meeko {2} title="x"', '```'],
		['~~~ Meeko title="~/a.meeko"', '~~~'],
		['````meeko', '`````'],
	] as const) {
		const tokens = tokenize(grammar, [open, '<script lang="ts">', 'const a = 1', '</script>', '<template>', '<AppCard on:click="a" />', '</template>', '<style>', 'a { color: red }', '</style>', close, '# Title'])
		assert.ok(has(tokens, 1, 'script', 'entity.name.tag.script.meeko'), `script tag after ${open}`)
		assert.ok(has(tokens, 2, 'const', 'keyword.control.ts') && has(tokens, 2, 'const', 'meta.embedded.block.typescript'), `TypeScript after ${open}`)
		assert.ok(has(tokens, 5, 'AppCard', 'entity.name.type.class.component.meeko') && has(tokens, 5, 'on:click', 'entity.name.function.event.meeko'), `template after ${open}`)
		assert.ok(has(tokens, 8, 'color', 'support.type.property-name.css'), `CSS after ${open}`)
		assert.ok(has(tokens, 11, '# Title', 'markup.heading.markdown') && !tokens.some((token) => token.line === 11 && isMeeko(token)), `Markdown after ${close}`)
	}
})

test('whatever a meeko block leaves open, its fence closes it', async () => {
	const grammar = await load()
	const unfinished: ReadonlyArray<readonly string[]> = [
		['<script lang="ts">', 'const a = 1'],
		['<script lang="ts">', '/* open comment'],
		['<script lang="ts">', 'const a = `open string'],
		['<script lang="ts"'],
		['<template>', '<div class="open'],
		['<template>', '<p>{ open'],
		['<style>', 'a {'],
		['<!-- open comment'],
		[],
	]
	for (const content of unfinished) {
		for (const fence of ['```', '~~~']) {
			const tokens = tokenize(grammar, [`${fence}meeko`, ...content, fence, '# Title'])
			const after = tokens.filter((token) => token.line === content.length + 2)
			assert.deepEqual(
				after.map((token) => token.scopes),
				[['text.html.markdown', 'markup.heading.markdown']],
				`${fence} after ${JSON.stringify(content)}`,
			)
		}
	}
})

test('a meeko block inside an indented list item ends with its fence', async () => {
	const grammar = await load()
	const tokens = tokenize(grammar, ['- item', '  - nested', '', '      ```meeko', '      <script lang="ts">', '      const a = 1', '      ```', '', '# Title'])
	assert.ok(has(tokens, 5, 'const', 'keyword.control.ts') && has(tokens, 5, 'const', block))
	assert.ok(!tokens.some((token) => token.line > 6 && isMeeko(token)))
	assert.ok(has(tokens, 8, '# Title', 'markup.heading.markdown'))
})

test('other blocks, inline text and comments are not colored as Meeko', async () => {
	const grammar = await load()
	for (const lines of [
		['```vue', '<template>', '```'],
		['```meekox', '<template>', '```'],
		['````md', '```meeko', '<template>', '```', '````'],
		['<!--', '```meeko', '-->'],
		['Use ```meeko``` blocks.'],
	]) {
		assert.ok(!tokenize(grammar, lines).some(isMeeko), lines[0])
	}
})

test('reactive names have in a meeko block the scopes they have in a .meeko file', async () => {
	const lines = ['<script lang="ts">', 'const count = signal(0)', 'count.value++', '</script>', '<template><p>{count.value++}</p></template>']
	const file = tokenize(await loadMeekoGrammar((scope) => embeddedGrammars.get(scope)), lines)
	const markdown = tokenize(await load(), ['```meeko', ...lines, '```']).filter((token) => token.line > 0 && token.line <= lines.length)
	const below = (tokens: Token[], root: string) => tokens.map((token) => [token.text, token.scopes.slice(token.scopes.indexOf(root) + 1)])
	assert.deepEqual(below(markdown, block), below(file, 'source.meeko'))
	assert.ok(has(file, 1, 'count', 'support.class.component.signal.meeko') && has(file, 2, 'value', 'keyword.control.write.meeko'))
})

test('reactive names of another Markdown block keep their colors', async () => {
	const tokens = tokenize(await load(), ['```ts', 'const count = signal(0)', 'count.value++', '```'])
	assert.ok(!tokens.some(isMeeko))
})
