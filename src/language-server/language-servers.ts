import type { DocumentFormattingParams, ErrorHandler, LanguageClient, LanguageClientOptions, MessageSignature, ServerCapabilities, ServerOptions, TextEdit } from 'vscode-languageclient/node'

import * as vscode from 'vscode'
import { CloseAction, DocumentFormattingRequest, DocumentRangeFormattingRequest, ErrorAction, State, Trace, TransportKind } from 'vscode-languageclient/node'

import type { MeekoFeature } from './announced-features'
import type { PlannedClient } from './client-plan'
import type { ResolvedLanguageServer } from './server-resolution'
import type { ServerState } from './server-status'

import { withDeadline } from '../shared/deadline'
import { Debouncer } from '../shared/debouncer'
import { t } from '../shared/l10n'
import { meekoLanguageId, meekoSettings } from '../shared/meeko'
import { errorMessage } from '../shared/values'
import { announces } from './announced-features'
import { clientMiddleware } from './client-middleware'
import { freeSlot, globalKey, planClients, reconcileClients } from './client-plan'
import { compileCacheFolder, removeStaleCompileCaches } from './compile-cache'
import { DiagnosticOwners } from './diagnostic-owners'
import { looseComponent, looseSchemes, ownerOf } from './document-owner'
import { DetachedLanguageClient, MeekoLanguageClient } from './language-client'
import { LinkedWorktrees } from './linked-worktrees'
import { resolveLanguageServer } from './server-resolution'
import { initializationOptions } from './server-settings'

/** Servidor incluido en la extensión, relativo a su raíz. */
const bundledServer = 'dist/server.js'

/** Componentes de una carpeta. */
const componentPattern = '**/*.meeko'

/** Primer puerto de depuración de los servidores; cada cliente suma su desplazamiento. */
const debugPort = 6009

/** Espera máxima a que un cliente que se reinicia vuelva a estar en ejecución antes de detenerlo. */
const restartTimeout = 10_000

/**
 * Espera máxima a que un servidor responda a `initialize`. Un servidor que se cuelga cuenta como
 * uno que no arrancó; sin límite, su carpeta quedaría como `starting` para siempre.
 */
const startTimeout = 30_000

/**
 * Espera antes de detener el cliente global cuando se cierra su último documento: cerrar una
 * pestaña y abrir otro archivo suelto justo después conserva el mismo servidor.
 */
const idleGlobalDelay = 2_000

/** Los documentos que atiende un servidor en marcha. */
export interface ServerScope {
	/** Los `.meeko` del cliente. */
	readonly components: readonly vscode.DocumentFilter[]
	/** `undefined` en el cliente global. */
	readonly folder: undefined | vscode.WorkspaceFolder
	/** Clave del cliente: la URI de su carpeta, o la global. */
	readonly key: string
}

/** Un cliente que existe para una carpeta; los `failed` se conservan para que un refresco no los reintente. */
interface ClientEntry {
	client: MeekoLanguageClient | undefined
	disposables: vscode.Disposable[]
	error: string | undefined
	readonly folder: undefined | vscode.WorkspaceFolder
	readonly key: string
	readonly name: string
	/** Se resuelve cuando termina el primer arranque, incluido el paso al servidor empaquetado si hace falta. */
	ready: Promise<void>
	resolution: ResolvedLanguageServer
	/** Documentos que atiende el cliente, antes de que el middleware descarte los de otro cliente. */
	selector: readonly vscode.DocumentFilter[]
	/** Lo que se usó para crear el cliente; uno distinto lo reinicia. */
	readonly signature: string
	/** Desplazamiento del puerto de depuración. */
	readonly slot: number
	/** Terminó el primer arranque: desde entonces, una conexión cerrada reinicia el servidor. */
	started: boolean
	state: ServerState['state']
	stopping: boolean
}

