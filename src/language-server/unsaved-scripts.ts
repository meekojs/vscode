/** Texto de un script con cambios sin guardar, tal como lo recibe el servidor. */
export interface ScriptText {
	readonly uri: string
	readonly text: string
}

/** Lo que hay que saber de un documento abierto para decidir si se envía. */
export interface OpenDocument {
	readonly uri: { readonly scheme: string; readonly path: string; toString(): string }
	readonly isDirty: boolean
	getText(): string
}

/** Archivos TypeScript y JavaScript que un `.meeko` puede importar. */
const scriptPath = /\.[cm]?[jt]s$/i

/**
 * Los `.ts` y `.js` del workspace con cambios sin guardar. El servidor de Meeko sólo tiene abiertos los
 * `.meeko`, así que sin ellos calcularía las posiciones con el texto del disco.
 *
 * @param documents Documentos abiertos en el editor.
 * @param inWorkspace Si un documento está en alguna carpeta del workspace.
 */
export function unsavedScripts<Document extends OpenDocument>(documents: readonly Document[], inWorkspace: (document: Document) => boolean): ScriptText[] {
	return documents.filter((document) => document.isDirty && document.uri.scheme === 'file' && scriptPath.test(document.uri.path) && inWorkspace(document)).map((document) => ({ uri: document.uri.toString(), text: document.getText() }))
}

/** Peticiones en las que el servidor lee los scripts del proyecto y acepta el campo `documents`. */
const scriptMethods: readonly string[] = ['meeko/scriptReferences', 'meeko/scriptRename', 'textDocument/references', 'textDocument/rename', 'workspace/willRenameFiles']

/**
 * Los parámetros de una petición con los scripts sin guardar en `documents`, si los usa y hay alguno; si
 * no, los mismos. `documents` no es de LSP: sólo se envía a un servidor que anuncia `scriptRename`.
 *
 * @param method Método de la petición.
 * @param params Sus parámetros.
 * @param scripts Los scripts sin guardar; sólo se consultan si la petición los usa.
 */
export function withUnsavedScripts<Params>(method: string, params: Params, scripts: () => readonly ScriptText[]): Params {
	if (!scriptMethods.includes(method)) return params
	const documents = scripts()
	return documents.length ? { ...params, documents } : params
}
