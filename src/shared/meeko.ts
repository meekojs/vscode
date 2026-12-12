/** Identificador del lenguaje que declara `contributes.languages`. */
export const meekoLanguageId = 'meeko'

/** Sección de los ajustes de la extensión. */
export const meekoSettings = 'meeko'

/** `true` si el documento es un componente `.meeko`. */
export function isMeekoDocument(document: { readonly languageId: string } | undefined): boolean {
	return document?.languageId === meekoLanguageId
}
