import type { DevelopmentServerRecord } from '@meekojs/meeko/vscode'

import { t } from '../../shared/l10n'
import { asRecord } from '../../shared/values'

/** Descriptores del puente: cada `meeko dev` en marcha escribe el suyo, con su puerto en el nombre. */
export const bridgeDescriptorGlob = '**/.meeko/dev/editor-bridge-*.json'

/** Registro de cada `meeko dev` en marcha: `.meeko/dev/server.json` del proyecto que sirve. */
export const devServerRecordGlob = '**/.meeko/dev/server.json'

/** Las carpetas de un proyecto donde escribe `meeko dev`: `.meeko/` y su `dev/`. */
export const devDirectoryGlob = '**/{.meeko,.meeko/dev}'

/** `true` si ninguna carpeta de la ruta es de un paquete instalado o del `.meeko/` de otro proyecto. */
const isWorkspaceProject = (segments: readonly string[]): boolean => !segments.some((segment) => segment === 'node_modules' || segment === '.meeko')

/**
 * `true` si `path`, relativa a la carpeta del workspace, es un archivo de `.meeko/dev/` de un proyecto
 * del workspace y su nombre cumple `name`. Se descartan los de paquetes en `node_modules` (un paquete
 * enlazado con `link:` y sus proyectos temporales) y los de proyectos dentro del `.meeko/` de otro
 * (proyectos temporales de herramientas y pruebas): sus valores no son del código del workspace.
 */
function isWorkspaceDevFile(path: string, name: RegExp): boolean {
	const segments = path.split(/[\\/]/).filter(Boolean)
	if (!name.test(segments.at(-1) ?? '') || segments.at(-2) !== 'dev' || segments.at(-3) !== '.meeko') return false
	return isWorkspaceProject(segments.slice(0, -3))
}

/** `true` si la ruta, relativa a la carpeta del workspace, es la carpeta `.meeko` de uno de sus proyectos. */
export function isWorkspaceMeekoDirectory(path: string): boolean {
	const segments = path.split(/[\\/]/).filter(Boolean)
	return segments.at(-1) === '.meeko' && isWorkspaceProject(segments.slice(0, -1))
}

/** `true` si la ruta, relativa a la carpeta del workspace, es un descriptor del puente de uno de sus proyectos. */
export function isWorkspaceBridgeDescriptor(path: string): boolean {
	return isWorkspaceDevFile(path, /^editor-bridge-\d+\.json$/)
}

/** `true` si la ruta, relativa a la carpeta del workspace, es el registro de `meeko dev` de uno de sus proyectos. */
export function isWorkspaceDevServerRecord(path: string): boolean {
	return isWorkspaceDevFile(path, /^server\.json$/)
}

/** `meeko dev` en marcha que no publica valores en vivo, con el motivo que escribió. */
export interface BridgeOff {
	pid: number
	reason: string
}

/**
 * Lee `.meeko/dev/server.json` y devuelve el `meeko dev` sin puente que registra (`editorBridge:
 * false`, desde Meeko 1.7.1), o `undefined` si el registro no es válido o el servidor tiene puente.
 * No comprueba si el proceso sigue vivo.
 */
export function bridgeOffFromRecord(text: string): BridgeOff | undefined {
	let record: Partial<DevelopmentServerRecord> | undefined
	try {
		record = asRecord(JSON.parse(text))
	} catch {
		return undefined
	}
	if (record?.pid === undefined || !Number.isSafeInteger(record.pid) || record.pid <= 0 || record.editorBridge !== false) return undefined
	return { pid: record.pid, reason: typeof record.editorBridgeReason === 'string' && record.editorBridgeReason ? record.editorBridgeReason : t('no reason recorded') }
}
