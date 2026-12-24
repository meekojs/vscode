import type { LanguageClient, TextDocumentPositionParams, TextEdit } from 'vscode-languageclient/node'

import * as vscode from 'vscode'
import { RequestType } from 'vscode-languageclient/node'

import { t } from '../../shared/l10n'
import { droppedComponent } from './dropped-file'

/** Etiqueta del componente soltado, como snippet, y las ediciones que lo importan si hace falta. */
interface ComponentDrop {
	readonly insertText: string
	readonly additionalTextEdits: TextEdit[]
}

const componentDropRequest = new RequestType<TextDocumentPositionParams & { readonly file: string }, ComponentDrop | null, void>('meeko/componentDrop')

/** Tipo de datos con el que el explorador entrega los archivos que se arrastran. */
const uriListType = 'text/uri-list'

/**
 * Convierte en su etiqueta el `.meeko` que se suelta desde el explorador en una plantilla. Donde el
 * servidor no propone nada, VS Code inserta la ruta del archivo.
 *
 * @param selector Los `.meeko` cuyo servidor anuncia la función.
 * @param clientFor Cliente de ese servidor para un documento.
 */
export function registerComponentDrop(selector: vscode.DocumentSelector, clientFor: (uri: vscode.Uri) => LanguageClient | undefined): vscode.Disposable {
	const kind = vscode.DocumentDropOrPasteEditKind.Empty.append('meeko', 'component')
	return vscode.languages.registerDocumentDropEditProvider(
		selector,
		{
			async provideDocumentDropEdits(document, position, dataTransfer, token) {
				const file = droppedComponent((await dataTransfer.get(uriListType)?.asString()) ?? '')
				const client = clientFor(document.uri)
				if (!file || !client || token.isCancellationRequested) return undefined
				const { code2ProtocolConverter, protocol2CodeConverter } = client
				const params = { ...code2ProtocolConverter.asTextDocumentPositionParams(document, position), file: code2ProtocolConverter.asUri(vscode.Uri.parse(file)) }
				try {
					const drop = await client.sendRequest(componentDropRequest, params, token)
					if (!drop) return undefined
					const edit = new vscode.DocumentDropEdit(new vscode.SnippetString(drop.insertText), t('Insert Component'), kind)
					edit.additionalEdit = new vscode.WorkspaceEdit()
					edit.additionalEdit.set(document.uri, await protocol2CodeConverter.asTextEdits(drop.additionalTextEdits, token))
					return edit
				} catch (error) {
					return client.handleFailedRequest(componentDropRequest, token, error, undefined, false)
				}
			},
		},
		{ dropMimeTypes: [uriListType], providedDropEditKinds: [kind] },
	)
}
