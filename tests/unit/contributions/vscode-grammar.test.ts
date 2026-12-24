import assert from 'node:assert/strict'
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

import { loadMarkdownGrammar, loadMeekoGrammar, readGrammar, tokenize } from '../../support/grammar.ts'

/** Gramáticas de VS Code que incluye la de Meeko, relativas a su carpeta `extensions`. */
const installedGrammars: Readonly<Record<string, string>> = {
	'source.ts': 'typescript-basics/syntaxes/TypeScript.tmLanguage.json',
	'text.html.basic': 'html/syntaxes/html.tmLanguage.json',
	'source.css': 'css/syntaxes/css.tmLanguage.json',
	'text.html.markdown': 'markdown-basics/syntaxes/markdown.tmLanguage.json',
}

/** Installed Code builds can keep their resources under a versioned directory. */
function editorRoot(): string | undefined {
	const local = process.env['LOCALAPPDATA']
	// From WSL the editor is the Windows installation, under /mnt/c/Users/<user>/AppData/Local.
	const windowsUsers = process.platform === 'linux' && existsSync('/mnt/c/Users') ? readdirSync('/mnt/c/Users').map((user) => join('/mnt/c/Users', user, 'AppData', 'Local')) : []
	const installations = [local, ...windowsUsers].flatMap((folder) => (folder ? [join(folder, 'Programs', 'Microsoft VS Code')] : []))
	const candidates = [
		process.env['MEEKO_VSCODE_APP_ROOT'],
		...installations.flatMap((installation) => [
			join(installation, 'resources', 'app'),
			...(existsSync(installation)
				? readdirSync(installation, { withFileTypes: true })
						.filter((item) => item.isDirectory())
						.map((item) => join(installation, item.name, 'resources', 'app'))
				: []),
		]),
		'/usr/share/code/resources/app',
		'/Applications/Visual Studio Code.app/Contents/Resources/app',
	]
	return candidates.find((candidate) => candidate && existsSync(join(candidate, 'extensions', 'typescript-basics', 'syntaxes', 'TypeScript.tmLanguage.json')))
}

const app = editorRoot()
const installedGrammar = (scope: string) => {
	const path = installedGrammars[scope]
	return path ? readGrammar(join(app!, 'extensions', path)) : undefined
}
const loadInstalledGrammar = () => loadMeekoGrammar(installedGrammar)

test('the installed VS Code grammar keeps arrows and nested template expressions in TypeScript', { skip: !app }, async () => {
	const grammar = await loadInstalledGrammar()
	const lines = [
		'<script lang="ts">',
		'const f = () => props.value;',
		"const nested = { value: { name: 'Ada' } };",
		'</script>',
		'<template>',
		'<pre>{{nested.value.name}}</pre>',
		'<p>{({ id: 1 }).id}</p>',
		'</template>',
	]
	const tokens = tokenize(grammar, lines)
	const arrow = tokens.find((token) => token.text === '=>')
	assert.ok(arrow, `=> must be one token: ${JSON.stringify(tokens.filter((token) => token.text.includes('=')))}`)
	assert.ok(arrow.scopes.includes('meta.embedded.block.typescript'))
	assert.ok(
		arrow.scopes.some((scope) => scope === 'keyword.operator.assignment.ts' || scope === 'storage.type.function.arrow.ts'),
		JSON.stringify(arrow.scopes),
	)
	assert.ok(tokens.some((token) => token.text.includes('nested') && token.scopes.includes('meta.embedded.inline.typescript')))
	assert.ok(tokens.some((token) => token.text.includes('id') && token.scopes.includes('meta.embedded.inline.typescript')))
})

test('with the installed VS Code grammar, reactive declarations keep the rest of the TypeScript statement', { skip: !app }, async () => {
	const grammar = await loadInstalledGrammar()
	const lines = ['<script lang="ts">', 'const count = signal<number>(0);', 'const typed: Signal<number> = signal(1);', 'function reset() { count.value = 0 }', '</script>']
	const tokens = tokenize(grammar, lines)
	const scopesOf = (text: string) => tokens.find((token) => token.text === text)?.scopes ?? []
	assert.ok(scopesOf('count').includes('support.class.component.signal.meeko'), JSON.stringify(scopesOf('count')))
	assert.ok(scopesOf('signal').includes('entity.name.function.ts'), 'the call keeps its TypeScript scope')
	assert.ok(scopesOf('number').includes('support.type.primitive.ts'), 'the type argument keeps its TypeScript scope')
	// With a type annotation the name is left to TypeScript, so the type is not read as the variable.
	assert.ok(!scopesOf('typed').includes('support.class.component.signal.meeko'))
	assert.ok(scopesOf('Signal').includes('entity.name.type.ts'), JSON.stringify(scopesOf('Signal')))
	assert.ok(tokens.some((token) => token.text === 'value' && token.scopes.includes('keyword.control.write.meeko')))
	assert.ok(scopesOf('reset').includes('entity.name.function.ts'), 'the statements after the declarations keep their scopes')
})

