import type { IGrammar, IRawGrammar } from 'vscode-textmate'

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import oniguruma from 'vscode-oniguruma'
import textmate from 'vscode-textmate'

import { projectRoot } from '../../scripts/lib/project.ts'

const { createOnigScanner, createOnigString, loadWASM } = oniguruma
const { parseRawGrammar, Registry } = textmate

const meekoGrammar = join(projectRoot, 'syntaxes/meeko.tmLanguage.json')
/** Las inyecciones en Markdown que declara package.json. */
const markdownInjections: Readonly<Record<string, string>> = {
	'markdown.meeko.codeblock': join(projectRoot, 'syntaxes/markdown-meeko.json'),
	'markdown.meeko.reactive': join(projectRoot, 'syntaxes/markdown-meeko-reactive.json'),
}
const onigLib = loadWASM(readFileSync(createRequire(import.meta.url).resolve('vscode-oniguruma/release/onig.wasm'))).then(() => ({ createOnigScanner, createOnigString }))

/** Carga la gramática de Meeko con las gramáticas de TypeScript, HTML y CSS que devuelve `embedded`. */
export async function loadMeekoGrammar(embedded: (scope: string) => IRawGrammar | undefined): Promise<IGrammar> {
	const registry = new Registry({
		onigLib,
		loadGrammar: (scope) => Promise.resolve(scope === 'source.meeko' ? readGrammar(meekoGrammar) : (embedded(scope) ?? null)),
	})
	const grammar = await registry.loadGrammarWithConfiguration('source.meeko', 1, {
		embeddedLanguages: { 'meta.embedded.block.typescript': 2, 'meta.embedded.inline.typescript': 2, 'meta.embedded.block.html': 3, 'meta.embedded.block.css': 4 },
	})
	assert.ok(grammar)
	return grammar
}

/** Carga una gramática de Markdown con las inyecciones de los bloques ```meeko, como hace VS Code. */
export async function loadMarkdownGrammar(embedded: (scope: string) => IRawGrammar | undefined): Promise<IGrammar> {
	const grammars: Readonly<Record<string, string>> = { 'source.meeko': meekoGrammar, ...markdownInjections }
	const registry = new Registry({
		onigLib,
		loadGrammar: (scope) => Promise.resolve(grammars[scope] ? readGrammar(grammars[scope]) : (embedded(scope) ?? null)),
		getInjections: (scope) => (scope === 'text.html.markdown' ? Object.keys(markdownInjections) : undefined),
	})
	const grammar = await registry.loadGrammar('text.html.markdown')
	assert.ok(grammar)
	return grammar
}

/** Lee una gramática de un archivo. */
export function readGrammar(path: string): IRawGrammar {
	return parseRawGrammar(readFileSync(path, 'utf8'), path)
}

/** Un trozo de texto con sus ámbitos. */
export interface Token {
	/** Índice de su línea. */
	readonly line: number
	readonly text: string
	readonly scopes: readonly string[]
}

/** Divide las líneas en tokens, en orden. */
export function tokenize(grammar: IGrammar, lines: readonly string[]): Token[] {
	let state: Parameters<IGrammar['tokenizeLine']>[1] = null
	return lines.flatMap((line, index) => {
		const result = grammar.tokenizeLine(line, state)
		state = result.ruleStack
		return result.tokens.map((token) => ({ line: index, text: line.slice(token.startIndex, token.endIndex), scopes: token.scopes }))
	})
}