/** Un cliente que debería existir, con todo lo que necesita su arranque. */
interface ClientTarget {
	readonly configuration: vscode.WorkspaceConfiguration
	readonly folder: undefined | vscode.WorkspaceFolder
	readonly name: string
	readonly plan: PlannedClient
	readonly resolution: ResolvedLanguageServer
	/** Esquemas del cliente global; un cliente de carpeta usa el esquema de su carpeta. */
	readonly schemes: readonly string[]
	readonly signature: string
	readonly trusted: boolean
}

/** Un servidor al que no se puede preguntar: nunca arrancó, o se detuvo y no se reinició. */
function down(entry: ClientEntry): boolean {
	return entry.state === 'failed' || entry.state === 'stopped'
}

/**
 * Gestiona un cliente de lenguaje por carpeta del workspace, para que los proyectos usen distintas
 * versiones de Meeko, y uno global para los documentos fuera de las carpetas. Cada documento
 * pertenece a un cliente: el de su carpeta más interna.
 */
export class LanguageServers {
	private readonly entries = new Map<string, ClientEntry>()
	private readonly diagnosticOwners = new DiagnosticOwners()
	private readonly worktrees = new LinkedWorktrees()
	private readonly compileCache: string
	private readonly idleGlobal = new Debouncer(idleGlobalDelay)
	private pending: Promise<void> = Promise.resolve()
	private disposed = false

	constructor(
		private readonly context: vscode.ExtensionContext,
		private readonly output: vscode.LogOutputChannel,
		/** `settled` es `false` mientras arrancan los servidores: hay estado que mostrar, pero aún ningún servidor al que preguntar. */
		private readonly changed: (settled: boolean) => void,
	) {
		const storage = context.globalStorageUri.fsPath
		const { version } = context.extension.packageJSON as { version: string }
		this.compileCache = compileCacheFolder(storage, version)
		void removeStaleCompileCaches(storage, version)
		for (const document of vscode.workspace.textDocuments) this.trackWorktree(document)
	}

	/** Servidor de la primera carpeta que tiene uno en marcha. */
	get first(): ResolvedLanguageServer | undefined {
		const keys = [...(vscode.workspace.workspaceFolders ?? []).map((folder) => folder.uri.toString()), globalKey]
		for (const key of keys) {
			const entry = this.entries.get(key)
			if (entry && !down(entry)) return entry.resolution
		}
		return undefined
	}

	/** La entrada que atiende un documento, si a su servidor se le puede preguntar. */
	private liveEntry(uri: vscode.Uri): ClientEntry | undefined {
		const entry = this.entries.get(ownerOf(uri))
		return entry && !down(entry) ? entry : undefined
	}

	clientFor(uri: vscode.Uri): LanguageClient | undefined {
		return this.liveEntry(uri)?.client
	}

	resolutionFor(uri: vscode.Uri): ResolvedLanguageServer | undefined {
		return this.liveEntry(uri)?.resolution
	}

	/** El cliente de un documento, si su servidor está en marcha y anuncia `feature`. */
	announcing(uri: vscode.Uri, feature: MeekoFeature): LanguageClient | undefined {
		const entry = this.entries.get(ownerOf(uri))
		return entry?.state === 'running' && announces(entry.client?.initializeResult?.capabilities, feature) ? entry.client : undefined
	}

	/** Los servidores en marcha cuyas capacidades cumplen `supports`. */
	scopes(supports: (capabilities: ServerCapabilities) => boolean): ServerScope[] {
		return [...this.entries.values()].flatMap(({ client, folder, key, selector, state }) => {
			const capabilities = client?.initializeResult?.capabilities
			return state === 'running' && capabilities && supports(capabilities) ? [{ components: selector, folder, key }] : []
		})
	}

	/**
	 * Formatea un documento con el servidor de su cliente. Es el único formateador de la extensión:
	 * los clientes no registran ninguno, véase {@link MeekoLanguageClient}.
	 */
	formattingEdits(document: vscode.TextDocument, options: vscode.FormattingOptions, token: vscode.CancellationToken): Promise<undefined | vscode.TextEdit[]> {
		return this.format(document, options, token, 'documentFormattingProvider', DocumentFormattingRequest.type, (client, params) => client.sendRequest(DocumentFormattingRequest.type, params, token))
	}

