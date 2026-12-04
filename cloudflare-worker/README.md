# Worker de datos en vivo (Cloudflare)

Este Worker sirve `data.json` generado al momento desde los Markdown de
`content/**` del repositorio. El sitio lo usa antes que el `data.json`
estático, así los cambios de Decap CMS aparecen en segundos sin esperar
al despliegue de GitHub Pages.

## 1. Crear el token de GitHub

1. GitHub → **Settings → Developer settings → Personal access tokens →
   Fine-grained tokens → Generate new token**.
2. **Repository access:** Only select repositories → `insecterik/insecterik.github.io`.
3. **Permissions → Repository permissions → Contents: Read-only**.
4. Genera el token y cópialo.

## 2. Crear el Worker

En el panel de Cloudflare:

1. **Workers & Pages → Create → Worker**.
2. Nombre: `insecterik-data` (así la URL será
   `https://insecterik-data.dariomorarodriguez735.workers.dev`).
3. **Deploy** y luego **Edit code**.
4. Borra el código de ejemplo y pega todo el contenido de `data-worker.js`.
5. **Deploy**.

## 3. Configurar el secreto

En el Worker: **Settings → Variables and Secrets → Add**.

- Tipo: **Secret**
- Nombre: `GITHUB_TOKEN`
- Valor: el token del paso 1.

Guarda y vuelve a desplegar si el panel lo pide.

## 4. Probar

```bash
curl -s https://insecterik-data.dariomorarodriguez735.workers.dev/data.json | head
```

Debe devolver el JSON con `levels.especies`, `levels.grupos`, etc.

Si el nombre del Worker o el subdominio de `workers.dev` cambian, actualiza
la constante `DATA_URL` al inicio de `js/core.js`.

## 5. Refresco instantáneo con webhook (recomendado)

El Worker cachea 5 segundos. Para que un guardado de Decap se vea
inmediato, sin esperar ni limpiar la caché del navegador:

1. En el Worker agrega otro secreto `REFRESH_TOKEN` con una frase larga
   (solo letras, números y guiones).
2. En GitHub → **Settings → Webhooks → Add webhook**:
   - Payload URL:
     `https://insecterik-data.dariomorarodriguez735.workers.dev/refresh?token=TU_FRASE`
   - Content type: `application/json`
   - Eventos: **Just the push event**.
   - Activo: marcado.
3. Guarda el webhook. GitHub enviará un `ping`; en **Recent Deliveries**
   debe responder `200`.

Cada push (incluido cada guardado de Decap) limpia la caché del Worker.
El navegador ya no cachea los datos (`cache: 'no-store'`), así que la
siguiente recarga muestra los cambios de inmediato.

## Notas

- El Worker hace **una sola petición** a la API GraphQL de GitHub por
  refresco, así que entra cómodamente en el plan gratuito de Cloudflare.
- Si el Worker falla o no está desplegado, el sitio usa `data.json` como
  respaldo y sigue funcionando.
- Las imágenes nuevas se publican con el despliegue normal de GitHub Pages.
  Mientras tanto, `js/core.js` reintenta cargarlas desde
  `raw.githubusercontent.com`.
