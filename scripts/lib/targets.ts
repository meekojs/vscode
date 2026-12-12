import { join } from 'node:path'

import { StepError } from './process.ts'
import { extensionManifest, projectRoot } from './project.ts'

/** Destinos con ejecutable nativo de TypeScript 7 y host de extensión de VS Code. */
export const targets = ['win32-x64', 'win32-arm64', 'linux-x64', 'linux-arm64', 'darwin-x64', 'darwin-arm64'] as const

/** Plataforma de un VSIX, como `linux-x64`. */
export type Target = (typeof targets)[number]

/** Valida un destino escrito por el usuario. */
export function parseTarget(value: string): Target {
	const target = targets.find((candidate) => candidate === value)
	if (!target) throw new StepError(`Destino no admitido: ${value}. Usa uno de ${targets.join(', ')}.`)
	return target
}

/** Destino del equipo actual. */
export function hostTarget(platform: string = process.platform, arch: string = process.arch): Target {
	return parseTarget(`${platform}-${arch}`)
}

/** Ruta del VSIX de un destino en `artifacts/`. */
export function vsixPath(target: Target): string {
	const { name, version } = extensionManifest()
	return join(projectRoot, 'artifacts', `${name}-${version}-${target}.vsix`)
}