	/** Formatea un rango de un documento con el servidor de su cliente; también es el único. */
	rangeFormattingEdits(document: vscode.TextDocument, range: vscode.Range, options: vscode.FormattingOptions, token: vscode.CancellationToken): Promise<undefined | vscode.TextEdit[]> {
		return this.format(document, options, token, 'documentRangeFormattingProvider', DocumentRangeFormattingRequest.type, (client, params) => client.sendRequest(DocumentRangeFormattingRequest.type, { ...params, range: client.code2ProtocolConverter.asRange(range) }, token))
	}

	private async format(document: vscode.TextDocument, options: vscode.FormattingOptions, token: vscode.CancellationToken, capability: 'documentFormattingProvider' | 'documentRangeFormattingProvider', type: MessageSignature, send: (client: LanguageClient, params: DocumentFormattingParams) => Promise<null | TextEdit[]>): Promise<undefined | vscode.TextEdit[]> {
		const entry = this.liveEntry(document.uri)
		const client = entry?.client
		// Un documento que el cliente nunca abrió en su servidor, o un servidor sin ese formateo.
		if (!entry || !client?.initializeResult?.capabilities[capability] || !vscode.languages.match(entry.selector, document)) return undefined
		const files = vscode.workspace.getConfiguration('files', document)
		const fileOptions = Object.fromEntries(
			['trimTrailingWhitespace', 'trimFinalNewlines', 'insertFinalNewline'].flatMap((name) => {
				const value = files.get<boolean>(name)
				return value === undefined ? [] : [[name, value]]
			}),
		) as Record<string, boolean>
		const params: DocumentFormattingParams = {
			options: client.code2ProtocolConverter.asFormattingOptions(options, fileOptions),
			textDocument: client.code2ProtocolConverter.asTextDocumentIdentifier(document),
		}
		try {
			const edits = await send(client, params)
			return token.isCancellationRequested ? undefined : await client.protocol2CodeConverter.asTextEdits(edits, token)
		} catch (error) {
			return client.handleFailedRequest(type, token, error, undefined)
		}
	}

	/** Estado del servidor que atiende un documento, también cuando falló al arrancar. */
	stateFor(uri: vscode.Uri): ServerState | undefined {
		const entry = this.entries.get(ownerOf(uri))
		return entry ? { folder: entry.name, resolution: entry.resolution, state: entry.state, ...(entry.error === undefined ? {} : { error: entry.error }) } : undefined
	}

	private trackWorktree({ uri }: vscode.TextDocument): void {
		if (uri.scheme === 'file') this.worktrees.opened(uri.fsPath)
	}

	/** El cliente global arranca con el primer `.meeko` abierto fuera de las carpetas del workspace. */
	documentOpened(document: vscode.TextDocument): void {
		this.trackWorktree(document)
		// También con un cliente global: el refresco que lo detiene puede estar en cola, y se ejecuta primero.
		if (this.disposed || !looseComponent(document)) return
		void this.refresh().catch(() => undefined)
	}

	/**
	 * El cliente global se detiene cuando ya no queda abierto ningún `.meeko` fuera de las carpetas del
	 * workspace. El refresco lee los documentos abiertos cuando le llega el turno, así que uno
	 * reabierto entretanto conserva el cliente.
	 */
	documentClosed(document: vscode.TextDocument): void {
		if (this.disposed || !this.entries.has(globalKey) || !looseComponent(document)) return
		this.idleGlobal.schedule(() => void this.refresh().catch(() => undefined))
	}

