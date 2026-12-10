/* ═══════════════════════════════════════════════════════════════
   InsectErik · núcleo compartido
   Utilidades, libreta de campo (favoritos/vistas), tema y carga de
   especies. No depende de ninguna página en concreto.
   ═══════════════════════════════════════════════════════════════ */
(function (global) {
  'use strict';

  var GH_USER = 'insecterik';
  var GH_REPO = 'insecterik.github.io';
  var GH_BRANCH = 'main';
  var GH_API = 'https://api.github.com/repos/' + GH_USER + '/' + GH_REPO + '/contents/';
  var GH_RAW = 'https://raw.githubusercontent.com/' + GH_USER + '/' + GH_REPO + '/' + GH_BRANCH + '/';

  /* Worker de Cloudflare que genera data.json en vivo desde content/*.md.
     Si falla o aún no está desplegado, se usa el data.json estático. */
  var DATA_URL = 'https://insecterik-data.dariomorarodriguez735.workers.dev/data.json';
  var DATA_FALLBACK_URL = 'data.json';

  function safeGet(key, fallback) {
    try {
      var raw = global.localStorage.getItem(key);
      return raw === null ? fallback : JSON.parse(raw);
    } catch (e) {
      return fallback;
    }
  }

  function safeSet(key, value) {
    try {
      global.localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (e) {
      return false;
    }
  }

  function emit(name, detail) {
    try {
      document.dispatchEvent(new CustomEvent('ie:' + name, { detail: detail }));
    } catch (e) { /* navegadores muy antiguos */ }
  }

  /* ── Libreta de campo ─────────────────────────────────────── */
  var FAV_KEY = 'ie_favoritos_v1';
  var SEEN_KEY = 'ie_vistos_v1';

  function uniqueIds(list) {
    var seen = {};
    return (Array.isArray(list) ? list : []).filter(function (id) {
      if (!id || seen[id]) return false;
      seen[id] = true;
      return true;
    });
  }

  var notebook = {
    getFavorites: function () { return uniqueIds(safeGet(FAV_KEY, [])); },
    getSeen: function () { return uniqueIds(safeGet(SEEN_KEY, [])); },
    isFavorite: function (id) { return this.getFavorites().indexOf(id) !== -1; },
    isSeen: function (id) { return this.getSeen().indexOf(id) !== -1; },
    toggleFavorite: function (id) {
      var list = this.getFavorites();
      var index = list.indexOf(id);
      if (index === -1) list.push(id); else list.splice(index, 1);
      safeSet(FAV_KEY, list);
      emit('notebook', { type: 'favorites', id: id, active: index === -1 });
      return index === -1;
    },
    toggleSeen: function (id) {
      var list = this.getSeen();
      var index = list.indexOf(id);
      if (index === -1) list.push(id); else list.splice(index, 1);
      safeSet(SEEN_KEY, list);
      emit('notebook', { type: 'seen', id: id, active: index === -1 });
      return index === -1;
    },
    clear: function () {
      safeSet(FAV_KEY, []);
      safeSet(SEEN_KEY, []);
      emit('notebook', { type: 'clear' });
    },
    exportText: function (species) {
      var favs = this.getFavorites();
      var seen = this.getSeen();
      var groups = groupSpeciesRecords(species || []);
      function groupsFor(ids) {
        return groups.filter(function (group) {
          return group.records.some(function (record) { return ids.indexOf(record.id) !== -1; });
        });
      }
      function line(group, mark) {
        var name = group.name || '(sin nombre)';
        return mark + ' ' + name + (group.scientificName ? ' (' + group.scientificName + ')' : '');
      }
      var favGroups = groupsFor(favs);
      var seenGroups = groupsFor(seen);
      var out = ['Mi libreta de campo · InsectErik', ''];
      out.push('Favoritas (' + favGroups.length + ')');
      favGroups.forEach(function (group) { out.push(line(group, '★')); });
      out.push('');
      out.push('Vistas (' + seenGroups.length + ')');
      seenGroups.forEach(function (group) { out.push(line(group, '✓')); });
      return out.join('\n');
    }
  };

  /* ── Tema claro / oscuro ──────────────────────────────────── */
  var THEME_KEY = 'ie_tema';

  function currentTheme() {
    var saved = safeGet(THEME_KEY, null);
    if (saved === 'dark' || saved === 'light') return saved;
    try {
      return global.matchMedia && global.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    } catch (e) {
      return 'light';
    }
  }

  function applyTheme(theme) {
    var value = theme || currentTheme();
    document.documentElement.setAttribute('data-theme', value);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', value === 'dark' ? '#0c1714' : '#16332f');
    document.querySelectorAll('.ie-theme-toggle').forEach(function (btn) {
      btn.textContent = value === 'dark' ? '☀' : '☾';
      btn.setAttribute('aria-label', value === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro');
      btn.setAttribute('title', btn.getAttribute('aria-label'));
    });
    return value;
  }

  function toggleTheme() {
    var next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    safeSet(THEME_KEY, next);
    applyTheme(next);
    emit('theme', { theme: next });
    return next;
  }

  applyTheme();

  /* Si una imagen recién subida con Decap todavía no está publicada por
     GitHub Pages, se reintenta cargarla directo desde GitHub. */
  global.addEventListener('error', function (event) {
    var img = event.target;
    if (!img || img.tagName !== 'IMG' || img.dataset.rawFallback) return;

    var src = img.getAttribute('src') || '';
    var match = /(?:^|\/)(images\/uploads\/[^?#]+)/.exec(src);
    if (!match) return;

    img.dataset.rawFallback = '1';
    img.src = GH_RAW + match[1];
  }, true);

  /* ── Utilidades ───────────────────────────────────────────── */
  function slugify(str) {
    return (str || '')
      .toString().trim().toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');
  }

  function capitalize(str) {
    str = (str || '').toString();
    return str.charAt(0).toUpperCase() + str.slice(1);
  }

  /* Recorta un texto largo y añade "..." para indicar que continúa.
     Colapsa saltos de línea y espacios múltiples para mantener compactas las cards. */
  function truncateText(text, maxLength) {
    var clean = (text == null ? '' : String(text)).replace(/\s+/g, ' ').trim();
    var limit = maxLength || 85;
    if (clean.length <= limit) return clean;
    var cut = clean.slice(0, limit);
    var lastSpace = cut.lastIndexOf(' ');
    if (lastSpace > limit * 0.6) cut = cut.slice(0, lastSpace);
    return cut.replace(/[\s.,;:!?¡¿]+$/g, '') + '...';
  }

  function escapeHtml(str) {
    return (str == null ? '' : String(str))
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function unescapeDoubleQuoted(str) {
    return str.replace(/\\([\\/"'nrtbf]|x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4})/g, function (_, esc) {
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
      var quotes = 0;
      for (var k = str.length - 1; k >= 0 && str.charAt(k) === "'"; k--) quotes++;
      return quotes % 2 === 1;
    }
    var backslashes = 0;
    for (var j = str.length - 2; j >= 0 && str.charAt(j) === '\\'; j--) backslashes++;
    return backslashes % 2 === 0;
  }

  function cleanValue(value) {
    if (Array.isArray(value)) {
      value = value.length ? value[0] : '';
    }
    value = (value == null ? '' : String(value)).trim();
    if (value.length >= 2) {
      var first = value.charAt(0);
      var last = value.charAt(value.length - 1);
      if (first === '"' && last === '"') {
        return unescapeDoubleQuoted(value.slice(1, -1));
      }
      if (first === "'" && last === "'") {
        return value.slice(1, -1).replace(/''/g, "'");
      }
    }
    return value;
  }

  /* Parser de front matter suficiente para los campos de Decap:
     escalares, listas de texto, listas de objetos y objetos de un nivel. */
  function parseFrontMatter(raw) {
    raw = (raw || '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
    var match = /^---\s*\n([\s\S]*?)\n---/.exec(raw);
    if (!match) return {};

    var lines = match[1].split('\n');
    var data = {};
    var currentKey = null;
    var container = null; // 'array' | 'object' | 'unknown' | 'block' | 'scalar'
    var pendingObject = null;
    var blockStyle = null;  // '>' texto plegado | '|' texto literal
    var blockChomp = null;  // '' | '-' | '+'
    var blockLines = [];
    var scalarQuote = null; // comilla de un escalar que sigue en otras líneas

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
        var out = '';
        var blanks = 0;
        for (var b = 0; b < blockLines.length; b++) {
          if (blockLines[b] === '') {
            blanks++;
          } else {
            if (out) out += blanks > 0 ? new Array(blanks + 1).join('\n') : ' ';
            else if (blanks > 0) out += new Array(blanks + 1).join('\n');
            out += blockLines[b];
            blanks = 0;
          }
        }
        if (blockChomp === '+' && blanks > 0) out += new Array(blanks + 1).join('\n');
        data[currentKey] = out;
      }
      container = null;
      blockStyle = null;
      blockChomp = null;
      blockLines = [];
    }

    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      var indent = line.search(/\S/);
      var trimmed = line.trim();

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
        var kv = /^([A-Za-z0-9_]+):\s*(.*)$/.exec(trimmed);
        if (!kv) {
          container = null;
          scalarQuote = null;
          continue;
        }

        currentKey = kv[1];
        var valueRaw = (kv[2] || '').trim();
        var firstChar = valueRaw.charAt(0);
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
          // Se decide más abajo si es lista, objeto o escalar según la primera línea hija.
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
        var prevScalar = data[currentKey];
        var joiner = (!prevScalar || prevScalar.slice(-1) === '\n') ? '' : ' ';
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

      var listItem = /^-\s+(.*)$/.exec(trimmed);
      if (listItem) {
        if (container !== 'array') {
          if (container === 'object' && data[currentKey] && typeof data[currentKey] === 'object') {
            // no debería mezclarse; se conserva lo que haya
          } else {
            data[currentKey] = [];
          }
          container = 'array';
        }
        var item = listItem[1].trim();
        var itemKv = /^([A-Za-z0-9_]+):\s*(.*)$/.exec(item);
        if (itemKv) {
          pendingObject = {};
          pendingObject[itemKv[1]] = cleanValue(itemKv[2]);
        } else {
          flushObjectItem();
          data[currentKey].push(cleanValue(item));
        }
        continue;
      }

      var nestedKv = /^([A-Za-z0-9_]+):\s*(.*)$/.exec(trimmed);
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

    // Normaliza null -> [] para que el resto del código no tenga que comprobarlo.
    Object.keys(data).forEach(function (key) {
      if (data[key] === null) data[key] = [];
    });
    return data;
  }

  function toArray(value) {
    if (value == null || value === '') return [];
    if (Array.isArray(value)) return value;
    return [value];
  }

  function namesFrom(value) {
    return toArray(value).map(function (item) {
      if (item && typeof item === 'object') return cleanValue(item.nombre || item.name || '');
      return cleanValue(item);
    }).filter(Boolean);
  }

  function recordDateValue(sp) {
    var raw = sp && (sp.date || sp.fecha);
    if (!raw) return 0;
    var time = new Date(raw).getTime();
    return isNaN(time) ? 0 : time;
  }

  /* Clave estable para identificar la especie a la que pertenece una ficha.
     Acepta tanto especies ya normalizadas (name/scientificName) como el
     front matter original (title/cientifico). Así dos avistamientos de la
     misma especie comparten clave aunque se hayan subido como registros
     separados. */
  function speciesKeyOf(sp) {
    if (!sp) return '';
    if (sp.speciesKey) return sp.speciesKey;
    var scientific = sp.scientificName || sp.cientifico || '';
    var common = sp.name || sp.title || '';
    return slugify(scientific || common || sp.id || sp.__path || '');
  }

  function normalizeSpecies(fm, path) {
    var photos = namesFrom(fm.imagenes);
    if (!photos.length && fm.imagen) photos = [cleanValue(fm.imagen)].filter(Boolean);
    photos = photos.filter(function (src) { return /^(https?:|\/|images\/)/.test(src); });

    var taxonomia = (fm.taxonomia && typeof fm.taxonomia === 'object' && !Array.isArray(fm.taxonomia))
      ? fm.taxonomia
      : {};

    var title = cleanValue(fm.title) || '(sin nombre)';
    var scientificName = cleanValue(fm.cientifico);
    var recordLabel = cleanValue(fm.registro);
    // Clave para agrupar registros independientes de la misma especie.
    // Prioriza nombre científico; si no existe, usa el nombre común.
    var speciesKey = slugify(scientificName || title);
    var reino = cleanValue(fm.reino);
    var grupo = cleanValue(fm.grupo);
    var subgrupo = cleanValue(fm.subgrupo);
    var categoria = cleanValue(fm.categoria);
    var subcategoria = cleanValue(fm.subcategoria);

    return {
      id: slugify(title) + '-' + slugify(path),
      path: path,
      name: title,
      scientificName: scientificName,
      description: cleanValue(fm.descripcion),
      location: cleanValue(fm.ubicacion),
      vereda: namesFrom(fm.vereda),
      date: cleanValue(fm.fecha),
      photos: photos,
      taxonomia: taxonomia,
      autores: namesFrom(fm.autores).length ? namesFrom(fm.autores) : namesFrom(fm.autor),
      reino: reino,
      grupo: grupo,
      subgrupo: subgrupo,
      categoria: categoria,
      subcategoria: subcategoria,
      categoryLabel: subcategoria || categoria || subgrupo || grupo || reino,
      recordLabel: recordLabel,
      speciesKey: speciesKey,
      searchText: [
        title, fm.cientifico, fm.descripcion, fm.ubicacion, recordLabel,
        reino, grupo, subgrupo, categoria, subcategoria
      ].concat(namesFrom(fm.vereda), namesFrom(fm.autores), namesFrom(fm.autor))
        .join(' ').toLowerCase()
    };
  }

  /* ── Carga de datos estáticos (data.json) ────────────────── */
  var DATA_CACHE_KEY = 'ie_data_cache_v1';
  var SPECIES_CACHE_KEY = 'ie_especies_cache_v2';
  // Sin caché en sessionStorage: cada recarga consulta al Worker.
  // El Worker tiene su propia caché corta (5 s) en el edge.
  var CACHE_MS = 0;
  var dataPromise = null;
  var speciesPromise = null;

  function readDataCache() {
    try {
      var cached = JSON.parse(global.sessionStorage.getItem(DATA_CACHE_KEY) || 'null');
      if (!cached || !cached.data || !cached.data.levels) return null;
      if ((Date.now() - cached.ts) > CACHE_MS) return null;
      return cached.data;
    } catch (e) {
      return null;
    }
  }

  function writeDataCache(data) {
    try {
      global.sessionStorage.setItem(DATA_CACHE_KEY, JSON.stringify({ ts: Date.now(), data: data }));
    } catch (e) { /* cuota llena o modo privado */ }
  }

  function fetchDataFrom(url) {
    return fetch(url, { cache: 'no-store' })
      .then(function (response) {
        if (!response.ok) throw new Error(url + ' respondió ' + response.status);
        return response.json();
      })
      .then(function (data) {
        if (!data || !data.levels || typeof data.levels !== 'object') {
          throw new Error(url + ' no tiene la estructura esperada');
        }
        return data;
      });
  }

  /* El Worker puede devolver una descripción recortada si fue generado por
     una versión anterior del parser (por ejemplo, cuando el texto YAML
     ocupaba varias líneas). data.json se genera con el parser local, así que
     completamos esos casos sin perder el resto de los datos en vivo. */
  function mergeLocalDescriptions(liveData, localData) {
    var liveSpecies = liveData && liveData.levels && liveData.levels.especies;
    var localSpecies = localData && localData.levels && localData.levels.especies;
    if (!Array.isArray(liveSpecies) || !Array.isArray(localSpecies)) return liveData;

    var byPath = {};
    localSpecies.forEach(function (sp) {
      var key = sp && (sp.__path || sp.path);
      if (key) byPath[key] = sp;
    });

    liveSpecies.forEach(function (sp) {
      var key = sp && (sp.__path || sp.path);
      var localSp = key ? byPath[key] : null;
      if (!localSp) return;
      var liveDesc = sp.descripcion;
      var localDesc = localSp.descripcion;
      // Solo completa cuando la versión en vivo es el comienzo de la local.
      if (typeof liveDesc === 'string' && liveDesc &&
          typeof localDesc === 'string' &&
          localDesc.length > liveDesc.length &&
          localDesc.indexOf(liveDesc) === 0) {
        sp.descripcion = localDesc;
      }
    });

    return liveData;
  }

  /* Primero el Worker en vivo; si no responde, el data.json del despliegue.
     Si no existe (por ejemplo, en una copia local antigua), cada página
     mantiene su respaldo por la API de GitHub. */
  function loadData(options) {
    options = options || {};
    if (!options.force && dataPromise) return dataPromise;

    var cached = options.force ? null : readDataCache();
    if (cached) {
      dataPromise = Promise.resolve(cached);
      return dataPromise;
    }

    var liveRequest = fetchDataFrom(DATA_URL)
      .catch(function (error) {
        console.warn('No se pudo usar el Worker de datos; se usa data.json.', error);
        return null;
      });
    var localRequest = fetchDataFrom(DATA_FALLBACK_URL)
      .catch(function () { return null; });

    dataPromise = Promise.all([liveRequest, localRequest])
      .then(function (results) {
        var live = results[0];
        var local = results[1];
        if (!live && !local) throw new Error('No se pudo cargar la información de especies');
        var data = live ? mergeLocalDescriptions(live, local) : local;
        writeDataCache(data);
        return data;
      })
      .catch(function (error) {
        dataPromise = null;
        throw error;
      });

    return dataPromise;
  }

  /* ── Carga de especies (con caché de sesión) ──────────────── */
  function readCache(allowStale) {
    try {
      var cached = JSON.parse(global.sessionStorage.getItem(SPECIES_CACHE_KEY) || 'null');
      if (!cached || !Array.isArray(cached.data) || !cached.data.length) return null;
      if (!allowStale && (Date.now() - cached.ts) > CACHE_MS) return null;
      return cached.data;
    } catch (e) {
      return null;
    }
  }

  function writeCache(data) {
    try {
      global.sessionStorage.setItem(SPECIES_CACHE_KEY, JSON.stringify({ ts: Date.now(), data: data }));
    } catch (e) { /* cuota llena o modo privado */ }
  }

  function sortByDate(species) {
    species.sort(function (a, b) {
      var da = a.date ? new Date(a.date).getTime() : 0;
      var db = b.date ? new Date(b.date).getTime() : 0;
      return db - da;
    });
    return species;
  }

  function normalizeSpeciesList(rawList) {
    return sortByDate((Array.isArray(rawList) ? rawList : []).map(function (item) {
      return normalizeSpecies(item, item && (item.__path || item.path) || '');
    }).filter(Boolean));
  }

  function loadSpeciesFromData(options) {
    return loadData(options).then(function (data) {
      var raw = data.levels && data.levels.especies;
      if (!Array.isArray(raw) || !raw.length) {
        throw new Error('data.json no contiene especies');
      }
      var species = normalizeSpeciesList(raw);
      if (!species.length) throw new Error('No se pudieron normalizar las especies de data.json');
      writeCache(species);
      return species;
    });
  }

  function loadSpeciesFromGitHub() {
    return fetch(GH_API + 'content/especies?ref=' + GH_BRANCH, { headers: { Accept: 'application/vnd.github+json' } })
      .then(function (response) {
        if (!response.ok) throw new Error('GitHub API respondió ' + response.status);
        return response.json();
      })
      .then(function (items) {
        var files = (Array.isArray(items) ? items : []).filter(function (item) {
          return item.type === 'file' && /\.md$/i.test(item.name);
        });
        return Promise.all(files.map(function (file) {
          var path = 'content/especies/' + file.name;
          return fetch(GH_RAW + path)
            .then(function (response) { return response.ok ? response.text() : ''; })
            .catch(function () { return ''; })
            .then(function (text) {
              if (!text) return null;
              return normalizeSpecies(parseFrontMatter(text), path);
            });
        }));
      })
      .then(function (list) {
        var species = sortByDate(list.filter(Boolean));
        if (species.length) writeCache(species);
        return species;
      });
  }

  function loadSpecies(options) {
    options = options || {};
    if (!options.force && speciesPromise) return speciesPromise;

    var cached = options.force ? null : readCache(false);
    if (cached) {
      speciesPromise = Promise.resolve(cached);
      return speciesPromise;
    }

    speciesPromise = loadSpeciesFromData(options)
      .catch(function (error) {
        console.warn('No se pudo usar data.json; se intenta la API de GitHub.', error);
        return loadSpeciesFromGitHub();
      })
      .catch(function (error) {
        var stale = readCache(true);
        if (stale) {
          console.warn('No se pudo actualizar el catálogo; se usa la copia en caché.', error);
          return stale;
        }
        speciesPromise = null;
        throw error;
      });

    return speciesPromise;
  }

  /* ── Toasts ───────────────────────────────────────────────── */
  var toastTimer = null;
  function toast(message) {
    var el = document.querySelector('.ie-toast');
    if (!el) {
      el = document.createElement('div');
      el.className = 'ie-toast';
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'polite');
      document.body.appendChild(el);
    }
    el.textContent = message;
    el.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('is-visible'); }, 2600);
  }

  /* ── Modal genérico ───────────────────────────────────────── */
  function modal(options) {
    options = options || {};
    var overlay = document.createElement('div');
    overlay.className = 'ie-modal-overlay';
    overlay.innerHTML =
      '<div class="ie-modal" role="dialog" aria-modal="true" aria-label="' + escapeHtml(options.title || 'Ventana') + '">' +
        '<button class="ie-modal-close" type="button" aria-label="Cerrar">&times;</button>' +
        (options.head !== false
          ? '<div class="ie-modal-head"><h2>' + escapeHtml(options.title || '') + '</h2>' +
            (options.subtitle ? '<p>' + escapeHtml(options.subtitle) + '</p>' : '') + '</div>'
          : '') +
        '<div class="ie-modal-body">' + (options.html || '') + '</div>' +
      '</div>';

    function close() {
      overlay.classList.remove('is-open');
      setTimeout(function () { overlay.remove(); }, 180);
      document.removeEventListener('keydown', onKey);
      if (options.onClose) options.onClose();
    }
    function onKey(event) {
      if (event.key === 'Escape') close();
    }
    overlay.addEventListener('click', function (event) {
      if (event.target === overlay || event.target.closest('.ie-modal-close')) close();
    });
    document.addEventListener('keydown', onKey);
    document.body.appendChild(overlay);
    requestAnimationFrame(function () { overlay.classList.add('is-open'); });
    if (options.onOpen) options.onOpen(overlay, close);
    return { element: overlay, close: close };
  }

  function speciesListHtml(species) {
    species = uniqueSpecies(species);
    if (!species || !species.length) {
      return '<p class="ie-notebook-empty">No hay especies para mostrar.</p>';
    }
    return '<div class="ie-species-list">' + species.map(function (sp) {
      var photos = sp.photos || namesFrom(sp.imagenes);
      var photo = photos && photos[0];
      var name = sp.name || sp.title || '(sin nombre)';
      var scientific = sp.scientificName || sp.cientifico || '';
      var meta = sp.recordLabel || scientific || sp.categoryLabel || '';
      var id = sp.id || (slugify(name) + '-' + slugify(sp.__path || ''));
      return '<a class="ie-species-item" href="especie.html?id=' + encodeURIComponent(id) + '">' +
        (photo
          ? '<img src="' + escapeHtml(photo) + '" alt="" loading="lazy">'
          : '<span class="ie-species-noimg">🌿</span>') +
        '<span><strong>' + escapeHtml(name) + '</strong>' +
        '<small>' + escapeHtml(meta) + '</small></span>' +
      '</a>';
    }).join('') + '</div>';
  }

  function showSpeciesList(title, species, subtitle) {
    var total = uniqueSpecies(species).length;
    return modal({
      title: title,
      subtitle: subtitle || (total + (total === 1 ? ' especie' : ' especies')),
      html: speciesListHtml(species)
    });
  }

  function speciesUrl(id) {
    return 'especie.html?id=' + encodeURIComponent(id);
  }

  function share(title, url) {
    url = url || global.location.href;
    if (navigator.share) {
      return navigator.share({ title: title || document.title, url: url }).catch(function () {});
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(url).then(function () {
        toast('Enlace copiado al portapapeles');
      }).catch(function () {
        toast('No se pudo copiar el enlace');
      });
    }
    global.prompt('Copia este enlace:', url);
    return Promise.resolve();
  }

  function getCategoryPath(sp) {
    return [sp.reino, sp.grupo, sp.subgrupo, sp.categoria, sp.subcategoria]
      .filter(Boolean);
  }

  /* Agrupa avistamientos/registros que corresponden a una misma especie.
     El grupo conserva todos los registros y elige como representante el más
     reciente (o el primero si la lista no trae fechas). */
  function groupSpeciesRecords(species) {
    var groups = [];
    var byKey = {};
    (species || []).forEach(function (sp, index) {
      var key = speciesKeyOf(sp) || ('sin-clave-' + index);
      if (!byKey[key]) {
        var group = {
          key: key,
          name: sp.name || sp.title || '(sin nombre)',
          scientificName: sp.scientificName || sp.cientifico || '',
          representative: sp,
          records: [sp]
        };
        byKey[key] = group;
        groups.push(group);
      } else {
        var group = byKey[key];
        group.records.push(sp);
        if (recordDateValue(sp) > recordDateValue(group.representative)) {
          group.representative = sp;
          group.name = sp.name || sp.title || group.name;
          group.scientificName = sp.scientificName || sp.cientifico || group.scientificName;
        }
      }
    });
    return groups;
  }

  /* Una sola ficha por especie: ideal para contar especies o pintar listados
     sin repetir la misma especie por cada avistamiento. */
  function uniqueSpecies(species) {
    return groupSpeciesRecords(species).map(function (group) {
      return group.representative;
    });
  }

  function countUniqueSpecies(species) {
    return groupSpeciesRecords(species).length;
  }

  function getSpeciesRecords(species, key) {
    var target = (key || '').toString();
    if (!target) return [];
    return (species || []).filter(function (sp) {
      return speciesKeyOf(sp) === target;
    });
  }

  function recordsUrl(key) {
    return 'registros.html?sp=' + encodeURIComponent(key);
  }

  /* Expande los nombres/especies elegidos en una colección para incluir todos
     los registros que pertenezcan a las mismas especies, sin duplicados. */
  function expandCollectionRecords(especiesNames, allRecords) {
    var names = toArray(especiesNames).map(cleanValue).filter(Boolean);
    var records = Array.isArray(allRecords) ? allRecords : [];
    if (!names.length || !records.length) return [];

    var targetSlugs = [];
    var targetSlugMap = {};
    names.forEach(function (name) {
      var s = slugify(name);
      if (s && !targetSlugMap[s]) {
        targetSlugMap[s] = true;
        targetSlugs.push(s);
      }
    });

    function recordNameSlug(sp) {
      return slugify((sp && (sp.name || sp.title)) || '');
    }
    function recordSciSlug(sp) {
      return slugify((sp && (sp.scientificName || sp.cientifico)) || '');
    }
    function recordIdSlug(sp) {
      return slugify((sp && sp.id) || '');
    }
    function recordMatchesSlug(sp, s) {
      return recordNameSlug(sp) === s || recordSciSlug(sp) === s || recordIdSlug(sp) === s;
    }

    var seenRecordKeys = {};
    var result = [];

    function addRecord(sp) {
      var recKey = (sp && (sp.id || sp.__path || sp.path)) || (recordNameSlug(sp) + ':' + recordSciSlug(sp));
      if (seenRecordKeys[recKey]) return;
      seenRecordKeys[recKey] = true;
      result.push(sp);
    }

    targetSlugs.forEach(function (slug) {
      var direct = records.filter(function (sp) { return recordMatchesSlug(sp, slug); });
      if (!direct.length) return;

      var speciesKeys = {};
      var matchedNameSlugs = {};
      matchedNameSlugs[slug] = true;

      direct.forEach(function (sp) {
        var sk = speciesKeyOf(sp);
        if (sk) speciesKeys[sk] = true;
        var ns = recordNameSlug(sp);
        if (ns) matchedNameSlugs[ns] = true;
      });

      var groupRecords = records.filter(function (sp) {
        var sk = speciesKeyOf(sp);
        return (sk && speciesKeys[sk]) ||
          matchedNameSlugs[recordNameSlug(sp)] ||
          matchedNameSlugs[recordSciSlug(sp)];
      });

      groupRecords.sort(function (a, b) {
        return recordDateValue(b) - recordDateValue(a);
      });

      groupRecords.forEach(addRecord);
    });

    return result;
  }

  function formatCollectionDate(raw) {
    if (!raw) return '';
    var d = new Date(raw);
    if (isNaN(d.getTime())) return String(raw);
    try {
      return d.toLocaleDateString('es-CO', { year: 'numeric', month: 'short', day: 'numeric' });
    } catch (e) {
      return String(raw);
    }
  }

  function collectionRowsHtml(species) {
    if (!species || !species.length) {
      return '<div class="empty-state">Esta colección todavía no tiene especies asignadas.</div>';
    }
    return species.map(function (sp) {
      var titleText = capitalize(sp.name || sp.title || '(sin nombre)');
      var sci = sp.scientificName || sp.cientifico || '';
      var photos = sp.photos || namesFrom(sp.imagenes);
      var mainPhoto = photos && photos.length ? photos[0] : null;
      var id = sp.id || (slugify(sp.name || sp.title) + '-' + slugify(sp.__path || sp.path || ''));
      var dateStr = formatCollectionDate(sp.date || sp.fecha);
      var veredas = Array.isArray(sp.vereda) ? sp.vereda.filter(Boolean) : namesFrom(sp.vereda);
      var autores = Array.isArray(sp.autores) ? sp.autores.filter(Boolean)
        : (namesFrom(sp.autores).length ? namesFrom(sp.autores) : namesFrom(sp.autor));
      var metaParts = [];
      if (sp.recordLabel || sp.registro) metaParts.push(escapeHtml(sp.recordLabel || sp.registro));
      if (dateStr) metaParts.push('📅 ' + escapeHtml(dateStr));
      if (veredas.length) metaParts.push('📍 ' + escapeHtml(veredas.join(', ')));
      if (autores.length) metaParts.push('📷 ' + escapeHtml(autores.join(', ')));

      return '<div class="species-row">' +
        '<div class="row-text">' +
          '<h2>' + escapeHtml(titleText) + '</h2>' +
          (sci ? '<p class="scientific">' + escapeHtml(sci) + '</p>' : '') +
          (metaParts.length ? '<div class="record-meta">' + metaParts.map(function (m) { return '<span>' + m + '</span>'; }).join('') + '</div>' : '') +
          '<a class="discover-link" href="especie.html?id=' + encodeURIComponent(id) + '">Descubrir más &rsaquo;</a>' +
        '</div>' +
        (mainPhoto
          ? '<div class="photo"><img src="' + escapeHtml(mainPhoto) + '" alt="' + escapeHtml(titleText) + '" loading="lazy"></div>'
          : '<div class="photo placeholder">🌿</div>') +
      '</div>';
    }).join('');
  }

  /* ── Formato de abreviaturas taxonómicas ("sp", "spp", "ssp") sin cursiva ── */
  var TAXON_ABBR_HAS = /\b(?:ssp|spp?)\b/i;
  var TAXON_ABBR_SPLIT = /(\b(?:ssp|spp?)\b\.?)/i;
  var TAXON_ABBR_EXACT = /^(?:ssp|spp?)\.?$/i;
  var TAXON_ABBR_IGNORE = { SCRIPT: 1, STYLE: 1, TEXTAREA: 1, CODE: 1, PRE: 1 };

  function buildTaxonAbbrFragment(text) {
    var frag = document.createDocumentFragment();
    String(text == null ? '' : text).split(TAXON_ABBR_SPLIT).forEach(function (parte) {
      if (!parte) return;
      if (TAXON_ABBR_EXACT.test(parte)) {
        var span = document.createElement('span');
        span.className = 'sp-normal';
        span.style.fontStyle = 'normal';
        span.textContent = parte;
        frag.appendChild(span);
      } else {
        frag.appendChild(document.createTextNode(parte));
      }
    });
    return frag;
  }

  function appendScientificText(target, text) {
    if (!target || text == null) return target;
    target.appendChild(buildTaxonAbbrFragment(text));
    return target;
  }

  function installTaxonAbbrRule() {
    if (typeof document === 'undefined' || !document.createTreeWalker) return;

    function processRoot(root) {
      if (!root) return;
      var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
        acceptNode: function (node) {
          var parent = node.parentNode;
          if (!parent || parent.nodeType !== 1) return NodeFilter.FILTER_REJECT;
          if (TAXON_ABBR_IGNORE[parent.tagName] || parent.classList.contains('sp-normal')) {
            return NodeFilter.FILTER_REJECT;
          }
          if (!TAXON_ABBR_HAS.test(node.nodeValue)) return NodeFilter.FILTER_REJECT;
          // Solo actúa si el texto realmente se está viendo en cursiva.
          if (global.getComputedStyle(parent).fontStyle === 'normal') return NodeFilter.FILTER_REJECT;
          return NodeFilter.FILTER_ACCEPT;
        }
      });

      var nodes = [];
      while (walker.nextNode()) nodes.push(walker.currentNode);

      nodes.forEach(function (node) {
        if (!node.parentNode) return;
        node.parentNode.replaceChild(buildTaxonAbbrFragment(node.nodeValue), node);
      });
    }

    function start() {
      if (!document.body) return;
      var pending = false;
      function schedule() {
        if (pending) return;
        pending = true;
        var raf = global.requestAnimationFrame || function (fn) { return global.setTimeout(fn, 16); };
        raf(function () {
          pending = false;
          processRoot(document.body);
        });
      }

      if (global.MutationObserver) {
        new global.MutationObserver(schedule).observe(document.body, {
          childList: true,
          subtree: true,
          characterData: true
        });
      }
      schedule();
    }

    if (document.body) start();
    else document.addEventListener('DOMContentLoaded', start);
  }

  installTaxonAbbrRule();

  var IE = {
    GH_API: GH_API,
    GH_RAW: GH_RAW,
    GH_BRANCH: GH_BRANCH,
    notebook: notebook,
    theme: {
      apply: applyTheme,
      toggle: toggleTheme,
      current: function () { return document.documentElement.getAttribute('data-theme') || 'light'; }
    },
    toast: toast,
    modal: modal,
    showSpeciesList: showSpeciesList,
    speciesListHtml: speciesListHtml,
    share: share,
    speciesUrl: speciesUrl,
    getCategoryPath: getCategoryPath,
    groupSpeciesRecords: groupSpeciesRecords,
    uniqueSpecies: uniqueSpecies,
    countUniqueSpecies: countUniqueSpecies,
    speciesKeyOf: speciesKeyOf,
    getSpeciesRecords: getSpeciesRecords,
    recordsUrl: recordsUrl,
    expandCollectionRecords: expandCollectionRecords,
    collectionRowsHtml: collectionRowsHtml,
    loadData: loadData,
    loadSpecies: loadSpecies,
    clearDataCache: function () {
      dataPromise = null;
      try { global.sessionStorage.removeItem(DATA_CACHE_KEY); } catch (e) {}
    },
    clearSpeciesCache: function () {
      speciesPromise = null;
      try { global.sessionStorage.removeItem(SPECIES_CACHE_KEY); } catch (e) {}
    },
    parseFrontMatter: parseFrontMatter,
    normalizeSpecies: normalizeSpecies,
    toArray: toArray,
    namesFrom: namesFrom,
    slugify: slugify,
    capitalize: capitalize,
    truncateText: truncateText,
    escapeHtml: escapeHtml,
    appendScientificText: appendScientificText,
    cleanValue: cleanValue,
    safeGet: safeGet,
    safeSet: safeSet,
    on: function (name, handler) {
      document.addEventListener('ie:' + name, function (event) { handler(event.detail); });
    }
  };

  global.IE = IE;
})(window);
