import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { meekoLanguageId } from '../../shared/meeko'
import { asRecord } from '../../shared/values'

const eslintPlugin = '@meekojs/eslint-plugin'

/**
 * Lo que analiza ESLint en un proyecto Meeko. Con `eslint.validate`, su extensión deja de detectar
 * los lenguajes por su cuenta, así que la lista lleva también los que ya analizaba sin el ajuste.
 */
const projectLanguages = ['javascript', 'javascriptreact', 'typescript', 'typescriptreact', meekoLanguageId]

/** `true` si el `package.json` de `folder` declara el plugin; uno ilegible cuenta como que no. */
function declaresPlugin(folder: string): boolean {
	const path = join(folder, 'package.json')
	if (!existsSync(path)) return false
	try {
		const manifest = asRecord(JSON.parse(readFileSync(path, 'utf8')))
		return [manifest?.['dependencies'], manifest?.['devDependencies']].some((dependencies) => asRecord(dependencies)?.[eslintPlugin] !== undefined)
	} catch {
		return false
	}
}

/** Si algún `package.json` entre la carpeta de `file` y `workspaceFolder` declara el plugin; en un monorepo suele ser el de la raíz. */
export function usesEslintPlugin(file: string, workspaceFolder: string): boolean {
	for (let folder = dirname(file); ; folder = dirname(folder)) {
		if (declaresPlugin(folder)) return true
		if (folder === workspaceFolder || dirname(folder) === folder) return false
	}
}

/** El `eslint.validate` que incluye los `.meeko`, a partir del que hay; `undefined` si ya los incluye. */
export function validateWithMeeko(current: unknown): undefined | unknown[] {
	if (!Array.isArray(current)) return projectLanguages
	const included = current.some((entry: unknown) => entry === meekoLanguageId || asRecord(entry)?.['language'] === meekoLanguageId)
	return included ? undefined : [...(current as unknown[]), meekoLanguageId]
}