	/**
	 * Serializa los cambios causados por la confianza, la configuración y las carpetas del workspace.
	 * Sólo se reinician los clientes cuya carpeta, servidor u opciones cambiaron; `force` reinicia
	 * todos. Un servidor que no arranca no rechaza: queda como `failed` para {@link stateFor}.
	 *
	 * La cola sólo contiene las detenciones y la creación de los clientes: la promesa devuelta también
	 * espera a que arranquen los servidores, pero el siguiente refresco no, y detiene un arranque que
	 * se cuelga.
	 */
	refresh(force = false): Promise<void> {
		if (this.disposed) return this.pending
		const reconciled = this.pending.then(() => this.reconcile(force))
		this.pending = reconciled.then(
			() => undefined,
			(error: unknown) => {
				this.output.error(`No se pudo iniciar el servidor de Meeko: ${errorMessage(error)}`)
			},
		)
		return reconciled.then(async (starting) => {
			await Promise.all(starting)
		})
	}

	private targets(): ClientTarget[] {
		const folders = vscode.workspace.workspaceFolders ?? []
		const byKey = new Map(folders.map((folder) => [folder.uri.toString(), folder]))
		const trusted = vscode.workspace.isTrusted
		const planned = planClients({ folders: [...byKey.keys()], looseDocuments: vscode.workspace.textDocuments.some(looseComponent) })
		return planned.map((plan) => {
			const folder = plan.folder === undefined ? undefined : byKey.get(plan.folder)
			const configuration = vscode.workspace.getConfiguration(meekoSettings, folder?.uri)
			const local = folder === undefined || folder.uri.scheme === 'file'
			const resolution = resolveLanguageServer({
				bundled: this.context.asAbsolutePath(bundledServer),
				folders: folder?.uri.scheme === 'file' ? [folder.uri.fsPath] : [],
				preferWorkspace: trusted && local && configuration.get<boolean>('languageServer.preferWorkspace', true),
			})
			// Sin carpetas, el cliente global atiende todos los esquemas, como siempre hizo una ventana de archivo único.
			const schemes = folder ? [folder.uri.scheme] : folders.length ? looseSchemes : ['*']
			const signature = JSON.stringify([resolution.module, resolution.source, resolution.version, trusted, configuration.get<boolean>('languageServer.warmup', true), plan.excluded, schemes])
			return { configuration, folder, name: folder?.name ?? globalKey, plan, resolution, schemes, signature, trusted }
		})
	}

	/** Detiene y crea los clientes que cambiaron; devuelve los arranques en curso, que nunca se rechazan. */
	private async reconcile(force: boolean): Promise<Promise<void>[]> {
		if (this.disposed) return []
		const targets = this.targets()
		const wanted = new Map(targets.map((target) => [target.plan.key, target.signature]))
		const running = new Map([...this.entries].map(([key, entry]) => [key, entry.signature]))
		const changes = reconcileClients(running, wanted, force)
		if (!changes.stop.length && !changes.start.length) return []
		let starting: Promise<void>[] = []
		try {
			await Promise.all(changes.stop.map((key) => this.stop(key)))
			// Independientes: ni el fallo ni la espera de una carpeta retienen a las demás.
			if (!this.disposed) starting = targets.filter((target) => changes.start.includes(target.plan.key)).map((target) => this.start(target))
		} finally {
			this.changed(starting.length === 0)
		}
		return starting
	}

	/** Crea la entrada de un cliente y lo arranca; la promesa se resuelve con su primer arranque. */
	private start(target: ClientTarget): Promise<void> {
		const entry: ClientEntry = {
			client: undefined,
			disposables: [],
			error: undefined,
			folder: target.folder,
			key: target.plan.key,
			name: target.name,
			ready: Promise.resolve(),
			resolution: target.resolution,
			selector: [],
			signature: target.signature,
			slot: freeSlot([...this.entries.values()].map((other) => other.slot)),
			started: false,
			state: 'starting',
			stopping: false,
		}
		this.entries.set(entry.key, entry)
		entry.ready = this.bringUp(entry, target).then(
			() => this.settled(entry),
			(error: unknown) => {
				this.output.error(`No se pudo iniciar el servidor de Meeko [${entry.name}]: ${errorMessage(error)}`)
				if (!entry.stopping) entry.state = 'failed'
				this.settled(entry)
			},
		)
		return entry.ready
	}

	/** El arranque de un cliente terminó, bien o mal: los editores de sus documentos ya pueden preguntarle. */
	private settled(entry: ClientEntry): void {
		if (!entry.stopping && !this.disposed) this.changed(true)
	}