test('with the installed VS Code grammar, a script tag split over several lines keeps its attributes and TypeScript body', { skip: !app }, async () => {
	const grammar = await loadInstalledGrammar()
	// Prettier writes one attribute per line, so the opening tag spans several lines.
	const lines = ['<script', '\tserver', '\tlang="ts"', '>', "\timport { loadContact } from './contact'", '\texport const contact = await loadContact()', '</script>', '<template><p>ok</p></template>']
	const tokens = tokenize(grammar, lines).map((token) => ({ ...token, text: token.text.trim() }))
	const scopesOf = (text: string) => tokens.find((token) => token.text === text)?.scopes ?? []
	assert.ok(scopesOf('server').includes('entity.other.attribute-name.meeko'), JSON.stringify(scopesOf('server')))
	assert.ok(scopesOf('lang').includes('entity.other.attribute-name.meeko'), JSON.stringify(scopesOf('lang')))
	assert.ok(!scopesOf('server').includes('meta.embedded.block.typescript'), 'the attributes are not TypeScript')
	// The opening tag is HTML for the editor, like the one of <template> and <style>: the root snippets are not offered among its attributes.
	assert.ok(scopesOf('server').includes('meta.embedded.block.html'), JSON.stringify(scopesOf('server')))
	assert.ok(scopesOf('lang').includes('meta.embedded.block.html'), JSON.stringify(scopesOf('lang')))
	assert.ok(scopesOf('import').includes('meta.embedded.block.typescript'), JSON.stringify(scopesOf('import')))
	assert.ok(scopesOf('import').includes('keyword.control.import.ts'), JSON.stringify(scopesOf('import')))
	assert.ok(scopesOf('await').includes('keyword.control.flow.ts'), JSON.stringify(scopesOf('await')))
	// The section closes: the template after it is not TypeScript.
	assert.ok(!scopesOf('ok').includes('meta.embedded.block.typescript'), JSON.stringify(scopesOf('ok')))
})

for (const [name, lines] of Object.entries({
	'a type assertion': ['<UIIcon bind:name="item.icon as IconName" />'],
	satisfies: ['<UIIcon bind:name="item.icon satisfies IconName" />'],
	'single quotes': ["<UIIcon bind:name='item.icon as IconName' />"],
	'an HTML tag': ['<input model="query as IconName">'],
	'a custom element': ['<x-icon bind:name="item.icon as IconName"></x-icon>'],
	html: ['<p html="item.icon as IconName"></p>'],
	'<render>': ['<render snippet="icon" args="item.icon as IconName" />'],
	'<MeekoAwait>': ['<MeekoAwait for="item.icon as IconName"></MeekoAwait>'],
	'a value over several lines': ['<UIIcon', '\tbind:name="pick(', '\t\titem.icon', '\t) as IconName"', '/>'],
})) {
	test(`with the installed VS Code grammar, a type at the end of an attribute value does not swallow its closing quote: ${name}`, { skip: !app }, async () => {
		const tokens = tokenize(await loadInstalledGrammar(), ['<template>', ...lines, '<em class="later">after</em>', '</template>'])
		const scopesOf = (text: string) => tokens.find((token) => token.text === text)?.scopes ?? []
		assert.ok(scopesOf('IconName').includes('entity.name.type.ts'), JSON.stringify(scopesOf('IconName')))
		assert.ok(scopesOf('em').includes('entity.name.tag.html'), JSON.stringify(scopesOf('em')))
		assert.ok(!scopesOf('after').includes('meta.embedded.inline.typescript'), JSON.stringify(scopesOf('after')))
	})
}

test('in the installed Markdown grammar an unfinished meeko block ends at its fence', { skip: !app }, async () => {
	const grammar = await loadMarkdownGrammar(installedGrammar)
	const lines = ['- item', '', '  ```meeko {2} title="x"', '  <script lang="ts">', '  const a = `open', '  ```', '', '~~~meeko', '<template>', '<div class="open', '~~~', '', '# Title']
	const tokens = tokenize(grammar, lines)
	assert.ok(
		tokens.some((token) => token.line === 4 && token.text === 'const' && token.scopes.includes('meta.embedded.block.typescript')),
		'TypeScript inside a list item',
	)
	assert.ok(
		tokens.some((token) => token.line === 9 && token.text === 'div' && token.scopes.includes('entity.name.tag.html')),
		'template markup',
	)
	const title = tokens.filter((token) => token.line === 12)
	assert.ok(title.length > 0 && title.every((token) => token.scopes.includes('markup.heading.markdown') && !token.scopes.includes('markup.fenced_code.block.markdown')), 'Markdown after the blocks')
})
