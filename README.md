# Biodiversidad de Tibirita
Proyecto para GitHub Pages + Decap CMS + Cloudflare.

## Datos del catálogo

El catálogo se publica de dos formas:

1. **En vivo (la que usa el sitio):** el Worker de Cloudflare
   `cloudflare-worker/data-worker.js` lee `content/*.md` desde GitHub y
   devuelve `data.json` con una caché de ~5 s. Así los cambios de Decap CMS
   aparecen casi al instante, sin esperar al despliegue.
2. **Respaldo estático:** `data.json`, generado con:

```bash
node scripts/build-data.mjs
```

Si el Worker no responde, el sitio usa el `data.json` del despliegue.

### Despliegue

`.github/workflows/deploy.yml` publica el sitio en GitHub Pages. Solo se
ejecuta cuando cambian páginas, CSS, JS, imágenes u otros archivos que no
sean `content/**`. Editar texto en Decap ya no lanza Actions: el Worker lo
sirve en segundos.

`data.json` ya no se vuelve a commitear desde Actions: se genera durante el
despliegue como respaldo. Además, el `concurrency` del flujo cancela los
despliegues viejos y solo publica el último commit.

El paso `scripts/version-assets.mjs` añade `?v=<commit>` a `js/*.js` y
`css/*.css` al desplegar, para que el navegador no siga usando un JS o CSS
viejo después de publicar cambios de código. GitHub Pages igual puede
cachear el HTML unos minutos, así que tras un cambio de código puede hacer
falta una recarga forzada (Ctrl + Shift + R) una sola vez.

### Configuración del Worker

Sigue las instrucciones de `cloudflare-worker/README.md` (token de GitHub,
Worker y secreto `GITHUB_TOKEN`). Es un paso único.

Para que los cambios se vean al instante sin limpiar la caché del navegador,
configura el webhook de GitHub descrito en ese README: cada push limpia la
caché del Worker. El sitio ya no guarda datos en `sessionStorage` ni en el
caché HTTP del navegador.

> Importante: despliega y prueba el Worker **antes** de depender de este
> flujo. Si el Worker aún no existe, los cambios de texto no aparecerán
> hasta que un despliegue regenere `data.json`.

### Configuración necesaria en GitHub

En **Settings → Pages → Build and deployment → Source** hay que elegir
**GitHub Actions** (no “Deploy from a branch”). Es un cambio único.

Si alguna vez se vuelve a usar el despliegue desde la rama, el archivo `.nojekyll`
hace que GitHub Pages no ejecute Jekyll (el sitio es HTML estático puro).

## Páginas interactivas

- `linea-tiempo.html`: calendario y cronología de observaciones.
- `comparador.html`: comparación de dos o tres especies.
- `estadisticas.html`: gráficas con exportación PNG.