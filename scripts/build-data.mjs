#!/usr/bin/env node
/**
 * Genera data.json a partir de los archivos Markdown de content/.
 *
 * Uso:
 *   node scripts/build-data.mjs
 *
 * El resultado se publica junto con el sitio para que las páginas no
 * dependan de la API de GitHub (límite de 60 peticiones/hora por IP).
 */
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, basename } from 'node:path';

const ROOT = process.cwd();
const CONTENT = join(ROOT, 'content');
const OUTPUT = join(ROOT, 'data.json');

const FOLDERS = [
  'reinos',
  'grupos',
  'subgrupos',
  'categorias',
  'subcategorias',
  'especies',
  'colecciones'
];

function unescapeDoubleQuoted(str) {
  return str.replace(/\\([\\/"'nrtbf]|x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4})/g, (_, esc) => {
    if (esc === 'n') return '\n';
    if (esc === 'r') return '\r';
    if (esc === 't') return '\t';
    if (esc === 'b') return '\b';
    if (esc === 'f') return '\f';
    if (esc.charAt(0) === 'x' || esc.charAt(0) === 'u') {
      return String.fromCharCode(parseInt(esc.slice(1), 16));
    }
    return esc;
  });
}

function hasClosingQuote(str, quote) {
  if (!str || str.charAt(str.length - 1) !== quote) return false;
  if (quote === "'") {
    let quotes = 0;
    for (let k = str.length - 1; k >= 0 && str.charAt(k) === "'"; k--) quotes++;
    return quotes % 2 === 1;
  }
  let backslashes = 0;
  for (let j = str.length - 2; j >= 0 && str.charAt(j) === '\\'; j--) backslashes++;
  return backslashes % 2 === 0;
}

function cleanValue(value) {
  const out = String(value == null ? '' : value).trim();
  if (out.length >= 2) {
    const first = out.charAt(0);
    const last = out.charAt(out.length - 1);
    if (first === '"' && last === '"') {
      return unescapeDoubleQuoted(out.slice(1, -1));
    }
    if (first === "'" && last === "'") {
      return out.slice(1, -1).replace(/''/g, "'");
    }
  }
  return out;
}

/**
 * Parser suficiente para el front matter que produce Decap CMS:
 * escalares, listas de texto y objetos de un nivel (taxonomia).
 */
function parseFrontMatter(raw) {
  raw = String(raw || '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const match = /^---\s*\n([\s\S]*?)\n---/.exec(raw);
  if (!match) return {};

  const lines = match[1].split('\n');
  const data = {};
  let currentKey = null;
  let container = null; // 'array' | 'object' | 'unknown' | 'block' | 'scalar'
  let pendingObject = null;
  let blockStyle = null;  // '>' texto plegado | '|' texto literal
  let blockChomp = null;  // '' | '-' | '+'
  let blockLines = [];
  let scalarQuote = null; // comilla de un escalar que sigue en otras líneas

  function flushObjectItem() {
    if (pendingObject && currentKey) {
      if (!Array.isArray(data[currentKey])) data[currentKey] = [];
      data[currentKey].push(pendingObject);
    }
    pendingObject = null;
  }

  function finishBlock() {
    if (container !== 'block' || !currentKey) return;
    if (blockChomp !== '+') {
      while (blockLines.length && blockLines[blockLines.length - 1] === '') {
        blockLines.pop();
      }
    }
    if (blockStyle === '|') {
      data[currentKey] = blockLines.join('\n');
    } else {
      let out = '';
      let blanks = 0;
      for (let b = 0; b < blockLines.length; b++) {
        if (blockLines[b] === '') {
          blanks++;
        } else {
          if (out) out += blanks > 0 ? '\n'.repeat(blanks) : ' ';
          else if (blanks > 0) out += '\n'.repeat(blanks);
          out += blockLines[b];
          blanks = 0;
        }
      }
      if (blockChomp === '+' && blanks > 0) out += '\n'.repeat(blanks);
      data[currentKey] = out;
    }
    container = null;
    blockStyle = null;
    blockChomp = null;
    blockLines = [];
  }

  for (const line of lines) {
    const indent = line.search(/\S/);
    const trimmed = line.trim();

    // Un bloque (>, |) termina en cuanto llega una línea no vacía en nivel raíz.
    if (container === 'block' && indent === 0 && trimmed) {
      finishBlock();
    }

    // Contenido de un escalar de bloque (>, |): se conserva sin interpretarlo como YAML.
    if (container === 'block' && currentKey) {
      blockLines.push(trimmed ? trimmed : '');
      continue;
    }

    if (!trimmed) {
      if (container === 'scalar' && scalarQuote && currentKey) {
        data[currentKey] += '\n';
      }
      continue;
    }
    if (indent === 0 && trimmed.charAt(0) === '#') continue;

    if (indent === 0) {
      flushObjectItem();
      const kv = /^([A-Za-z0-9_]+):\s*(.*)$/.exec(trimmed);
      if (!kv) {
        container = null;
        scalarQuote = null;
        continue;
      }

      currentKey = kv[1];
      const valueRaw = (kv[2] || '').trim();
      const firstChar = valueRaw.charAt(0);
      scalarQuote = null;
      blockStyle = null;
      blockChomp = null;
      blockLines = [];

      // Escalares de bloque de YAML: descripcion: >- o descripcion: |
      if (/^[>|][+-]?$/.test(valueRaw)) {
        data[currentKey] = '';
        container = 'block';
        blockStyle = valueRaw.charAt(0);
        blockChomp = valueRaw.slice(1);
        continue;
      }

      // Escalar entre comillas que continúa en las líneas siguientes.
      if ((firstChar === '"' || firstChar === "'") &&
          (valueRaw.length < 2 || !hasClosingQuote(valueRaw, firstChar))) {
        data[currentKey] = valueRaw.slice(1);
        container = 'scalar';
        scalarQuote = firstChar;
        continue;
      }

      if (valueRaw === '') {
        data[currentKey] = null;
        container = 'unknown';
      } else if (valueRaw === '[]') {
        data[currentKey] = [];
        container = null;
      } else {
        data[currentKey] = cleanValue(valueRaw);
        container = null;
      }
      continue;
    }

    if (!currentKey) continue;

    // Continuación de un escalar entre comillas.
    if (container === 'scalar' && scalarQuote) {
      const prevScalar = data[currentKey];
      const joiner = (!prevScalar || prevScalar.slice(-1) === '\n') ? '' : ' ';
      data[currentKey] = prevScalar + joiner + trimmed;
      if (hasClosingQuote(trimmed, scalarQuote)) {
        data[currentKey] = data[currentKey].slice(0, -1);
        if (scalarQuote === '"') {
          data[currentKey] = unescapeDoubleQuoted(data[currentKey]);
        } else {
          data[currentKey] = data[currentKey].replace(/''/g, "'");
        }
        scalarQuote = null;
        container = null;
      }
      continue;
    }

    // Continuación de un escalar plano: YAML lo pliega con un espacio.
    if (container !== 'array' && container !== 'object' &&
        typeof data[currentKey] === 'string') {
      data[currentKey] += (data[currentKey] ? ' ' : '') + trimmed;
      continue;
    }

    const listItem = /^-\s+(.*)$/.exec(trimmed);
    if (listItem) {
      if (container !== 'array') {
        data[currentKey] = [];
        container = 'array';
      }
      const item = listItem[1].trim();
      const itemKv = /^([A-Za-z0-9_]+):\s*(.*)$/.exec(item);
      if (itemKv) {
        pendingObject = {};
        pendingObject[itemKv[1]] = cleanValue(itemKv[2]);
      } else {
        flushObjectItem();
        data[currentKey].push(cleanValue(item));
      }
      continue;
    }

    const nestedKv = /^([A-Za-z0-9_]+):\s*(.*)$/.exec(trimmed);
    if (nestedKv) {
      if (pendingObject) {
        pendingObject[nestedKv[1]] = cleanValue(nestedKv[2]);
        continue;
      }
      if (container !== 'object') {
        data[currentKey] = {};
        container = 'object';
      }
      data[currentKey][nestedKv[1]] = cleanValue(nestedKv[2]);
      continue;
    }

    if (container === 'unknown') {
      data[currentKey] = cleanValue(trimmed);
      container = null;
    }
  }

  finishBlock();
  flushObjectItem();

  for (const key of Object.keys(data)) {
    if (data[key] === null) data[key] = [];
  }

  return data;
}

async function readFolder(folder) {
  const dir = join(CONTENT, folder);
  let files;
  try {
    files = await readdir(dir);
  } catch (error) {
    if (error && error.code === 'ENOENT') return [];
    throw error;
  }

  files = files.filter((name) => name.toLowerCase().endsWith('.md')).sort();

  return Promise.all(files.map(async (name) => {
    const path = `content/${folder}/${name}`;
    const text = await readFile(join(dir, name), 'utf8');
    const fm = parseFrontMatter(text);
    fm.__path = path;
    fm.__file = basename(name);
    return fm;
  }));
}

async function main() {
  const levels = {};
  for (const folder of FOLDERS) {
    levels[folder] = await readFolder(folder);
  }

  const data = {
    version: 1,
    generatedAt: new Date().toISOString(),
    source: 'content/*.md',
    levels
  };

  await writeFile(OUTPUT, `${JSON.stringify(data, null, 2)}\n`, 'utf8');

  const speciesCount = levels.especies.length;
  const collectionCount = levels.colecciones.length;
  console.log(`data.json generado: ${speciesCount} especies, ${collectionCount} colecciones.`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
