import type { EditorLiveAlias, EditorLiveSignal } from '@meekojs/meeko/vscode'

import type { BridgeOff } from './dev-files'

import { t } from '../../shared/l10n'
import { errorMessage } from '../../shared/values'

export type { EditorBridgeDescriptor, EditorBridgeEvent, EditorCommandResult, EditorLiveAlias, EditorLiveSignal } from '@meekojs/meeko/vscode'

/** Texto y tooltip de la barra de estado de «Meeko live». */
export interface LiveStatus {
	text: string
	tooltip: string
}

/**
 * Estado de «Meeko live» a partir de las URL conectadas, del número de descriptores conocidos y de
 * los `meeko dev` en marcha sin puente. Una conexión gana; sin ninguna, un `meeko dev` sin puente
 * explica por qué no hay valores en vivo en lugar de mostrar sólo «desconectado».
 */
export function liveStatus(connected: readonly string[], descriptors: number, off: readonly BridgeOff[]): LiveStatus {
	if (connected.length) return { text: t('$(pulse) Meeko live: connected'), tooltip: t('Live values from {0}. Click to reconnect.', connected.join(', ')) }
	if (off.length) {
		const servers = off.map((item) => `meeko dev (PID ${item.pid}): ${item.reason}`).join('\n')
		return {
			text: t('$(circle-slash) Meeko live: disabled in meeko dev'),
			tooltip: `${servers}\n\n${t('That meeko dev does not publish live values. MEEKO_EDITOR_BRIDGE=0 (in the environment or in the project .env file) disables the editor bridge: remove it and restart meeko dev. The bridge only starts when meeko dev listens on loopback or on all interfaces.')}`,
		}
	}
	return {
		text: t('$(debug-disconnect) Meeko live: disconnected'),
		tooltip: descriptors ? t('meeko dev is not responding. Click to reconnect.') : t('Start meeko dev to see signal values next to the code.'),
	}
}

/** Valores de una misma declaración de señal en todas las instancias montadas. */
export interface LiveGroup {
	name: string
	/** Línea y columna (desde 1) que publicó el navegador. */
	line: number
	column: number
	signals: EditorLiveSignal[]
}

/** Grupo situado en el texto actual del documento; `line` empieza en 0. */
export interface LivePlacement {
	group: LiveGroup
	line: number
}

/** Clave de comparación de rutas: barras `/` y, en sistemas sin distinción de mayúsculas, minúsculas. */
export function fileKey(path: string, caseInsensitive: boolean): string {
	const normalized = path.replaceAll('\\', '/')
	return caseInsensitive ? normalized.toLowerCase() : normalized
}

/** Agrupa por declaración las señales de `file`, con las instancias en orden estable. */
export function groupSignals(signals: Iterable<EditorLiveSignal>, file: string, caseInsensitive: boolean): LiveGroup[] {
	const key = fileKey(file, caseInsensitive)
	const groups = new Map<string, LiveGroup>()
	for (const signal of signals) {
		if (signal.line === undefined || signal.column === undefined || fileKey(signal.file, caseInsensitive) !== key) continue
		const id = `${signal.name}@${signal.line}:${signal.column}`
		let group = groups.get(id)
		if (!group) {
			group = { name: signal.name, line: signal.line, column: signal.column, signals: [] }
			groups.set(id, group)
		}
		group.signals.push(signal)
	}
	const order = (left: EditorLiveSignal, right: EditorLiveSignal): number => left.tab.localeCompare(right.tab, 'en', { numeric: true }) || left.instanceId.localeCompare(right.instanceId, 'en', { numeric: true })
	return [...groups.values()].map((group) => ({ ...group, signals: group.signals.sort(order) })).sort((left, right) => left.line - right.line || left.column - right.column)
}

