// Empaqueta la extensión para este equipo y la instala en el VS Code local.
// Uso: node scripts/install-local.ts [--use-existing-vsix] [--code <cli>] [--target <os-cpu>] [--show-cli-deprecations]
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'

import { run, runMain, StepError } from './lib/process.ts'
import { extensionManifest, projectRoot } from './lib/project.ts'
import { hostTarget, parseTarget, vsixPath } from './lib/targets.ts'
import { codeCli } from './lib/vscode-cli.ts'
import { zipEntry } from './lib/vsix-archive.ts'
import { packageVsix } from './package-vsix.ts'

const grammarPath = 'syntaxes/meeko.tmLanguage.json'

/** JSON normalizado: el mismo contenido con otro formato no cuenta como diferencia. */
const normalized = (text: string): string => JSON.stringify(JSON.parse(text))

/** Entorno del CLI de VS Code; su petición a la galería aún usa `url.parse()` (microsoft/vscode#319867) y avisa de ello. */
function cliEnv(showDeprecations: boolean): NodeJS.ProcessEnv {
	if (showDeprecations) return process.env
	return { ...process.env, NODE_OPTIONS: [process.env['NODE_OPTIONS'], '--disable-warning=DEP0169'].filter(Boolean).join(' ') }
}

if (import.meta.main) {
	await runMain(async () => {
		const { values } = parseArgs({ options: { 'use-existing-vsix': { type: 'boolean' }, code: { type: 'string' }, target: { type: 'string' }, 'show-cli-deprecations': { type: 'boolean' } } })
		const cli = codeCli(values.code)
		if (!cli) throw new StepError(`No se encuentra el CLI de VS Code${values.code ? ` '${values.code}'` : ''}. Añade 'code' al PATH o indica --code <ruta>.`)
		const target = values.target ? parseTarget(values.target) : hostTarget()
		const reuse = values['use-existing-vsix'] === true
		const vsix = reuse ? vsixPath(target) : await packageVsix({ target })
		if (!existsSync(vsix)) throw new StepError(`No existe el VSIX: ${vsix}. Ejecuta el script sin --use-existing-vsix para generarlo.`)

		const packaged = zipEntry(readFileSync(vsix), `extension/${grammarPath}`)?.toString('utf8')
		if (!packaged) throw new StepError('El VSIX no contiene la gramática de Meeko.')
		if (!reuse && normalized(readFileSync(join(projectRoot, grammarPath), 'utf8')) !== normalized(packaged)) {
			throw new StepError('La gramática cambió durante el empaquetado. Guarda el archivo y vuelve a ejecutar el script.')
		}

		const { name, publisher, version } = extensionManifest()
		const id = `${publisher}.${name}`
		const env = cliEnv(values['show-cli-deprecations'] === true)
		run(cli, ['--install-extension', vsix, '--force'], { env, failure: 'Falló la instalación local en VS Code.' })
		const location = run(cli, ['--locate-extension', id], { env, capture: true, failure: 'No se puede localizar la extensión instalada.' }).trim().split(/\r?\n/).at(-1)
		if (!location) throw new StepError('No se puede localizar la extensión instalada.')
		const installedGrammar = join(location, grammarPath)
		if (!existsSync(installedGrammar)) throw new StepError('No se encuentra la gramática instalada.')
		if (normalized(readFileSync(installedGrammar, 'utf8')) !== normalized(packaged)) {
			throw new StepError('La gramática instalada no coincide con el VSIX. Revisa la instalación de VS Code.')
		}
		console.log(`Instalada ${id} ${version} (${target}) en ${location}.`)
		console.log('En VS Code ejecuta Developer: Reload Window para cargar los cambios.')
	})
}
