/** Texto de un script con cambios sin guardar, tal como lo reciben `meeko/scriptReferences` y `meeko/scriptRename`. */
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
