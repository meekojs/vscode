# Repository Guidelines

Extensión de VS Code de Meeko (`meeko-language`, publisher `meekojs`). Se publica como VSIX por plataforma en Visual Studio Marketplace y Open VSX. No cambies el nombre, el publisher ni el id de la extensión: los usuarios la perderían. Remoto previsto: `github.com/meekojs/vscode`.

## Estructura

El mapa completo, las reglas de dependencias y las decisiones de rendimiento están en `docs/development.md`: léelo antes de mover módulos o tocar la activación.

- `src/`: `extension.ts` (activación), `language-server/` (clientes del servidor), `features/<función>/`, `shared/` (sin `vscode`) y `dev/`.
- `scripts/`: `build.ts`, `package-vsix.ts` e `install-local.ts`, que Node ejecuta directamente; `lib/` con lo común y el PowerShell de publicación.
- `tests/`: `unit/` refleja `src/` y `scripts/`; `host/` se ejecuta en un VS Code real; `support/` tiene los auxiliares. Antes de escribir uno, mira ahí.
- `syntaxes/`, `snippets/`, `l10n/`, `package.nls*.json`, `icons/`: contribuciones estáticas.
- Del núcleo sólo se usa el paquete instalado `@meekojs/meeko`: la subruta `@meekojs/meeko/vscode` (regiones, leyenda semántica, proveedores de clases, puente del editor) y `@meekojs/meeko/compiler` en pruebas. El servidor incluido (`dist/server.js`) se empaqueta desde `dist/language-server/main.js` de ese paquete. No importes código fuente del núcleo ni rutas internas de `dist/`.

`activate` no espera a los servidores: no añadas ahí ningún `await`.

## Comandos

Requiere Bun 1.5.0 y Node.js 24+: Bun instala, comprueba los tipos y ejecuta las pruebas unitarias; ESLint, Prettier, los scripts y las pruebas de host usan Node.js. Con `run`: `bun build` y `bun test` son órdenes propias de Bun, no los scripts.

- `bun run verify`: tipos, lint, formato y pruebas unitarias, en paralelo. Por separado: `check`, `lint`, `format:check` y `test`.
- Una sola prueba: `bun test tests/unit/<ruta>.test.ts`.
- `bun run build` (`build:watch` recompila al guardar).
- `bun run package:vsix`: VSIX del sistema actual en `artifacts/` (`--target <os-cpu>`, `--skip-build`).
- `bun run install:local`: empaqueta e instala en el VS Code local; después, **Developer: Reload Window**.
- `bun run test:host <contract|css|snippets|untrusted|virtual>` prueba el repositorio; `bun run test:host:isolated`, el VSIX ya generado. En Linux, con `xvfb-run -a`; `MEEKO_HOST_VSCODE=<ruta a code>` elige el VS Code.

## Estilo y pruebas

TypeScript estricto, identificadores en inglés, comentarios y JSDoc en español, como en el núcleo. Los textos de usuario se traducen con `l10n/`. Prettier: tabuladores, comillas simples, sin punto y coma, un atributo por línea. Imports relativos sin extensión en `src/`, y con `.ts` en `scripts/` y `tests/host/`. Las dependencias de producción (`typescript`, `@typescript/typescript6`, `prettier`) llevan versión exacta: el VSIX instala las mismas que fijó el lockfile. Los avisos de Dependabot no leen `bun.lock`: `audit.yml` ejecuta cada día `bun audit` y falla con una vulnerabilidad alta o crítica.

Añade una prueba por comportamiento nuevo y una regresión por cada error. Ejecuta sólo las pruebas afectadas; la suite completa y las de host, sólo cuando se pidan.

## Commits y trabajo local

Conventional Commits con descripción en español e imperativo: `fix(live): corrige la reconexión del puente`. Un commit por tarea, sólo con sus archivos. Cada tarea termina con su PR fusionada en `main`: sube la rama, abre la PR sin pedir permiso y fusiónala tú con un merge cuando no tenga conflictos y todos los checks estén en verde sobre su último commit. Deja abierta la que sea de otra persona o Diego haya pedido revisar. No crees etiquetas de publicación sin autorización de Diego. Para publicar, etiqueta `vscode-v<versión>` (véase `docs/releasing.md`).

## Ideas para Meeko

Lo que falte en `@meekojs/meeko` se reporta como incidencia de GitHub en `meekojs/meeko` con el skill global `meeko-feedback` (público: sin datos ni secretos). No edites el repositorio de Meeko para anotarlo.
