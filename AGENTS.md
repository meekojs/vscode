# Repository Guidelines

Extensión de VS Code de Meeko (`meeko-language`, publisher `meekojs`). Se publica como VSIX por plataforma en Visual Studio Marketplace y Open VSX. No cambies el nombre, el publisher ni el id de la extensión: los usuarios la perderían. Remoto previsto: `github.com/meekojs/vscode`.

## Estructura

- `src/`: cliente de la extensión (`extension.ts`, servidores de lenguaje, fragmentos, zonas de ejecución, scaffold, puente `live/` con `meeko dev`).
- `tests/`: pruebas `node:test` con `tsx` (`*.test.ts`) y pruebas de host en VS Code (`host*.cjs`, `run-host*.mjs`, `prepare-host.mjs`).
- `syntaxes/`, `snippets/`, `l10n/`, `package.nls*.json`, `icons/`: contribuciones estáticas. `build.mjs`: esbuild del cliente y del servidor de reserva. `package-vsix.mjs` e `install-local.mjs`: empaquetado e instalación local. `scripts/`: utilidades y PowerShell de publicación.
- Del núcleo sólo se usa el paquete instalado `@meekojs/meeko`: la subruta `@meekojs/meeko/vscode` (regiones, leyenda semántica, proveedores de clases, puente del editor) y `@meekojs/meeko/compiler` en pruebas. El servidor de reserva (`dist/server.js`) se empaqueta desde `dist/language-server/main.js` de ese paquete. No importes código fuente del núcleo ni rutas internas de `dist/`.

## Comandos

Requiere Node.js 24+ y pnpm 12.14.0.

- `pnpm install`, `pnpm run build`, `pnpm run check` (tipos), `pnpm run lint`, `pnpm run format:check`.
- `pnpm run test`: pruebas unitarias. Una sola: `node --import tsx --test tests/<archivo>.test.ts`.
- `pnpm run package:vsix`: VSIX del sistema actual en `artifacts/` (`--target <os-cpu>` para otro; `--skip-build` reutiliza `dist/`).
- `pnpm run install:local`: comprueba, construye, empaqueta e instala el VSIX en el VS Code local; después, **Developer: Reload Window**.
- `pnpm run test:host:isolated`: extrae el VSIX, instala `@meekojs/meeko` en un consumidor temporal y ejecuta las pruebas de host. En Linux, con `xvfb-run -a`; `MEEKO_HOST_VSCODE=<ruta a code>` reutiliza un VS Code descargado. Requiere haber ejecutado antes `package:vsix`.

## Estilo y pruebas

TypeScript estricto, identificadores en inglés, comentarios y JSDoc en español, como en el núcleo. Los textos de usuario se traducen con `l10n/`. Prettier: tabuladores, comillas simples, sin punto y coma, un atributo por línea. Imports relativos sin `.js` en `src/`. Las dependencias de producción (`typescript`, `@typescript/typescript6`, `prettier`) llevan versión exacta: el VSIX instala las mismas que fijó el lockfile.

Añade una prueba por comportamiento nuevo y una regresión por cada error. Ejecuta sólo las pruebas afectadas; la suite completa y las de host, sólo cuando se pidan.

## Commits y trabajo local

Conventional Commits con descripción en español e imperativo: `fix(live): corrige la reconexión del puente`. Un commit por tarea, sólo con sus archivos. Trabaja en local: no hagas `git push`, no abras PR ni lances CI hasta que se pida. Para publicar, etiqueta `vscode-v<versión>` (véase el README).

## Ideas para Meeko

Lo que falte en `@meekojs/meeko` se reporta como incidencia de GitHub en `meekojs/meeko` con el skill global `meeko-feedback` (público: sin datos ni secretos). No edites el repositorio de Meeko para anotarlo.
