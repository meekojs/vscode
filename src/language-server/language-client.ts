import type { DynamicFeature, InitializeParams, StaticFeature } from 'vscode-languageclient/node'

import { DocumentFormattingRequest, DocumentRangeFormattingRequest, LanguageClient } from 'vscode-languageclient/node'

/** Peticiones cuyo único proveedor registra la extensión. */
const formattingMethods: readonly string[] = [DocumentFormattingRequest.method, DocumentRangeFormattingRequest.method]

/**
 * Un cliente sin formateadores propios, ni de documento ni de selección: los únicos son
 * `LanguageServers.formattingEdits` y `LanguageServers.rangeFormattingEdits`. VS Code ejecuta un
 * formateador por documento y no prueba el siguiente cuando uno no responde nada, y el selector de un
 * cliente también asocia documentos de otro: los de una carpeta anidada en la suya o, en el cliente
 * global, todos los archivos.
 */
export class MeekoLanguageClient extends LanguageClient {
	override registerFeature(feature: StaticFeature | DynamicFeature<unknown>): void {
		// La capacidad se sigue anunciando; sólo se omite el proveedor de la capacidad estática.
		if ('registrationType' in feature && formattingMethods.includes(feature.registrationType.method)) feature.initialize = () => undefined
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
export class DetachedLanguageClient extends MeekoLanguageClient {
	protected override fillInitializeParams(params: InitializeParams): void {
		super.fillInitializeParams(params)
		params.rootPath = null
		params.rootUri = null
		params.workspaceFolders = null
	}
}
