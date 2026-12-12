// Empaqueta la extensión en un VSIX por plataforma, con el ejecutable nativo de TypeScript 7 de
// su destino. Uso: node scripts/package-vsix.ts [--target <os-cpu>] [--skip-build]
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'

import type { Target } from './lib/targets.ts'

import { resolveManifestVersions } from './lib/manifest-versions.ts'
import { run, runMain, StepError, withTemporaryDirectory } from './lib/process.ts'
import { extensionManifest, projectRoot, readJson } from './lib/project.ts'
import { hostTarget, parseTarget, vsixPath } from './lib/targets.ts'
import { setExecutable, zipEntries } from './lib/vsix-archive.ts'

/** Lo que se copia a la carpeta aislada que empaqueta vsce: vsce sólo ve esa carpeta. */
export const stagedFiles = ['package.json', 'package.nls.json', 'package.nls.es.json', 'README.md', 'CHANGELOG.md', 'language-configuration.json', '.vscodeignore']
export const stagedFolders = ['dist', 'l10n', 'syntaxes', 'icons', 'snippets']
const vsce = '@vscode/vsce@4.1.0'

/** Una dependencia instalada en el repositorio. */
interface InstalledPackage {
	readonly name: string
	readonly version: string
	readonly optionalDependencies?: Readonly<Record<string, string>>
}

/** Lee el manifiesto de una dependencia instalada. */
function installedPackage(name: string): InstalledPackage {
	const path = join(projectRoot, 'node_modules', name, 'package.json')
	if (!existsSync(path)) throw new StepError(`No se puede resolver la versión de ${name}: falta ${path}. Ejecuta pnpm install.`)
	return readJson<InstalledPackage>(path)
}

/** El ejecutable nativo de TypeScript 7 de un destino. */
function nativeTypescript(target: Target): { readonly windows: boolean; readonly packageName: string; readonly executable: string } {
	const windows = target.startsWith('win32-')
	return { windows, packageName: `typescript-${target}`, executable: windows ? 'tsc.exe' : 'tsc' }
}

/** Copia a `staging` lo que ve vsce, con las versiones de las dependencias que fijó el lockfile. */
function stageExtension(staging: string): void {
	for (const name of [...stagedFiles, 'LICENSE']) cpSync(join(projectRoot, name), join(staging, name))
	for (const name of stagedFolders) cpSync(join(projectRoot, name), join(staging, name), { recursive: true })
	// npm no entiende `catalog:` de pnpm: el manifiesto aislado usa las versiones que fijó el lockfile.
	// Las dependencias de desarrollo no entran en el VSIX: sin ellas npm no las resuelve.
	const staged = readJson<Record<string, unknown>>(join(staging, 'package.json'))
	delete staged['devDependencies']
	resolveManifestVersions(staged, (name) => {
		const resolved = installedPackage(name)
		// Un alias del catálogo (`npm:otro@x`) se instala con el nombre del paquete real.
		return resolved.name === name ? resolved.version : `npm:${resolved.name}@${resolved.version}`
	})
	writeFileSync(join(staging, 'package.json'), `${JSON.stringify(staged, null, '\t')}\n`)
}

