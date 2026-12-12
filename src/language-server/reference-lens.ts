import type * as vscode from 'vscode'
import type { LanguageClient } from 'vscode-languageclient/node'

/** Comando de VS Code detrás de las lentes de referencias del servidor. */
const showReferences = 'editor.action.showReferences'

/**
 * El servidor envía `editor.action.showReferences` con argumentos LSP; el comando de VS Code
 * necesita una `Uri`, una `Position` y `Location`s.
 */
export function referenceLens(lens: vscode.CodeLens, current: LanguageClient): vscode.CodeLens {
	const command = lens.command
	if (command?.command !== showReferences || !Array.isArray(command.arguments) || typeof command.arguments[0] !== 'string') return lens
	const [uri, position, locations] = command.arguments as [string, { line: number; character: number }, Parameters<LanguageClient['protocol2CodeConverter']['asLocation']>[0][]]
	const converter = current.protocol2CodeConverter
	lens.command = {
		...command,
		arguments: [converter.asUri(uri), converter.asPosition(position), (locations ?? []).map((location) => converter.asLocation(location))],
	}
	return lens
}
