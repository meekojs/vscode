/** Dónde se ejecutan las líneas de un `.meeko`, según el servidor de lenguaje. */
export type ExecutionZoneKind = 'browser' | 'server' | 'shared'

/** Zona de la respuesta de `meeko/executionZones`. */
export interface ExecutionZoneItem {
	readonly detail: string
	readonly kind: ExecutionZoneKind
	readonly label: string
	readonly range: { readonly end: { readonly character: number; readonly line: number }; readonly start: { readonly character: number; readonly line: number } }
	readonly reason: string
}

/** Tipos de zona, en el orden en que se decoran. */
export const executionZoneKinds: readonly ExecutionZoneKind[] = ['server', 'shared', 'browser']

/** Lo que el cálculo de rangos necesita saber del documento: cuántas líneas tiene y cuánto mide cada una. */
export interface ZoneDocumentLines {
	readonly lineCount: number
	/** Longitud de la línea `line` (base cero), sin el salto de línea. */
	lineLength(line: number): number
}

/** Rango de una decoración de zona; `hover` sólo acompaña a la primera línea de la zona. */
export interface ZoneDecorationRange {
	readonly endCharacter: number
	readonly endLine: number
	/** Explicación en Markdown de la zona. */
	readonly hover?: string
	readonly startCharacter: number
	readonly startLine: number
}

/** Texto en Markdown que explica una zona al pasar el cursor por su primera línea. */
export function zoneHover(zone: Pick<ExecutionZoneItem, 'detail' | 'label'>): string {
	return `**${zone.label}** · ${zone.detail}`
}

/**
 * Calcula los rangos de decoración de las zonas de un tipo. Cada zona se recorta a las líneas del
 * documento y produce un rango para su primera línea, con la explicación, y otro sin ella para el
 * resto: así el hover no se repite en cada línea de la zona.
 */
export function zoneDecorationRanges(zones: readonly ExecutionZoneItem[], kind: ExecutionZoneKind, document: ZoneDocumentLines): ZoneDecorationRange[] {
	return zones
		.filter((zone) => zone.kind === kind)
		.flatMap((zone): ZoneDecorationRange[] => {
			const last = Math.min(zone.range.end.line, document.lineCount - 1)
			const first = Math.min(zone.range.start.line, last)
			const ranges: ZoneDecorationRange[] = [{ endCharacter: document.lineLength(first), endLine: first, hover: zoneHover(zone), startCharacter: 0, startLine: first }]
			if (last > first) ranges.push({ endCharacter: document.lineLength(last), endLine: last, startCharacter: 0, startLine: first + 1 })
			return ranges
		})
}
