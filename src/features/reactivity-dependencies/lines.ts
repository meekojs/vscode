/** Rango de LSP: líneas y columnas en base cero, con el final excluido. */
export interface ProtocolRange {
	readonly start: { readonly line: number; readonly character: number }
	readonly end: { readonly line: number; readonly character: number }
}

/** Respuesta de `meeko/reactivityDependencies` para el valor reactivo o el `effect` del cursor. */
export interface ReactivityDependencies {
	/** De qué depende. */
	readonly dependencies: readonly ProtocolRange[]
	/** Qué depende de él. */
	readonly dependents: readonly ProtocolRange[]
}

/** Líneas seguidas que se decoran juntas, ambas incluidas. */
export interface LineBlock {
	readonly first: number
	readonly last: number
}

/**
 * Las líneas que ocupan unos rangos, en bloques ordenados y sin repetir: dos valores de la misma línea
 * se decoran una sola vez. Las que ya no existen en el documento se descartan.
 *
 * @param ranges Rangos del servidor, en cualquier orden.
 * @param lineCount Número de líneas del documento.
 */
export function lineBlocks(ranges: readonly ProtocolRange[], lineCount: number): LineBlock[] {
	const blocks: { first: number; last: number }[] = []
	for (const { start, end } of [...ranges].sort((a, b) => a.start.line - b.start.line)) {
		// Un final en la columna 0 no incluye nada de esa línea.
		const last = Math.min(end.character === 0 && end.line > start.line ? end.line - 1 : end.line, lineCount - 1)
		if (start.line > last) continue
		const previous = blocks.at(-1)
		if (previous && start.line <= previous.last + 1) previous.last = Math.max(previous.last, last)
		else blocks.push({ first: start.line, last })
	}
	return blocks
}
