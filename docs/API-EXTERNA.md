# Acceso externo a JARVIS (p. ej. para Grok)

Sirve para que un asistente que no está en tu Tailscale (Grok, por ejemplo) gestione el calendario con tu portátil
apagado. Está todo en el VPS:

- **Una pasarela** (`127.0.0.1:3340`, cámbiala con `API_EXTERNA_PUERTO`) que Tailscale Funnel publica en el 443. El
  panel de JARVIS **sigue solo para tu tailnet**: desde internet no se ve.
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
| GET | `/api/contenido/archivos/<mes>/<archivo>` | bajar un archivo de una pieza (la `url` de cada archivo) |
| GET | `/api/instagram/stories` | las stories activas de Instagram, con `media_url` para bajarlas |

Si algo falla, el registro (`GET /api/acceso-externo`, desde tu panel) dice el método, la ruta, el código y el motivo.
Un token incorrecto responde 401; con 20 intentos malos en 10 minutos el acceso se cierra 10 minutos. Cada llamada queda
en un registro que ves **desde el JARVIS de siempre** (no desde fuera): `GET /api/acceso-externo`.

## Ponerlo en marcha (en el VPS)

Funnel abre un puerto entero, no una ruta. Por eso, en el 443 todo pasa por la pasarela, que separa:

- **Desde tu tailnet** (tus dispositivos con Tailscale; Tailscale añade la cabecera `Tailscale-User-Login` con tu cuenta y
  la quita si alguien de fuera la intenta poner): el panel de siempre, con su contraseña y su tiempo real.
- **Desde internet** (por Funnel): solo las rutas de la lista y siempre con el token. El panel no se ve.

Antes, actualiza JARVIS (J → Buscar actualizaciones → Actualizar ahora). Luego, por SSH:

```bash
cd ~/JARVIS
grep -c tailscale-user-login server/pasarela.js   # tiene que dar 1 o más: si da 0, la actualización no se aplicó
npm run token-api                                 # el token, se enseña UNA vez (cópialo ya); se aplica sin reiniciar
tailscale serve status                            # apunta lo que hay ahora, por si quieres volver atrás
sudo tailscale funnel --https=8443 off            # cierra el 8443 (si estaba abierto)
sudo tailscale serve --https=443 off              # quita el panel directo del 443
sudo tailscale funnel --bg --https=443 http://127.0.0.1:3340
tailscale funnel status                           # https://<tu-jarvis>.ts.net (Funnel on) → http://127.0.0.1:3340
```

La primera vez, si Funnel no está permitido en tu tailnet, el comando te da un enlace para activarlo (en
login.tailscale.com, «Access controls»: el permiso `funnel` para ese equipo).

**Comprobar** (las tres cosas):

1. Desde tu portátil con Tailscale: `https://<tu-jarvis>.ts.net` abre el panel como siempre.
2. Desde el móvil **con Tailscale apagado y sin Wi-Fi** (datos): la misma dirección responde
   `{"error":"Token incorrecto o revocado"}` y no enseña el panel.
3. Desde cualquier sitio, con el token:
   ```bash
   read -rsp 'Token: ' T; echo
   curl -s -H "Authorization: Bearer $T" https://<tu-jarvis>.ts.net/api/contenido | head -c 300; echo
   ```
   Debe empezar por `{"piezas":[`.

Si el punto 2 enseña el panel, ciérralo al momento con `sudo tailscale funnel --https=443 off` y vuelve a poner el panel
privado con `sudo tailscale serve --bg --https=443 http://127.0.0.1:3333`.

- **URL base para el asistente:** `https://<tu-jarvis>.ts.net`
- **Cabecera:** `Authorization: Bearer <token>`

Pásale el token por un canal privado (la configuración de secretos o de la acción del asistente), nunca en un chat,
una captura o un documento compartido. Un dispositivo «etiquetado» de tu tailnet (con tag, sin cuenta) se trata como de
fuera.

**Revocar:** `npm run token-api -- --revocar` (responde 503 hasta que crees otro). **Uno nuevo:** `npm run token-api` (el
anterior deja de valer). **Quitar el acceso público y dejar el panel como antes:**
`sudo tailscale funnel --https=443 off && sudo tailscale serve --bg --https=443 http://127.0.0.1:3333`.

## Cómo se usa (para el asistente)

Todas las peticiones y respuestas van en JSON (menos la subida y la bajada de archivos). Un cuerpo enviado sin
`content-type` o como `text/plain` también se lee como JSON. Fechas `AAAA-MM-DD`, horas `HH:MM`, en hora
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

**Stories:** `GET /api/instagram/stories` → `{ "cuenta": …, "stories": [{ "id", "tipo", "media_url", "fecha", … }] }`. Cada
`media_url` se baja tal cual (sin token: es un enlace temporal de Instagram). La copia en Drive la hace JARVIS solo cada
noche a las 23:00.

