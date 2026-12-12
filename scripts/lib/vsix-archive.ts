import { chmodSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve, sep } from 'node:path'
import { inflateRawSync } from 'node:zlib'

import { StepError } from './process.ts'

const endSignature = 0x06054b50
const directorySignature = 0x02014b50
const localSignature = 0x04034b50

/** Entrada del directorio central de un ZIP. */
export interface ZipEntry {
	readonly name: string
	readonly mode: number
	readonly method: number
	readonly compressedSize: number
	readonly localOffset: number
	readonly directoryOffset: number
}

/**
 * Entradas del directorio central de un VSIX (un ZIP sin ZIP64).
 * @param archive Contenido del VSIX.
 * @returns Entradas en el orden del archivo.
 */
export function zipEntries(archive: Buffer): ZipEntry[] {
	let end = -1
	for (let offset = archive.length - 22; offset >= Math.max(0, archive.length - 65_557); offset--) {
		if (archive.readUInt32LE(offset) === endSignature && offset + 22 + archive.readUInt16LE(offset + 20) === archive.length) {
			end = offset
			break
		}
	}
	if (end < 0) throw new Error('No se encontró el directorio ZIP del VSIX.')
	const count = archive.readUInt16LE(end + 10)
	let offset = archive.readUInt32LE(end + 16)
	if (count === 0xffff || offset === 0xffffffff) throw new Error('El VSIX usa ZIP64, formato no admitido.')
	const entries: ZipEntry[] = []
	for (let index = 0; index < count; index++) {
		if (archive.readUInt32LE(offset) !== directorySignature) throw new Error('El directorio ZIP del VSIX está dañado.')
		const nameLength = archive.readUInt16LE(offset + 28)
		const extraLength = archive.readUInt16LE(offset + 30)
		const commentLength = archive.readUInt16LE(offset + 32)
		entries.push({
			name: archive.toString('utf8', offset + 46, offset + 46 + nameLength),
			mode: (archive.readUInt32LE(offset + 38) >>> 16) & 0o777,
			method: archive.readUInt16LE(offset + 10),
			compressedSize: archive.readUInt32LE(offset + 20),
			localOffset: archive.readUInt32LE(offset + 42),
			directoryOffset: offset,
		})
		offset += 46 + nameLength + extraLength + commentLength
	}
	return entries
}

/**
 * Contenido descomprimido de una entrada del VSIX.
 * @param archive Contenido del VSIX.
 * @param name Ruta interna, como `extension/package.json`.
 * @returns El contenido, o `undefined` si la entrada no existe.
 */
export function zipEntry(archive: Buffer, name: string): Buffer | undefined {
	const entry = zipEntries(archive).find((item) => item.name === name)
	if (!entry) return undefined
	if (archive.readUInt32LE(entry.localOffset) !== localSignature) throw new Error(`La cabecera local de ${name} está dañada.`)
	const start = entry.localOffset + 30 + archive.readUInt16LE(entry.localOffset + 26) + archive.readUInt16LE(entry.localOffset + 28)
	const data = archive.subarray(start, start + entry.compressedSize)
	if (entry.method === 0) return Buffer.from(data)
	if (entry.method === 8) return inflateRawSync(data)
	throw new Error(`${name} usa el método de compresión ${entry.method}, no admitido.`)
}

/**
 * Marca una entrada como ejecutable (0755) cambiando sólo la metadata del directorio central:
 * reescribir el archivo con otra biblioteca ZIP corrompe las firmas binarias del paquete.
 * @param archive Contenido del VSIX; se modifica en el sitio.
 * @param name Ruta interna del ejecutable.
 */
export function setExecutable(archive: Buffer, name: string): void {
	const matches = zipEntries(archive).filter((entry) => entry.name === name)
	const [match] = matches
	if (!match || matches.length !== 1) throw new Error(`Se encontraron ${matches.length} entradas para ${name}; se esperaba una.`)
	const offset = match.directoryOffset + 38
	archive.writeUInt32LE(((archive.readUInt32LE(offset) & ~0x01ff0000) | 0x01ed0000) >>> 0, offset)
}

/**
 * Extrae un VSIX conservando los permisos Unix de cada entrada (el ejecutable nativo de TypeScript debe seguir
 * siendo ejecutable) sin depender de `unzip` ni de `Expand-Archive`.
 * @param archive Contenido del VSIX.
 * @param destination Carpeta donde se extrae; se crea si no existe.
 */
export function extractVsix(archive: Buffer, destination: string): void {
	const root = resolve(destination)
	mkdirSync(root, { recursive: true })
	for (const entry of zipEntries(archive)) {
		const target = resolve(root, entry.name)
		// Una entrada con `..` o una ruta absoluta escribiría fuera de la carpeta.
		if (!target.startsWith(root + sep)) throw new StepError(`El VSIX contiene una ruta fuera de su carpeta: ${entry.name}`)
		if (entry.name.endsWith('/')) {
			mkdirSync(target, { recursive: true })
			continue
		}
		mkdirSync(dirname(target), { recursive: true })
		const content = zipEntry(archive, entry.name)
		if (!content) throw new StepError(`No se pudo extraer ${entry.name} del VSIX.`)
		writeFileSync(target, content)
		if (process.platform !== 'win32') chmodSync(target, entry.mode || 0o644)
	}
}
