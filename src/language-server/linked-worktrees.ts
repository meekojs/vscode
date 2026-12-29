import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

/** Cuánto se recuerda que una carpeta no es un worktree, en milisegundos: git puede crear uno en ella. */
const plainLifetime = 2000

/** El archivo `.git` de un worktree enlazado; el de un submódulo apunta a `modules/`. */
const linkedGitFile = /^gitdir: .*[\\/]worktrees[\\/][^\\/]+\s*$/

/** Si `directory` es la raíz de un worktree creado con `git worktree add`. */
function isLinkedWorktree(directory: string): boolean {
	try {
		return linkedGitFile.test(readFileSync(join(directory, '.git'), 'utf8'))
	} catch {
		// Sin `.git`, o es la carpeta de un repositorio.
		return false
	}
}

/**
 * Los worktrees de git que hay dentro de una carpeta del workspace, como los de `.claude/worktrees/`.
 * Son otra copia del proyecto: el servidor comprobaría cada una entera y recargaría también la
 * abierta con cada cambio, y mientras tanto formatear al guardar espera varios segundos.
 */
export class LinkedWorktrees {
	/** Raíces encontradas. Se recuerdan siempre: al borrar un worktree, su `.git` desaparece antes que sus avisos. */
	private readonly roots = new Set<string>()
	private readonly used = new Set<string>()
	private readonly plain = new Set<string>()
	private plainSince = 0

	/**
	 * Un documento abierto da a su worktree un proyecto en el servidor, que ya no se cierra: desde
	 * entonces necesita sus cambios.
	 */
	opened(path: string): void {
		const root = this.rootOf(path, '')
		if (root !== undefined) this.used.add(root)
	}

	/**
	 * Si el servidor de `folder` puede ignorar un cambio en `path`.
	 *
	 * @param folder Ruta de la carpeta del workspace, que puede ser a su vez un worktree.
	 * @param path Ruta de un archivo de esa carpeta.
	 */
	ignores(folder: string, path: string): boolean {
		const root = this.rootOf(path, folder)
		return root !== undefined && !this.used.has(root)
	}

	/** El worktree más interno que contiene `path`, por debajo de `limit`. */
	private rootOf(path: string, limit: string): string | undefined {
		for (let directory = dirname(path); directory.length > limit.length; directory = dirname(directory)) {
			if (this.isRoot(directory)) return directory
			if (directory === dirname(directory)) break
		}
		return undefined
	}

	private isRoot(directory: string): boolean {
		if (this.roots.has(directory)) return true
		const now = Date.now()
		if (now - this.plainSince > plainLifetime) {
			this.plain.clear()
			this.plainSince = now
		}
		if (this.plain.has(directory)) return false
		const linked = isLinkedWorktree(directory)
		;(linked ? this.roots : this.plain).add(directory)
		return linked
	}
}
