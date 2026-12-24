/**
 * El componente que se suelta en el editor, a partir de su `text/uri-list` (RFC 2483: una URI por
 * línea, con comentarios que empiezan por `#`). Sólo si se suelta un único archivo y es un `.meeko`:
 * con cualquier otra cosa, VS Code inserta las rutas como siempre.
 *
 * @example
 * droppedComponent('file:///app/components/Card.meeko') // 'file:///app/components/Card.meeko'
 */
export function droppedComponent(uriList: string): string | undefined {
	const [uri, ...others] = uriList
		.split(/\r?\n/)
		.map((line) => line.trim())
		.filter((line) => line && !line.startsWith('#'))
	return uri && !others.length && /\.meeko$/i.test(uri) ? uri : undefined
}
