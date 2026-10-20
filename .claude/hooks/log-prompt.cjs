// UserPromptSubmit hook: appends each user prompt to FIGMA.md with a timestamp.
const fs = require('fs');

const LOG = process.env.FIGMA_LOG || require('path').join(__dirname, '..', '..', 'FIGMA.md');

let raw = '';
process.stdin.on('data', (c) => { raw += c; });
process.stdin.on('end', () => {
  try {
    const input = JSON.parse(raw || '{}');
    const prompt = (input.prompt || '').trim();
    if (!prompt) return;
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    const quoted = prompt.split(/\r?\n/).map((l) => '> ' + l).join('\n');
    fs.appendFileSync(LOG, `\n### ${stamp}\n\n${quoted}\n`, 'utf8');
  } catch (e) {
    // never block the prompt
  }
});
