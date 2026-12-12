import { existsSync, readdirSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'

import { StepError } from './process.ts'

const isFile = (path: string): boolean => statSync(path, { throwIfNoEntry: false })?.isFile() === true

/** Un ejecutable de `PATH`; en Windows también con las extensiones ejecutables habituales. */
function onPath(name: string, env: NodeJS.ProcessEnv, platform: NodeJS.Platform = process.platform): string | undefined {
	const extensions = platform === 'win32' ? ['.exe', '.cmd', '.bat', ''] : ['']
	for (const folder of (env['PATH'] ?? env['Path'] ?? '').split(delimiter).filter(Boolean)) {
		for (const extension of extensions) {
			const candidate = join(folder, name + extension)
			if (isFile(candidate)) return candidate
		}
	}
	return undefined
}

/** En WSL, el `code` de Windows se monta bajo `/mnt/<unidad>/` y abre el VS Code de Windows. */
export function isWindowsCodeInWsl(path: string, env: NodeJS.ProcessEnv): boolean {
	return Boolean(env['WSL_DISTRO_NAME']) && path.startsWith('/mnt/')
}

/** El `code-server` más reciente de `~/.vscode-server`, que instala en el servidor remoto. */
function latestCodeServer(home: string): string | undefined {
	const servers = join(home, '.vscode-server', 'bin')
	if (!existsSync(servers)) return undefined
	return readdirSync(servers)
		.map((name) => join(servers, name, 'bin', 'code-server'))
		.filter((path) => existsSync(path))
		.sort((left, right) => statSync(right).mtimeMs - statSync(left).mtimeMs)[0]
}

/**
 * Elige entre el `code` del `PATH` y el `code-server` remoto.
 * @param found `code` del `PATH`.
 * @param server `code-server` más reciente.
 * @param env Entorno con `WSL_DISTRO_NAME`.
 */
export function pickCodeCli(found: string | undefined, server: string | undefined, env: NodeJS.ProcessEnv): string | undefined {
	if (found && !isWindowsCodeInWsl(found, env)) return found
	return server ?? found
}

/**
 * El CLI de VS Code con el que se instala: el indicado, `code` del `PATH` o, en WSL y SSH fuera de una
 * terminal de VS Code, el `code-server` más reciente de `~/.vscode-server`. En WSL el `code` de Windows
 * instala en WSL, pero `--locate-extension` responde con las extensiones de Windows; por eso allí se
 * prefiere `code-server`, que instala y localiza en el mismo servidor.
 * @param command CLI indicado con `--code`.
 * @param env Entorno con `PATH` y `WSL_DISTRO_NAME`.
 * @param home Carpeta personal donde buscar `.vscode-server`.
 */
export function codeCli(command?: string, env: NodeJS.ProcessEnv = process.env, home: string = homedir()): string | undefined {
	if (command) return onPath(command, env) ?? (existsSync(command) ? command : undefined)
	return pickCodeCli(onPath('code', env), latestCodeServer(home), env)
}

/**
 * El VS Code con el que se prueba: el indicado, `MEEKO_HOST_VSCODE`, la instalación habitual de Windows o
 * el `code` del `PATH`, salvo el de Windows dentro de WSL. Sin ninguno, `@vscode/test-electron` descarga
 * la versión estable.
 * @param explicit Ruta indicada con `--vscode-executable`; si no existe, es un error.
 * @param env Entorno con `PATH`, `LOCALAPPDATA`, `MEEKO_HOST_VSCODE` y `WSL_DISTRO_NAME`.
 * @param platform Sistema operativo.
 */
export function findVSCode(explicit?: string, env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): string | undefined {
	if (explicit) {
		if (!isFile(explicit)) throw new StepError(`No se encontró el ejecutable de VS Code indicado: ${explicit}`)
		return explicit
	}
	const configured = env['MEEKO_HOST_VSCODE']
	if (configured && isFile(configured)) return configured
	if (platform === 'win32') {
		const installed = env['LOCALAPPDATA'] ? join(env['LOCALAPPDATA'], 'Programs/Microsoft VS Code/Code.exe') : undefined
		return installed && isFile(installed) ? installed : undefined
	}
	const code = onPath('code', env, platform)
	return code && !isWindowsCodeInWsl(code, env) ? code : undefined
}
