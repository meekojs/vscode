import * as vscode from 'vscode'

import type { ExecutionZoneItem, ExecutionZoneKind } from './ranges'

import { Debouncer } from '../../shared/debouncer'
import { LatestRequests } from '../../shared/latest-requests'
import { isMeekoDocument, meekoSettings } from '../../shared/meeko'
import { executionZoneKinds, zoneDecorationRanges } from './ranges'

/** Petición personalizada del servidor de lenguaje de Meeko. */
export const executionZonesRequest = 'meeko/executionZones'

/** Ajuste que activa y desactiva las decoraciones. */
const executionZonesSetting = 'editor.executionZones'

/** Envía `meeko/executionZones`; `null` para un documento que el servidor no modela. */
export type ZoneSource = (uri: string) => Promise<{ zones: ExecutionZoneItem[] } | null>

/** Decoraciones de los tipos de zona, a partir de los colores que la extensión aporta a los temas. */
function decorationTypes(extension: vscode.Uri): Record<ExecutionZoneKind, vscode.TextEditorDecorationType> {
	const icon = (kind: ExecutionZoneKind, theme: 'light' | 'dark') => vscode.Uri.joinPath(extension, 'icons', 'zones', `${kind}-${theme}.svg`)
	const create = (kind: ExecutionZoneKind) =>
		vscode.window.createTextEditorDecorationType({
			isWholeLine: true,
			backgroundColor: new vscode.ThemeColor(`meeko.executionZone.${kind}Background`),
			rangeBehavior: vscode.DecorationRangeBehavior.ClosedClosed,
			light: { gutterIconPath: icon(kind, 'light'), gutterIconSize: 'contain' },
			dark: { gutterIconPath: icon(kind, 'dark'), gutterIconSize: 'contain' },
		})
	return { server: create('server'), shared: create('shared'), browser: create('browser') }
}

/** Editores visibles del documento con la URI `key`. */
function editorsShowing(key: string): vscode.TextEditor[] {
	return vscode.window.visibleTextEditors.filter((editor) => editor.document.uri.toString() === key)
}

/**
 * Muestra las zonas de ejecución de los editores `.meeko` visibles: una barra en el margen y un color
 * de línea tenue para el código que se ejecuta sólo en el servidor, en ambos lados y sólo en el
 * navegador. La primera línea de cada zona la explica al pasar el cursor.
 */
export class ExecutionZoneDecorations implements vscode.Disposable {
	private readonly types: Record<ExecutionZoneKind, vscode.TextEditorDecorationType>
	private readonly subscriptions: vscode.Disposable[] = []
	private readonly timers = new Map<string, Debouncer>()
	private readonly requests = new LatestRequests()
	/** Zonas aplicadas a cada documento abierto, por URI; las pruebas las leen. */
	readonly applied = new Map<string, readonly ExecutionZoneItem[]>()

	constructor(
		extension: vscode.Uri,
		private readonly source: ZoneSource,
		private readonly delay = 250,
	) {
		this.types = decorationTypes(extension)
		this.subscriptions.push(
			vscode.window.onDidChangeVisibleTextEditors(() => this.refreshVisible()),
			vscode.workspace.onDidChangeTextDocument(({ document }) => this.schedule(document)),
			vscode.workspace.onDidSaveTextDocument((document) => this.schedule(document)),
			vscode.workspace.onDidCloseTextDocument((document) => this.forget(document.uri.toString())),
			// Cambiar el modo de lenguaje de un editor visible cierra y abre el documento: el cierre
			// descarta su estado, así que la apertura lo pinta de nuevo, o lo limpia si ya no es Meeko.
			vscode.workspace.onDidOpenTextDocument((document) => (isMeekoDocument(document) ? this.schedule(document) : this.clear(document))),
			vscode.workspace.onDidChangeConfiguration((event) => {
				if (event.affectsConfiguration(`${meekoSettings}.${executionZonesSetting}`)) this.refreshVisible()
			}),
		)
		this.refreshVisible()
	}

	private enabled(document: vscode.TextDocument): boolean {
		return vscode.workspace.getConfiguration(meekoSettings, document).get<boolean>(executionZonesSetting, true)
	}

	/** Pide y aplica las zonas de cada editor `.meeko` visible. */
	refreshVisible(): void {
		const documents = new Set(vscode.window.visibleTextEditors.map((editor) => editor.document).filter(isMeekoDocument))
		for (const document of documents) void this.refresh(document)
	}

	private schedule(document: vscode.TextDocument): void {
		if (!isMeekoDocument(document)) return
		const key = document.uri.toString()
		let timer = this.timers.get(key)
		if (!timer) {
			timer = new Debouncer(this.delay)
			this.timers.set(key, timer)
		}
		timer.schedule(() => {
			// Un documento oculto se refresca cuando un editor lo vuelve a mostrar.
			if (editorsShowing(key).length) void this.refresh(document)
		})
	}

	/** Retira las decoraciones de los editores visibles de un documento que (ya) no es `.meeko`. */
	private clear(document: vscode.TextDocument): void {
		for (const editor of editorsShowing(document.uri.toString())) {
			for (const kind of executionZoneKinds) editor.setDecorations(this.types[kind], [])
		}
	}

	/** Descarta el estado de un documento cerrado; una petición en vuelo para él se descarta al responder. */
	private forget(key: string): void {
		this.timers.get(key)?.dispose()
		this.timers.delete(key)
		this.requests.forget(key)
		this.applied.delete(key)
	}

	/** Pide las zonas de un documento y decora sus editores visibles. */
	async refresh(document: vscode.TextDocument): Promise<void> {
		// Un documento cerrado no tiene editores, y su estado nunca se volvería a descartar.
		if (document.isClosed) return
		const key = document.uri.toString()
		const turn = this.requests.begin(key)
		let zones: readonly ExecutionZoneItem[] = []
		// El servidor modela documentos abiertos de cualquier esquema, no sólo archivos en disco; sin un cliente
		// para el documento, o cuando el servidor no lo modela, la respuesta es sin zonas.
		if (this.enabled(document)) {
			try {
				zones = (await this.source(key))?.zones ?? []
			} catch {
				zones = []
			}
		}
		// Una petición más reciente para el mismo documento gana, y un documento cerrado entretanto no conserva estado.
		if (!this.requests.isCurrent(key, turn)) return
		this.applied.set(key, zones)
		const lines = { lineCount: document.lineCount, lineLength: (line: number) => document.lineAt(line).range.end.character }
		for (const editor of editorsShowing(key)) {
			for (const kind of executionZoneKinds) {
				editor.setDecorations(
					this.types[kind],
					zoneDecorationRanges(zones, kind, lines).map((range): vscode.DecorationOptions => ({
						range: new vscode.Range(range.startLine, range.startCharacter, range.endLine, range.endCharacter),
						...(range.hover === undefined ? {} : { hoverMessage: new vscode.MarkdownString(range.hover) }),
					})),
				)
			}
		}
	}

	dispose(): void {
		for (const timer of this.timers.values()) timer.dispose()
		this.timers.clear()
		this.requests.clear()
		for (const subscription of this.subscriptions) subscription.dispose()
		for (const type of Object.values(this.types)) type.dispose()
	}
}
