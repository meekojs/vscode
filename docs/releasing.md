# Publicación de la extensión de VS Code

Al subir una etiqueta `vscode-v<versión>`, `publish-vscode.yml` prueba la extensión, empaqueta los seis VSIX y los publica en las dos tiendas. Cada paso de publicación comprueba si existe su credencial y, si falta, se omite con un aviso en el resumen de la ejecución en lugar de fallar. Las pruebas previas se ejecutan siempre.

Los secretos se guardan en **Settings → Secrets and variables → Actions → Repository secrets** del repositorio `meekojs/vscode`, con los nombres exactos de las tablas siguientes. No se guardan en el repositorio, en `.env` versionados ni en la documentación.

## Visual Studio Marketplace y Open VSX

`publish-vscode.yml` comprueba que `vscode-v<versión>` coincide con `package.json` y que la versión es `major.minor.patch`; ninguna de las dos tiendas acepta sufijos de prerelease en la versión de la extensión. Después ejecuta en Windows, Ubuntu y macOS las pruebas unitarias de la extensión, el VSIX de la plataforma y la prueba en un host aislado de VS Code; en Ubuntu, además, la compilación, los tipos, el lint y el formato. Sólo si todo pasa, empaqueta los seis VSIX y los publica con `@vscode/vsce@4.1.0` y `ovsx@1.3.0`, ambas versiones fijadas. Para Marketplace, `vsce publish --azure-credential` toma el acceso de la sesión que abre `azure/login` con Entra ID; con el PAT transitorio y en Open VSX, cada herramienta lee su token de la variable de entorno. Ningún token aparece en la línea de órdenes. `--skip-duplicate` permite repetir la ejecución si una tienda falló después de que la otra publicara.

| Secreto           | Uso                                                                                                                  |
| ----------------- | -------------------------------------------------------------------------------------------------------------------- |
| `AZURE_CLIENT_ID` | ID de aplicación (cliente) del registro de Microsoft Entra ID que publica en Marketplace. No es una contraseña.      |
| `AZURE_TENANT_ID` | ID del directorio (tenant) de ese registro. No es una contraseña.                                                    |
| `VSCE_PAT`        | Respaldo opcional para Marketplace si faltan los dos ID de Entra. El secreto anterior se eliminó y su PAT se revocó. |
| `OVSX_PAT`        | Token de Open VSX limitado a publicar `meekojs.meeko-language`.                                                      |

Visual Studio Marketplace se publica con **Microsoft Entra ID** y OIDC: GitHub emite en cada ejecución un token de corta duración para el environment `vscode-marketplace`, Entra lo cambia por un acceso a Azure DevOps y no se guarda ningún token. Los PAT globales de Azure DevOps (los de **All accessible organizations**, el único ámbito que admite Marketplace) [se retiran el 1 de diciembre de 2026](https://code.visualstudio.com/api/working-with-extensions/publishing-extension). El workflow conserva la ruta de respaldo con `VSCE_PAT` si faltan los dos ID de Entra, pero ese secreto ya no está configurado.

Alta en Visual Studio Marketplace:

1. En la [página de gestión del Marketplace](https://marketplace.visualstudio.com/manage), con la cuenta Microsoft del mantenedor, crea el publisher con ID `meekojs`, el mismo valor de `publisher` en `package.json` (ya existe).
2. En el [portal de Azure](https://portal.azure.com/), **Microsoft Entra ID → App registrations → New registration**: nombre `meeko-marketplace-publisher`, cuentas de este directorio únicamente, sin URI de redirección. No hace falta una suscripción de Azure. Anota **Application (client) ID** y **Directory (tenant) ID**.
3. En el registro, **Certificates & secrets → Federated credentials → Add credential**, escenario **GitHub Actions deploying Azure resources**: organización `meekojs` (ID `346854110`), repositorio `vscode` (ID `1491004154`), tipo de entidad **Environment**, environment `vscode-marketplace`. Comprueba que el sujeto sea `repo:meekojs@346854110/vscode@1491004154:environment:vscode-marketplace` y la audiencia `api://AzureADTokenExchange`. GitHub emite el sujeto con ID inmutables en los repositorios de la organización; el formato que sólo usa nombres no coincide. No crees un client secret.
4. En GitHub, guarda los dos ID como secretos `AZURE_CLIENT_ID` y `AZURE_TENANT_ID` del environment `vscode-marketplace` (Settings → Environments). Desde el traslado del monorepo, la credencial federada de `meekojs/meeko` ya no sirve: hace falta la de este repositorio.
5. Ejecuta a mano el workflow **Identidad de Marketplace** (`marketplace-identity.yml`). Su resumen muestra el ID de perfil de Azure DevOps de la identidad.
6. En la página del publisher `meekojs`, **Members → Add**, pega ese ID y asígnale el rol **Contributor**.
7. Vuelve a ejecutar **Identidad de Marketplace**: debe indicar que la identidad ya puede publicar. Entonces borra el secreto `VSCE_PAT` y revoca el PAT en Azure DevOps.

Alta en Open VSX:

1. Inicia sesión en [open-vsx.org](https://open-vsx.org/) con la cuenta de GitHub del proyecto y acepta el acuerdo de publicación de Eclipse Foundation desde el perfil.
2. En **Settings → Access Tokens**, genera un token.
3. Crea el namespace `meekojs` una vez desde la cuenta de Open VSX (ya existe). Para que la extensión aparezca como verificada, solicita la propiedad del namespace siguiendo las instrucciones de Open VSX.
4. Limita el token al namespace `meekojs`, a la extensión `meeko-language` y a **Publishing only**. Guárdalo como `OVSX_PAT`.

## Publicar una versión

1. Sube la versión en `package.json` y su `CHANGELOG.md`.
2. Tras comprobar que CI pasó en `main`, crea la etiqueta `vscode-v<versión>` sobre ese commit y súbela. Sólo puede hacerlo un administrador del repositorio.
3. Revisa la ejecución: los pasos omitidos por falta de secretos aparecen como avisos. Comprueba después la versión en cada tienda.
