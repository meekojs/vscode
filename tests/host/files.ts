import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

/**
 * Escribe un proyecto de prueba.
 * @param root Carpeta del proyecto; se crea aunque no tenga archivos.
 * @param files Contenido de cada archivo por su ruta relativa a `root`.
 * @returns La propia `root`.
 */
export function writeFiles(root: string, files: Readonly<Record<string, string>>): string {
	mkdirSync(root, { recursive: true })
	for (const [name, content] of Object.entries(files)) {
		const path = join(root, name)
		mkdirSync(dirname(path), { recursive: true })
		writeFileSync(path, content)
	}
	return root
}
