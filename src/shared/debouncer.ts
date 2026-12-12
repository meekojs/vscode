/** Aplaza una acción hasta que pasan `delay` ms sin otro aviso, para atender una ráfaga una sola vez. */
export class Debouncer {
	private timer: ReturnType<typeof setTimeout> | undefined
	private disposed = false

	/**
	 * @param delay Milisegundos sin avisos antes de ejecutar la acción.
	 */
	constructor(private readonly delay: number) {}

	/** Sustituye la acción pendiente por `action` y reinicia la espera; tras `dispose` no hace nada. */
	schedule(action: () => void): void {
		if (this.disposed) return
		this.cancel()
		this.timer = setTimeout(() => {
			this.timer = undefined
			action()
		}, this.delay)
	}

	/** Descarta la acción pendiente, si la hay. */
	cancel(): void {
		clearTimeout(this.timer)
		this.timer = undefined
	}

	/** Descarta la acción pendiente y las que se pidan después. */
	dispose(): void {
		this.disposed = true
		this.cancel()
	}
}
