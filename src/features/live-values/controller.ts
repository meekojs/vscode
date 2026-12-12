import { readFile } from 'node:fs/promises'
import * as vscode from 'vscode'

import type { LiveDecoration } from './decorations'
import type { BridgeOff } from './dev-files'
import type { EditSignalArgument, LiveEntry } from './edit-signal'
import type { EditorLiveSignal, LiveGroup } from './model'

import { t } from '../../shared/l10n'
import { isMeekoDocument, meekoLanguageId, meekoSettings } from '../../shared/meeko'
import { BridgeConnection, isAlive } from './bridge-connection'
import { LiveDecorations } from './decorations'
import { bridgeDescriptorGlob, bridgeOffFromRecord, devServerRecordGlob, isWorkspaceBridgeDescriptor, isWorkspaceDevServerRecord } from './dev-files'
import { editSignal, entryOf } from './edit-signal'
import { groupSignals, hoverMarkdown, liveStatus } from './model'
import { localWorkspacePath, reconcileWatchedFolders } from './workspace'

const editCommand = 'meeko.live.editSignal'
const reconnectCommand = 'meeko.live.reconnect'
/** Archivos de `meeko dev` que se buscan por carpeta: sobran para un workspace y acotan la búsqueda. */
const maxDevFiles = 50
const caseInsensitive = process.platform === 'win32' || process.platform === 'darwin'

/** `true` si `folder` es la carpeta más interna que contiene `uri`. */
function belongsTo(folder: vscode.WorkspaceFolder, uri: vscode.Uri): boolean {
	return vscode.workspace.getWorkspaceFolder(uri)?.uri.toString() === folder.uri.toString()
}

/** Estado observable de los valores en vivo, para las pruebas del host de VS Code. */
export interface MeekoLiveApi {
	readonly connected: boolean
	/** Texto de la barra de estado, o `undefined` si está oculta. */
	readonly status: string | undefined
	readonly connections: number
	decorations(uri: vscode.Uri): LiveDecoration[]
	signals(uri: vscode.Uri): EditorLiveSignal[]
}

/**
 * Valores en vivo de `meeko dev` junto al código: vigila los descriptores del puente,
 * mantiene una conexión por servidor de desarrollo, decora las declaraciones de señales,
 * añade un hover con el valor de cada instancia y el comando para editarlo.
 */
