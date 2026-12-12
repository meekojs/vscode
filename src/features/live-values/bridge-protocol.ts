/** URL HTTP de loopback válida para el puente, o `undefined`. */
export function loopbackBridgeUrl(url: unknown): URL | undefined {
	if (typeof url !== 'string') return undefined
	let parsed: URL
	try {
		parsed = new URL(url)
	} catch {
		return undefined
	}
	if (parsed.protocol !== 'http:' || parsed.username || parsed.password) return undefined
	const host = parsed.hostname.startsWith('[') ? parsed.hostname.slice(1, -1) : parsed.hostname
	const loopback = host === 'localhost' || host === '::1' || /^127(?:\.\d{1,3}){3}$/.test(host)
	return loopback ? parsed : undefined
}

/** Límite por evento SSE, incluida la instantánea de señales. */
export const maxSseFrameBytes = 4 * 1024 * 1024

/** Lector incremental de `text/event-stream`; rechaza eventos demasiado grandes. */
export class SseParser {
	private buffer = ''
	private rejected = false

	constructor(
		private readonly onEvent: (event: string, data: string) => void,
		private readonly maxBytes = maxSseFrameBytes,
	) {}

	/** `false` indica un evento excesivo; se descarta el búfer y no se aceptan más datos. */
	push(chunk: string): boolean {
		if (this.rejected) return false
		const incoming = chunk.replace(/\r\n?/g, '\n')
		// Procesa las tramas completas antes de retener la cola incompleta. Un fragmento grande puede
		// contener muchos eventos pequeños válidos sin contarlos como una sola trama.
		this.buffer += incoming
		let end: number
		while ((end = this.buffer.indexOf('\n\n')) >= 0) {
			const frame = this.buffer.slice(0, end)
			this.buffer = this.buffer.slice(end + 2)
			if (Buffer.byteLength(frame, 'utf8') > this.maxBytes) return this.reject()
			let event = 'message'
			const data: string[] = []
			for (const line of frame.split('\n')) {
				if (!line || line.startsWith(':')) continue
				const colon = line.indexOf(':')
				const field = colon < 0 ? line : line.slice(0, colon)
				const value = colon < 0 ? '' : line.slice(colon + 1).replace(/^ /, '')
				if (field === 'event') event = value
				else if (field === 'data') data.push(value)
			}
			if (data.length) this.onEvent(event, data.join('\n'))
		}
		if (Buffer.byteLength(this.buffer, 'utf8') > this.maxBytes) return this.reject()
		return true
	}

	private reject(): false {
		this.buffer = ''
		this.rejected = true
		return false
	}
}
