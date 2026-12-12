// Genera `dist/`: el cliente de VS Code y el servidor de lenguaje incluido. Uso: node scripts/build.ts [--watch]
import type { BuildOptions } from 'esbuild'

import { build, context } from 'esbuild'
import { parseArgs } from 'node:util'

import { runMain } from './lib/process.ts'
import { installedMeeko, projectRoot } from './lib/project.ts'

const common: BuildOptions = {
	absWorkingDir: projectRoot,
	bundle: true,
	platform: 'node',
	format: 'esm',
	// `engines.vscode` ^1.144.0: VS Code 1.144 trae Electron 43.8.3 (Node 24.22.0) y su servidor remoto, Node 24.22.1.
	target: 'node24',
	mainFields: ['module', 'main'],
	// Las dependencias CommonJS incluidas llaman a `require`. El import lleva otro nombre porque hay módulos del
	// servidor que ya importan `createRequire`, y dos declaraciones iguales en la raíz impiden cargar el archivo.
	banner: { js: "import { createRequire as __meekoCreateRequire } from 'node:module'; const require = __meekoCreateRequire(import.meta.url);" },
	sourcemap: true,
	logLevel: 'info',
}

/** El cliente de VS Code. */
const client: BuildOptions = {
	...common,
	entryPoints: ['src/extension.ts'],
	outfile: 'dist/extension.js',
	external: ['vscode'],
}

/**
 * El servidor de respaldo: el compilado del `@meekojs/meeko` instalado, para los workspaces que no lo
 * tienen. TypeScript sigue siendo una dependencia instalada, porque el servidor busca el `tsc` nativo
 * junto a este archivo. Prettier también: carga sus plugins desde sus propios archivos y da formato
 * cuando el workspace no tiene Prettier. Vite nunca se incluye: para ordenar las clases según la hoja
 * se carga el del proyecto y, sin él, sólo se normalizan.
 */
const server = (): BuildOptions => {
	const { version, languageServer } = installedMeeko()
	return {
		...common,
		entryPoints: [languageServer],
		outfile: 'dist/server.js',
		define: { __MEEKO_BUNDLED_VERSION__: JSON.stringify(version) },
		external: ['@typescript/typescript6', 'prettier', 'prettier/*', 'vite'],
	}
}

/** Compila los dos paquetes a la vez; con `watch`, los recompila al cambiar sus fuentes. */
async function buildAll(watch: boolean): Promise<void> {
	const bundles = [client, server()]
	if (!watch) {
		await Promise.all(bundles.map((options) => build(options)))
		return
	}
	const contexts = await Promise.all(bundles.map((options) => context(options)))
	await Promise.all(contexts.map((current) => current.watch()))
}

if (import.meta.main) {
	const { values } = parseArgs({ options: { watch: { type: 'boolean' } } })
	await runMain(() => buildAll(values.watch === true))
}
