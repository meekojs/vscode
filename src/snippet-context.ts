import { endsInLiteralOrComment, scanInterpolations, sectionAt, tagAt } from '@meekojs/meeko/vscode'

/** Bloque cuyo contenido admite fragmentos en una posición. */
export type SnippetContext = 'script' | 'template'

/** Los comentarios y las etiquetas pueden contener un `{` que no abre ninguna interpolación. */
const notTemplateText = /<!--[\s\S]*?-->|<[A-Za-z](?:[^>"']|"[^"]*"|'[^']*')*>/g

function acceptsTemplateSnippet(source: string, contentStart: number, offset: number): boolean {
	if (tagAt(source, offset)) return false
	const before = source.slice(contentStart, offset)
	// Un comentario o un nombre de etiqueta sin terminar: `<`, `<di`, `</di`.
	if (before.lastIndexOf('<!--') > before.lastIndexOf('-->') || /<\/?[^\s<>]*$/.test(before)) return false
	return scanInterpolations(before.replace(notTemplateText, ' ')).unterminated === undefined
}

function acceptsScriptSnippet(source: string, contentStart: number, offset: number): boolean {
	const before = source.slice(contentStart, offset)
	// `value.m`: se está escribiendo un miembro, y ahí no cabe una sentencia.
	return !/\.[^\S\r\n]*[\w$]*$/.test(before) && !endsInLiteralOrComment(before)
}

/**
 * Qué fragmentos de bloque admite una posición de un `.meeko`: los de script en el código de
 * `<script>` y `<script server>`, los de plantilla en el contenido de `<template>`, y ninguno en
 * `<style>`, en la raíz, en un comentario, en una cadena, en un valor de atributo, dentro de una
 * etiqueta ni en una expresión `{…}`. Lee sólo el texto: responde mientras el componente no compila.
 *
 * @example
 * snippetContextAt('<script lang="ts">\n\n</script>', 19) // 'script'
 * snippetContextAt('<style>\n\n</style>', 8) // undefined
 */
export function snippetContextAt(source: string, offset: number): SnippetContext | undefined {
	const section = sectionAt(source, offset)
	if (section?.name === 'script') return acceptsScriptSnippet(source, section.contentStart, offset) ? 'script' : undefined
	if (section?.name === 'template') return acceptsTemplateSnippet(source, section.contentStart, offset) ? 'template' : undefined
	return undefined
}
