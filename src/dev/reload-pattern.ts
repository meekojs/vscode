/**
 * Archivos de la extensión que VS Code sólo relee al recargar la ventana: el manifiesto, la
 * configuración del lenguaje, la gramática, los snippets y el código compilado en `dist/`.
 * Es relativo a la raíz de la extensión y excluye `node_modules` para que `pnpm install` no recargue.
 */
export const reloadPattern = '{package.json,language-configuration.json,syntaxes/*.json,snippets/*.json,dist/*.js}'
