import type { FSWatcher } from 'node:fs'

import { watch } from 'node:fs'
import { readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'

export interface DevDirectoryHandlers {
	/** Un archivo `.json` nuevo o reescrito de `dev/`, con su ruta absoluta. */
	found(path: string): void
	/** Un archivo `.json` que ya no está. */
	gone(path: string): void
	log?(message: string): void
}

/** Los `.json` de `directory` con una marca que cambia al reescribirlos; ninguno si la carpeta no existe. */
async function readVersions(directory: string): Promise<Map<string, string>> {
	const names = await readdir(directory).catch((): string[] => [])
	const versions = new Map<string, string>()
	for (const name of names.filter((name) => name.endsWith('.json'))) {
		const path = join(directory, name)
		const file = await stat(path).catch(() => undefined)
		if (file?.isFile()) versions.set(path, `${file.ino}:${file.mtimeMs}:${file.size}`)
	}
	return versions
}

/**
 * Vigila los `.json` de `.meeko/dev/` sin depender del observador de VS Code. `dev/` puede faltar, borrarse y
 * volver a crearse: basta con que `.meeko/` exista, o con llamar a `refresh()` cuando se cree.
 */
export class DevDirectory {
	private versions = new Map<string, string>()
	private watchers: FSWatcher[] = []
	private scanning = false
	private pending = false
	private disposed = false

	/** @param directory Ruta absoluta de la carpeta `.meeko`. */
	constructor(
		private readonly directory: string,
		private readonly handlers: DevDirectoryHandlers,
	) {
		this.refresh()
	}

	/** Vuelve a vigilar las dos carpetas, que pueden ser otras con el mismo nombre, y lee su contenido. */
	refresh(): void {
		if (this.disposed) return
		this.close()
		// Primero `.meeko/`: si `dev/` se crea entre las dos llamadas, su aviso repite `refresh()`.
		this.watch(this.directory, (name) => {
			if (name === 'dev' || name === null) this.refresh()
			else void this.scan()
		})
		this.watch(join(this.directory, 'dev'), () => void this.scan())
		void this.scan()
	}

	/** Avisa de lo que cambió desde la última lectura; las llamadas simultáneas se agrupan. */
	async scan(): Promise<void> {
		this.pending = true
		if (this.scanning) return
		this.scanning = true
		while (this.pending && !this.disposed) {
			this.pending = false
			const versions = await readVersions(join(this.directory, 'dev'))
			if (this.disposed) break
			const previous = this.versions
			this.versions = versions
			for (const path of previous.keys()) if (!versions.has(path)) this.handlers.gone(path)
			for (const [path, version] of versions) if (previous.get(path) !== version) this.handlers.found(path)
		}
		this.scanning = false
	}

	dispose(): void {
		this.disposed = true
		this.close()
	}

	private close(): void {
		for (const watcher of this.watchers) watcher.close()
		this.watchers = []
	}

	private watch(directory: string, changed: (name: string | null) => void): void {
		try {
			const watcher = watch(directory, { persistent: false }, (_event, name) => changed(name))
			watcher.on('error', (error) => this.handlers.log?.(`Meeko live: se dejó de vigilar ${directory}: ${error.message}`))
			this.watchers.push(watcher)
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== 'ENOENT') this.handlers.log?.(`Meeko live: no se pudo vigilar ${directory}: ${(error as Error).message}`)
		}
	}
}
