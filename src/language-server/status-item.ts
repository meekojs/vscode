import * as vscode from 'vscode'

import type { ServerState, ServerStatus } from './server-status'

import { t } from '../shared/l10n'
import { isMeekoDocument, meekoLanguageId } from '../shared/meeko'
import { serverStatus } from './server-status'

/** El indicador de estado del lenguaje y lo que muestra. */
export interface ServerStatusItem extends vscode.Disposable {
	current(): ServerStatus | undefined
	update(): void
}

/** Indicador del lenguaje con el servidor que atiende el editor activo. */
export function registerServerStatus(state: (uri: vscode.Uri) => ServerState | undefined): ServerStatusItem {
	const item = vscode.languages.createLanguageStatusItem('meeko.languageServer', { language: meekoLanguageId })
	item.name = t('Meeko Language Server')
	let shown: ServerStatus | undefined
	const update = (): void => {
		const document = vscode.window.activeTextEditor?.document
		shown = serverStatus(document && isMeekoDocument(document) ? state(document.uri) : undefined)
		item.text = shown.text
		item.detail = shown.detail
		item.severity = shown.severity === 'error' ? vscode.LanguageStatusSeverity.Error : vscode.LanguageStatusSeverity.Information
		item.busy = shown.busy
		item.command = shown.command
	}
	update()
	const listener = vscode.window.onDidChangeActiveTextEditor(update)
	return {
		current: () => shown,
		update,
		dispose: () => {
			listener.dispose()
			item.dispose()
		},
	}
}
