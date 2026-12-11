import type { DocumentFormattingParams, DynamicFeature, ErrorHandler, InitializeParams, LanguageClientOptions, Middleware, ServerOptions, StaticFeature } from 'vscode-languageclient/node'

import * as vscode from 'vscode'
import { CloseAction, DocumentFormattingRequest, ErrorAction, LanguageClient, State, Trace, TransportKind } from 'vscode-languageclient/node'

import type { ClassProviderInfo } from './class-providers'
import type { PlannedClient } from './folder-plan'
import type { ResolvedLanguageServer } from './server-resolution'
import type { ServerState } from './status'

import { classProvidersMethod, classSettingsForServer, legacyTailwindExtension, requestClassProviders } from './class-providers'
import { withDeadline } from './deadline'
import { DiagnosticOwners } from './diagnostic-owners'
import { freeSlot, globalKey, planClients, reconcileClients } from './folder-plan'
import { t } from './l10n'
import { resolveLanguageServer } from './server-resolution'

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

/** Un cliente que existe para una carpeta; los `failed` se conservan para que un refresco no los reintente. */
interface ClientEntry {
	readonly key: string
	readonly name: string
	/** Lo que se usó para crear el cliente; uno distinto lo reinicia. */
	readonly signature: string
	/** Desplazamiento del puerto de depuración. */
	readonly slot: number
	resolution: ResolvedLanguageServer
	state: ServerState['state']
	error: string | undefined
	client: MeekoLanguageClient | undefined
	/** Documentos que atiende el cliente, antes de que el middleware descarte los de otro cliente. */
	selector: vscode.DocumentSelector
	/** Terminó el primer arranque: desde entonces, una conexión cerrada reinicia el servidor. */
	started: boolean
	stopping: boolean
	/** Se resuelve cuando termina el primer arranque, incluido el paso al servidor empaquetado si hace falta. */
	ready: Promise<void>
	disposables: vscode.Disposable[]
}

/** Un cliente que debería existir, con todo lo que necesita su arranque. */
interface ClientTarget {
	readonly plan: PlannedClient
	readonly folder: vscode.WorkspaceFolder | undefined
	readonly name: string
	readonly trusted: boolean
	readonly configuration: vscode.WorkspaceConfiguration
	readonly resolution: ResolvedLanguageServer
	/** Esquemas del cliente global; un cliente de carpeta usa el esquema de su carpeta. */
	readonly schemes: readonly string[]
	readonly signature: string
}

