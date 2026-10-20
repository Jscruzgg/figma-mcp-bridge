# Figma MCP Bridge

Puente local entre **Claude Code** y **Figma Desktop**: Claude puede leer y editar por completo tus archivos de Figma Design (nodos, frames, textos, auto-layout, colores, variables, estilos, componentes, imágenes y assets) usando la Plugin API. **Sin límite de llamadas** y funciona con el plan Starter.

```
Claude Code ──stdio──▶ servidor MCP (dist/index.js) ──WebSocket localhost:3055──▶ plugin en Figma Desktop ──▶ tu archivo
```

## Instalación (una vez)

1. **Compilar el servidor** (requiere Node.js 18+):
   ```
   npm install
   npm run build
   ```
2. **Registrar el MCP en Claude Code.** `.mcp.json` ya lo registra para esta carpeta (Claude Code pedirá aprobarlo al iniciar). Para usarlo desde cualquier carpeta:
   ```
   claude mcp add --scope user figma-bridge -- "C:\Program Files\nodejs\node.exe" "C:\Users\JuanC\OneDrive\Documentos\02. Figma con claude\dist\index.js"
   ```
3. **Importar el plugin en Figma Desktop:** abre cualquier archivo → menú *Plugins → Development → Import plugin from manifest…* → selecciona `plugin/manifest.json`.

## Uso

1. Abre tu archivo en Figma Desktop.
2. Ejecuta *Plugins → Development → Claude MCP Bridge*. Espera el punto verde **Connected to Claude**. Deja el plugin abierto mientras trabajas.
3. En Claude Code pide lo que quieras, por ejemplo:
   - "Muéstrame la estructura de la sección LANDING y haz un screenshot"
   - "Crea una sección de testimonios con el mismo estilo que FAMILIA SIMARUBA"
   - "Crea variables de color primario/secundario con modo claro y oscuro y aplícalas a los botones"
   - "Exporta todas las imágenes de la landing a ./exports en PNG @2x"

Todos los cambios se pueden deshacer con Ctrl+Z en Figma.

## Herramientas

| Tool | Para qué |
|---|---|
| `figma_status` | Estado de conexión, archivo y página activos |
| `figma_get_document` / `figma_get_nodes` / `figma_get_selection` | Leer estructura y propiedades |
| `figma_find_nodes` | Buscar por nombre, tipo o texto |
| `figma_get_design_system` | Variables, estilos, componentes (y librerías del equipo) |
| `figma_screenshot` / `figma_export_assets` | Ver un nodo / exportar PNG, JPG, SVG, PDF |
| `figma_create_nodes` | Crear árboles completos (frames con auto-layout, textos, formas, instancias, SVG) |
| `figma_update_nodes` / `figma_delete_nodes` / `figma_clone_nodes` | Editar, borrar y duplicar |
| `figma_group_nodes` | Agrupar, envolver en frame, aplanar, crear componentes y variantes |
| `figma_create_instance` | Insertar componentes locales o de librería |
| `figma_import_image` | Importar imágenes o SVG desde un archivo o URL |
| `figma_manage_variables` / `figma_manage_styles` | Tokens, modos, estilos y bindings |
| `figma_navigate` | Cambiar de página, seleccionar y hacer zoom |
| `figma_execute` | JavaScript arbitrario de la Plugin API (control total) |

## Notas

- El servidor solo escucha en `127.0.0.1`. `figma_execute` ejecuta código en tu archivo; úsalo con Claude, no lo expongas.
- Si el puerto 3055 está ocupado (por ejemplo, dos sesiones de Claude Code a la vez), cierra la otra sesión o cambia `FIGMA_BRIDGE_PORT` y el puerto en el plugin. Si cambias el puerto, añádelo también a `devAllowedDomains` en `plugin/manifest.json`.
- Solo puedes editar archivos en los que tengas permiso de edición.
- Pruebas: `node scripts/smoke-test.mjs` y `node scripts/plugin-mock-test.mjs`.
