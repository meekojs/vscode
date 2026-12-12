import * as vscode from 'vscode'

import { isMeekoDocument } from '../shared/meeko'
import { globalKey } from './client-plan'

/** Esquemas de los documentos fuera de las carpetas del workspace que atiende el cliente global. */
export const looseSchemes: readonly string[] = ['file', 'untitled']

export function ownerOf(uri: vscode.Uri): string {
	return vscode.workspace.getWorkspaceFolder(uri)?.uri.toString() ?? globalKey
}

/** Un `.meeko` fuera de toda carpeta del workspace, que sólo puede atender el cliente global. */
export function looseComponent(document: vscode.TextDocument): boolean {
	return isMeekoDocument(document) && looseSchemes.includes(document.uri.scheme) && ownerOf(document.uri) === globalKey
}

/**
 * Archivos `.meeko` de un cliente abiertos en pestañas, también las restauradas y aún sin mostrar:
 * el servidor prepara antes sus proyectos, para que los primeros colores no esperen al programa de
 * TypeScript.
 */
export function openComponents(key: string): string[] {
	const files = vscode.window.tabGroups.all.flatMap((group) => group.tabs.map((tab) => (tab.input instanceof vscode.TabInputText ? tab.input.uri : undefined)))
	return files.flatMap((uri) => (uri?.scheme === 'file' && uri.fsPath.endsWith('.meeko') && ownerOf(uri) === key ? [uri.fsPath] : []))
}
