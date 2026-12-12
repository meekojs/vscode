import { readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'

const folderName = 'compile-cache'

/**
 * Carpeta de la caché de compilación de V8 (`NODE_COMPILE_CACHE`) de los servidores. Con ella, Node
 * no vuelve a compilar los módulos del servidor, ni TypeScript, en cada arranque.
 *
 * @param storage Carpeta global de la extensión.
 * @param version Versión de la extensión: cada una usa su caché, porque cambia la ruta de sus módulos.
 */
export function compileCacheFolder(storage: string, version: string): string {
	return join(storage, folderName, version)
}

/** Borra las cachés de otras versiones de la extensión; un fallo sólo deja archivos que sobran. */
export async function removeStaleCompileCaches(storage: string, version: string): Promise<void> {
	const root = join(storage, folderName)
	const folders = await readdir(root).catch(() => [])
	await Promise.allSettled(folders.filter((name) => name !== version).map((name) => rm(join(root, name), { recursive: true, force: true })))
}
