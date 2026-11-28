# Acceso externo a JARVIS (p. ej. para Grok)

Sirve para que un asistente que no está en tu Tailscale (Grok, por ejemplo) gestione el calendario con tu portátil
apagado. Está todo en el VPS:

- **Un puerto aparte** (`127.0.0.1:3340`, cámbialo con `API_EXTERNA_PUERTO`) que Tailscale Funnel publica en internet
  por HTTPS. El JARVIS de siempre (el dashboard, el puerto 3333) **sigue solo dentro de Tailscale**.
- **Su propio token**, distinto de tu contraseña y del conector de Claude Code. En el `.env` solo se guarda su huella
  (`API_EXTERNA_HASH`): el token en sí no se guarda en ningún sitio del servidor. Se revoca al momento.
- **Solo estas rutas**; cualquier otra responde 404:

| Método | Ruta | Para |
| --- | --- | --- |
| GET | `/api/contenido` | el calendario y la biblioteca (piezas, carpetas, métricas) |
| POST | `/api/contenido/archivos?nombre=<archivo>&mime=<tipo>` | subir una foto o un vídeo (el cuerpo es el archivo tal cual) |
| POST | `/api/piezas` | crear una pieza (y programarla) |
| PATCH | `/api/piezas/<id>` | editarla o reprogramarla |
| DELETE | `/api/piezas/<id>` | borrarla |
| GET | `/api/piezas/<id>/resultados` | sus métricas |
| POST | `/api/piezas/desde-drive` | crear una pieza con un vídeo de tu Google Drive (para los grandes) |
| GET | `/api/piezas/desde-drive/<trabajo>` | ver cómo va esa descarga |

Un token incorrecto responde 401; con 20 intentos malos en 10 minutos el acceso se cierra 10 minutos. Cada llamada queda
en un registro que ves **desde el JARVIS de siempre** (no desde fuera): `GET /api/acceso-externo`.

## Ponerlo en marcha (en el VPS)

```bash
cd ~/JARVIS
npm run token-api            # crea el token y lo enseña UNA vez (cópialo ya); JARVIS lo aplica sin reiniciar
sudo tailscale funnel --bg --https=8443 http://127.0.0.1:3340
tailscale funnel status      # debe salir https://<tu-jarvis>.ts.net:8443 (Funnel on) → http://127.0.0.1:3340
```

La primera vez, si Funnel no está permitido en tu tailnet, el comando te da un enlace para activarlo (en
login.tailscale.com, «Access controls»: el permiso `funnel` para ese equipo). Funnel solo abre los puertos 443, 8443 y
10000; se usa el 8443 para no tocar el 443, que es tu JARVIS privado.

- **URL base para el asistente:** `https://<tu-jarvis>.ts.net:8443`
- **Cabecera:** `Authorization: Bearer <token>`

Pásale el token por un canal privado (la configuración de secretos o de la acción del asistente), nunca en un chat,
una captura o un documento compartido.

Comprobar que funciona (desde cualquier sitio, sin Tailscale):

```bash
read -rsp 'Token: ' T; echo
curl -s -H "Authorization: Bearer $T" https://<tu-jarvis>.ts.net:8443/api/contenido | head -c 400; echo
```

**Revocar:** `npm run token-api -- --revocar` (responde 503 hasta que crees otro). **Uno nuevo:** `npm run token-api` (el
anterior deja de valer). **Cerrar el puerto público:** `sudo tailscale funnel --https=8443 off`.

## Cómo se usa (para el asistente)

Todas las peticiones y respuestas van en JSON (menos la subida de archivos). Fechas `AAAA-MM-DD`, horas `HH:MM`, en hora
de Madrid.

**Crear y programar un reel con un vídeo:**

```bash
# 1. Sube el vídeo (hasta 4 GB; si es muy grande, mejor desde Drive, abajo)
curl -s -X POST -H "Authorization: Bearer $T" -H 'content-type: video/mp4' --data-binary @reel.mp4 \
  "$URL/api/contenido/archivos?nombre=reel.mp4&mime=video/mp4"
# → { "path": "2026-11/…_reel.mp4", "url": "/api/contenido/archivos/…", "nombre": "reel.mp4", "mime": "video/mp4", "tamano": … }

# 2. Crea la pieza con ese archivo, fecha y hora. "publicar_ig": true = que JARVIS la publique solo a esa hora
curl -s -X POST -H "Authorization: Bearer $T" -H 'content-type: application/json' "$URL/api/piezas" -d '{
  "titulo": "Reel de lunes", "formato": "reel", "estado": "listo", "fecha": "2026-12-01", "hora": "18:00",
  "caption": "…", "archivos": [ <lo que devolvió la subida> ], "publicar_ig": true
}'
```

Campos de una pieza: `titulo`, `formato` (`reel`, `carrusel`, `story`…), `estado` (`idea`, `guion`, `grabar`,
`editar`, `listo`, `publicado`), `fecha`, `hora`, `caption`, `carpeta`, `archivos`, `publicar_ig` (true/false) e
`ig_prueba` (`"manual"` o `"automatica"` para un reel de prueba, que solo ven quienes no te siguen; `null` para uno
normal). Programar es poner `fecha` y `hora`; para que se publique sola, `publicar_ig: true`.

**Reprogramar o editar:** `PATCH /api/piezas/<id>` con solo lo que cambia, p. ej. `{"fecha": "2026-12-03", "hora": "19:30"}`.
**Dejar de publicarla sola:** `{"publicar_ig": false}`. **Borrar:** `DELETE /api/piezas/<id>`.

**Vídeo grande desde Google Drive** (necesita Drive conectado en JARVIS, como para las stories):

```bash
curl -s -X POST -H "Authorization: Bearer $T" -H 'content-type: application/json' "$URL/api/piezas/desde-drive" -d '{
  "drive_id": "<id del archivo o su enlace de Drive>", "titulo": "Reel largo", "formato": "reel",
  "estado": "listo", "fecha": "2026-12-02", "hora": "20:00", "caption": "…", "publicar_ig": true
}'
# → { "id": "<trabajo>", "estado": "descargando", "archivo": { "nombre": …, "bytes": … } }
curl -s -H "Authorization: Bearer $T" "$URL/api/piezas/desde-drive/<trabajo>"
# → "estado": "lista" (con "pieza": { "id": … }) o "error" (con el motivo). La pieza se crea al terminar la descarga.
```

La cuenta de Google conectada en JARVIS tiene que poder ver el archivo. Un trabajo se recuerda hasta que JARVIS se
reinicia.

**Métricas:** `GET /api/piezas/<id>/resultados` (alcance, visualizaciones, guardados, compartidos, interacciones y tiempo
medio de visionado; también de los reels de prueba). Se actualizan con la sincronización de Instagram de JARVIS.
