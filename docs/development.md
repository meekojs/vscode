# Desarrollo de la extensión

Este repositorio contiene sólo la extensión. El servidor de lenguaje, el compilador y el puente con `meeko dev` vienen del paquete `@meekojs/meeko`: la extensión usa su subruta `@meekojs/meeko/vscode` y empaqueta su `dist/language-server/main.js` como servidor incluido.

Requiere Bun 1.5.0 y Node.js 24. Bun instala las dependencias, comprueba los tipos y ejecuta las pruebas unitarias; Node ejecuta los scripts de TypeScript directamente, sin compilarlos.

## Estructura

```text
src/
  extension.ts        Activación: registra las funciones y arranca los servidores
  api.ts              API que usan las pruebas de host
  language-server/    Un cliente por carpeta: elección del servidor, arranque, middleware y estado
  features/           Una carpeta por función
    auto-close/         Cierre de etiquetas
    component-drop/     Soltar un .meeko en la plantilla
    eslint/             Oferta de añadir .meeko a eslint.validate
    execution-zones/    Zonas de servidor, compartidas y de navegador
    live-values/        Valores en vivo de meeko dev
    reactivity-dependencies/ Líneas relacionadas con el valor reactivo del cursor
    scaffold/           Comandos «Meeko: nuevo…»
    script-references/  Referencias y renombrado desde un .ts
    snippets/           Fragmentos según el bloque
  shared/             Utilidades sin vscode: traducción, esperas, conversión de valores
  dev/                Recarga de la ventana de desarrollo
scripts/              build, package-vsix, install-local y PowerShell de publicación
  lib/                Procesos, destinos, VSIX y búsqueda de VS Code
tests/
  unit/               node:test; refleja src/ y scripts/, y contributions/ cubre los JSON
  host/               Suites que se ejecutan dentro de un VS Code real
  support/            Auxiliares compartidos por las pruebas
```

Reglas de dependencias:

- `shared/` no importa nada de las demás carpetas ni de `vscode`.
- Una función de `features/` no importa otra; lo común va a `shared/`.
- La lógica que se puede probar sin editor vive en módulos que no importan `vscode` (`ranges.ts`, `model.ts`, `client-plan.ts`…). La lista está en `tests/unit/shared/l10n.test.ts`, que lo comprueba.

## Funciones que anuncia el servidor

El servidor declara en `capabilities.experimental.meeko` qué peticiones propias admite. Una función nueva sólo le pregunta si la anuncia (`LanguageServers.announcing`), y sus proveedores se registran con `AnnouncedProvider`, es decir, sólo mientras un servidor en marcha la anuncia. Así, un proyecto con un Meeko anterior no nota nada.

| Función anunciada        | Qué hace en el editor                                | Módulo                              |
| ------------------------ | ---------------------------------------------------- | ----------------------------------- |
| `scriptReferences`       | Referencias desde un `.ts` o `.js`                   | `features/script-references/`       |
| `scriptRename`           | Renombrado desde un `.ts` o `.js`, y `documents`     | `features/script-references/`       |
| `componentDrop`          | Soltar un `.meeko` en la plantilla                   | `features/component-drop/`          |
| `reactivityDependencies` | Líneas relacionadas con el valor reactivo del cursor | `features/reactivity-dependencies/` |

Existen desde Meeko 2.9, igual que estas, que son del protocolo estándar y registra `vscode-languageclient` si el servidor las declara: extraer a un componente, organizar, ordenar y quitar imports (acciones de código), resaltar usos, ir al tipo y a la implementación, ampliar la selección y actualizar imports al mover archivos. El formato de la selección también es estándar, pero lo registra la extensión (véase abajo).

- **Orden del renombrado.** VS Code pregunta por orden de puntuación del selector y, a igualdad, deja para el final los proveedores de las extensiones integradas, como la de TypeScript; después va primero el último registrado (`languageFeatureRegistry.ts`). Empieza a pedir las ediciones por el proveedor que respondió a `prepareRename`: por eso el nuestro lo implementa y devuelve lo que responde TypeScript.
- **Un formateador por documento.** Los clientes no registran formateadores, ni de documento ni de selección: los globs de una carpeta incluyen los archivos de otra anidada, y VS Code ejecuta uno solo.
- **Un dueño por archivo.** `owned-documents.ts` filtra las peticiones sobre documentos, y `owned-files.ts`, los eventos de archivos creados, movidos o borrados.
- **Scripts sin guardar.** El servidor sólo tiene abiertos los `.meeko`. El middleware añade en `documents` el texto de los `.ts` y `.js` sin guardar a las peticiones que los leen, si el servidor anuncia `scriptRename`.

## Trabajo diario

| Orden                 | Qué hace                                                          |
| --------------------- | ----------------------------------------------------------------- |
| `bun run verify`      | Tipos, lint, formato y pruebas unitarias, en paralelo             |
| `bun run build:watch` | Recompila `dist/` al guardar; la ventana de desarrollo se recarga |
| `bun run check`       | Tipos de `src/` y `tests/unit/`, y después de los scripts         |
| `bun run test`        | Todas las pruebas unitarias                                       |
| `bun run format`      | Da formato a todo                                                 |

Una sola prueba:

```bash
bun test tests/unit/shared/debouncer.test.ts
```

