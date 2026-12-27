import * as vscode from 'vscode'

import type { MeekoExtensionApi } from './api'
import type { ExecutionZoneItem } from './features/execution-zones/ranges'
import type { MeekoFeature } from './language-server/announced-features'
import type { ServerScope } from './language-server/language-servers'

import { setupHotReload } from './dev/hot-reload'
import { registerAutoClosingTags } from './features/auto-close/auto-close'
import { registerComponentDrop } from './features/component-drop/provider'
import { registerEslintOffer } from './features/eslint/offer'
import { ExecutionZoneDecorations, executionZonesRequest } from './features/execution-zones/decorations'
import { registerLiveValues } from './features/live-values/controller'
import { ReactivityDecorations } from './features/reactivity-dependencies/decorations'
import { registerScaffoldCommands } from './features/scaffold/commands'
import { registerScriptReferences, registerScriptRename, scriptSelector } from './features/script-references/providers'
import { registerSnippetCompletion } from './features/snippets/completion'
import { AnnouncedProvider, announces } from './language-server/announced-features'
import { LanguageServers } from './language-server/language-servers'
import { restartCommand, showOutputCommand } from './language-server/server-status'
import { registerServerStatus } from './language-server/status-item'
import { setTranslator } from './shared/l10n'
import { meekoLanguageId, meekoSettings } from './shared/meeko'

let zones: ExecutionZoneDecorations | undefined
let servers: LanguageServers | undefined

/** Proveedores que dependen de lo que anuncian los servidores en marcha, y que sólo entonces se registran. */
function announcedProviders(current: LanguageServers): AnnouncedProvider<ServerScope>[] {
	const clientFor = (feature: MeekoFeature) => (uri: vscode.Uri) => current.announcing(uri, feature)
	const scopes = (feature: MeekoFeature) => (): ServerScope[] => current.scopes((capabilities) => announces(capabilities, feature))
	const components = (announced: readonly ServerScope[]): vscode.DocumentFilter[] => announced.flatMap((scope) => scope.components)
	const scripts = (announced: readonly ServerScope[]): vscode.DocumentFilter[] => scriptSelector(announced.flatMap(({ folder }) => folder ?? []))
	return [
		new AnnouncedProvider(scopes('scriptReferences'), (announced) => registerScriptReferences(scripts(announced), clientFor('scriptReferences'))),
		new AnnouncedProvider(scopes('scriptRename'), (announced) => registerScriptRename(scripts(announced), clientFor('scriptRename'))),
		new AnnouncedProvider(scopes('componentDrop'), (announced) => registerComponentDrop(components(announced), clientFor('componentDrop'))),
		// Uno para todos los `.meeko`, como el de documento. Registrado, VS Code ofrece «Dar formato a la selección».
		new AnnouncedProvider(
			() => current.scopes((capabilities) => Boolean(capabilities.documentRangeFormattingProvider)),
			(announced) =>
				vscode.languages.registerDocumentRangeFormattingEditProvider(components(announced), {
					provideDocumentRangeFormattingEdits: (document, range, options, token) => current.rangeFormattingEdits(document, range, options, token),
				}),
		),
	]
}

/**
 * Registra las funciones de la extensión y arranca los servidores de lenguaje, donde vive la lógica
 * del lenguaje. No espera a que arranquen: VS Code retiene los comandos hasta que la activación
 * termina, y un servidor lento o colgado los bloquearía.
 */
export function activate(context: vscode.ExtensionContext): MeekoExtensionApi {
	setupHotReload(context)

	// Antes de mostrar ningún texto: los módulos puros traducen mediante `t`, que no importa `vscode`.
	setTranslator(vscode.l10n.t)
	const output = vscode.window.createOutputChannel('Meeko', { log: true })
	context.subscriptions.push(output)
	const current = new LanguageServers(context, output, (settled) => {
		for (const provider of announced) provider.update()
		void reactivity.refresh()
		if (settled) zones?.refreshVisible()
		status.update()
	})
	servers = current
	const announced = announcedProviders(current)
	const reactivity = new ReactivityDecorations((uri) => current.announcing(uri, 'reactivityDependencies'))
	const status = registerServerStatus((uri) => current.stateFor(uri))
	const refresh = (force = false): Promise<void> => current.refresh(force).catch((error: unknown) => output.error(`No se pudo reiniciar Meeko: ${String(error)}`))
	// Nada de lo siguiente necesita un servidor en marcha: si uno no arranca, todo ello sigue funcionando.
	context.subscriptions.push(
		status,
		...announced,
		reactivity,
		registerSnippetCompletion(),
		registerAutoClosingTags((uri) => servers?.clientFor(uri)),
		registerScaffoldCommands(),
		registerEslintOffer(context),
		vscode.commands.registerCommand(restartCommand, () => refresh(true)),
		vscode.commands.registerCommand(showOutputCommand, () => output.show()),
		vscode.workspace.onDidGrantWorkspaceTrust(() => void refresh()),
		vscode.workspace.onDidChangeWorkspaceFolders(() => void refresh()),
		vscode.workspace.onDidOpenTextDocument((document) => current.documentOpened(document)),
		vscode.workspace.onDidCloseTextDocument((document) => current.documentClosed(document)),
		// Un único formateador para todos los `.meeko`: cada cliente registraría el suyo para los documentos de otro.
		vscode.languages.registerDocumentFormattingEditProvider({ language: meekoLanguageId }, { provideDocumentFormattingEdits: (document, options, token) => current.formattingEdits(document, options, token) }),
		vscode.workspace.onDidChangeConfiguration((event) => {
			if (event.affectsConfiguration(`${meekoSettings}.languageServer`)) void refresh()
		}),
		{
			dispose: () => {
				zones?.dispose()
				zones = undefined
			},
		},
	)
	// Un servidor de workspace antiguo no tiene zonas; responde a la petición con un error, que se muestra como sin zonas.
	zones = new ExecutionZoneDecorations(context.extensionUri, (uri) => {
		const client = servers?.clientFor(vscode.Uri.parse(uri))
		return client ? client.sendRequest<null | { zones: ExecutionZoneItem[] }>(executionZonesRequest, { textDocument: { uri } }) : Promise.resolve(null)
	})
	const ready = refresh()
	const live = registerLiveValues(context, output)
	return {
		executionZones: (uri) => zones?.applied.get(uri.toString()),
		live,
		reactivityDependencies: (uri) => reactivity.shown(uri),
		ready,
		get server() {
			return servers?.first
		},
		serverFor: (uri) => servers?.resolutionFor(uri),
		serverState: (uri) => servers?.stateFor(uri),
		get status() {
			return status.current()
		},
	}
}

/** Detiene el servidor de lenguaje al desactivar la extensión. */
export async function deactivate(): Promise<void> {
	zones?.dispose()
	zones = undefined
	await servers?.dispose()
	servers = undefined
}
