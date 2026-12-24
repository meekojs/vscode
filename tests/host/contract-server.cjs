// Servidor de lenguaje mínimo para la suite `contract`: responde lo pactado para cada petición propia de Meeko y
// anota lo que recibe en `received.jsonl`, a su lado. Con la versión 2.8.0 no anuncia ninguna función.
const { appendFileSync } = require('node:fs')
const { join } = require('node:path')

const { version } = require('../../package.json')

const range = (startLine, startCharacter, endLine, endCharacter) => ({ start: { line: startLine, character: startCharacter }, end: { line: endLine, character: endCharacter } })
const useInCard = range(1, 10, 1, 16)
let root

const answers = {
	initialize(params) {
		root = params.rootUri
		const announced = {
			experimental: { meeko: { scriptReferences: true, scriptRename: true, componentDrop: true, reactivityDependencies: true } },
			documentRangeFormattingProvider: true,
			workspace: { fileOperations: { willRename: { filters: [{ scheme: 'file', pattern: { glob: '**/*.{meeko,ts,mts,js,mjs}' } }] } } },
		}
		return { capabilities: { textDocumentSync: 1, documentFormattingProvider: true, referencesProvider: true, renameProvider: true, ...(version === '2.8.0' ? {} : announced) } }
	},
	shutdown: () => null,
	'meeko/scriptReferences': () => [{ uri: `${root}/Card.meeko`, range: useInCard }],
	'meeko/scriptRename'({ textDocument, newName }) {
		if (newName === 'onlyTypeScript') return null
		if (newName === 'refused') throw Object.assign(new Error('Card.meeko does not compile'), { code: -32803 })
		return { changes: { [textDocument.uri]: [{ range: range(0, 13, 0, 19), newText: newName }], [`${root}/Card.meeko`]: [{ range: useInCard, newText: newName }] } }
	},
	'meeko/reactivityDependencies': ({ position }) => (position.line === 2 ? { dependencies: [range(1, 6, 1, 7)], dependents: [range(4, 10, 4, 13)] } : null),
	'textDocument/references': () => [],
	'textDocument/rename': () => ({ changes: {} }),
	'textDocument/formatting': () => [{ range: range(0, 0, 0, 0), newText: 'document' }],
	'textDocument/rangeFormatting': () => [{ range: range(0, 0, 0, 0), newText: 'range' }],
	'workspace/willRenameFiles': () => null,
}

process.on('message', ({ id, method, params }) => {
	if (method === 'exit') process.exit(0)
	if (!method) return
	appendFileSync(join(__dirname, 'received.jsonl'), `${JSON.stringify({ method, params })}\n`)
	if (id === undefined) return
	try {
		const answer = answers[method]
		if (!answer) throw Object.assign(new Error(`Unhandled method ${method}`), { code: -32601 })
		process.send({ jsonrpc: '2.0', id, result: answer(params) })
	} catch (error) {
		process.send({ jsonrpc: '2.0', id, error: { code: error.code ?? -32603, message: error.message } })
	}
})