function escapeRegExp(text: string): string {
	return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Sitúa cada grupo en el texto actual. Si el documento cambió desde la última compilación y
 * el nombre ya no está en la posición publicada, usa la declaración más cercana con ese nombre.
 */
export function placeGroups(groups: readonly LiveGroup[], lines: readonly string[]): LivePlacement[] {
	const placements: LivePlacement[] = []
	for (const group of groups) {
		const reported = group.line - 1
		const text = lines[reported]
		const word = new RegExp(`^${escapeRegExp(group.name)}(?![\\w$])`)
		if (text !== undefined && word.test(text.slice(group.column - 1))) {
			placements.push({ group, line: reported })
			continue
		}
		const declaration = new RegExp(`\\b(?:const|let|var|function)\\s+${escapeRegExp(group.name)}(?![\\w$])`)
		let best: number | undefined
		for (const [index, candidate] of lines.entries()) {
			if (!declaration.test(candidate)) continue
			if (best === undefined || Math.abs(index - reported) < Math.abs(best - reported)) best = index
		}
		if (best !== undefined) placements.push({ group, line: best })
	}
	return placements
}

/** El JSON de una señal con la sangría `indent`; tal como llegó si está recortado o no es JSON. */
function normalizedJson(signal: EditorLiveSignal, indent?: number): string {
	if (signal.truncated) return signal.json
	try {
		return JSON.stringify(JSON.parse(signal.json), null, indent)
	} catch {
		return signal.json
	}
}

/** JSON en una línea, recortado a `limit` caracteres. */
export function previewValue(signal: EditorLiveSignal, limit = 60): string {
	const compact = normalizedJson(signal).replace(/\s+/g, ' ')
	return compact.length > limit || signal.truncated ? `${compact.slice(0, limit - 1)}…` : compact
}

/**
 * Texto de la decoración al final de la línea: `count = 3`, `count = 3 · 3 instances` o, si la
 * señal es la del padre recibida con `defineModel`, `open = true (= dialogOpen)`.
 */
export function inlineText(group: LiveGroup, limit = 60): string {
	const first = group.signals[0]
	if (!first) return ''
	const count = group.signals.length
	const alias = first.alias ? ` (= ${first.alias.name})` : ''
	return `${group.name} = ${previewValue(first, limit)}${alias}${count > 1 ? ` · ${t('{0} instances', count)}` : ''}`
}

/** Nombre del archivo de una ruta con barras `/` o `\`. */
function baseName(path: string): string {
	return path.slice(Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1)
}

/** Longitud de la serie más larga de acentos graves: un delimitador mayor no se cierra desde el contenido. */
function longestBacktickRun(text: string): number {
	return Math.max(0, ...[...text.matchAll(/`+/g)].map((match) => match[0].length))
}

/** Código Markdown en línea que el contenido no puede cerrar. */
function inlineCode(text: string): string {
	const longest = longestBacktickRun(text)
	const marks = '`'.repeat(longest + 1)
	return longest ? `${marks} ${text} ${marks}` : `${marks}${text}${marks}`
}

/** Descripción de un alias para el hover: «alias of `dialogOpen` (lab.meeko:5)». */
export function aliasDescription(alias: EditorLiveAlias): string {
	const place = `${baseName(alias.file)}${alias.line === undefined ? '' : `:${alias.line}`}`
	return t('alias of {0} ({1})', inlineCode(alias.name), escapeMarkdown(place))
}

/** JSON con sangría para el hover; un valor recortado se muestra tal como llegó. */
export function formatValue(signal: EditorLiveSignal, limit = 4000): string {
	const text = normalizedJson(signal, 2)
	return text.length > limit ? `${text.slice(0, limit)}\n…` : signal.truncated ? `${text}…` : text
}

/** Bloque de código Markdown que no puede cerrarse desde el contenido. */
function fence(text: string, language: string): string {
	const marks = '`'.repeat(Math.max(3, longestBacktickRun(text) + 1))
	return `${marks}${language}\n${text}\n${marks}`
}

/** Texto Markdown que no interpreta el contenido como formato. */
function escapeMarkdown(text: string): string {
	return text.replace(/[\\`*_{}[\]()#+\-.!|<>]/g, '\\$&')
}

/**
 * Markdown del hover de un grupo: valor completo de cada instancia y, si se da `editLink`,
 * un enlace para editarlo.
 */
export function hoverMarkdown(group: LiveGroup, editLink?: (signal: EditorLiveSignal) => string, maxInstances = 10): string {
	const count = group.signals.length
	const parts = [`**Meeko live** · \`${group.name}\`${count > 1 ? ` · ${t('{0} instances', count)}` : ''}`]
	for (const signal of group.signals.slice(0, maxInstances)) {
		const header = `${escapeMarkdown(signal.component)} · ${escapeMarkdown(signal.instanceId)} · ${escapeMarkdown(signal.tab)}`
		const alias = signal.alias ? ` · ${aliasDescription(signal.alias)}` : ''
		const edit = editLink ? ` · [${t('Edit value')}](${editLink(signal)})` : ''
		parts.push(`${header}${alias}${edit}${signal.truncated ? ` · *${t('truncated')}*` : ''}\n\n${fence(formatValue(signal), 'json')}`)
	}
	if (count > maxInstances) parts.push(t('… and {0} more instances', count - maxInstances))
	return parts.join('\n\n')
}

export type ParsedValue = { ok: true; value: unknown } | { ok: false; error: string }

/** Valida el JSON que escribe el usuario para `setSignal`. */
export function parseEditedValue(text: string): ParsedValue {
	if (!text.trim()) return { ok: false, error: t('Enter a JSON value, for example 3, "text", true or null') }
	try {
		return { ok: true, value: JSON.parse(text) as unknown }
	} catch (error) {
		return { ok: false, error: t('Invalid JSON: {0}', errorMessage(error)) }
	}
}

/** Valor inicial del cuadro de edición: el JSON actual en una línea si es corto. */
export function editableValue(signal: EditorLiveSignal): string {
	return signal.truncated ? '' : normalizedJson(signal)
}
