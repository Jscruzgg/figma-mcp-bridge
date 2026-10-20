// SessionStart hook: prints the Figma session log so Claude starts every session with it in context.
const fs = require('fs');
const file = require('path').join(__dirname, '..', '..', 'FIGMA.md');
try {
  const text = fs.readFileSync(file, 'utf8');
  process.stdout.write('Contexto de sesiones anteriores de Figma (FIGMA.md):\n\n' + text);
} catch (e) {
  process.stdout.write('No se pudo leer FIGMA.md: ' + e.message);
}