	/** Arranca el servidor de una entrada, y el incluido cuando el del workspace no arranca. */
	private async bringUp(entry: ClientEntry, target: ClientTarget): Promise<void> {
		let failure: string
		try {
			await this.launch(entry, target)
			return
		} catch (error) {
			// `stop` terminó el arranque y libera el cliente.
			if (entry.stopping) return
			failure = errorMessage(error)
			this.output.error(`No se pudo iniciar el servidor de Meeko [${entry.name}] (${entry.resolution.source} ${entry.resolution.module}): ${failure}`)
			await this.release(entry)
		}
		if (entry.stopping) return
		if (entry.resolution.source === 'workspace' && !this.disposed) {
			const workspacePackage = entry.resolution.version ? `@meekojs/meeko ${entry.resolution.version}` : '@meekojs/meeko'
			entry.resolution = { module: this.context.asAbsolutePath(bundledServer), reason: t('the workspace server of {0} failed to start: {1}', workspacePackage, failure), source: 'bundled' }
			entry.state = 'starting'
			try {
				await this.launch(entry, target)
				this.notify('warning', t('The language server of {0} in "{1}" failed to start; Meeko is using the one bundled with the extension.', workspacePackage, entry.name))
				return
			} catch (error) {
				if (entry.stopping) return
				failure = errorMessage(error)
				this.output.error(`Tampoco arrancó el servidor incluido de Meeko [${entry.name}]: ${failure}`)
				await this.release(entry)
			}
			if (entry.stopping) return
		}
		entry.state = 'failed'
		entry.error = failure
		this.notify('error', t('The Meeko language server failed to start in "{0}": {1}', entry.name, failure))
	}

	private notify(kind: 'error' | 'warning', message: string): void {
		const show = kind === 'error' ? vscode.window.showErrorMessage : vscode.window.showWarningMessage
		void show(message, t('Show Output')).then((choice) => {
			if (choice) this.output.show()
		})
	}