/** Esquemas de los documentos fuera de las carpetas del workspace que atiende el cliente global. */
const looseSchemes: readonly string[] = ['file', 'untitled']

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
function ownedDocuments(owns: (uri: vscode.Uri) => boolean): Middleware {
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

/**
 * Un cliente cuyo formateador de documentos es el único de {@link LanguageServers.formattingEdits}.
 * VS Code ejecuta un formateador por documento y no prueba el siguiente cuando uno no responde
 * nada, y el selector de un cliente también asocia documentos de otro: los de una carpeta anidada
 * en la suya o, en el cliente global, todos los archivos.
 */
class MeekoLanguageClient extends LanguageClient {
	override registerFeature(feature: StaticFeature | DynamicFeature<unknown>): void {
		// La capacidad se sigue anunciando; sólo se omite el proveedor de la capacidad estática.
		if ('registrationType' in feature && feature.registrationType.method === DocumentFormattingRequest.method) feature.initialize = () => undefined
		super.registerFeature(feature)
	}

	/**
	 * Termina un arranque que no acabó. `stop()` se rechaza antes de que el cliente se ejecute, así
	 * que sólo la muerte del proceso pone fin a la espera de `initialize`.
	 */
	abortStart(): void {
		// La biblioteca mantiene el proceso privado y no ofrece otra forma de terminar un arranque.
		;(this as unknown as { _serverProcess?: { kill(): boolean } })._serverProcess?.kill()
	}
}

/** Cliente de los documentos fuera de las carpetas del workspace: su servidor no recibe ninguna carpeta del workspace. */
class DetachedLanguageClient extends MeekoLanguageClient {
	protected override fillInitializeParams(params: InitializeParams): void {
		super.fillInitializeParams(params)
		params.rootPath = null
		params.rootUri = null
		params.workspaceFolders = null
	}
}

/** Si la extensión de VS Code `id` está instalada y activa, tal como la nombra un proveedor de clases. */
function extensionActive(id: string): boolean {
	return vscode.extensions.getExtension(id)?.isActive === true
}

function describe(error: unknown): string {
	return error instanceof Error ? error.message : String(error)
}

/** Ajustes iniciales de un servidor; los vuelve a pedir con `workspace/configuration`. */
function initializationOptions(target: ClientTarget): Record<string, unknown> {
	const { configuration } = target
	const enabled = (name: string): boolean => configuration.get<boolean>(name, true)
	return {
		trusted: target.trusted,
		warmup: enabled('languageServer.warmup'),
		warmupFiles: openComponents(target.plan.key),
		classes: {
			completion: configuration.get<string>('classes.completion', 'auto'),
			hover: configuration.get<string>('classes.hover', 'auto'),
			definition: enabled('classes.definition'),
			// Los proveedores de clases no se conocen antes de que arranque el servidor: workspace/configuration añade activeExtensions.
			tailwindActive: extensionActive(legacyTailwindExtension),
		},
		cssVariables: {
			completion: enabled('cssVariables.completion'),
			hover: enabled('cssVariables.hover'),
			definition: enabled('cssVariables.definition'),
			references: enabled('cssVariables.references'),
			rename: enabled('cssVariables.rename'),
		},
	}
}

/** Un servidor al que no se puede preguntar: nunca arrancó, o se detuvo y no se reinició. */
function down(entry: ClientEntry): boolean {
	return entry.state === 'failed' || entry.state === 'stopped'
}

function ownerOf(uri: vscode.Uri): string {
	return vscode.workspace.getWorkspaceFolder(uri)?.uri.toString() ?? globalKey
}

/** Un `.meeko` fuera de toda carpeta del workspace, que sólo puede atender el cliente global. */
function looseComponent(document: vscode.TextDocument): boolean {
	return document.languageId === 'meeko' && looseSchemes.includes(document.uri.scheme) && ownerOf(document.uri) === globalKey
}

/**
 * Archivos `.meeko` de un cliente abiertos en pestañas, también las restauradas y aún sin mostrar:
 * el servidor prepara antes sus proyectos, para que los primeros colores no esperen al programa de
 * TypeScript.
 */
function openComponents(key: string): string[] {
	const files = vscode.window.tabGroups.all.flatMap((group) => group.tabs.map((tab) => (tab.input instanceof vscode.TabInputText ? tab.input.uri : undefined)))
	return files.flatMap((uri) => (uri?.scheme === 'file' && uri.fsPath.endsWith('.meeko') && ownerOf(uri) === key ? [uri.fsPath] : []))
}

/**
 * Gestiona un cliente de lenguaje por carpeta del workspace, para que los proyectos usen distintas
 * versiones de Meeko, y uno global para los documentos fuera de las carpetas. Cada documento
 * pertenece a un cliente: el de su carpeta más interna.
 */
export class LanguageServers {
	private readonly entries = new Map<string, ClientEntry>()
	private readonly diagnosticOwners = new DiagnosticOwners()
	private pending: Promise<void> = Promise.resolve()
	private idleGlobal: ReturnType<typeof setTimeout> | undefined
	private disposed = false

	constructor(
		private readonly context: vscode.ExtensionContext,
		private readonly output: vscode.LogOutputChannel,
		private readonly codeLenses: (lenses: vscode.CodeLens[], client: LanguageClient) => vscode.CodeLens[],
		/** `settled` es `false` mientras arrancan los servidores: hay estado que mostrar, pero aún ningún servidor al que preguntar. */
		private readonly changed: (settled: boolean) => void,
	) {}

	/** Servidor de la primera carpeta que tiene uno en marcha. */
	get first(): ResolvedLanguageServer | undefined {
		const keys = [...(vscode.workspace.workspaceFolders ?? []).map((folder) => folder.uri.toString()), globalKey]
		for (const key of keys) {
			const entry = this.entries.get(key)
			if (entry && !down(entry)) return entry.resolution
		}
		return undefined
	}

	clientFor(uri: vscode.Uri): LanguageClient | undefined {
		const entry = this.entries.get(ownerOf(uri))
		return entry && !down(entry) ? entry.client : undefined
	}

	resolutionFor(uri: vscode.Uri): ResolvedLanguageServer | undefined {
		const entry = this.entries.get(ownerOf(uri))
		return entry && !down(entry) ? entry.resolution : undefined
	}

	/**
	 * Formatea un documento con el servidor de su cliente. Es el único formateador de la extensión:
	 * los clientes no registran ninguno, véase {@link MeekoLanguageClient}.
	 */
	async formattingEdits(document: vscode.TextDocument, options: vscode.FormattingOptions, token: vscode.CancellationToken): Promise<vscode.TextEdit[] | undefined> {
		const entry = this.entries.get(ownerOf(document.uri))
		const client = entry && !down(entry) ? entry.client : undefined
		// Un documento que el cliente nunca abrió en su servidor, o un servidor sin formateo.
		if (!entry || !client?.initializeResult?.capabilities.documentFormattingProvider || !vscode.languages.match(entry.selector, document)) return undefined
		const files = vscode.workspace.getConfiguration('files', document)
		const fileOptions = Object.fromEntries(
			['trimTrailingWhitespace', 'trimFinalNewlines', 'insertFinalNewline'].flatMap((name) => {
				const value = files.get<boolean>(name)
				return value === undefined ? [] : [[name, value]]
			}),
		) as Record<string, boolean>
		const params: DocumentFormattingParams = {
			textDocument: client.code2ProtocolConverter.asTextDocumentIdentifier(document),
			options: client.code2ProtocolConverter.asFormattingOptions(options, fileOptions),
		}
		try {
			const edits = await client.sendRequest(DocumentFormattingRequest.type, params, token)
			return token.isCancellationRequested ? undefined : await client.protocol2CodeConverter.asTextEdits(edits, token)
		} catch (error) {
			return client.handleFailedRequest(DocumentFormattingRequest.type, token, error, undefined)
		}
	}

	/** Estado del servidor que atiende un documento, también cuando falló al arrancar. */
	stateFor(uri: vscode.Uri): ServerState | undefined {
		const entry = this.entries.get(ownerOf(uri))
		return entry ? { state: entry.state, resolution: entry.resolution, folder: entry.name, ...(entry.error === undefined ? {} : { error: entry.error }) } : undefined
	}

	/** El cliente global arranca con el primer `.meeko` abierto fuera de las carpetas del workspace. */
	documentOpened(document: vscode.TextDocument): void {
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
		clearTimeout(this.idleGlobal)
		this.idleGlobal = setTimeout(() => {
			this.idleGlobal = undefined
			void this.refresh().catch(() => undefined)
		}, idleGlobalDelay)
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
				this.output.error(`No se pudo iniciar el servidor de Meeko: ${String(error)}`)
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
			const configuration = vscode.workspace.getConfiguration('meeko', folder?.uri)
			const local = folder === undefined || folder.uri.scheme === 'file'
			const resolution = resolveLanguageServer({
				folders: folder?.uri.scheme === 'file' ? [folder.uri.fsPath] : [],
				bundled: this.context.asAbsolutePath('dist/server.js'),
				preferWorkspace: trusted && local && configuration.get<boolean>('languageServer.preferWorkspace', true),
			})
			// Sin carpetas, el cliente global atiende todos los esquemas, como siempre hizo una ventana de archivo único.
			const schemes = folder ? [folder.uri.scheme] : folders.length ? looseSchemes : ['*']
			const signature = JSON.stringify([resolution.module, resolution.source, resolution.version, trusted, configuration.get<boolean>('languageServer.warmup', true), plan.excluded, schemes])
			return { plan, folder, name: folder?.name ?? globalKey, trusted, configuration, resolution, schemes, signature }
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
			key: target.plan.key,
			name: target.name,
			signature: target.signature,
			slot: freeSlot([...this.entries.values()].map((other) => other.slot)),
			resolution: target.resolution,
			state: 'starting',
			error: undefined,
			client: undefined,
			selector: [],
			started: false,
			stopping: false,
			ready: Promise.resolve(),
			disposables: [],
		}
		this.entries.set(entry.key, entry)
		entry.ready = this.bringUp(entry, target).then(
			() => this.settled(entry),
			(error: unknown) => {
				this.output.error(`No se pudo iniciar el servidor de Meeko [${entry.name}]: ${describe(error)}`)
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
			failure = describe(error)
			this.output.error(`No se pudo iniciar el servidor de Meeko [${entry.name}] (${entry.resolution.source} ${entry.resolution.module}): ${failure}`)
			await this.release(entry)
		}
		if (entry.stopping) return
		if (entry.resolution.source === 'workspace' && !this.disposed) {
			const workspacePackage = entry.resolution.version ? `@meekojs/meeko ${entry.resolution.version}` : '@meekojs/meeko'
			entry.resolution = { module: this.context.asAbsolutePath('dist/server.js'), source: 'bundled', reason: t('the workspace server of {0} failed to start: {1}', workspacePackage, failure) }
			entry.state = 'starting'
			try {
				await this.launch(entry, target)
				this.notify('warning', t('The language server of {0} in "{1}" failed to start; Meeko is using the one bundled with the extension.', workspacePackage, entry.name))
				return
			} catch (error) {
				if (entry.stopping) return
				failure = describe(error)
				this.output.error(`Tampoco arrancó el servidor incluido de Meeko [${entry.name}]: ${failure}`)
				await this.release(entry)
			}
			if (entry.stopping) return
		}
		entry.state = 'failed'
		entry.error = failure
		this.notify('error', t('The Meeko language server failed to start in "{0}": {1}', entry.name, failure))
	}

	private notify(kind: 'warning' | 'error', message: string): void {
		const show = kind === 'error' ? vscode.window.showErrorMessage : vscode.window.showWarningMessage
		void show(message, t('Show Output')).then((choice) => {
			if (choice) this.output.show()
		})
	}

	private async launch(entry: ClientEntry, target: ClientTarget): Promise<void> {
		const { folder } = target
		const { resolution } = entry
		const serverOptions: ServerOptions = {
			run: { module: resolution.module, transport: TransportKind.ipc },
			debug: { module: resolution.module, transport: TransportKind.ipc, options: { execArgv: ['--nolazy', `--inspect=${6009 + entry.slot}`] } },
		}
		let fallback: ErrorHandler | undefined
		entry.selector = target.schemes.map((scheme) => ({ language: 'meeko', scheme, ...(folder ? { pattern: new vscode.RelativePattern(folder, '**/*.meeko') } : {}) }))
		const clientOptions: LanguageClientOptions = {
			documentSelector: target.schemes.map((scheme) => ({ language: 'meeko', scheme, ...(folder ? { pattern: { baseUri: folder.uri.toString(), pattern: '**/*.meeko' } } : {}) })),
			...(folder ? { workspaceFolder: folder } : {}),
			initializationOptions: initializationOptions(target),
			outputChannel: this.output,
			// Esta clase informa del fallo y recurre al servidor incluido.
			initializationFailedHandler: () => false,
			errorHandler: {
				error: (error, message, count) => fallback?.error(error, message, count) ?? { action: ErrorAction.Continue },
				// Un servidor que muere mientras arranca no se reinicia: el arranque falla de inmediato.
				closed: () => (entry.started && fallback ? fallback.closed() : { action: CloseAction.DoNotRestart, handled: true }),
			},
			middleware: this.middleware(entry, folder === undefined),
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
		const configuredTrace = (): Trace => Trace.fromString(vscode.workspace.getConfiguration('meeko').get<string>('trace.server', 'off'))
		await client.setTrace(configuredTrace())
		entry.disposables.push(
			vscode.workspace.onDidChangeConfiguration((event) => {
				if (!event.affectsConfiguration('meeko.trace.server')) return
				void client.setTrace(configuredTrace()).catch((error: unknown) => this.output.warn(`No se pudo actualizar el trace de Meeko: ${String(error)}`))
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

	private middleware(entry: ClientEntry, detached: boolean): Middleware {
		const owns = (uri: vscode.Uri): boolean => ownerOf(uri) === entry.key
		return {
			...ownedDocuments(owns),
			// Un servidor también informa de archivos que no abrió; los de otra carpeta tienen su propio servidor,
			// y los de fuera de toda carpeta los muestra un cliente a la vez.
			handleDiagnostics: (uri, diagnostics, next) => {
				const route = this.diagnosticOwners.route(entry.key, ownerOf(uri), uri.toString(), diagnostics.length)
				if (route.evict !== undefined) this.entries.get(route.evict)?.client?.diagnostics?.delete(uri)
				if (route.accept) next(uri, diagnostics)
			},
			// `workspace/didChangeWatchedFiles` no se filtra por propietario: el cliente envía a su servidor todos
			// los eventos de sus observadores y el middleware no puede interceptarlos. Cada servidor conserva
			// sólo las rutas bajo las raíces de sus proyectos (`MeekoProject.filesChanged`), y necesita también
			// los archivos de otras carpetas: una carpeta externa resuelve importaciones hacia una anidada y
			// viceversa, así que descartarlos dejaría programas obsoletos.
			workspace: {
				configuration: async (params, token, next) => {
					const values = await next(params, token)
					if (!Array.isArray(values)) return values
					return Promise.all(
						values.map(async (value: unknown, index: number) => {
							const item = params.items[index]
							if (item?.section !== 'meeko.classes') return value
							return classSettingsForServer(value, await this.classProviders(entry, item.scopeUri), extensionActive)
						}),
					)
				},
				...(detached ? { workspaceFolders: () => null, didChangeWorkspaceFolders: () => Promise.resolve() } : {}),
			},
			provideCodeLenses: async (document, token, next) => {
				if (!owns(document.uri)) return undefined
				const lenses = await next(document, token)
				return lenses && entry.client ? this.codeLenses(lenses, entry.client) : lenses
			},
		}
	}

	/**
	 * Los proveedores de clases que declara el proyecto de `uri`, consultados a su servidor: indican qué
	 * extensiones atienden las clases que genera una herramienta. Uno anterior a 1.12 no tiene ninguno.
	 */
	private classProviders(entry: ClientEntry, uri: string | undefined): Promise<ClassProviderInfo[]> {
		const client = entry.client
		if (!client) return Promise.resolve([])
		return requestClassProviders(() => client.sendRequest(classProvidersMethod, uri === undefined ? null : { textDocument: { uri } }))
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
				const timer = setTimeout(done, 10_000)
				const listener = client.onDidChangeState(done)
			})
		}
		if (!client.needsStop()) return
		try {
			await client.stop()
		} catch (error) {
			this.output.warn(`No se pudo detener un servidor de Meeko: ${String(error)}`)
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
		clearTimeout(this.idleGlobal)
		await this.pending.catch(() => undefined)
		await Promise.all([...this.entries.keys()].map((key) => this.stop(key)))
	}
}