Para abrir la extensión sin empaquetarla:

```bash
code --new-window --extensionDevelopmentPath="$PWD" <carpeta-de-un-proyecto-meeko>
```

Para probar otro servidor, cambia la versión de `@meekojs/meeko` o enlázala con `bun link`. El canal de salida **Meeko** registra qué servidor se usa y sus fallos. `meeko check <archivo.meeko> --json` permite contrastar los diagnósticos desde una terminal.

## TypeScript

`tsconfig.json` cubre `src/`, las pruebas unitarias y la configuración; `scripts/tsconfig.json` lo extiende para los archivos que ejecuta Node, que sólo admiten sintaxis que se pueda borrar (`erasableSyntaxOnly`). Además de `strict`, están activados los índices sin comprobar, las propiedades opcionales exactas, `override` obligatorio, los retornos implícitos y las variables sin usar.

En `src/` los imports relativos van sin extensión. En `scripts/` y `tests/host/` llevan `.ts`, porque los resuelve Node.

## Rendimiento

- **La activación no espera a los servidores.** VS Code retiene los comandos hasta que termina `activate`, así que no se debe añadir ahí ningún `await`. Las pruebas que necesitan el servidor esperan `api.ready`.
- **Caché de compilación.** Los servidores arrancan con `NODE_COMPILE_CACHE` en la carpeta global de la extensión, una por versión. Se llena al cerrarse el servidor, de modo que el primer arranque tras una actualización no la aprovecha. El modo de depuración no la usa.
- **Los worktrees de git no llegan al servidor.** Cada cambio en `.claude/worktrees/*` le haría recargar el proyecto abierto y comprobar entera la otra copia, y formatear al guardar pasaba de 0,3 s a entre 5 y 14 s. `linked-worktrees.ts` descarta esos cambios hasta que se abre un archivo del worktree.
- **El paquete no se minifica.** Se midió y no acelera ni la carga del cliente ni el arranque del servidor, y haría ilegibles las trazas de error.

Medidas en Linux x64 (mediana de seis aperturas con VS Code 1.150 y el servidor del proyecto):

| Medida             | 2.0.0  | Con estos cambios |
| ------------------ | ------ | ----------------- |
| Activación         | 418 ms | 91 ms             |
| Servidor en marcha | 418 ms | 324 ms            |

## Empaquetar e instalar

```bash
bun run install:local
```

Comprueba los tipos, construye el VSIX de este equipo y lo instala, también si ya está instalada esa versión. Después ejecuta **Developer: Reload Window**. Opciones:

- `--use-existing-vsix`: reinstala el último VSIX sin compilar; no incorpora cambios nuevos.
- `--code <cli>`: otro CLI, por ejemplo `code-insiders`. Sin `code` en el `PATH`, como en una terminal de WSL fuera de VS Code, se usa el `code-server` más reciente de `~/.vscode-server`.
- `--target <os-cpu>`: el VSIX de otra plataforma.
- `--show-cli-deprecations`: muestra el aviso `DEP0169` del CLI de VS Code, que se oculta por una [incidencia abierta](https://github.com/microsoft/vscode/issues/319867) de VS Code.

Para generar sólo el paquete:

```bash
bun run package:vsix --target darwin-arm64
```

Admite `win32-x64`, `win32-arm64`, `linux-x64`, `linux-arm64`, `darwin-x64` y `darwin-arm64`, desde cualquier sistema; sin `--target`, usa el del equipo. `--skip-build` reutiliza `dist/`. El VSIX queda en `artifacts/meeko-language-<versión>-<destino>.vsix`. El script instala las dependencias en una carpeta aislada y comprueba que el paquete lleve un único ejecutable nativo de TypeScript 7, el de su destino. No hay paquetes para Alpine ni para la web.

## Pruebas de host

Abren un VS Code real. En Linux sin escritorio, antepón `xvfb-run -a`.

```bash
bun run test:host css
```

| Suite       | Qué comprueba                                                                                                |
| ----------- | ------------------------------------------------------------------------------------------------------------ |
| `contract`  | Peticiones a un servidor simulado que anuncia sus funciones, y a otro que no, junto al TypeScript de VS Code |
| `css`       | Variables CSS y ausencia de completado CSS                                                                   |
| `language`  | Funciones del lenguaje y valores en vivo; sólo mediante `test:host:isolated`                                 |
| `snippets`  | Fragmentos en cada bloque, junto a los del usuario                                                           |
| `untrusted` | Modo restringido: nunca se ejecuta el servidor del proyecto                                                  |
| `virtual`   | Documentos que no están en disco                                                                             |

Las suites prueban el repositorio, así que necesitan un `bun run build` previo. `test:host:isolated` prueba el VSIX que generó `package:vsix`: lo extrae, instala `@meekojs/meeko` en un proyecto temporal y ejecuta `language` y `snippets`. Es lo que ejecuta la CI en Windows, Linux y macOS.

`MEEKO_HOST_VSCODE=<ruta>` elige el VS Code. Sin ella se usa la instalación habitual de Windows o la versión estable que se descarga una vez en `.vscode-test/`; `test:host:isolated` busca antes `code` en el `PATH`.

## Publicar

Véase [releasing.md](releasing.md).
