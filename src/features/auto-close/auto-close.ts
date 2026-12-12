import type { LanguageClient } from 'vscode-languageclient/node'

import * as vscode from 'vscode'

import { Debouncer } from '../../shared/debouncer'
import { meekoSettings } from '../../shared/meeko'
import { tagCloseApplies, tagClosePosition, tagCloseTrigger } from './trigger'

/** Petición del servidor de Meeko que devuelve la etiqueta de cierre como snippet (`$0</div>`). */
const tagCompletionRequest = 'meeko/tagComplete'

/** Espera tras la pulsación: el servidor debe recibir antes el cambio del documento. */
const requestDelay = 100

/**
 * Cierra las etiquetas de la plantilla al escribir `>` o `</`, como la extensión de HTML de VS Code:
 * tras la pulsación, pide al servidor la etiqueta de cierre y la inserta si el cursor no se movió.
 * Se desactiva con `meeko.autoClosingTags`.
 */
export function registerAutoClosingTags(client: (uri: vscode.Uri) => LanguageClient | undefined): vscode.Disposable {
	const request = new Debouncer(requestDelay)
	const listener = vscode.workspace.onDidChangeTextDocument((event) => {
		const { document } = event
		const reason = event.reason === vscode.TextDocumentChangeReason.Undo ? 'undo' : event.reason === vscode.TextDocumentChangeReason.Redo ? 'redo' : undefined
		const change = tagCloseTrigger({ languageId: document.languageId, reason, changes: event.contentChanges })
		if (!change) return
		const editor = vscode.window.activeTextEditor
		if (!editor || editor.document !== document) return
		if (!vscode.workspace.getConfiguration(meekoSettings, document).get<boolean>('autoClosingTags', true)) return
		const start = tagClosePosition(change.range.start)
		const position = new vscode.Position(start.line, start.character)
		const version = document.version
		request.schedule(() => {
			const current = client(document.uri)
			if (!current) return
			void current
				.sendRequest<string | null>(tagCompletionRequest, {
					textDocument: { uri: document.uri.toString() },
					position: current.code2ProtocolConverter.asPosition(position),
				})
				.then(
					async (snippet) => {
						const active = vscode.window.activeTextEditor
						// Se siguió escribiendo o el cursor salió de la etiqueta: el cierre acabaría en un sitio equivocado.
						const applies = tagCloseApplies({
							snippet,
							sameDocument: active?.document === document,
							requestedVersion: version,
							currentVersion: document.version,
							requestedPosition: position,
							cursor: active?.selection.active,
						})
						if (!snippet || !active || !applies) return
						await active.insertSnippet(new vscode.SnippetString(snippet), position)
					},
					() => undefined,
				)
		})
	})
	return vscode.Disposable.from(request, listener)
}
