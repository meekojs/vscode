import { deflateRawSync } from 'node:zlib'

/** Una entrada de un ZIP de prueba; sin `mode`, el directorio central no declara permisos. */
export interface ZipItem {
	readonly name: string
	readonly content: string
	readonly mode?: number
}

/** Un ZIP como los de vsce: entradas comprimidas, modos Unix en el directorio central y entradas de carpeta. */
export function zip(items: readonly ZipItem[]): Buffer {
	const locals: Buffer[] = []
	const directories: Buffer[] = []
	let offset = 0
	for (const item of items) {
		const name = Buffer.from(item.name)
		const raw = Buffer.from(item.content)
		const data = item.name.endsWith('/') ? Buffer.alloc(0) : deflateRawSync(raw)
		const method = data.length === 0 ? 0 : 8
		const local = Buffer.alloc(30)
		local.writeUInt32LE(0x04034b50, 0)
		local.writeUInt16LE(method, 8)
		local.writeUInt32LE(data.length, 18)
		local.writeUInt32LE(raw.length, 22)
		local.writeUInt16LE(name.length, 26)
		const directory = Buffer.alloc(46)
		directory.writeUInt32LE(0x02014b50, 0)
		directory.writeUInt16LE(method, 10)
		directory.writeUInt32LE(data.length, 20)
		directory.writeUInt32LE(raw.length, 24)
		directory.writeUInt16LE(name.length, 28)
		directory.writeUInt32LE(((0o100000 | (item.mode ?? 0)) << 16) >>> 0, 38)
		directory.writeUInt32LE(offset, 42)
		locals.push(local, name, data)
		directories.push(directory, name)
		offset += local.length + name.length + data.length
	}
	const central = Buffer.concat(directories)
	const end = Buffer.alloc(22)
	end.writeUInt32LE(0x06054b50, 0)
	end.writeUInt16LE(items.length, 8)
	end.writeUInt16LE(items.length, 10)
	end.writeUInt32LE(central.length, 12)
	end.writeUInt32LE(offset, 16)
	return Buffer.concat([...locals, central, end])
}
