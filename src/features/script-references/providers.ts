import type { LanguageClient, Location, ReferenceParams, RenameParams, WorkspaceEdit } from 'vscode-languageclient/node'

import * as vscode from 'vscode'
import { RequestType } from 'vscode-languageclient/node'

import type { ScriptText } from './documents'

import { unsavedScripts } from './documents'
import { renameOutcome } from './rename-outcome'

/** Los scripts sin guardar que acompañan a cada petición. */
interface WithDocuments {
	readonly documents: readonly ScriptText[]
}

const scriptReferencesRequest = new RequestType<ReferenceParams & WithDocuments, Location[] | null, void>('meeko/scriptReferences')
const scriptRenameRequest = new RequestType<RenameParams & WithDocuments, WorkspaceEdit | null, void>('meeko/scriptRename')

/** El cliente del servidor que atiende un documento y anuncia la función, si lo hay. */
type FeatureClient = (uri: vscode.Uri) => LanguageClient | undefined

/** Los scripts de unas carpetas del workspace. */
export function scriptSelector(folders: readonly vscode.WorkspaceFolder[]): vscode.DocumentFilter[] {
	return folders.flatMap((folder) => ['typescript', 'javascript'].map((language) => ({ language, scheme: 'file', pattern: new vscode.RelativePattern(folder, '**/*') })))
}

function openScripts(): ScriptText[] {
	return unsavedScripts(vscode.workspace.textDocuments, (document) => vscode.workspace.getWorkspaceFolder(document.uri) !== undefined)
}

/** Añade los usos en `.meeko` a las referencias de un `.ts`; VS Code las suma a las de TypeScript. */
export function registerScriptReferences(selector: vscode.DocumentSelector, clientFor: FeatureClient): vscode.Disposable {
	return vscode.languages.registerReferenceProvider(selector, {
		async provideReferences(document, position, context, token) {
			const client = clientFor(document.uri)
			if (!client) return undefined
			const params = { ...client.code2ProtocolConverter.asReferenceParams(document, position, context), documents: openScripts() }
			try {
				return await client.protocol2CodeConverter.asReferences(await client.sendRequest(scriptReferencesRequest, params, token), token)
			} catch (error) {
				return client.handleFailedRequest(scriptReferencesRequest, token, error, undefined, false)
			}
		},
	})
}

/**
 * Renombra desde un `.ts` también en los `.meeko`. VS Code pregunta a los proveedores por orden y aplica
 * las ediciones del primero que responde; con la misma puntuación de selector, los de una extensión
 * instalada van antes que los de una integrada, como la de TypeScript.
 */
class ScriptRenameProvider implements vscode.RenameProvider {
	/** Posiciones por las que se está preguntando a los demás proveedores; VS Code también le pregunta a éste, una vez. */
	private readonly probing = new Set<string>()

	constructor(private readonly clientFor: FeatureClient) {}

	/**
	 * VS Code empieza a pedir las ediciones por el proveedor que respondió aquí, y sin este método ninguno
	 * validaría la posición. La respuesta es la de TypeScript, así que el cuadro no cambia: aparece en los
	 * mismos sitios, con el mismo texto y los mismos motivos de rechazo.
	 */
	async prepareRename(document: vscode.TextDocument, position: vscode.Position): Promise<{ range: vscode.Range; placeholder: string } | undefined> {
		const key = `${document.uri.toString()}#${position.line}:${position.character}`
		if (this.probing.delete(key) || !this.clientFor(document.uri)) return undefined
		this.probing.add(key)
		try {
			return await vscode.commands.executeCommand<{ range: vscode.Range; placeholder: string } | undefined>('vscode.prepareRename', document.uri, position)
		} catch {
			// VS Code pregunta después a TypeScript, que da el motivo del rechazo.
			return undefined
		} finally {
			this.probing.delete(key)
		}
	}

	async provideRenameEdits(document: vscode.TextDocument, position: vscode.Position, newName: string, token: vscode.CancellationToken): Promise<vscode.WorkspaceEdit | undefined> {
		const client = this.clientFor(document.uri)
		if (!client) return undefined
		const params = {
			textDocument: client.code2ProtocolConverter.asTextDocumentIdentifier(document),
			position: client.code2ProtocolConverter.asPosition(position),
			newName,
			documents: openScripts(),
		}
		const outcome = await renameOutcome(client.sendRequest(scriptRenameRequest, params, token))
		if (outcome.kind === 'yield' || token.isCancellationRequested) return undefined
		if (outcome.kind === 'edit') return client.protocol2CodeConverter.asWorkspaceEdit(outcome.edit, token)
		// Con un rechazo, VS Code probaría con TypeScript y renombraría sólo los `.ts`: una edición vacía lo termina.
		void vscode.window.showErrorMessage(outcome.message)
		return new vscode.WorkspaceEdit()
	}
}

/** Registra el renombrado desde los scripts de `selector`. */
export function registerScriptRename(selector: vscode.DocumentSelector, clientFor: FeatureClient): vscode.Disposable {
	return vscode.languages.registerRenameProvider(selector, new ScriptRenameProvider(clientFor))
}
