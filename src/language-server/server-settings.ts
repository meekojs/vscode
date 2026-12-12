import * as vscode from 'vscode'

import { legacyTailwindExtension } from './class-providers'
import { withoutCssCompletion } from './css-completion'
import { openComponents } from './document-owner'

/** De dónde salen los ajustes iniciales de un servidor. */
export interface InitialSettings {
	/** Clave del cliente: la URI de su carpeta, o la global. */
	readonly key: string
	readonly trusted: boolean
	/** Ajustes de `meeko` para la carpeta del cliente. */
	readonly configuration: vscode.WorkspaceConfiguration
}

/** Si la extensión de VS Code `id` está instalada y activa, tal como la nombra un proveedor de clases. */
export function extensionActive(id: string): boolean {
	return vscode.extensions.getExtension(id)?.isActive === true
}

/** Ajustes iniciales de un servidor; los vuelve a pedir con `workspace/configuration`. */
export function initializationOptions(target: InitialSettings): Record<string, unknown> {
	const { configuration } = target
	const enabled = (name: string): boolean => configuration.get<boolean>(name, true)
	return {
		trusted: target.trusted,
		warmup: enabled('languageServer.warmup'),
		warmupFiles: openComponents(target.key),
		classes: withoutCssCompletion('meeko.classes', {
			hover: configuration.get<string>('classes.hover', 'auto'),
			definition: enabled('classes.definition'),
			// Los proveedores de clases no se conocen antes de que arranque el servidor: workspace/configuration añade activeExtensions.
			tailwindActive: extensionActive(legacyTailwindExtension),
		}),
		cssVariables: withoutCssCompletion('meeko.cssVariables', {
			hover: enabled('cssVariables.hover'),
			definition: enabled('cssVariables.definition'),
			references: enabled('cssVariables.references'),
			rename: enabled('cssVariables.rename'),
		}),
	}
}
