import type { LanguageClient, TextDocumentPositionParams } from 'vscode-languageclient/node'

import * as vscode from 'vscode'
import { RequestType } from 'vscode-languageclient/node'

import type { LineBlock, ReactivityDependencies } from './lines'

import { Debouncer } from '../../shared/debouncer'
import { t } from '../../shared/l10n'
import { LatestRequests } from '../../shared/latest-requests'
import { isMeekoDocument, meekoSettings } from '../../shared/meeko'
import { lineBlocks } from './lines'

const reactivityRequest = new RequestType<TextDocumentPositionParams, ReactivityDependencies | null, void>('meeko/reactivityDependencies')

/** Ajuste que activa las decoraciones; apagado por defecto. */
const reactivitySetting = 'editor.reactivityDependencies'

/** Espera desde el último movimiento del cursor. */
const requestDelay = 150

/** Sólo hay unas dependencias a la vista: las del cursor del editor activo. */
const cursorKey = 'cursor'

/** Líneas decoradas en el editor activo. */
export interface ReactivityLines {
	readonly dependencies: readonly LineBlock[]
	readonly dependents: readonly LineBlock[]
}

/**
 * Una barra al principio de la línea. Además del color, las dos se distinguen por el trazo, por el
 * lado de la regla de desplazamiento en que aparecen y por el texto al pasar el cursor.
 */
function barType(color: string, stroke: 'solid' | 'dotted', lane: vscode.OverviewRulerLane): vscode.TextEditorDecorationType {
	return vscode.window.createTextEditorDecorationType({
		isWholeLine: true,
		borderColor: new vscode.ThemeColor(color),
		borderStyle: stroke,
		borderWidth: '0 0 0 2px',
		overviewRulerColor: new vscode.ThemeColor(color),
		overviewRulerLane: lane,
		rangeBehavior: vscode.DecorationRangeBehavior.ClosedClosed,
	})
}

/**
 * Señala, en el editor activo, las líneas de las que depende el valor reactivo o el `effect` del cursor
 * y las que dependen de él. Se activa con `meeko.editor.reactivityDependencies`.
 */
export class ReactivityDecorations implements vscode.Disposable {
	private readonly dependencies = barType('meeko.reactivity.dependencyBorder', 'solid', vscode.OverviewRulerLane.Left)
	private readonly dependents = barType('meeko.reactivity.dependentBorder', 'dotted', vscode.OverviewRulerLane.Right)
	private readonly timer = new Debouncer(requestDelay)
	private readonly requests = new LatestRequests()
	private readonly subscriptions: vscode.Disposable[]
	private painted: { readonly editor: vscode.TextEditor; readonly lines: ReactivityLines } | undefined

	/**
	 * @param clientFor Cliente cuyo servidor atiende un documento y anuncia la función, si lo hay.
	 */
	constructor(private readonly clientFor: (uri: vscode.Uri) => LanguageClient | undefined) {
		this.subscriptions = [
			vscode.window.onDidChangeTextEditorSelection(({ textEditor }) => {
				if (textEditor === vscode.window.activeTextEditor) this.schedule(textEditor)
			}),
			vscode.window.onDidChangeActiveTextEditor((editor) => {
				this.clear()
				this.schedule(editor)
			}),
			// Deshacer o formatear cambia el texto sin mover el cursor.
			vscode.workspace.onDidChangeTextDocument(({ document }) => {
				const editor = vscode.window.activeTextEditor
				if (editor?.document === document) this.schedule(editor)
			}),
			vscode.workspace.onDidChangeConfiguration((event) => {
				if (event.affectsConfiguration(`${meekoSettings}.${reactivitySetting}`)) void this.refresh()
			}),
		]
	}

	/** Líneas decoradas de un documento; las pruebas las leen. */
	shown(uri: vscode.Uri): ReactivityLines | undefined {
		return this.painted?.editor.document.uri.toString() === uri.toString() ? this.painted.lines : undefined
	}

	private schedule(editor: vscode.TextEditor | undefined): void {
		if (editor && isMeekoDocument(editor.document)) this.timer.schedule(() => void this.refresh())
	}

	/** Pide las dependencias del cursor del editor activo y las decora. */
	async refresh(): Promise<void> {
		const turn = this.requests.begin(cursorKey)
		const editor = vscode.window.activeTextEditor
		const document = editor?.document
		const enabled = document && isMeekoDocument(document) && vscode.workspace.getConfiguration(meekoSettings, document).get<boolean>(reactivitySetting, false)
		const client = enabled ? this.clientFor(document.uri) : undefined
		if (!editor || !document || !client) return this.clear()
		const { version } = document
		let found: ReactivityDependencies | null
		try {
			found = await client.sendRequest(reactivityRequest, client.code2ProtocolConverter.asTextDocumentPositionParams(document, editor.selection.active))
		} catch {
			found = null
		}
		// Un movimiento posterior del cursor tiene su propia petición, y un cambio del texto ha pedido otra.
		if (!this.requests.isCurrent(cursorKey, turn) || document.version !== version) return
		if (found) this.paint(editor, { dependencies: lineBlocks(found.dependencies, document.lineCount), dependents: lineBlocks(found.dependents, document.lineCount) })
		else this.clear()
	}

	private paint(editor: vscode.TextEditor, lines: ReactivityLines): void {
		const options = (blocks: readonly LineBlock[], hoverMessage: string): vscode.DecorationOptions[] => blocks.map(({ first, last }) => ({ range: new vscode.Range(first, 0, last, editor.document.lineAt(last).range.end.character), hoverMessage }))
		editor.setDecorations(this.dependencies, options(lines.dependencies, t('The reactive value at the cursor depends on this line.')))
		editor.setDecorations(this.dependents, options(lines.dependents, t('This line depends on the reactive value at the cursor.')))
		this.painted = { editor, lines }
	}

	/** Retira las decoraciones y descarta la petición en curso. */
	private clear(): void {
		this.requests.forget(cursorKey)
		if (!this.painted) return
		this.painted.editor.setDecorations(this.dependencies, [])
		this.painted.editor.setDecorations(this.dependents, [])
		this.painted = undefined
	}

	dispose(): void {
		this.timer.dispose()
		this.requests.clear()
		for (const disposable of [...this.subscriptions, this.dependencies, this.dependents]) disposable.dispose()
	}
}
