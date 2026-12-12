// Utilidades de los scripts: lanzan procesos con tiempo límite, también los `.cmd` de Windows, y crean y
// limpian directorios temporales propios.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve, sep } from 'node:path'

/** Heap de V8 de todo proceso Node que lanzan los scripts, salvo que el entorno ya lo fije. */
const nodeOptions = '--max-old-space-size=8192'
/** Tiempo límite por defecto de un proceso hijo: instalar dependencias es lo más lento. */
const defaultTimeout = 15 * 60_000

/** Error de un paso fallido: su mensaje es lo único que se muestra al usuario. */
export class StepError extends Error {
	override name = 'StepError'
}

/** Un argumento para `cmd.exe`: entre comillas si tiene espacios o metacaracteres, como una ruta con espacios. */
const shellArgument = (value: string): string => (/[\s"&|<>^()%!]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value)

/**
 * Cómo se lanza un comando. En Windows `pnpm`, `npm` y los `.cmd` o `.bat` son scripts que sólo se ejecutan
 * a través de `cmd.exe`, que une los argumentos sin entrecomillarlos: se entrecomillan uno a uno y se pasa
 * una sola línea de comandos (con `args` y `shell` a la vez Node avisa de una API obsoleta). El resto se
 * lanza directamente.
 * @param command Ejecutable o nombre de un comando del `PATH`.
 * @param args Argumentos.
 * @param platform Sistema operativo; el actual por defecto.
 * @returns Lo que se pasa a `spawnSync`.
 */
function commandSpec(command: string, args: readonly string[], platform: NodeJS.Platform = process.platform): { command: string; args: string[]; shell: boolean } {
	const shell = platform === 'win32' && (/\.(?:cmd|bat)$/i.test(command) || /^(?:pnpm|npm|npx|yarn)$/i.test(command))
	return shell ? { command: [command, ...args].map(shellArgument).join(' '), args: [], shell } : { command, args: [...args], shell }
}

/**
 * Entorno de un proceso hijo: el actual más `extra`, con el heap de Node limitado salvo que ya lo fije.
 * Un valor `undefined` en `extra` elimina la variable.
 * @param extra Variables que se añaden o (con `undefined`) se quitan.
 * @param base Entorno de partida.
 * @param limitHeap `false` no toca `NODE_OPTIONS`: un ejecutable de Electron (VS Code) lo rechaza con un error en su registro.
 * @returns El entorno del hijo.
 */
export function childEnv(extra: Record<string, string | undefined> = {}, base: NodeJS.ProcessEnv = process.env, limitHeap = true): NodeJS.ProcessEnv {
	const env = { ...base, ...extra }
	for (const [name, value] of Object.entries(extra)) if (value === undefined) delete env[name]
	if (limitHeap && !/--max-old-space-size/.test(env['NODE_OPTIONS'] ?? '')) env['NODE_OPTIONS'] = [env['NODE_OPTIONS'], nodeOptions].filter(Boolean).join(' ')
	return env
}

/** Cómo se ejecuta un paso. */
export interface RunOptions {
	readonly cwd?: string
	readonly env?: NodeJS.ProcessEnv
	readonly timeout?: number
	/** Mensaje del paso si falla. */
	readonly failure: string
	/** Devuelve la salida estándar en vez de mostrarla. */
	readonly capture?: boolean
}

/**
 * Ejecuta un proceso y falla con `failure` si termina con error, con una señal o fuera de tiempo.
 * @returns La salida estándar si se pidió `capture`; si no, una cadena vacía.
 */
export function run(command: string, args: readonly string[], { cwd, env = childEnv(), timeout = defaultTimeout, failure, capture = false }: RunOptions): string {
	const spec = commandSpec(command, args)
	const result = spawnSync(spec.command, spec.args, {
		cwd,
		env,
		encoding: 'utf8',
		killSignal: 'SIGKILL',
		shell: spec.shell,
		stdio: capture ? ['ignore', 'pipe', 'inherit'] : 'inherit',
		timeout,
		windowsHide: true,
	})
	if (result.error) {
		const reason = (result.error as NodeJS.ErrnoException).code === 'ETIMEDOUT' ? `tiempo agotado tras ${Math.round(timeout / 1000)} s` : result.error.message
		throw new StepError(`${failure} (${reason})`)
	}
	if (result.status !== 0) throw new StepError(failure)
	return result.stdout ?? ''
}

/**
 * Carpeta temporal de ruta corta para los perfiles de VS Code: en macOS la del sistema es tan larga que
 * el socket IPC de `--user-data-dir` supera el límite de ruta de Unix.
 */
export function shortTemporaryBase(): string {
	return process.platform !== 'win32' && existsSync('/tmp') ? '/tmp' : tmpdir()
}

/**
 * Crea un directorio temporal propio y lo elimina al terminar, también si `work` falla.
 * @param options Prefijo y carpeta que lo contiene.
 * @param work Trabajo que usa el directorio.
 * @returns Lo que devuelve `work`.
 */
export async function withTemporaryDirectory<T>({ prefix, base }: { readonly prefix: string; readonly base: string }, work: (directory: string) => Promise<T> | T): Promise<T> {
	mkdirSync(base, { recursive: true })
	const directory = mkdtempSync(resolve(base, prefix))
	try {
		return await work(directory)
	} finally {
		removeTemporaryDirectory(directory, base)
	}
}

/** Borra `directory` sólo si está dentro de `base`: una ruta mal calculada nunca elimina algo ajeno. */
function removeTemporaryDirectory(directory: string, base: string): void {
	const target = resolve(directory)
	if (!target.startsWith(resolve(base) + sep)) throw new Error(`Se niega a borrar ${target}: no está dentro de ${resolve(base)}.`)
	rmSync(target, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
}

/**
 * Ejecuta el punto de entrada de un script: un fallo muestra su mensaje en español y termina con código 1
 * (el de `throw` en PowerShell), después de que los `finally` hayan limpiado.
 * @param main Cuerpo del script.
 */
export async function runMain(main: () => Promise<void> | void): Promise<void> {
	try {
		await main()
	} catch (error) {
		console.error(error instanceof StepError ? error.message : error instanceof Error ? (error.stack ?? error.message) : String(error))
		process.exitCode = 1
	}
}
