import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

import { t } from '../shared/l10n'

/** Servidor de lenguaje elegido para un workspace. */
export interface ResolvedLanguageServer {
	/** Módulo Node que arranca el servidor. */
	readonly module: string
	/** Motivo por el que se recurrió al servidor incluido, si lo hay. */
	readonly reason?: string
	/** `workspace` si es el de `node_modules/@meekojs/meeko` del proyecto; `bundled` si es el incluido. */
	readonly source: 'bundled' | 'workspace'
	/** Versión del paquete Meeko del proyecto cuando se usa su servidor. */
	readonly version?: string
}

export interface LanguageServerSearch {
	/** Ruta del servidor incluido en la extensión. */
	readonly bundled: string
	/** Carpetas del workspace, en orden de preferencia. */
	readonly folders: readonly string[]
	/** `false` en workspaces no confiables: nunca se ejecuta código del proyecto. */
	readonly preferWorkspace: boolean
}

interface PackageManifest {
	readonly bin?: Readonly<Record<string, string>> | string
	readonly version?: string
}

/**
 * Prefiere el servidor del paquete `@meekojs/meeko` instalado en el proyecto, para que el
 * editor use la misma versión que el compilador, y recurre al servidor incluido si no existe
 * o es anterior a `meeko-language-server`.
 */
export function resolveLanguageServer(search: LanguageServerSearch): ResolvedLanguageServer {
	const bundled = (reason: string): ResolvedLanguageServer => ({ module: search.bundled, reason, source: 'bundled' })
	if (!search.preferWorkspace) return bundled(t('the workspace is not trusted or the workspace server is disabled'))
	let outdated: string | undefined
	for (const folder of search.folders) {
		let directory = resolve(folder)
		for (;;) {
			const manifestPath = join(directory, 'node_modules', '@meekojs', 'meeko', 'package.json')
			if (existsSync(manifestPath)) {
				let manifest: PackageManifest
				try {
					manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as PackageManifest
				} catch {
					manifest = {}
				}
				const bin = typeof manifest.bin === 'object' ? manifest.bin['meeko-language-server'] : undefined
				const module = bin ? resolve(dirname(manifestPath), bin) : undefined
				if (module && existsSync(module)) {
					return { module, source: 'workspace', ...(manifest.version ? { version: manifest.version } : {}) }
				}
				outdated ??= t('@meekojs/meeko {0} in {1} does not include a language server', manifest.version ?? t('(unknown version)'), dirname(manifestPath))
				break
			}
			const parent = dirname(directory)
			if (parent === directory) break
			directory = parent
		}
	}
	return bundled(outdated ?? t('the @meekojs/meeko package was not found in the workspace'))
}
