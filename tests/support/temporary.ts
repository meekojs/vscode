import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** Una carpeta temporal que se borra al terminar la prueba. */
export function temporaryFolder(context: { after(callback: () => void): void }): string {
	const directory = mkdtempSync(join(tmpdir(), 'meeko-vscode-test-'))
	context.after(() => rmSync(directory, { force: true, recursive: true }))
	return directory
}
