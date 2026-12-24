import type * as vscode from 'vscode'

import type { ExecutionZoneItem } from './features/execution-zones/ranges'
import type { MeekoLiveApi } from './features/live-values/controller'
import type { ReactivityLines } from './features/reactivity-dependencies/decorations'
import type { ResolvedLanguageServer } from './language-server/server-resolution'
import type { ServerState, ServerStatus } from './language-server/server-status'

/** API que devuelve la activación; las pruebas de host la usan para observar la extensión. */
export interface MeekoExtensionApi {
	/** Se resuelve cuando termina el primer arranque de los servidores, bien o mal; la activación no lo espera. */
	readonly ready: Promise<void>
	readonly server: ResolvedLanguageServer | undefined
	/** Servidor elegido para un archivo en un workspace multirraíz. */
	serverFor(uri: vscode.Uri): ResolvedLanguageServer | undefined
	/** Estado del servidor que atiende un archivo, también si no arrancó. */
	serverState(uri: vscode.Uri): ServerState | undefined
	/** Lo que muestra el indicador de estado del lenguaje para el editor activo. */
	readonly status: ServerStatus | undefined
	/** Zonas de ejecución decoradas en un documento, o `undefined` si aún no se pidieron. */
	executionZones(uri: vscode.Uri): readonly ExecutionZoneItem[] | undefined
	/** Líneas decoradas como dependencias reactivas del cursor, si el documento es el del editor activo y tiene alguna. */
	reactivityDependencies(uri: vscode.Uri): ReactivityLines | undefined
	/** Valores en vivo de `meeko dev`. */
	readonly live: MeekoLiveApi
}