/** Instala las dependencias de producción en `staging` y comprueba que sólo trae el ejecutable nativo del destino. */
function installDependencies(staging: string, target: Target): void {
	const [os, cpu] = target.split('-')
	const { packageName, executable } = nativeTypescript(target)
	run('npm', ['install', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund', `--os=${os}`, `--cpu=${cpu}`], { cwd: staging, failure: 'Falló la instalación aislada de TypeScript.' })
	const scope = join(staging, 'node_modules/@typescript')
	if (!existsSync(join(scope, packageName, 'lib', executable))) throw new StepError(`Falta el ejecutable nativo de TypeScript para ${target} en el paquete aislado.`)
	const natives = readdirSync(scope).filter((name) => /^typescript-(?:win32|linux|darwin)-/.test(name))
	if (natives.length !== 1 || natives[0] !== packageName) throw new StepError(`El paquete aislado contiene binarios nativos inesperados: ${natives.join(', ')}.`)
}

/** Marca el ejecutable nativo y comprueba que el VSIX contiene todo lo que necesita y un único binario. */
function finishVsix(path: string, target: Target): void {
	const { windows, packageName, executable } = nativeTypescript(target)
	const binaryEntry = `extension/node_modules/@typescript/${packageName}/lib/${executable}`
	const archive = readFileSync(path)
	if (!windows) {
		setExecutable(archive, binaryEntry)
		writeFileSync(path, archive)
	}
	const entries = new Map(zipEntries(archive).map((entry) => [entry.name, entry]))
	const binary = entries.get(binaryEntry)
	if (!binary) throw new StepError(`El VSIX no contiene ${binaryEntry}.`)
	if (!windows && binary.mode !== 0o755) throw new StepError(`El ejecutable de ${target} carece del modo 0755.`)
	const natives = [...entries.keys()].filter((name) => /^extension\/node_modules\/@typescript\/typescript-(?:win32|linux|darwin)-[^/]+\/lib\/tsc(?:\.exe)?$/.test(name))
	if (natives.length !== 1) throw new StepError(`El VSIX contiene ${natives.length} ejecutables nativos de TypeScript; se esperaba uno.`)
	// vsce no comprueba las rutas que declara `contributes`: sin esto, un archivo olvidado sólo se nota en el editor.
	const { grammars = [], snippets = [], languages = [] } = extensionManifest().contributes
	for (const path of [...grammars, ...snippets].map((item) => item.path).concat(languages.flatMap((item) => item.configuration ?? []))) {
		const entry = `extension/${path.replace(/^\.\//, '')}`
		if (!entries.has(entry)) throw new StepError(`El VSIX no contiene ${entry}, que declara contributes.`)
	}
	// Sin las traducciones VS Code muestra las `%claves%` del manifiesto o sólo el inglés.
	for (const path of [...stagedFiles.filter((name) => name.startsWith('package.nls.')), ...readdirSync(join(projectRoot, 'l10n')).map((name) => `l10n/${name}`)]) {
		if (!entries.has(`extension/${path}`)) throw new StepError(`El VSIX no contiene extension/${path}, que necesita la localización.`)
	}
}

/**
 * Construye `artifacts/<nombre>-<versión>-<destino>.vsix`.
 * @param options Destino (el del equipo por defecto) y si se reutiliza `dist/`.
 * @returns Ruta del VSIX.
 */
export async function packageVsix({ target = hostTarget(), skipBuild = false }: { readonly target?: Target; readonly skipBuild?: boolean } = {}): Promise<string> {
	const typescript = installedPackage('typescript')
	if (!(`@typescript/${nativeTypescript(target).packageName}` in (typescript.optionalDependencies ?? {}))) {
		throw new StepError(`TypeScript ${typescript.version} no distribuye el binario nativo para ${target}.`)
	}
	if (!skipBuild) {
		run('pnpm', ['run', 'check'], { cwd: projectRoot, failure: 'Falló la comprobación de tipos.' })
		run('pnpm', ['run', 'build'], { cwd: projectRoot, failure: 'Falló la compilación de la extensión.' })
	}
	for (const entry of ['dist/extension.js', 'dist/server.js']) {
		if (!existsSync(join(projectRoot, entry))) throw new StepError(`Falta ${entry}; ejecuta check y build antes de usar --skip-build.`)
	}
	const output = vsixPath(target)
	// Fuera del repositorio: el TypeScript que instala npm no debe resolver nada del workspace.
	await withTemporaryDirectory({ prefix: 'meeko-vsix-', base: tmpdir() }, (staging) => {
		stageExtension(staging)
		installDependencies(staging, target)
		mkdirSync(join(projectRoot, 'artifacts'), { recursive: true })
		run('npm', ['exec', '--yes', `--package=${vsce}`, '--', 'vsce', 'package', '--target', target, '--allow-missing-repository', '--out', output], { cwd: staging, failure: 'Falló la creación del VSIX.' })
		finishVsix(output, target)
	})
	return output
}

if (import.meta.main) {
	await runMain(async () => {
		const { values } = parseArgs({ options: { target: { type: 'string' }, 'skip-build': { type: 'boolean' } } })
		console.log(await packageVsix({ ...(values.target ? { target: parseTarget(values.target) } : {}), skipBuild: values['skip-build'] === true }))
	})
}
