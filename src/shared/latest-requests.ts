/**
 * Regla «gana la petición más reciente» por clave: cada petición recibe un turno y sólo la última
 * de su clave sigue vigente. Los turnos no se reutilizan, de modo que una petición en curso de una
 * clave olvidada queda descartada aunque la clave vuelva a usarse después.
 */
export class LatestRequests {
	private readonly latest = new Map<string, number>()
	private counter = 0

	/** Número de claves con una petición registrada. */
	get size(): number {
		return this.latest.size
	}

	/** Registra una petición nueva para `key` y devuelve su turno. */
	begin(key: string): number {
		const turn = ++this.counter
		this.latest.set(key, turn)
		return turn
	}

	/** Indica si `turn` sigue siendo la petición más reciente de `key`. */
	isCurrent(key: string, turn: number): boolean {
		return this.latest.get(key) === turn
	}

	/** Olvida `key`: sus peticiones en curso dejan de estar vigentes. */
	forget(key: string): void {
		this.latest.delete(key)
	}

	/** Olvida todas las claves. */
	clear(): void {
		this.latest.clear()
	}
}
