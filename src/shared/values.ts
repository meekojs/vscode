/** `value` si es un objeto que no es un array; si no, `undefined`. */
export function asRecord(value: unknown): Readonly<Record<string, unknown>> | undefined {
	return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Readonly<Record<string, unknown>>) : undefined
}

/** Mensaje de un valor capturado por `catch`. */
export function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error)
}
