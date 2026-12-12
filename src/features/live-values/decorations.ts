import * as vscode from 'vscode'

import type { LiveChange } from './bridge-connection'
import type { LiveGroup } from './model'

import { Debouncer } from '../../shared/debouncer'
import { isMeekoDocument } from '../../shared/meeko'
import { inlineText, placeGroups } from './model'

/** Tiempo que se resalta un valor que acaba de cambiar. */
const flashDuration = 700

/** Agrupa los cambios de una misma tanda; no se reinicia con cada uno, para que una señal que no para de cambiar se pinte. */
const renderDelay = 30

/** Separación entre el código y el valor. */
const margin = '0 0 0 2em'

/** Decoración calculada para un editor; la API de pruebas la expone tal cual. */
export interface LiveDecoration {
	line: number
	text: string
	flashing: boolean
}

/** Muestra el valor de cada señal al final de la línea que la declara y resalta los que cambian. */
export class LiveDecorations implements vscode.Disposable {
	private readonly valueType = vscode.window.createTextEditorDecorationType({
		after: { margin, color: new vscode.ThemeColor('editorCodeLens.foreground') },
		rangeBehavior: vscode.DecorationRangeBehavior.ClosedClosed,
	})
	private readonly flashType = vscode.window.createTextEditorDecorationType({
		after: { margin, color: new vscode.ThemeColor('editor.foreground'), backgroundColor: new vscode.ThemeColor('editor.findMatchHighlightBackground') },
		rangeBehavior: vscode.DecorationRangeBehavior.ClosedClosed,
	})
	/** Hasta cuándo se resalta cada señal, por su ID. */
	private readonly flashing = new Map<string, number>()
	private readonly rendered = new Map<string, LiveDecoration[]>()
	private readonly flashEnd = new Debouncer(flashDuration + 20)
	private renderTimer: ReturnType<typeof setTimeout> | undefined

	/**
	 * @param groups Señales de un documento, o `undefined` si los valores están desactivados.
	 */
	constructor(private readonly groups: (document: vscode.TextDocument) => LiveGroup[] | undefined) {}

	/** Decoraciones aplicadas a un documento visible. */
	shown(uri: vscode.Uri): LiveDecoration[] {
		return this.rendered.get(uri.toString()) ?? []
	}

	/** Resalta las señales que cambiaron y vuelve a pintar; una conexión nueva no resalta nada. */
	changed(change: LiveChange): void {
		if (!change.reset && change.changed.length) {
			const until = Date.now() + flashDuration
			for (const id of change.changed) this.flashing.set(id, until)
			this.flashEnd.schedule(() => {
				this.flashing.clear()
				this.schedule()
			})
		}
		for (const id of change.removed) this.flashing.delete(id)
		this.schedule()
	}

	/** Pinta los editores visibles tras una breve espera. */
	schedule(): void {
		this.renderTimer ??= setTimeout(() => {
			this.renderTimer = undefined
			this.render()
		}, renderDelay)
	}

	private render(): void {
		const now = Date.now()
		this.rendered.clear()
		for (const editor of vscode.window.visibleTextEditors) {
			const { document } = editor
			const groups = isMeekoDocument(document) ? this.groups(document) : undefined
			const normal: vscode.DecorationOptions[] = []
			const flash: vscode.DecorationOptions[] = []
			if (groups) {
				const lines = groups.length ? Array.from({ length: document.lineCount }, (_, index) => document.lineAt(index).text) : []
				const shown = new Map<number, LiveDecoration>()
				for (const { group, line } of placeGroups(groups, lines)) {
					if (shown.has(line)) continue
					const text = inlineText(group)
					const flashing = group.signals.some((signal) => (this.flashing.get(signal.id) ?? 0) > now)
					const { end } = document.lineAt(line).range
					;(flashing ? flash : normal).push({ range: new vscode.Range(end, end), renderOptions: { after: { contentText: text } } })
					shown.set(line, { line, text, flashing })
				}
				this.rendered.set(document.uri.toString(), [...shown.values()])
			}
			editor.setDecorations(this.valueType, normal)
			editor.setDecorations(this.flashType, flash)
		}
	}

	dispose(): void {
		clearTimeout(this.renderTimer)
		this.flashEnd.dispose()
		this.valueType.dispose()
		this.flashType.dispose()
	}
}