export function registerLiveValues(context: vscode.ExtensionContext, output: vscode.LogOutputChannel): MeekoLiveApi {
	const connections = new Map<string, BridgeConnection>()
	/** `meeko dev` en marcha sin puente, por la ruta de su `.meeko/dev/server.json`. */
	const bridgesOff = new Map<string, BridgeOff>()
	const folderWatchers = new Map<string, vscode.Disposable[]>()
	let disposed = false
	let statusVisible = false

	const settings = () => {
		const configuration = vscode.workspace.getConfiguration(meekoSettings)
		return {
			enabled: vscode.workspace.isTrusted && configuration.get<boolean>('live.enabled', true),
			inline: configuration.get<boolean>('live.inlineValues', true),
		}
	}

	/** Las rutas relativas sólo se aceptan para archivos dentro de una carpeta local actual del workspace. */
	const workspacePath = (uri: vscode.Uri): string | undefined => {
		if (uri.scheme !== 'file') return undefined
		const folder = vscode.workspace.getWorkspaceFolder(uri)
		if (!folder || folder.uri.scheme !== 'file') return undefined
		return localWorkspacePath(folder.uri.fsPath, uri.fsPath)
	}

	const status = vscode.window.createStatusBarItem('meeko.live', vscode.StatusBarAlignment.Right, 100)
	status.name = 'Meeko live'
	status.command = reconnectCommand
	context.subscriptions.push(status)

	const entries = (): LiveEntry[] => {
		const all: LiveEntry[] = []
		for (const [key, connection] of connections) {
			for (const signal of connection.signals.values()) all.push({ key, connection, signal })
		}
		return all
	}

	const groupsFor = (document: vscode.TextDocument): LiveGroup[] =>
		workspacePath(document.uri) !== undefined
			? groupSignals(
					entries().map((entry) => entry.signal),
					document.uri.fsPath,
					caseInsensitive,
				)
			: []

	const decorations = new LiveDecorations((document) => {
		const live = settings()
		return live.enabled && live.inline ? groupsFor(document) : undefined
	})

	const updateStatus = (): void => {
		const live = settings()
		const activeEditor = vscode.window.activeTextEditor?.document
		const active = activeEditor && isMeekoDocument(activeEditor) && workspacePath(activeEditor.uri) !== undefined
		// Un registro cuyo proceso terminó sin retirarlo (un meeko dev matado) ya no cuenta.
		for (const [key, off] of bridgesOff) if (!isAlive(off.pid)) bridgesOff.delete(key)
		if (!live.enabled || (connections.size === 0 && bridgesOff.size === 0 && !active)) {
			status.hide()
			statusVisible = false
			return
		}
		const connected = [...connections.values()].filter((connection) => connection.isConnected).map((connection) => connection.url ?? 'meeko dev')
		const shown = liveStatus(connected, connections.size, [...bridgesOff.values()])
		status.text = shown.text
		status.tooltip = shown.tooltip
		status.show()
		statusVisible = true
	}

	const connect = (uri: vscode.Uri): void => {
		if (disposed || !settings().enabled) return
		// El observador también informa de descriptores de paquetes enlazados y de proyectos temporales bajo `.meeko/`.
		const path = workspacePath(uri)
		if (!path || !isWorkspaceBridgeDescriptor(path)) return
		const key = uri.fsPath
		let connection = connections.get(key)
		if (!connection) {
			connection = new BridgeConnection({
				descriptor: key,
				onState: (connected) => {
					output.info(`Meeko live: ${connected ? 'conectado a' : 'desconectado de'} ${connection?.url ?? key}`)
					updateStatus()
				},
				onChange: (change) => decorations.changed(change),
				log: (message) => output.debug(message),
			})
			connections.set(key, connection)
			updateStatus()
		}
		connection.reload()
	}

	const disconnect = (uri: vscode.Uri): void => {
		const connection = connections.get(uri.fsPath)
		if (!connection) return
		connections.delete(uri.fsPath)
		connection.dispose()
		updateStatus()
		decorations.schedule()
	}

	const disconnectAll = (): void => {
		for (const connection of connections.values()) connection.dispose()
		connections.clear()
		bridgesOff.clear()
		updateStatus()
		decorations.schedule()
	}

	/** Lee el registro de un `meeko dev`: desde Meeko 1.7.1 dice si se arrancó sin puente y por qué. */
	const readRecord = async (uri: vscode.Uri): Promise<void> => {
		const path = workspacePath(uri)
		if (disposed || !settings().enabled || !path || !isWorkspaceDevServerRecord(path)) return
		let off: BridgeOff | undefined
		try {
			off = bridgeOffFromRecord(await readFile(uri.fsPath, 'utf8'))
		} catch {
			off = undefined
		}
		// Una carpeta puede retirarse mientras la lectura asíncrona está en curso.
		if (disposed || !settings().enabled || workspacePath(uri) === undefined) return
		if (off && isAlive(off.pid)) bridgesOff.set(uri.fsPath, off)
		else bridgesOff.delete(uri.fsPath)
		updateStatus()
	}

	const dropRecord = (uri: vscode.Uri): void => {
		if (bridgesOff.delete(uri.fsPath)) updateStatus()
	}

	const discover = async (folder: vscode.WorkspaceFolder): Promise<void> => {
		if (disposed || !settings().enabled || folder.uri.scheme !== 'file') return
		const [found, records] = await Promise.all([
			vscode.workspace.findFiles(new vscode.RelativePattern(folder, bridgeDescriptorGlob), '**/node_modules/**', maxDevFiles),
			vscode.workspace.findFiles(new vscode.RelativePattern(folder, devServerRecordGlob), '**/node_modules/**', maxDevFiles),
		])
		for (const uri of found) if (belongsTo(folder, uri)) connect(uri)
		await Promise.all(records.filter((uri) => belongsTo(folder, uri)).map(readRecord))
	}

	const discoverAll = async (): Promise<void> => {
		await Promise.all((vscode.workspace.workspaceFolders ?? []).map(discover))
	}

	const reconcileFolders = (): void => {
		const added = reconcileWatchedFolders(vscode.workspace.workspaceFolders ?? [], folderWatchers, (folder) => {
			const watch = (glob: string, found: (uri: vscode.Uri) => void, gone: (uri: vscode.Uri) => void): vscode.Disposable[] => {
				const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(folder, glob))
				const owned =
					(handle: (uri: vscode.Uri) => void) =>
					(uri: vscode.Uri): void => {
						if (belongsTo(folder, uri)) handle(uri)
					}
				return [watcher, watcher.onDidCreate(owned(found)), watcher.onDidChange(owned(found)), watcher.onDidDelete(owned(gone))]
			}
			return [...watch(bridgeDescriptorGlob, connect, disconnect), ...watch(devServerRecordGlob, (uri) => void readRecord(uri), dropRecord)]
		})
		for (const key of connections.keys()) {
			if (workspacePath(vscode.Uri.file(key)) === undefined) disconnect(vscode.Uri.file(key))
		}
		for (const key of bridgesOff.keys()) {
			if (workspacePath(vscode.Uri.file(key)) === undefined) dropRecord(vscode.Uri.file(key))
		}
		for (const folder of added) void discover(folder)
		updateStatus()
		decorations.schedule()
	}

	context.subscriptions.push(
		{
			dispose: () => {
				disposed = true
				for (const watchers of folderWatchers.values()) for (const watcher of watchers) watcher.dispose()
				folderWatchers.clear()
				disconnectAll()
				decorations.dispose()
			},
		},
		vscode.window.onDidChangeVisibleTextEditors(() => decorations.schedule()),
		vscode.window.onDidChangeActiveTextEditor(() => {
			updateStatus()
		}),
		vscode.workspace.onDidChangeTextDocument((event) => {
			if (isMeekoDocument(event.document)) decorations.schedule()
		}),
		vscode.workspace.onDidChangeWorkspaceFolders(reconcileFolders),
		vscode.workspace.onDidChangeConfiguration((event) => {
			if (!event.affectsConfiguration(`${meekoSettings}.live`)) return
			if (settings().enabled) void discoverAll()
			else disconnectAll()
			updateStatus()
			decorations.schedule()
		}),
		vscode.workspace.onDidGrantWorkspaceTrust(() => {
			void discoverAll()
			updateStatus()
		}),
	)

	const groupAt = (document: vscode.TextDocument, position: vscode.Position): LiveGroup | undefined => {
		const range = document.getWordRangeAtPosition(position, /[A-Za-z_$][\w$]*/)
		if (!range) return undefined
		const word = document.getText(range)
		return groupsFor(document).find((group) => group.name === word)
	}

	const editLink = (signal: EditorLiveSignal): string => {
		const entry = entryOf(entries(), signal)
		return `command:${editCommand}?${encodeURIComponent(JSON.stringify([{ id: signal.id, ...(entry ? { bridge: entry.key } : {}) }]))}`
	}

	context.subscriptions.push(
		vscode.languages.registerHoverProvider(
			{ language: meekoLanguageId, scheme: 'file' },
			{
				provideHover(document, position) {
					if (!settings().enabled) return undefined
					const group = groupAt(document, position)
					if (!group) return undefined
					const markdown = new vscode.MarkdownString(hoverMarkdown(group, editLink))
					markdown.isTrusted = { enabledCommands: [editCommand] }
					return new vscode.Hover(markdown)
				},
			},
		),
	)

	context.subscriptions.push(
		vscode.commands.registerCommand(editCommand, (argument?: EditSignalArgument) => editSignal({ entries, groupAt }, argument)),
		vscode.commands.registerCommand(reconnectCommand, async () => {
			if (!settings().enabled) {
				void vscode.window.showInformationMessage(t('Meeko live is disabled (meeko.live.enabled) or the workspace is not trusted.'))
				return
			}
			for (const connection of connections.values()) connection.reload()
			await discoverAll()
		}),
	)

	reconcileFolders()

	return {
		get connected() {
			return [...connections.values()].some((connection) => connection.isConnected)
		},
		get connections() {
			return connections.size
		},
		get status() {
			return statusVisible ? status.text : undefined
		},
		decorations: (uri) => (workspacePath(uri) !== undefined ? decorations.shown(uri) : []),
		signals: (uri) =>
			workspacePath(uri) === undefined
				? []
				: groupSignals(
						entries().map((entry) => entry.signal),
						uri.fsPath,
						caseInsensitive,
					).flatMap((group) => group.signals),
	}
}
