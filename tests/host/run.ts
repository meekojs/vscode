// Ejecuta una suite de host en un VS Code real. Uso: node tests/host/run.ts <contract|css|language|snippets|untrusted|virtual>
// `MEEKO_HOST_VSCODE` elige el VS Code; sin él se usa la instalación habitual de Windows o la versión estable que
// descarga `@vscode/test-electron` en `.vscode-test/`. `MEEKO_HOST_EXTENSION` prueba un VSIX extraído en vez del
// repositorio. La suite `language` necesita el entorno que prepara `isolated.ts`.
import { downloadAndUnzipVSCode, runTests } from '@vscode/test-electron'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { childEnv, run, runMain, shortTemporaryBase, StepError, withTemporaryDirectory } from '../../scripts/lib/process.ts'
import { projectRoot } from '../../scripts/lib/project.ts'
import { findVSCode } from '../../scripts/lib/vscode-cli.ts'
import { writeFiles } from './files.ts'

/** Cada suite abre una ventana de VS Code: el arranque y la descarga son lentos. */
const suiteTimeout = 20 * 60_000

/** Lo que una suite abre en VS Code. */
interface Launch {
	/** Carpeta o archivo `.code-workspace`. */
	readonly workspace: string
	/** Perfil de VS Code; por defecto, uno vacío. */
	readonly userData?: string
	/** Variables que lee la suite. */
	readonly env?: Readonly<Record<string, string>>
}

interface Suite {
	/** Módulo de `tests/host/` que exporta `run`. */
	readonly entry: string
	/** Abre el workspace en modo restringido. */
	readonly restricted?: boolean
	/** Escribe los archivos de la suite en su directorio temporal. */
	prepare(root: string): Launch
}

/** Una variable que prepara `isolated.ts`. */
function required(name: string): string {
	const value = process.env[name]
	if (!value) throw new StepError(`Falta ${name}: esta suite se ejecuta con pnpm run test:host:isolated.`)
	return value
}

/** Una carpeta cuyo `@meekojs/meeko` es `contract-server.cjs`, que anuncia sus funciones según `version`. */
function contractFolder(folder: string, version: string): Record<string, string> {
	return {
		[`${folder}/package.json`]: '{"private":true,"type":"module"}\n',
		[`${folder}/shared.ts`]: 'export const shared = 1\nexport const copy = shared\n',
		[`${folder}/Card.meeko`]: '<script lang="ts">\nconst a = shared\nconst b = a\n</script>\n<template>{b}</template>\n',
		[`${folder}/node_modules/@meekojs/meeko/package.json`]: JSON.stringify({ name: '@meekojs/meeko', version, bin: { 'meeko-language-server': './dist/language-server/main.js' } }),
		[`${folder}/node_modules/@meekojs/meeko/dist/language-server/main.js`]: readFileSync(join(import.meta.dirname, 'contract-server.cjs'), 'utf8'),
	}
}

