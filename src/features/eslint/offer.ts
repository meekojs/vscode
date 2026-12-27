import * as vscode from 'vscode'

import { t } from '../../shared/l10n'
import { isMeekoDocument } from '../../shared/meeko'
import { errorMessage } from '../../shared/values'
import { usesEslintPlugin, validateWithMeeko } from './validate-setting'

const eslintExtension = 'dbaeumer.vscode-eslint'
const declinedKey = 'meeko.eslint.declined'

/**
 * La extensión de ESLint sólo analiza por su cuenta los lenguajes que conoce, y `.meeko` no está
 * entre ellos: sin `eslint.validate`, el editor no muestra ningún aviso aunque `eslint` funcione en la
 * terminal. Al abrir un `.meeko` de un proyecto con el plugin, ofrece añadirlo a sus ajustes; nunca los
 * cambia por su cuenta, porque el ajuste se comparte en el repositorio.
 */
export function registerEslintOffer(context: vscode.ExtensionContext): vscode.Disposable {
	/** Carpetas en las que ya se preguntó en esta sesión. */
	const asked = new Set<string>()

	async function offer(document: vscode.TextDocument): Promise<void> {
		if (!isMeekoDocument(document) || document.uri.scheme !== 'file' || !vscode.workspace.isTrusted) return
		const folder = vscode.workspace.getWorkspaceFolder(document.uri)
		if (!folder || asked.has(folder.uri.toString()) || context.workspaceState.get<boolean>(declinedKey)) return
		if (!vscode.extensions.getExtension(eslintExtension)) return
		const settings = vscode.workspace.getConfiguration('eslint', document.uri)
		if (!settings.get<boolean>('enable', true) || !validateWithMeeko(settings.get('validate')) || !usesEslintPlugin(document.uri.fsPath, folder.uri.fsPath)) return

		asked.add(folder.uri.toString())
		const add = t('Add to Settings')
		const never = t("Don't Ask Again")
		const answer = await vscode.window.showInformationMessage(t('ESLint does not check .meeko files in this editor. Add them to eslint.validate in the settings of "{0}"?', folder.name), add, never)
		if (answer === never) await context.workspaceState.update(declinedKey, true)
		if (answer !== add) return
		// Leído otra vez: el ajuste puede haber cambiado con el aviso abierto.
		const current = vscode.workspace.getConfiguration('eslint', document.uri)
		const value = validateWithMeeko(current.get('validate'))
		if (value) await current.update('validate', value, vscode.ConfigurationTarget.WorkspaceFolder)
	}

	const run = (document: vscode.TextDocument): void => {
		offer(document).catch((error: unknown) => void vscode.window.showErrorMessage(t('Could not change eslint.validate: {0}', errorMessage(error))))
	}
	for (const document of vscode.workspace.textDocuments) run(document)
	return vscode.workspace.onDidOpenTextDocument(run)
}
