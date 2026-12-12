// Prueba el VSIX de este equipo en un entorno aislado: lo extrae, instala Meeko en un proyecto consumidor temporal y
// ejecuta las suites `language` y `snippets` en un VS Code real. Funciona en Windows, macOS y Linux.
// Uso: node tests/host/isolated.ts [--vscode-executable <ruta>]
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'

import { childEnv, run, runMain, shortTemporaryBase, StepError, withTemporaryDirectory } from '../../scripts/lib/process.ts'
import { installedMeeko, projectRoot } from '../../scripts/lib/project.ts'
import { hostTarget, vsixPath } from '../../scripts/lib/targets.ts'
import { findVSCode } from '../../scripts/lib/vscode-cli.ts'
import { extractVsix } from '../../scripts/lib/vsix-archive.ts'
import { writeProjects } from './projects.ts'

/** Cada suite abre una ventana de VS Code: el arranque y la descarga son lentos. */
const hostTimeout = 20 * 60_000

/**
 * Prepara el entorno aislado en `root` y ejecuta las suites.
 * @param root Directorio temporal propio.
 * @param vscodeExecutable Ejecutable indicado con `--vscode-executable`.
 */
function prepareAndRun(root: string, vscodeExecutable: string | undefined): void {
	const target = hostTarget()
	const vscode = findVSCode(vscodeExecutable)
	const vsix = vsixPath(target)
	if (!existsSync(vsix)) throw new StepError(`Primero genera el VSIX para ${target}: ${vsix}`)
	const { consumer, secondary, workspace } = writeProjects(root)
	extractVsix(readFileSync(vsix), join(root, 'vsix'))
	const extension = join(root, 'vsix/extension')
	if (!existsSync(join(extension, 'package.json'))) throw new StepError('El VSIX no contiene extension/package.json.')
	// El consumidor instala desde el registro la misma versión de @meekojs/meeko que usa la extensión.
	run('npm', ['install', '--prefix', consumer, '--ignore-scripts', '--no-audit', '--no-fund', `@meekojs/meeko@${installedMeeko().version}`], { failure: 'No se pudo instalar Meeko en el proyecto consumidor.' })

	// Sin límite de heap: run.ts sólo lanza VS Code (Electron), que rechaza NODE_OPTIONS.
	const env = childEnv(
		{
			MEEKO_HOST_VSCODE: vscode,
			MEEKO_HOST_EXTENSION: extension,
			MEEKO_HOST_CONSUMER: consumer,
			MEEKO_HOST_WORKSPACE: workspace,
			MEEKO_HOST_SECONDARY: secondary,
			MEEKO_HOST_DATA: join(root, 'user-data'),
		},
		process.env,
		false,
	)
	for (const suite of ['language', 'snippets']) {
		run(process.execPath, [join(import.meta.dirname, 'run.ts'), suite], { cwd: projectRoot, env, failure: `Falló la suite «${suite}» en VS Code.`, timeout: hostTimeout })
	}
}

await runMain(async () => {
	const { values } = parseArgs({ options: { 'vscode-executable': { type: 'string' } } })
	await withTemporaryDirectory({ prefix: 'meeko-host-', base: shortTemporaryBase() }, (root) => prepareAndRun(root, values['vscode-executable']))
})
