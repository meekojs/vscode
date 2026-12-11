import { sectionAt } from '@meekojs/meeko/vscode'

/**
 * La extensión no ofrece completado CSS. El servidor lo apaga con estos valores de sus secciones de
 * configuración; el resto de cada sección (hover, definición, referencias, renombrado) no cambia.
 */
const disabledCompletion: Readonly<Record<string, unknown>> = {
	'meeko.classes': 'off',
	'meeko.cssVariables': false,
}

/**
 * Los ajustes de una sección de `meeko` tal como los recibe el servidor: sin completado CSS en las
 * secciones que lo tienen, y sin cambios en las demás.
 *
 * @example
 * withoutCssCompletion('meeko.cssVariables', { completion: true, hover: true }) // { completion: false, hover: true }
 */
export function withoutCssCompletion(section: string | undefined, value: unknown): unknown {
	if (section === undefined || !(section in disabledCompletion)) return value
	const settings = value && typeof value === 'object' && !Array.isArray(value) ? value : {}
	return { ...settings, completion: disabledCompletion[section] }
}

/**
 * Si una posición de un `.meeko` cae en un bloque `<style>`, donde la extensión no ofrece
 * completado. Lee sólo el texto.
 *
 * @example
 * insideStyle('<style>\n\n</style>', 8) // true
 */
export function insideStyle(source: string, offset: number): boolean {
	return sectionAt(source, offset)?.name === 'style'
}
