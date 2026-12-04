# Biodiversidad de Tibirita
Proyecto para GitHub Pages + Decap CMS + Cloudflare.

## Datos estáticos

El catálogo se publica también en `data.json`, generado a partir de `content/*.md`:

```bash
node scripts/build-data.mjs
```

El flujo `.github/workflows/deploy.yml` genera `data.json` y publica el sitio en GitHub Pages
cuando cambia `main`, para que las páginas no dependan de la API de GitHub.

`data.json` ya no se vuelve a commitear desde Actions: se genera solo durante el despliegue.
Así, guardar muchos cambios seguidos en Decap CMS no crea commits del bot ni provoca
conflictos de `push`. Además, el `concurrency` del flujo cancela los despliegues viejos y
solo publica el último commit.

### Configuración necesaria en GitHub

En **Settings → Pages → Build and deployment → Source** hay que elegir
**GitHub Actions** (no “Deploy from a branch”). Es un cambio único.

Si alguna vez se vuelve a usar el despliegue desde la rama, el archivo `.nojekyll`
hace que GitHub Pages no ejecute Jekyll (el sitio es HTML estático puro).

## Páginas interactivas

- `linea-tiempo.html`: calendario y cronología de observaciones.
- `comparador.html`: comparación de dos o tres especies.
- `estadisticas.html`: gráficas con exportación PNG.