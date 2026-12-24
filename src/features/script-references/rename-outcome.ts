import { asRecord, errorMessage } from '../../shared/values'

/**
 * Qué hacer con un renombrado pedido desde un script:
 *
 * - `edit`: aplicar las ediciones del servidor, que incluyen las de los `.ts`.
 * - `yield`: dejarlo al siguiente proveedor, el de TypeScript.
 * - `refuse`: no renombrar nada y mostrar `message`.
 */
export type RenameOutcome<Edit> = { readonly kind: 'edit'; readonly edit: Edit } | { readonly kind: 'yield' } | { readonly kind: 'refuse'; readonly message: string }

/** Códigos JSON-RPC de un servidor al que no se le pudo preguntar: `MethodNotFound`, `PendingResponseRejected` y `ConnectionInactive`. */
const unavailableCodes: readonly unknown[] = [-32601, -32097, -32096]

/**
 * Interpreta la respuesta de `meeko/scriptRename`. Un error del servidor significa que el renombrado no
 * puede ser completo: cederlo a TypeScript cambiaría los `.ts` y dejaría rotos los `.meeko`, así que se
 * rechaza. Sólo se cede si el servidor responde `null`, porque a TypeScript no se le escapa ningún uso, o
 * si no se le pudo preguntar.
 *
 * @param request Respuesta pendiente del servidor.
 */
export async function renameOutcome<Edit>(request: Promise<Edit | null>): Promise<RenameOutcome<Edit>> {
	try {
		const edit = await request
		return edit === null ? { kind: 'yield' } : { kind: 'edit', edit }
	} catch (error) {
		return unavailableCodes.includes(asRecord(error)?.['code']) ? { kind: 'yield' } : { kind: 'refuse', message: errorMessage(error) }
	}
}
