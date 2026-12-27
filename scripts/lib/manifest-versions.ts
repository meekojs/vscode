const sections = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']

/**
 * Sustituye los protocolos del gestor de paquetes (`catalog:`, `workspace:`) por la versión instalada en `node_modules`.
 * npm y vsce no entienden esos protocolos; la versión instalada es la que fijó el lockfile.
 * @param manifest Manifiesto que se modifica en el sitio.
 * @param installedVersion Devuelve la versión instalada de una dependencia.
 * @returns Dependencias sustituidas.
 */
export function resolveManifestVersions(manifest: Record<string, unknown>, installedVersion: (name: string) => string): string[] {
	const resolved: string[] = []
	for (const section of sections) {
		const dependencies = (manifest[section] ?? {}) as Record<string, string>
		for (const [name, range] of Object.entries(dependencies)) {
			if (!/^(?:catalog|workspace):/.test(range)) continue
			dependencies[name] = installedVersion(name)
			resolved.push(name)
		}
	}
	return resolved
}
