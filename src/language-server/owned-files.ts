import type { Middleware } from 'vscode-languageclient/node'

type FileMiddleware = Pick<NonNullable<Middleware['workspace']>, 'didCreateFiles' | 'willCreateFiles' | 'didRenameFiles' | 'willRenameFiles' | 'didDeleteFiles' | 'willDeleteFiles'>
type FileHandler<Name extends keyof FileMiddleware> = NonNullable<FileMiddleware[Name]>
type Uri = Parameters<FileHandler<'didCreateFiles'>>[0]['files'][number]

/**
 * Los filtros de `workspace/willRenameFiles` y del resto de operaciones con archivos son globs sin
 * carpeta, así que cada cliente recibe los eventos de todo el workspace. Cada uno conserva sólo los
 * archivos suyos, para que dos servidores no editen los mismos imports. Un archivo movido entre
 * carpetas es del cliente de su ruta anterior, que es donde estaban sus usos.
 *
 * @param owns Si el cliente atiende una ruta.
 */
export function ownedFiles(owns: (uri: Uri) => boolean): FileMiddleware {
	const guard =
		<File, Event extends { readonly files: readonly File[] }, Result>(resourceOf: (file: File) => Uri, skipped: Result) =>
		(event: Event, next: (event: Event) => Result): Result => {
			const files = event.files.filter((file) => owns(resourceOf(file)))
			return files.length ? next({ ...event, files }) : skipped
		}
	const noEdit: ReturnType<FileHandler<'willRenameFiles'>> = Promise.resolve(undefined)
	const itself = (uri: Uri): Uri => uri
	const previous = (file: { readonly oldUri: Uri }): Uri => file.oldUri
	return {
		didCreateFiles: guard(itself, Promise.resolve()),
		willCreateFiles: guard(itself, noEdit),
		didRenameFiles: guard(previous, Promise.resolve()),
		willRenameFiles: guard(previous, noEdit),
		didDeleteFiles: guard(itself, Promise.resolve()),
		willDeleteFiles: guard(itself, noEdit),
	}
}