const suites: Readonly<Record<string, Suite>> = {
	contract: {
		entry: 'contract.cjs',
		prepare(root) {
			const workspace = writeFiles(join(root, 'workspace'), {
				...contractFolder('site', '99.0.0'),
				...contractFolder('site/nested', '99.0.0'),
				...contractFolder('old', '2.8.0'),
				'all.code-workspace': JSON.stringify({ folders: [{ path: 'site' }, { path: 'site/nested' }, { path: 'old' }] }),
			})
			return { workspace: join(workspace, 'all.code-workspace') }
		},
	},
	css: {
		entry: 'css.cjs',
		prepare(root) {
			const workspace = writeFiles(join(root, 'consumer'), {
				'package.json': '{"private":true,"type":"module"}\n',
				'meeko.config.ts': 'throw new Error("CSS must not execute config"); export default {}\n',
				// Ajustes de completado que ya no existen: la extensión no debe hacerles caso.
				'.vscode/settings.json': JSON.stringify({ 'meeko.languageServer.preferWorkspace': false, 'meeko.classes.completion': 'on', 'meeko.cssVariables.completion': true }),
				'app/styles/main.css': '@import "./tokens.css"; @import "./utilities/variant.css";\n',
				'app/styles/tokens.css': '@theme { --meeko-host-inverted: #123456; }\n',
				'app/styles/utilities/variant.css': '@utility inverted { color: var(--meeko-host-inverted); }\n',
				'app/components/Example.meeko': '<template><p class="" style="color: var(--meeko-host-inverted)">Example</p></template><style>.example { color: var(--meeko-host-inverted); }</style>\n',
			})
			return { workspace, env: { MEEKO_HOST_CONSUMER: workspace } }
		},
	},
	language: {
		entry: 'index.cjs',
		prepare: () => ({ workspace: process.env['MEEKO_HOST_WORKSPACE'] ?? required('MEEKO_HOST_CONSUMER'), userData: required('MEEKO_HOST_DATA') }),
	},
	snippets: {
		entry: 'snippets.cjs',
		prepare(root) {
			const userData = writeFiles(join(root, 'user-data'), {
				'User/settings.json': JSON.stringify({ 'editor.snippetSuggestions': 'inline', 'editor.tabCompletion': 'off' }),
				// Fragmentos propios del usuario, con prefijos parecidos a los de la extensión.
				'User/snippets/meeko.json': JSON.stringify({
					'User component': { prefix: 'mc', body: ['<template>user</template>'] },
					'User signal': { prefix: 'ms', body: ['user-signal'] },
				}),
				'User/snippets/script.code-snippets': JSON.stringify({ 'User script snippet': { scope: 'typescript', prefix: 'muser', body: ['user-script'] } }),
			})
			return { workspace: writeFiles(join(root, 'workspace'), {}), userData }
		},
	},
	untrusted: {
		entry: 'untrusted.cjs',
		restricted: true,
		prepare(root) {
			const userData = writeFiles(join(root, 'user-data'), {
				'User/settings.json': JSON.stringify({ 'security.workspace.trust.enabled': true, 'security.workspace.trust.startupPrompt': 'never', 'meeko.languageServer.preferWorkspace': true, 'meeko.live.enabled': true }),
			})
			const workspace = writeFiles(join(root, 'workspace'), {
				'Counter.meeko': '<script lang="ts">const count: number = "bad";</script><template><p>{count}</p></template>',
				'node_modules/@meekojs/meeko/package.json': JSON.stringify({ name: '@meekojs/meeko', version: '99.0.0-test', bin: { 'meeko-language-server': './dist/language-server/main.js' } }),
				'node_modules/@meekojs/meeko/dist/language-server/main.js': "throw new Error('Untrusted workspace server was started');\n",
			})
			return { workspace, userData }
		},
	},
	virtual: {
		entry: 'virtual.cjs',
		prepare: (root) => ({ workspace: writeFiles(join(root, 'workspace'), {}) }),
	},
}

/** Prepara y ejecuta una suite en `root`. */
async function runSuite(suite: Suite, root: string): Promise<void> {
	const { workspace, userData = join(root, 'user-data'), env = {} } = suite.prepare(root)
	const executable = process.env['MEEKO_HOST_VSCODE'] ?? (process.platform === 'win32' ? findVSCode() : undefined)
	const extension = process.env['MEEKO_HOST_EXTENSION'] ?? projectRoot
	const entry = join(import.meta.dirname, suite.entry)
	const launchArgs = [workspace, '--skip-welcome', '--disable-extensions', '--user-data-dir', userData, '--extensions-dir', join(root, 'extensions')]
	if (!suite.restricted) {
		await runTests({
			...(executable ? { vscodeExecutablePath: executable } : { version: 'stable' }),
			extensionDevelopmentPath: extension,
			extensionTestsPath: entry,
			extensionTestsEnv: env,
			launchArgs: [...launchArgs, '--disable-workspace-trust'],
		})
		return
	}
	// `@vscode/test-electron` siempre añade --disable-workspace-trust: el modo restringido se prueba con el CLI de VS Code.
	const args = [...launchArgs, '--no-sandbox', '--disable-gpu-sandbox', '--disable-updates', '--skip-release-notes', '--no-cached-data', `--extensionDevelopmentPath=${extension}`, `--extensionTestsPath=${entry}`]
	run(executable ?? (await downloadAndUnzipVSCode('stable')), args, { env: childEnv(env, process.env, false), failure: 'Falló la prueba en modo restringido.', timeout: suiteTimeout })
}

await runMain(async () => {
	const name = process.argv[2] ?? ''
	const suite = Object.hasOwn(suites, name) ? suites[name] : undefined
	if (!suite) throw new StepError(`Suite desconocida: «${name}». Usa una de ${Object.keys(suites).join(', ')}.`)
	await withTemporaryDirectory({ prefix: `meeko-${name}-`, base: shortTemporaryBase() }, (root) => runSuite(suite, root))
})