	private async launch(entry: ClientEntry, target: ClientTarget): Promise<void> {
		const { folder } = target
		const { resolution } = entry
		const serverOptions: ServerOptions = {
			debug: { module: resolution.module, options: { execArgv: ['--nolazy', `--inspect=${debugPort + entry.slot}`] }, transport: TransportKind.ipc },
			run: { module: resolution.module, options: { env: { NODE_COMPILE_CACHE: this.compileCache } }, transport: TransportKind.ipc },
		}
		let fallback: ErrorHandler | undefined
		entry.selector = target.schemes.map((scheme) => ({ language: meekoLanguageId, scheme, ...(folder ? { pattern: new vscode.RelativePattern(folder, componentPattern) } : {}) }))
		const clientOptions: LanguageClientOptions = {
			documentSelector: target.schemes.map((scheme) => ({ language: meekoLanguageId, scheme, ...(folder ? { pattern: { baseUri: folder.uri.toString(), pattern: componentPattern } } : {}) })),
			...(folder ? { workspaceFolder: folder } : {}),
			errorHandler: {
				// Un servidor que muere mientras arranca no se reinicia: el arranque falla de inmediato.
				closed: () => (entry.started && fallback ? fallback.closed() : { action: CloseAction.DoNotRestart, handled: true }),
				error: (error, message, count) => fallback?.error(error, message, count) ?? { action: ErrorAction.Continue },
			},
			// Esta clase informa del fallo y recurre al servidor incluido.
			initializationFailedHandler: () => false,
			initializationOptions: initializationOptions({ configuration: target.configuration, key: entry.key, trusted: target.trusted }),
			middleware: clientMiddleware({
				client: () => entry.client,
				detached: folder === undefined,
				ignoresChange: (uri) => folder?.uri.scheme === 'file' && uri.scheme === 'file' && this.worktrees.ignores(folder.uri.fsPath, uri.fsPath),
				key: entry.key,
				routeDiagnostics: (uri, count) => this.routeDiagnostics(entry, uri, count),
			}),
			outputChannel: this.output,
		}
		const client = new (folder ? MeekoLanguageClient : DetachedLanguageClient)('meeko', `Meeko (${entry.name})`, serverOptions, clientOptions)
		fallback = client.createDefaultErrorHandler()
		entry.client = client
		this.output.info(`Servidor de Meeko [${entry.name}]: ${resolution.source} ${resolution.module}${resolution.version ? ` (${resolution.version})` : ''}${resolution.reason ? `; ${resolution.reason}` : ''}`)
		const starting = client.start()
		try {
			await withDeadline(starting, startTimeout, () => new Error(t('it did not answer within {0} seconds', startTimeout / 1000)))
		} catch (error) {
			client.abortStart()
			// Sin un proceso que terminar, un arranque que aún acabe no debe dejar su servidor en ejecución.
			void starting.then(() => client.stop()).catch(() => undefined)
			throw error
		}
		const configuredTrace = (): Trace => Trace.fromString(vscode.workspace.getConfiguration(meekoSettings).get<string>('trace.server', 'off'))
		await client.setTrace(configuredTrace())
		entry.disposables.push(
			vscode.workspace.onDidChangeConfiguration((event) => {
				if (!event.affectsConfiguration('meeko.trace.server')) return
				void client.setTrace(configuredTrace()).catch((error: unknown) => this.output.warn(`No se pudo actualizar el trace de Meeko: ${errorMessage(error)}`))
			}),
			// El servidor se reinicia solo tras un fallo y se rinde tras varios seguidos.
			client.onDidChangeState(({ newState }) => {
				if (entry.stopping || entry.client !== client) return
				// Sí llegó a arrancar, así que no es `failed`: el estado distingue un servidor que se detuvo de uno que nunca se ejecutó.
				entry.state = newState === State.Running ? 'running' : newState === State.Starting ? 'starting' : 'stopped'
				entry.error = undefined
				this.changed(newState === State.Running)
			}),
		)
		entry.started = true
		entry.state = 'running'
	}

	/** Si el cliente de `entry` muestra los diagnósticos de `uri`; retira los del cliente que los mostraba. */
	private routeDiagnostics(entry: ClientEntry, uri: vscode.Uri, count: number): boolean {
		const route = this.diagnosticOwners.route(entry.key, ownerOf(uri), uri.toString(), count)
		if (route.evict !== undefined) this.entries.get(route.evict)?.client?.diagnostics?.delete(uri)
		return route.accept
	}

	/** Libera el cliente de una entrada, que permanece en el mapa. */
	private async release(entry: ClientEntry): Promise<void> {
		const client = entry.client
		entry.client = undefined
		entry.started = false
		this.diagnosticOwners.forget(entry.key)
		for (const disposable of entry.disposables.splice(0)) disposable.dispose()
		if (!client) return
		// Un cliente que se reinicia tras un fallo no puede detenerse hasta que vuelva a estar en ejecución.
		if (client.state === State.Starting) {
			await new Promise<void>((resolve) => {
				const done = (): void => {
					clearTimeout(timer)
					listener.dispose()
					resolve()
				}
				const timer = setTimeout(done, restartTimeout)
				const listener = client.onDidChangeState(done)
			})
		}
		if (!client.needsStop()) return
		try {
			await client.stop()
		} catch (error) {
			this.output.warn(`No se pudo detener un servidor de Meeko: ${errorMessage(error)}`)
		}
	}

	private async stop(key: string): Promise<void> {
		const entry = this.entries.get(key)
		if (!entry) return
		entry.stopping = true
		this.entries.delete(key)
		// Un primer arranque en curso termina aquí en lugar de retener la detención hasta su plazo.
		if (!entry.started) entry.client?.abortStart()
		await entry.ready
		await this.release(entry)
	}

	async dispose(): Promise<void> {
		this.disposed = true
		this.idleGlobal.dispose()
		await this.pending.catch(() => undefined)
		await Promise.all([...this.entries.keys()].map((key) => this.stop(key)))
	}
}
