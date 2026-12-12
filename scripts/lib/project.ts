import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Raíz del repositorio. */
export const projectRoot = resolve(import.meta.dirname, '../..')

/** Lo que los scripts leen del manifiesto de la extensión. */
export interface ExtensionManifest {
	readonly name: string
	readonly publisher: string
	readonly version: string
	readonly contributes: {
		readonly grammars?: ReadonlyArray<{ readonly path: string }>
		readonly languages?: ReadonlyArray<{ readonly configuration?: string }>
		readonly snippets?: ReadonlyArray<{ readonly path: string }>
	}
}

/** Contenido de un archivo JSON propio o de un paquete instalado; quien llama conoce su forma. */
export function readJson<T>(path: string): T {
	return JSON.parse(readFileSync(path, 'utf8')) as T
}

/** El `package.json` de la extensión. */
export function extensionManifest(): ExtensionManifest {
	return readJson<ExtensionManifest>(join(projectRoot, 'package.json'))
}

/** El `@meekojs/meeko` instalado: no exporta su `package.json`, que está junto a `dist/`. */
export function installedMeeko(): { readonly version: string; readonly languageServer: string } {
	const dist = dirname(fileURLToPath(import.meta.resolve('@meekojs/meeko')))
	return { version: readJson<{ version: string }>(join(dist, '../package.json')).version, languageServer: join(dist, 'language-server/main.js') }
}
