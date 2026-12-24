import type { LanguageClient, Middleware } from 'vscode-languageclient/node'

import * as vscode from 'vscode'

import type { ClassProviderInfo } from './class-providers'

import { isMeekoDocument } from '../shared/meeko'
import { announces } from './announced-features'
import { classProvidersMethod, classSettingsForServer, requestClassProviders } from './class-providers'
import { insideStyle, withoutCssCompletion } from './css-completion'
import { ownerOf } from './document-owner'
import { ownedDocuments } from './owned-documents'
import { ownedFiles } from './owned-files'
import { referenceLens } from './reference-lens'
import { extensionActive } from './server-settings'
import { unsavedScripts, withUnsavedScripts } from './unsaved-scripts'

/** Lo que el middleware necesita saber de su cliente. */
export interface MiddlewareOwner {
	/** Clave del cliente: la URI de su carpeta, o la global. */
	readonly key: string
	/** El cliente global: su servidor no recibe ninguna carpeta del workspace. */
	readonly detached: boolean
	client(): LanguageClient | undefined
	/** Si este cliente muestra los `count` diagnósticos de `uri`. */
	routeDiagnostics(uri: vscode.Uri, count: number): boolean
}

/**
 * Los proveedores de clases que declara el proyecto de `uri`, consultados a su servidor: indican qué
 * extensiones atienden las clases que genera una herramienta. Uno anterior a 1.12 no tiene ninguno.
 */
function classProviders(client: LanguageClient | undefined, uri: string | undefined): Promise<ClassProviderInfo[]> {
	if (!client) return Promise.resolve([])
	return requestClassProviders(() => client.sendRequest(classProvidersMethod, uri === undefined ? null : { textDocument: { uri } }))
}

/** Los scripts sin guardar de todas las carpetas: los de una pueden importar de otra. */
function openScripts() {
	return unsavedScripts(vscode.workspace.textDocuments, (document) => vscode.workspace.getWorkspaceFolder(document.uri) !== undefined)
}

/** Limita un cliente a sus documentos y adapta los ajustes, el completado y las lentes de su servidor. */
export function clientMiddleware(owner: MiddlewareOwner): Middleware {
	const owns = (uri: vscode.Uri): boolean => ownerOf(uri) === owner.key
	return {
		...ownedDocuments(owns),
		// El servidor sólo tiene abiertos los `.meeko` y lee del disco los `.ts` que ellos usan.
		sendRequest: (type, params, token, next) => {
			const announced = announces(owner.client()?.initializeResult?.capabilities, 'scriptRename')
			return next(type, announced ? withUnsavedScripts(typeof type === 'string' ? type : type.method, params, openScripts) : params, token)
		},
		// Un servidor también informa de archivos que no abrió; los de otra carpeta tienen su propio servidor,
		// y los de fuera de toda carpeta los muestra un cliente a la vez.
		handleDiagnostics: (uri, diagnostics, next) => {
			if (owner.routeDiagnostics(uri, diagnostics.length)) next(uri, diagnostics)
		},
		// `workspace/didChangeWatchedFiles` no se filtra por propietario: el cliente envía a su servidor todos
		// los eventos de sus observadores y el middleware no puede interceptarlos. Cada servidor conserva
		// sólo las rutas bajo las raíces de sus proyectos (`MeekoProject.filesChanged`), y necesita también
		// los archivos de otras carpetas: una carpeta externa resuelve importaciones hacia una anidada y
		// viceversa, así que descartarlos dejaría programas obsoletos.
		workspace: {
			...ownedFiles(owns),
			configuration: async (params, token, next) => {
				const values = await next(params, token)
				if (!Array.isArray(values)) return values
				return Promise.all(
					values.map(async (value: unknown, index: number) => {
						const item = params.items[index]
						const settings = withoutCssCompletion(item?.section, value)
						if (item?.section !== 'meeko.classes') return settings
						return classSettingsForServer(settings, await classProviders(owner.client(), item.scopeUri), extensionActive)
					}),
				)
			},
			...(owner.detached ? { workspaceFolders: () => null, didChangeWorkspaceFolders: () => Promise.resolve() } : {}),
		},
		// La extensión no ofrece completado en `<style>`; los ajustes ya lo apagan en clases y variables.
		provideCompletionItem: (document, position, context, token, next) => {
			if (!owns(document.uri) || (isMeekoDocument(document) && insideStyle(document.getText(), document.offsetAt(position)))) return undefined
			return next(document, position, context, token)
		},
		provideCodeLenses: async (document, token, next) => {
			if (!owns(document.uri)) return undefined
			const lenses = await next(document, token)
			const client = owner.client()
			return lenses && client ? lenses.map((lens) => referenceLens(lens, client)) : lenses
		},
	}
}
