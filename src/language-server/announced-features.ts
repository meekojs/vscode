import { asRecord } from '../shared/values'

/**
 * Funciones propias que un servidor anuncia en `capabilities.experimental.meeko`. Una petición que el
 * servidor no anuncia no se le envía: los servidores hasta `@meekojs/meeko` 2.8.0 no anuncian ninguna.
 */
export type MeekoFeature = 'scriptReferences' | 'scriptRename' | 'componentDrop' | 'reactivityDependencies'

/**
 * Si el resultado de `initialize` de un servidor anuncia `feature`.
 *
 * @example
 * announces({ experimental: { meeko: { scriptRename: true } } }, 'scriptRename') // true
 */
export function announces(capabilities: { readonly experimental?: unknown } | undefined, feature: MeekoFeature): boolean {
	return asRecord(asRecord(capabilities?.experimental)?.['meeko'])?.[feature] === true
}

interface Registration {
	dispose(): void
}

/**
 * Un proveedor que sólo está registrado mientras algún servidor en marcha anuncia su función. VS Code
 * muestra órdenes y elige proveedores por el mero hecho de estar registrados, así que con servidores
 * que no la anuncian el editor se comporta como si la función no existiera.
 *
 * @typeParam Scope Lo que atiende un servidor, identificado por la clave de su cliente.
 */
export class AnnouncedProvider<Scope extends { readonly key: string }> {
	private registration: Registration | undefined
	private registered = ''

	/**
	 * @param scopes Los servidores en marcha que ahora anuncian la función.
	 * @param register Registra el proveedor para esos servidores.
	 */
	constructor(
		private readonly scopes: () => readonly Scope[],
		private readonly register: (scopes: readonly Scope[]) => Registration,
	) {}

	/** Registra de nuevo el proveedor si cambiaron los servidores que anuncian la función. */
	update(): void {
		const scopes = this.scopes()
		const keys = JSON.stringify(scopes.map((scope) => scope.key))
		if (keys === this.registered) return
		this.registered = keys
		this.registration?.dispose()
		this.registration = scopes.length ? this.register(scopes) : undefined
	}

	dispose(): void {
		this.registration?.dispose()
		this.registration = undefined
	}
}
