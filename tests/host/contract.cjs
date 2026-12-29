// Lo que la extensión pide a un servidor que anuncia sus funciones, y a uno que no anuncia ninguna, con el
// proveedor de TypeScript de VS Code activo. El servidor es `contract-server.cjs`.
const assert = require('node:assert/strict')
const { existsSync, readFileSync, writeFileSync } = require('node:fs')
const path = require('node:path')
const vscode = require('vscode')

const sharedName = new vscode.Position(0, 15)

/** Repite `probe` hasta que devuelve algo, como mucho 30 segundos. */
async function eventually(probe, message) {
	for (let attempt = 0; attempt < 120; attempt++) {
		const value = await probe()
		if (value) return value
		await new Promise((resolve) => setTimeout(resolve, 250))
	}
	assert.fail(message)
}

exports.run = async function run() {
	const [site, nested, old] = vscode.workspace.workspaceFolders.map((folder) => folder.uri.fsPath)
	const uri = (folder, name) => vscode.Uri.file(path.join(folder, name))
	const received = (folder, method) => {
		const log = path.join(folder, 'node_modules/@meekojs/meeko/dist/language-server/received.jsonl')
		const lines = existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : []
		return lines.map((line) => JSON.parse(line)).filter((message) => message.method === method)
	}
	/** Nombres de los archivos, relativos a su carpeta, sin repetir. */
	const names = (folder, uris) => [...new Set(uris.map((item) => path.relative(folder, item.fsPath)))].sort()
	const references = (folder) => vscode.commands.executeCommand('vscode.executeReferenceProvider', uri(folder, 'shared.ts'), sharedName)
	const rename = (folder, newName) => vscode.commands.executeCommand('vscode.executeDocumentRenameProvider', uri(folder, 'shared.ts'), sharedName, newName)

	const api = await vscode.extensions.getExtension('meekojs.meeko-language').activate()
	await api.ready
	for (const folder of [site, nested, old]) {
		assert.equal(api.serverFor(uri(folder, 'Card.meeko'))?.source, 'workspace', folder)
		await vscode.workspace.openTextDocument(uri(folder, 'shared.ts'))
		// TypeScript ya responde: declaración y uso.
		await eventually(async () => (await references(folder)).filter((item) => item.uri.fsPath.endsWith('.ts')).length === 2, `TypeScript must answer in ${folder}`)
	}

	// Referencias: las de TypeScript más las del servidor dueño del archivo.
	for (const folder of [site, nested])
		assert.deepEqual(
			names(
				folder,
				(await references(folder)).map((item) => item.uri),
			),
			['Card.meeko', 'shared.ts'],
		)
	assert.deepEqual(
		names(
			old,
			(await references(old)).map((item) => item.uri),
		),
		['shared.ts'],
	)

	// Renombrado: el servidor responde antes que TypeScript, y le cede el turno con `null`.
	const renamed = async (folder, newName) =>
		names(
			folder,
			(await rename(folder, newName)).entries().map(([item]) => item),
		)
	assert.deepEqual(await renamed(site, 'renamed'), ['Card.meeko', 'shared.ts'])
	assert.deepEqual(await renamed(site, 'onlyTypeScript'), ['shared.ts'])
	assert.equal((await rename(site, 'onlyTypeScript')).get(uri(site, 'shared.ts')).length, 2, 'TypeScript renames the declaration and its use')
	assert.deepEqual(await renamed(site, 'refused'), [], 'A refused rename does not fall back to a partial one')
	assert.deepEqual(await renamed(old, 'renamed'), ['shared.ts'])

	// El cuadro de renombrado es el de TypeScript: mismo rango, y sin él donde no se puede renombrar.
	const prepared = await vscode.commands.executeCommand('vscode.prepareRename', uri(site, 'shared.ts'), sharedName)
	assert.equal(prepared.placeholder, 'shared')
	await assert.rejects(async () => vscode.commands.executeCommand('vscode.prepareRename', uri(site, 'shared.ts'), new vscode.Position(0, 2)), /cannot rename/i)

	// Los scripts sin guardar acompañan a las peticiones propias y a las estándar que los leen.
	const cardUse = new vscode.Position(1, 12)
	const askAll = async (folder) => {
		await vscode.workspace.openTextDocument(uri(folder, 'Card.meeko'))
		await references(folder)
		await vscode.commands.executeCommand('vscode.executeReferenceProvider', uri(folder, 'Card.meeko'), cardUse)
		await vscode.commands.executeCommand('vscode.executeDocumentRenameProvider', uri(folder, 'Card.meeko'), cardUse, 'renamed')
	}
	const sent = (folder, method) => received(folder, method).at(-1).params.documents
	const standard = ['textDocument/references', 'textDocument/rename']
	await askAll(site)
	for (const method of ['meeko/scriptReferences', ...standard]) assert.equal(sent(site, method), undefined, method)
	const script = await vscode.window.showTextDocument(uri(site, 'shared.ts'))
	await script.edit((edit) => edit.insert(new vscode.Position(2, 0), '// unsaved\n'))
	await askAll(site)
	for (const method of ['meeko/scriptReferences', ...standard]) assert.deepEqual(sent(site, method), [{ text: script.document.getText(), uri: script.document.uri.toString() }], method)
	await askAll(old)
	for (const method of standard) assert.equal(sent(old, method), undefined, `${method} without announced features`)

	// Un solo formateador de cada tipo por documento, también en la carpeta anidada.
	const options = { insertSpaces: false, tabSize: 2 }
	for (const folder of [site, nested]) {
		const card = uri(folder, 'Card.meeko')
		await vscode.workspace.openTextDocument(card)
		assert.deepEqual(
			(await vscode.commands.executeCommand('vscode.executeFormatDocumentProvider', card, options)).map((edit) => edit.newText),
			['document'],
		)
		assert.deepEqual(
			(await vscode.commands.executeCommand('vscode.executeFormatRangeProvider', card, new vscode.Range(0, 0, 1, 0), options)).map((edit) => edit.newText),
			['range'],
		)
		assert.equal(received(folder, 'textDocument/rangeFormatting').length, 1)
	}
	await vscode.workspace.openTextDocument(uri(old, 'Card.meeko'))
	assert.equal(await vscode.commands.executeCommand('vscode.executeFormatRangeProvider', uri(old, 'Card.meeko'), new vscode.Range(0, 0, 1, 0), options), undefined)

	// Mover un archivo sólo lo pregunta al servidor de su carpeta.
	const move = new vscode.WorkspaceEdit()
	move.renameFile(uri(nested, 'shared.ts'), uri(nested, 'moved.ts'))
	assert.ok(await vscode.workspace.applyEdit(move))
	assert.deepEqual(
		received(nested, 'workspace/willRenameFiles').map(({ params }) => params.files.map((file) => path.basename(vscode.Uri.parse(file.oldUri).fsPath))),
		[['shared.ts']],
	)
	assert.deepEqual(received(site, 'workspace/willRenameFiles'), [])
	assert.deepEqual(
		sent(nested, 'workspace/willRenameFiles').map((item) => item.uri),
		[script.document.uri.toString()],
	)
	await vscode.window.showTextDocument(script.document)
	await vscode.commands.executeCommand('workbench.action.files.revert')

	// Los cambios de un worktree de git no llegan al servidor de la carpeta hasta que se abre uno de sus archivos.
	const task = uri(site, '.claude/worktrees/task/task.ts')
	const changed = () => received(site, 'workspace/didChangeWatchedFiles').flatMap(({ params }) => params.changes.map((change) => path.basename(vscode.Uri.parse(change.uri).fsPath)))
	writeFileSync(task.fsPath, 'export const task = 2\n')
	writeFileSync(uri(site, 'own.ts').fsPath, 'export const own = 1\n')
	await eventually(() => changed().includes('own.ts'), 'The changes of the project must reach its server')
	assert.ok(!changed().includes('task.ts'), 'The changes of an unopened worktree must not reach the server')
	await vscode.workspace.openTextDocument(task)
	writeFileSync(task.fsPath, 'export const task = 3\n')
	await eventually(() => changed().includes('task.ts'), 'The changes of an opened worktree must reach the server')

	// Dependencias reactivas: apagadas por defecto; al encenderlas siguen al cursor.
	const card = uri(site, 'Card.meeko')
	const editor = await vscode.window.showTextDocument(card)
	const place = (line) => (editor.selection = new vscode.Selection(line, 6, line, 6))
	place(2)
	await new Promise((resolve) => setTimeout(resolve, 500))
	assert.deepEqual(received(site, 'meeko/reactivityDependencies'), [])
	await vscode.workspace.getConfiguration('meeko').update('editor.reactivityDependencies', true, vscode.ConfigurationTarget.Global)
	assert.deepEqual(await eventually(() => api.reactivityDependencies(card), 'The dependencies must be decorated'), { dependencies: [{ first: 1, last: 1 }], dependents: [{ first: 4, last: 4 }] })
	place(3)
	await eventually(() => api.reactivityDependencies(card) === undefined, 'The decorations must go away with the cursor')
	await vscode.window.showTextDocument(uri(old, 'Card.meeko'), { selection: new vscode.Range(2, 6, 2, 6) })
	await new Promise((resolve) => setTimeout(resolve, 500))

	// El servidor que no anuncia nada no recibió ninguna petición nueva.
	for (const method of ['meeko/scriptReferences', 'meeko/scriptRename', 'meeko/reactivityDependencies', 'textDocument/rangeFormatting', 'workspace/willRenameFiles']) assert.deepEqual(received(old, method), [], method)
	process.stdout.write('Meeko contract host: announced features, script references and rename, single formatters, file owners and worktree changes verified.\n')
}
