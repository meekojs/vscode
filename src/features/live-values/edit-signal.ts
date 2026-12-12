import * as vscode from 'vscode'

import type { BridgeConnection } from './bridge-connection'
import type { EditorLiveSignal, LiveGroup } from './model'

import { t } from '../../shared/l10n'
import { editableValue, inlineText, parseEditedValue } from './model'

/** Una señal publicada por una conexión. */
export interface LiveEntry {
	/** Descriptor de la conexión; dos `meeko dev` pueden publicar el mismo ID de señal. */
	key: string
	connection: BridgeConnection
	signal: EditorLiveSignal
}

/** Argumentos del comando; llegan de un enlace o de otra extensión, así que no se da por hecho su tipo. */
export interface EditSignalArgument {
	readonly id?: unknown
	readonly json?: unknown
	readonly bridge?: unknown
}

/** De dónde salen las señales que se editan. */
export interface LiveSource {
	entries(): LiveEntry[]
	/** Señales declaradas con el nombre que hay en `position`. */
	groupAt(document: vscode.TextDocument, position: vscode.Position): LiveGroup | undefined
}

/** La entrada de una señal concreta. */
export function entryOf(entries: readonly LiveEntry[], signal: EditorLiveSignal): LiveEntry | undefined {
	return entries.find((entry) => entry.signal === signal)
}

/** Una señal alias se edita sobre su principal, si sigue publicada en la misma conexión. */
function principalOf(entry: LiveEntry): LiveEntry {
	const alias = entry.signal.alias
	const principal = alias ? entry.connection.signals.get(alias.id) : undefined
	return principal ? { ...entry, signal: principal } : entry
}

/**
 * Sin argumentos usa la señal bajo el cursor; `json` evita el cuadro de entrada (scripts y pruebas)
 * y `bridge` elige el descriptor cuando varios `meeko dev` publican el mismo ID.
 */
export async function editSignal(source: LiveSource, argument?: EditSignalArgument): Promise<void> {
	let entry: LiveEntry | undefined
	if (typeof argument?.id === 'string') {
		const id = argument.id
		const bridge = typeof argument.bridge === 'string' ? argument.bridge : undefined
		entry = source.entries().find((candidate) => candidate.signal.id === id && (bridge === undefined || candidate.key === bridge))
	} else {
		const editor = vscode.window.activeTextEditor
		const group = editor ? source.groupAt(editor.document, editor.selection.active) : undefined
		if (!group) {
			void vscode.window.showInformationMessage(t('Place the cursor on a signal that has a live value from meeko dev.'))
			return
		}
		let signal = group.signals[0]
		if (group.signals.length > 1) {
			const picked = await vscode.window.showQuickPick(
				group.signals.map((candidate) => ({
					label: `${candidate.component} · ${candidate.instanceId}`,
					description: candidate.tab,
					detail: inlineText({ ...group, signals: [candidate] }),
					signal: candidate,
				})),
				{ placeHolder: t('Instance of {0} to edit', group.name) },
			)
			if (!picked) return
			signal = picked.signal
		}
		entry = signal ? entryOf(source.entries(), signal) : undefined
	}
	if (!entry) {
		void vscode.window.showWarningMessage(t('That signal is no longer mounted in the browser.'))
		return
	}
	const target = principalOf(entry)
	const text =
		typeof argument?.json === 'string'
			? argument.json
			: await vscode.window.showInputBox({
					title: `Meeko: ${target.signal.component}.${target.signal.name} (${target.signal.instanceId})`,
					prompt: t('New value as JSON'),
					value: editableValue(target.signal),
					validateInput: (value) => {
						const parsed = parseEditedValue(value)
						return parsed.ok ? undefined : parsed.error
					},
				})
	if (text === undefined) return
	const parsed = parseEditedValue(text)
	if (!parsed.ok) {
		void vscode.window.showErrorMessage(`Meeko: ${parsed.error}`)
		return
	}
	const result = await target.connection.setSignal(target.signal.id, parsed.value)
	if (!result.ok) void vscode.window.showErrorMessage(t('Meeko: could not edit {0}: {1}', target.signal.name, result.error))
}
