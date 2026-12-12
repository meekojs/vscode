import * as vscode from 'vscode'

import type { ScaffoldFile, ScaffoldKind } from './files'

import { t } from '../../shared/l10n'
import { meekoLanguageId } from '../../shared/meeko'
import { clickedFolder, componentFile, endpointFiles, endpointMethods, indentUnit, pageFile, projectRootOf, scaffoldContextKey, scaffoldPrefill, schemaLibrary, takenFile, writtenContent } from './files'

/** El proyecto Meeko del archivo activo o, sin él, de la primera carpeta del workspace que sea un proyecto. */
function currentProject(): string | undefined {
	const active = vscode.window.activeTextEditor?.document.uri
	const fromActive = active?.scheme === 'file' ? projectRootOf(active.fsPath) : undefined
	if (fromActive) return fromActive
	for (const folder of vscode.workspace.workspaceFolders ?? []) {
		const root = projectRootOf(folder.uri.fsPath)
		if (root) return root
	}
	return undefined
}

/** El proyecto y la carpeta de un recurso pulsado en el explorador; `undefined` desde la paleta o fuera de un proyecto. */
function clickedTarget(resource: unknown): undefined | { root: string; folder: string } {
	if (!(resource instanceof vscode.Uri) || resource.scheme !== 'file') return undefined
	const folder = clickedFolder(resource.fsPath)
	const root = projectRootOf(folder)
	return root ? { root, folder } : undefined
}

/** La sangría de los `.meeko` de este workspace: un tabulador o los espacios configurados. */
function indentation(root: string): string {
	const editor = vscode.workspace.getConfiguration('editor', { languageId: meekoLanguageId, uri: vscode.Uri.file(root) })
	return indentUnit(editor.get<boolean>('insertSpaces', true), editor.get<number>('tabSize', 2))
}

/** Escribe los archivos, sin sobrescribir nunca uno existente, y abre el primero. */
async function write(files: readonly ScaffoldFile[]): Promise<void> {
	const taken = takenFile(files)
	if (taken) {
		void vscode.window.showErrorMessage(t('{0} already exists', vscode.workspace.asRelativePath(taken.path)))
		return
	}
	for (const file of files) {
		const uri = vscode.Uri.file(file.path)
		const previous = file.append ? new TextDecoder().decode(await vscode.workspace.fs.readFile(uri)) : ''
		await vscode.workspace.fs.writeFile(uri, new TextEncoder().encode(writtenContent(file, previous)))
	}
	await vscode.window.showTextDocument(vscode.Uri.file(files[0]!.path))
}

/**
 * Ejecuta un scaffold con el proyecto del recurso pulsado en el explorador o, sin él, del
 * archivo activo; avisa si falta el proyecto o la entrada no es válida. `prefill` es el valor
 * inicial del cuadro de entrada que implica la carpeta pulsada.
 */
async function scaffold(kind: ScaffoldKind, resource: unknown, build: (root: string, prefill: string | undefined) => Promise<readonly ScaffoldFile[] | string | undefined>): Promise<void> {
	const clicked = clickedTarget(resource)
	const root = clicked?.root ?? currentProject()
	if (!root) {
		void vscode.window.showErrorMessage(t('No Meeko project is open (a folder with meeko.config.ts or app/pages).'))
		return
	}
	const files = await build(root, clicked ? scaffoldPrefill(kind, root, clicked.folder) : undefined)
	if (files === undefined) return
	if (typeof files === 'string') {
		void vscode.window.showErrorMessage(files)
		return
	}
	await write(files)
}

/** Pide un nombre o una ruta. Un valor prerrellenado es un prefijo por completar: el cursor va tras él y no se marca como inválido hasta que se edite. */
function ask(prompt: string, placeHolder: string, value: string | undefined, check: (value: string) => string | undefined): Thenable<string | undefined> {
	return vscode.window.showInputBox({
		prompt,
		placeHolder,
		...(value === undefined ? {} : { value, valueSelection: [value.length, value.length] as [number, number] }),
		validateInput: (input) => (input.trim() && input !== value ? check(input) : undefined),
	})
}

/** Pide el nombre de un único archivo y lo construye; un texto es el motivo por el que no es válido. */
async function askFile(prompt: string, placeHolder: string, prefill: string | undefined, root: string, build: (root: string, name: string, indent?: string) => ScaffoldFile | string): Promise<readonly ScaffoldFile[] | string | undefined> {
	const name = await ask(prompt, placeHolder, prefill, (value) => {
		const file = build(root, value)
		return typeof file === 'string' ? file : undefined
	})
	if (!name) return undefined
	const file = build(root, name, indentation(root))
	return typeof file === 'string' ? file : [file]
}

/** «Meeko: nuevo componente», «nueva página» y «nuevo endpoint de API». */
export function registerScaffoldCommands(): vscode.Disposable {
	// Las entradas del menú del explorador de package.json se muestran mientras esta clave de contexto esté activa: la extensión sólo se activa para Meeko.
	void vscode.commands.executeCommand('setContext', scaffoldContextKey, true)
	return vscode.Disposable.from(
		{ dispose: () => void vscode.commands.executeCommand('setContext', scaffoldContextKey, false) },
		vscode.commands.registerCommand('meeko.newComponent', (resource?: unknown) => scaffold('component', resource, (root, prefill) => askFile(t('Component name'), t('AppCard or App/Card'), prefill, root, componentFile))),
		vscode.commands.registerCommand('meeko.newPage', (resource?: unknown) => scaffold('page', resource, (root, prefill) => askFile(t('Page route'), '/users/[id]', prefill, root, pageFile))),
		vscode.commands.registerCommand('meeko.newEndpoint', (resource?: unknown) =>
			scaffold('endpoint', resource, async (root, prefill) => {
				const library = schemaLibrary(root)
				if (!library) return t('Endpoints need public schemas: install valibot or zod in the project.')
				const picked = await vscode.window.showQuickPick([...endpointMethods], { placeHolder: t('HTTP method') })
				const method = endpointMethods.find((candidate) => candidate === picked)
				if (!method) return undefined
				const route = await ask(t('Route of the {0} endpoint', method), '/users/[id]', prefill, (value) => {
					const files = endpointFiles(root, method, value, library)
					return typeof files === 'string' ? files : undefined
				})
				if (!route) return undefined
				return endpointFiles(root, method, route, library, indentation(root))
			}),
		),
	)
}
