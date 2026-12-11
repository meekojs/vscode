import type { Middleware } from 'vscode-languageclient/node'

import * as vscode from 'vscode'

/** Peticiones cuyo primer argumento es el documento, o su URI, y cuyo último es `next`. */
const documentRequests = [
	'provideCompletionItem',
	'provideHover',
	'provideSignatureHelp',
	'provideDefinition',
	'provideDeclaration',
	'provideTypeDefinition',
	'provideImplementation',
	'provideReferences',
	'provideDocumentHighlights',
	'provideDocumentSymbols',
	'provideCodeActions',
	'provideCodeLenses',
	'provideDocumentFormattingEdits',
	'provideDocumentRangeFormattingEdits',
	'provideDocumentRangesFormattingEdits',
	'provideOnTypeFormattingEdits',
	'provideRenameEdits',
	'prepareRename',
	'provideDocumentLinks',
	'provideDocumentColors',
	'provideFoldingRanges',
	'provideSelectionRanges',
	'provideLinkedEditingRange',
	'provideInlayHints',
	'provideInlineValues',
	'provideInlineCompletionItems',
	'provideDocumentSemanticTokens',
	'provideDocumentSemanticTokensEdits',
	'provideDocumentRangeSemanticTokens',
	'prepareCallHierarchy',
	'prepareTypeHierarchy',
	'provideDiagnostics',
] as const satisfies readonly (keyof Middleware)[]

/** Notificaciones de un documento, o de un evento que lo lleva. */
const documentNotifications = ['didOpen', 'didChange', 'willSave', 'didSave', 'didClose'] as const satisfies readonly (keyof Middleware)[]

function resourceOf(value: unknown): vscode.Uri {
	if (value instanceof vscode.Uri) return value
	const item = value as { uri?: vscode.Uri; document?: { uri: vscode.Uri } }
	return item.document?.uri ?? (item.uri as vscode.Uri)
}

/**
 * Cada función de un cliente asocia documentos con `languages.match` y su selector, y un
 * `RelativePattern` de una carpeta también asocia los archivos de una carpeta anidada en ella; el
 * servidor añade selectores propios para CSS. Sólo el middleware ve cada documento, así que
 * descarta lo que pertenece a otro cliente: el documento nunca se abre en este servidor ni se le
 * consulta.
 */
export function ownedDocuments(owns: (uri: vscode.Uri) => boolean): Middleware {
	const guard =
		(skipped: () => unknown) =>
		(...args: unknown[]): unknown => {
			const next = args.pop() as (...rest: unknown[]) => unknown
			return owns(resourceOf(args[0])) ? next(...args) : skipped()
		}
	const middleware: Record<string, unknown> = { willSaveWaitUntil: guard(() => Promise.resolve([])) }
	for (const name of documentRequests) middleware[name] = guard(() => undefined)
	for (const name of documentNotifications) middleware[name] = guard(() => Promise.resolve())
	return middleware as Middleware
}
