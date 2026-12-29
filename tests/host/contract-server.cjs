// Servidor de lenguaje mínimo para la suite `contract`: responde lo pactado para cada petición propia de Meeko y
// anota lo que recibe en `received.jsonl`, a su lado. Con la versión 2.8.0 no anuncia ninguna función.
const { appendFileSync } = require('node:fs')
const { join } = require('node:path')

const { version } = require('../../package.json')

const range = (startLine, startCharacter, endLine, endCharacter) => ({ end: { character: endCharacter, line: endLine }, start: { character: startCharacter, line: startLine } })
const useInCard = range(1, 10, 1, 16)
let root

const answers = {
	initialize(params) {
		root = params.rootUri
		const announced = {
			documentRangeFormattingProvider: true,
			experimental: { meeko: { componentDrop: true, reactivityDependencies: true, scriptReferences: true, scriptRename: true } },
			workspace: { fileOperations: { willRename: { filters: [{ pattern: { glob: '**/*.{meeko,ts,mts,js,mjs}' }, scheme: 'file' }] } } },
		}
		return { capabilities: { documentFormattingProvider: true, referencesProvider: true, renameProvider: true, textDocumentSync: 1, ...(version === '2.8.0' ? {} : announced) } }
	},
	'meeko/reactivityDependencies': ({ position }) => (position.line === 2 ? { dependencies: [range(1, 6, 1, 7)], dependents: [range(4, 10, 4, 13)] } : null),
	'meeko/scriptReferences': () => [{ range: useInCard, uri: `${root}/Card.meeko` }],
	'meeko/scriptRename'({ newName, textDocument }) {
		if (newName === 'onlyTypeScript') return null
		if (newName === 'refused') throw Object.assign(new Error('Card.meeko does not compile'), { code: -32803 })
		return { changes: { [`${root}/Card.meeko`]: [{ newText: newName, range: useInCard }], [textDocument.uri]: [{ newText: newName, range: range(0, 13, 0, 19) }] } }
	},
	shutdown: () => null,
	'textDocument/formatting': () => [{ newText: 'document', range: range(0, 0, 0, 0) }],
	'textDocument/rangeFormatting': () => [{ newText: 'range', range: range(0, 0, 0, 0) }],
	'textDocument/references': () => [],
	'textDocument/rename': () => ({ changes: {} }),
	'workspace/willRenameFiles': () => null,
}

process.on('message', ({ id, method, params }) => {
	if (method === 'exit') process.exit(0)
	if (!method) return
	appendFileSync(join(__dirname, 'received.jsonl'), `${JSON.stringify({ method, params })}\n`)
	if (method === 'initialized') process.send({ id: 'watchers', jsonrpc: '2.0', method: 'client/registerCapability', params: { registrations: [{ id: 'watchers', method: 'workspace/didChangeWatchedFiles', registerOptions: { watchers: [{ globPattern: '**/*.ts' }] } }] } })
	if (id === undefined) return
	try {
		const answer = answers[method]
		if (!answer) throw Object.assign(new Error(`Unhandled method ${method}`), { code: -32601 })
		process.send({ id, jsonrpc: '2.0', result: answer(params) })
	} catch (error) {
		process.send({ id, error: { code: error.code ?? -32603, message: error.message }, jsonrpc: '2.0' })
	}
})
