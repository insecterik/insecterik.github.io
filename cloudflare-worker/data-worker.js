/**
 * Worker de Cloudflare que sirve `data.json` en vivo desde GitHub.
 *
 * - Lee los Markdown de `content/**` con una sola consulta GraphQL.
 * - Cachea la respuesta 5 s en el edge de Cloudflare.
 * - El sitio lo consume antes que el `data.json` estático; si el worker
 *   falla, el sitio sigue usando `data.json` como respaldo.
 *
 * Requiere el secreto GITHUB_TOKEN (PAT fine-grained, Contents: Read-only).
 *
 * Rutas:
 *   GET  /            -> JSON de datos
 *   GET  /data.json   -> JSON de datos
 *   POST /refresh     -> limpia la caché (requiere REFRESH_TOKEN opcional)
 */

const OWNER = 'insecterik';
const REPO = 'insecterik.github.io';
const BRANCH = 'main';

const FOLDERS = [
  'reinos',
  'grupos',
  'subgrupos',
  'categorias',
  'subcategorias',
  'especies',
  'colecciones'
];

const CACHE_TTL_SECONDS = 5;

// Caché en memoria del isolate (capa rápida; la caché del edge es la principal).
let memoryCache = { data: null, ts: 0 };

function cacheRequest(request) {
  return new Request(new URL('/data.json', request.url).toString(), { method: 'GET' });
}

const QUERY = `
query {
  repository(owner: "${OWNER}", name: "${REPO}") {
    ${FOLDERS.map(function (folder) {
      return `${folder}: object(expression: "${BRANCH}:content/${folder}") { ...Folder }`;
    }).join('\n    ')}
  }
}
fragment Folder on Tree {
  entries {
    name
    type
    object {
      ... on Blob { text }
    }
  }
}
`;

function cleanValue(value) {
  let out = String(value == null ? '' : value).trim();
  if (out.length >= 2) {
    const first = out.charAt(0);
    const last = out.charAt(out.length - 1);
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
      out = out.slice(1, -1);
    }
  }
  return out;
}

/**
 * Mismo parser que scripts/build-data.mjs: escalares, listas de texto,
 * listas de objetos (imagenes/autores) y objetos de un nivel (taxonomia).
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
  let scalarQuote = null; // comilla de un escalar que sigue en otras líneas

  function flushObjectItem() {
    if (pendingObject && currentKey) {
      if (!Array.isArray(data[currentKey])) data[currentKey] = [];
      data[currentKey].push(pendingObject);
    }
    pendingObject = null;
  }

  for (const line of lines) {
    const indent = line.search(/\S/);
    const trimmed = line.trim();

    // Contenido de un escalar de bloque (>, |): se conserva tal cual.
    if (container === 'block' && currentKey) {
      if (!trimmed) {
        data[currentKey] += '\n';
      } else {
        data[currentKey] += (data[currentKey] ? (blockStyle === '|' ? '\n' : ' ') : '') + trimmed;
      }
      continue;
    }

    if (!trimmed) continue;
    if (indent === 0 && trimmed.charAt(0) === '#') continue;

    if (indent === 0) {
      flushObjectItem();
      const kv = /^([A-Za-z0-9_]+):\s*(.*)$/.exec(trimmed);
      if (!kv) continue;

      currentKey = kv[1];
      const valueRaw = (kv[2] || '').trim();
      const firstChar = valueRaw.charAt(0);
      const lastChar = valueRaw.charAt(valueRaw.length - 1);
      scalarQuote = null;
      blockStyle = null;

      // Escalares de bloque de YAML: descripcion: >- o descripcion: |
      if (/^[>|][+-]?$/.test(valueRaw)) {
        data[currentKey] = '';
        container = 'block';
        blockStyle = valueRaw.charAt(0);
        continue;
      }

      // Escalar entre comillas que continúa en las líneas siguientes.
      if ((firstChar === '"' || firstChar === "'") &&
          (valueRaw.length < 2 || lastChar !== firstChar)) {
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
      data[currentKey] += (data[currentKey] ? ' ' : '') + trimmed;
      if (trimmed.charAt(trimmed.length - 1) === scalarQuote) {
        data[currentKey] = data[currentKey].slice(0, -1);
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
    }
  }

  flushObjectItem();

  for (const key of Object.keys(data)) {
    if (data[key] === null) data[key] = [];
  }

  return data;
}

async function buildData(env) {
  if (!env.GITHUB_TOKEN) {
    throw new Error('Falta configurar el secreto GITHUB_TOKEN en el Worker');
  }

  const response = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.GITHUB_TOKEN}`,
      'Content-Type': 'application/json',
      'User-Agent': 'insecterik-data-worker'
    },
    body: JSON.stringify({ query: QUERY })
  });

  const payload = await response.json();

  if (!response.ok || payload.errors) {
    const detail = payload.errors && payload.errors[0] && payload.errors[0].message;
    throw new Error(`GitHub GraphQL ${response.status}${detail ? ': ' + detail : ''}`);
  }

  const repository = payload.data && payload.data.repository;
  if (!repository) throw new Error('No se encontró el repositorio');

  const levels = {};

  for (const folder of FOLDERS) {
    const node = repository[folder];
    const entries = (node && Array.isArray(node.entries)) ? node.entries : [];

    levels[folder] = entries
      .filter((entry) =>
        entry.type === 'blob' &&
        /\.md$/i.test(entry.name) &&
        entry.object &&
        typeof entry.object.text === 'string'
      )
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
      .map((entry) => {
        const fm = parseFrontMatter(entry.object.text);
        fm.__path = `content/${folder}/${entry.name}`;
        fm.__file = entry.name;
        return fm;
      });
  }

  return {
    version: 1,
    generatedAt: new Date().toISOString(),
    source: 'content/*.md',
    levels
  };
}

function withCors(headers) {
  return Object.assign({
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type'
  }, headers);
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: withCors() });
    }

    if (request.method === 'POST' && url.pathname === '/refresh') {
      const expected = env.REFRESH_TOKEN;
      const received = url.searchParams.get('token') || request.headers.get('x-refresh-token');
      if (!expected || received !== expected) {
        return new Response('No autorizado', { status: 401 });
      }
      memoryCache = { data: null, ts: 0 };
      await caches.default.delete(cacheRequest(request));
      return new Response('Caché limpiada', { status: 200 });
    }

    if (request.method !== 'GET') {
      return new Response('Método no permitido', { status: 405 });
    }

    if (url.pathname !== '/' && url.pathname !== '/data.json') {
      return new Response('No encontrado', { status: 404 });
    }

    const now = Date.now();
    if (memoryCache.data && (now - memoryCache.ts) < CACHE_TTL_SECONDS * 1000) {
      return new Response(JSON.stringify(memoryCache.data), {
        headers: withCors({
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': `public, max-age=${CACHE_TTL_SECONDS}`
        })
      });
    }

    const cache = caches.default;
    const cacheKey = cacheRequest(request);
    const cached = await cache.match(cacheKey);

    if (cached) {
      return cached;
    }

    try {
      const data = await buildData(env);
      memoryCache = { data, ts: Date.now() };

      const response = new Response(JSON.stringify(data), {
        headers: withCors({
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': `public, max-age=${CACHE_TTL_SECONDS}`
        })
      });

      ctx.waitUntil(cache.put(cacheKey, response.clone()).catch(function () {}));
      return response;
    } catch (error) {
      return new Response(JSON.stringify({ error: String(error && error.message || error) }), {
        status: 502,
        headers: withCors({ 'Content-Type': 'application/json; charset=utf-8' })
      });
    }
  }
};
