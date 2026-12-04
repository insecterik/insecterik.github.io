#!/usr/bin/env node
/**
 * Añade ?v=<commit> a las referencias locales de JS y CSS en los HTML.
 * Se ejecuta solo durante el despliegue, así el navegador no reutiliza
 * una versión vieja de core.js/style.css después de publicar cambios.
 */
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const ROOT = process.cwd();
const VERSION = (process.env.GITHUB_SHA || String(Date.now())).slice(0, 12);

// Coincide con "js/archivo.js", "./js/archivo.js", "/js/archivo.js" y CSS.
const ASSET_RE = /(["'])((?:\.{0,1}\/)?(?:js|css)\/[^"'?]+\.(?:js|css))(\?[^"']*)?\1/g;

const files = (await readdir(ROOT)).filter((name) => name.toLowerCase().endsWith('.html'));
let changed = 0;

for (const name of files) {
  const path = join(ROOT, name);
  const before = await readFile(path, 'utf8');
  const after = before.replace(ASSET_RE, (_match, quote, url) => `${quote}${url}?v=${VERSION}${quote}`);

  if (after !== before) {
    await writeFile(path, after, 'utf8');
    changed += 1;
  }
}

console.log(`Assets versionados con ${VERSION}: ${changed} HTML actualizados.`);
