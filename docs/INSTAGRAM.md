# Conectar Instagram a JARVIS

JARVIS lee tus métricas con la **API oficial de Instagram** (Graph API de Meta). No hace falta publicar tu app ni pasar revisión: en modo desarrollo funciona con tus propias cuentas.

**Requisitos**
- Cuenta de Instagram **profesional** (Empresa o Creador).
- Esa cuenta **vinculada a una página de Facebook** (en Instagram: *Configuración → Centro de cuentas* o desde la página de Facebook: *Configuración → Cuentas vinculadas*).
- Ser administrador de esa página.

> Meta cambia a menudo los nombres de los menús. Si algo no coincide exactamente, busca la opción con un nombre parecido.

---

## Opción rápida · Windsor.ai (sin app de Meta)

Si ya tienes tu Instagram conectado en [Windsor.ai](https://onboard.windsor.ai), JARVIS lee de ahí tus métricas:

1. Copia tu API key en onboard.windsor.ai.
2. En la carpeta de JARVIS: `npm run claves` y pégala en `WINDSOR_API_KEY` (al final de la lista).
3. Reinicia JARVIS (`powershell -ExecutionPolicy Bypass -File instalar.ps1 -Reiniciar`) y pulsa **Sincronizar** en la pestaña Instagram.

La primera vez trae un año de publicaciones y tarda un poco: además comprueba qué métricas tiene tu plan de Windsor (las pide todas y se queda con las que existen). Después se actualiza sola cada 6 horas. Trae:

- **Cada publicación**: alcance, visualizaciones, me gusta, comentarios, guardados, compartidos, interacciones, tiempo medio de visualización de los reels y el resto de métricas que dé Windsor.
- **La cuenta, día a día**: seguidores, seguidores nuevos, alcance, impresiones, visitas al perfil, cuentas que interactúan, clics en la web y en los botones de contacto, toques en enlaces…
- **Historias**: alcance, visualizaciones, respuestas, toques para avanzar o volver y salidas.

Si en Windsor tienes varias cuentas de Instagram (p. ej. las de tus clientes), solo se guardan las publicaciones de la
tuya: con la conexión de Facebook también activa, Windsor solo completa las métricas de lo que trae Meta (que es solo
de tu cuenta) y lo de otras cuentas que se hubiera guardado antes se quita en la siguiente sincronización. Usando solo
Windsor, pon la tuya en `.env`: `WINDSOR_CUENTA=tu_usuario` (si no, se avisa de que se mezclan).

Lo que Windsor **no** sustituye: la pestaña **Competencia** y la Ad Library de **Meta Ads** necesitan la conexión con Facebook (opción A), porque Windsor no da datos de otros perfiles. Puedes tener las dos: entonces JARVIS usa la de Meta y Windsor completa las métricas que faltan.

## Opción A · Botón "Conectar con Facebook" (recomendada)

### 1. Crea la app de Meta
1. Entra en [developers.facebook.com](https://developers.facebook.com) con tu cuenta de Facebook (la que administra la página) y pulsa **Mis apps → Crear app**.
2. Ponle de nombre algo como `JARVIS` y tu email.
3. En el tipo de uso elige **Otro** y, después, el tipo **Empresa**. Si te ofrece casos de uso, elige el de gestionar Instagram o páginas.
4. Si te pide un portfolio comercial (Business Manager), elige el tuyo o déjalo en blanco.

### 2. Añade el inicio de sesión con Facebook
1. En el panel de la app, añade el producto **Inicio de sesión con Facebook para empresas** (o **Inicio de sesión con Facebook**, si es el que aparece).
2. En sus **Ajustes**, en *URI de redireccionamiento de OAuth válidos*, añade exactamente:
   ```
   http://localhost:3333/api/instagram/callback
   ```
3. Si el producto es **para empresas**, crea una **Configuración** con estos permisos y copia su **ID de configuración**:
   `instagram_basic`, `instagram_manage_insights`, `instagram_content_publish`, `pages_show_list`, `pages_read_engagement`, `business_management`, `ads_read`, `ads_management`, `instagram_manage_contents` (este último, para borrar reels de prueba desde JARVIS).
   (`instagram_content_publish` es para publicar desde JARVIS más adelante: pedirlo ahora evita tener que reconectar.)

### 3. Copia las claves en `.env`
Ejecuta `npm run claves` en la carpeta de JARVIS y pega el **Identificador de la app** y la **Clave secreta** (en **Configuración de la app → Básica**) y, si usas "para empresas", el **ID de configuración**. Si prefieres editar `.env` a mano:
```
META_APP_ID=123456789012345
META_APP_SECRET=abcdef0123456789...
META_CONFIG_ID=987654321   # solo si usas "para empresas"
```
Reinicia JARVIS: `powershell -ExecutionPolicy Bypass -File instalar.ps1 -Reiniciar`.

### 4. Conecta
En la pestaña **Instagram** pulsa **Conectar con Facebook**, acepta los permisos y elige tu página. JARVIS vuelve solo y empieza a sincronizar.

Si tu Facebook administra varias cuentas (por ejemplo, otro JARVIS con la misma app de Meta), en la ventana de Facebook pulsa **Editar configuración** y marca solo la página y el Instagram de esa cuenta. Si diste acceso a varias, arriba en la pestaña Instagram sale **Cambiar de cuenta…**: cambia sin volver a conectar, y los datos de la cuenta anterior se borran de ese JARVIS para no mezclarlos.

---

## Opción B · Pegar un token (plan B si la opción A da guerra)
1. Abre el [Explorador de la API Graph](https://developers.facebook.com/tools/explorer/).
2. Arriba a la derecha elige tu app (la de la opción A).
3. En **Permisos** añade los mismos de arriba y pulsa **Generate Access Token**. Acepta.
4. Copia el token y pégalo en la pestaña **Instagram** → *…o pega un token de acceso de Meta* → **Conectar**.

Si además tienes `META_APP_ID` y `META_APP_SECRET` en `.env`, JARVIS lo convierte en un token que no caduca. Si no, el token del explorador dura solo unas horas.

---

## Publicar en Instagram desde JARVIS

Con Instagram conectado con Facebook (opción A o B, con el permiso `instagram_content_publish`), JARVIS publica las piezas que **tú** marcas en la pestaña **Contenido**. Nadie más puede activarlo: ni Hermes por Telegram ni Claude Code.

**Antes, una vez:** Instagram no puede entrar en tu PC, así que descarga cada vídeo o foto de un enlace público. JARVIS los sube justo antes a Supabase (un bucket público llamado `contenido`, carpeta `jarvis/`, que permita subir con la clave anon) y los borra al publicarse. Pon la conexión con `npm run claves` → `CRM_SUPABASE_URL` y `CRM_SUPABASE_ANON_KEY` (Supabase → Project Settings → API) y reinicia JARVIS.

**Cómo se usa**
1. Abre la pieza (o créala), sube el vídeo o las fotos y ponle día, hora y caption.
2. Marca **«Publicar sola en Instagram el día y la hora de arriba»** y guarda. JARVIS te dice al momento si falta algo.
3. A esa hora se publica sola y la pieza pasa a *Publicado*, con el enlace a la publicación. O pulsa **«Publicar ahora en Instagram»** (te pide confirmación).

**Qué se publica como qué**
| Tipo de la pieza | En Instagram |
|---|---|
| Reel, Reel split, B-roll, Short | Reel (1 vídeo MP4 o MOV) |
| Post | Foto (1 JPG) o reel si es un vídeo |
| Carrusel | Carrusel (de 2 a 10 fotos o vídeos) |
| Story | Historia (1 foto o vídeo, sin caption) |

**Reels de prueba:** en un reel, debajo de la casilla de Instagram, elige **Reel normal**, **De prueba · lo paso yo** o **De prueba · automático**. Un reel de prueba solo lo ven quienes no te siguen (no va a tu feed). Con «lo paso yo», si funciona lo compartes con tus seguidores desde la app de Instagram; con «automático», Instagram lo hace solo si va bien. Se programan igual que los demás (día y hora). Si tu cuenta aún no admite reels de prueba por la API, la pieza lo dice: quita la opción y se publica como reel normal.

**Mientras se publica**, arriba en Contenido ves en qué paso va (subiendo el archivo, Instagram procesando, publicando…) y, al terminar, el aviso con el enlace. Si falla, sale en rojo con el motivo y el botón **Abrir**.

**Volver a publicar:** lo publicado no desaparece. En **Biblioteca → Publicados** (o en la ficha de la pieza) pulsa **«Volver a publicar»**: JARVIS hace una copia con los mismos archivos y caption y eliges el día.

**A tener en cuenta**
- **JARVIS tiene que estar abierto** a la hora de publicar. Si el PC está apagado, publica en cuanto lo abras.
- Instagram solo publica **fotos en JPG**. Las PNG o WebP que subes ahora se convierten solas; para las antiguas, el editor tiene el botón **«Convertir las imágenes a JPG»**.
- Si algo falla, la pieza lo dice («No se pudo publicar: …»). Corrígelo y guarda: se vuelve a intentar.
- El plan gratis de Supabase admite archivos de hasta **50 MB**: exporta los reels más ligeros si te pasas.

## Qué hace JARVIS después
- **Sincroniza cada 6 horas** (cámbialo con `IG_SYNC_HORAS`) tus últimas 150 publicaciones: alcance, visualizaciones, interacciones, guardados, compartidos y tiempo medio de visualización de los reels. También guarda el alcance diario y los seguidores nuevos de la cuenta.
- **Transcribe tus reels** con ElevenLabs (si tienes `ELEVENLABS_API_KEY`) y los guarda en `03-Transcripciones/` con sus métricas. Como mucho transcribe 10 por sincronización (`IG_TRANSCRIBIR_MAX`) para no gastar créditos de golpe.
- **Une cada publicación con su pieza** de Contenido (las que publica JARVIS, por el enlace, por el caption o, si no hay duda, por el día y el formato) para que veas sus resultados en la ficha y en Instagram → **Qué me funciona**. Con Facebook y Windsor a la vez no se duplica nada: las dos fuentes rellenan la misma publicación (lo que una no trae, lo pone la otra).
- **Cada lunes escribe el informe** de la semana pasada en `07-Diario/`.
- **Clasifica los temas** de tus publicaciones con Claude Haiku y, cuando tiene 5 transcripciones o más, **crea tu perfil de voz** (`_voz.md`). Lo hace en segundo plano; si no quieres estas tareas automáticas, pon `JARVIS_AUTO=0`.

## Problemas frecuentes
| Mensaje | Solución |
|---|---|
| *No encuentro ninguna página con una cuenta de Instagram profesional* | La cuenta no es profesional, no está vinculada a la página o no marcaste esa página al dar permisos. Vuelve a conectar y marca la página. |
| *La conexión con Instagram ha caducado* | Vuelve a conectar (botón o token). Con App ID y secreto el token de página no caduca. |
| *Falta un permiso en la app de Meta* | Añade el permiso que indica a la configuración o al token y vuelve a conectar. |
| *URL bloqueada* o *redirect_uri* al conectar | La URI del paso 2 no coincide exactamente. Revisa `http://localhost:3333/api/instagram/callback`. |
| Faltan visualizaciones en algunas publicaciones | Meta no da todas las métricas para todos los tipos ni para publicaciones muy antiguas. JARVIS guarda las que hay. |

## Copia de las stories en Google Drive

Cada noche a las **23:00 (hora de Madrid)** JARVIS lee tus stories activas (las de las últimas 24 h) con su conexión de
Instagram y sube cada imagen o vídeo a una carpeta de tu Drive, dentro de una subcarpeta con su fecha (`AAAA-MM-DD`, hora
de Madrid; si no existe, la crea), como `story-AAAA-MM-DD_HHMM-<id>.jpg` o `.mp4`. Si una story ya está (mismo id, en su
subcarpeta o suelta en la carpeta principal, de antes), no la vuelve a subir. No clasifica ni publica nada.
Si a las 23:00 falta conectar Drive o la carpeta, el motivo queda en el registro. Si JARVIS estaba apagado a esa hora,
lo hace en cuanto se enciende (en el registro, como «recuperado»).

Usa tu propia cuenta de Google (OAuth): una cuenta de servicio no sirve con un Drive de Gmail normal, porque no tiene
espacio propio y Google le rechaza las subidas.

**Una vez:**
1. En [console.cloud.google.com](https://console.cloud.google.com) crea un proyecto (o usa uno tuyo) y en **APIs y
   servicios → Biblioteca** activa **Google Drive API**.
2. **Pantalla de consentimiento / Google Auth Platform:** tipo *Externo*, nombre «JARVIS» y tu correo. En **Público**
   pulsa **Publicar la app** (pasa a *En producción*): en *Prueba*, Google retira el permiso a los 7 días. Como es solo
   para ti, no hace falta verificarla; al autorizar verás «Google no ha verificado esta aplicación» → *Configuración
   avanzada* → *Ir a JARVIS*.
3. **Credenciales → Crear credenciales → ID de cliente de OAuth → Aplicación web.** En *URI de redireccionamiento
   autorizados* pon `https://<tu-jarvis>.ts.net/api/drive/callback` (la misma dirección con la que abres JARVIS).
4. Copia el ID y el secreto del cliente y guárdalos en el VPS: `cd ~/JARVIS && npm run claves` (grupo *Google Drive*)
   y `sudo systemctl restart jarvis`.
5. Abre en el navegador `https://<tu-jarvis>.ts.net/api/drive/conectar?carpeta=<id de la carpeta>` (el id es lo que va
   después de `/folders/` en el enlace de la carpeta), elige la cuenta de Google dueña de la carpeta (o con permiso de
   edición) y acepta. JARVIS guarda la autorización y la carpeta.

**A mano y registro** (desde el VPS):
```bash
cd ~/JARVIS
curl -s -X POST -H "x-jarvis-local: $(cat data/local.key)" http://localhost:3333/api/drive/stories/subir
curl -s -H "x-jarvis-local: $(cat data/local.key)" http://localhost:3333/api/drive/stories/registro
```
`/api/drive/estado` dice si Drive está conectado, con qué cuenta, la carpeta y la última ejecución. Cada ejecución
(automática o a mano) queda en el registro con cuántas subió, cuántas ya estaban y el error exacto si lo hubo. Si JARVIS
estaba apagado a las 23:00, lo hace en cuanto se enciende antes de medianoche.

## Manychat: automatizaciones, bandeja, contactos y plantillas

Todo está en la sección **Manychat** (arriba, junto a Instagram), en cinco pestañas: Automatizaciones, Bandeja de
entrada, Contactos, Plantillas y Configuración.

### Automatizaciones (comentario → mensaje privado)

En **Manychat → Automatizaciones**. Las envía [Zernio](https://zernio.com), que tiene la app de Meta aprobada: tú no
tienes que pasar la verificación de Meta.

1. Crea tu cuenta en zernio.com y conecta allí tu Instagram (cuenta de empresa o creador, vinculada a una página de Facebook).
2. Copia tu API key (zernio.com → API keys) y pégala en la pantalla de Automatizaciones, o ponla en el `.env` como
   `ZERNIO_API_KEY` (`npm run claves`). Si tienes varias cuentas de Instagram en Zernio, `ZERNIO_ACCOUNT_ID` elige cuál.
3. **Nueva automatización** abre el **tablero** solo con el disparador: los bloques los vas añadiendo tú (arriba),
   unidos con flechas, tan largo como quieras. En todos los textos tienes el botón 😀 para poner emojis.
   - **Cuando…** (el disparador): comentan una publicación, responden a una story o te escriben una palabra por
     privado. Para publicaciones y stories: **una concreta**, **cualquiera** o **la siguiente** (se queda esperando y se
     activa sola en cuanto sale tu próximo post o story; necesita Instagram conectado con Facebook). Palabras clave
     (da igual mayúsculas, minúsculas y tildes), respuesta pública al comentario (varias, al azar), **sígueme primero**
     y si se repite. Si marcas **Sígueme primero**, sale como un cuadro justo después del disparador (pulsa en él
     para cambiar sus textos): a todos les llega primero ese mensaje con «Ya te sigo» y «Ver perfil»; al pulsar se
     comprueba si te sigue y, si sí, sigue el flujo; si no, le llega «Si aún no te sigue» para volver a intentarlo.
   - **Mensaje**: texto (`{{first_name}}` pone su nombre) y hasta 3 botones: de **enlace** (puedes elegir uno de tus
     lead magnets) o que **siguen un camino**. El primero tras un comentario es la respuesta privada: para seguir, la
     persona tiene que pulsar un botón (Meta no deja escribirle más hasta que responda).
   - **Pregunta**: guarda la respuesta (la ves en **Resultados**); con respuestas rápidas, un camino por opción.
   - **Esperar**: segundos, minutos, horas o días. Justo después del disparador es lo que tarda la respuesta privada
     (aquí valen los segundos); más adelante Zernio espera como mínimo 1 minuto. Puede enviar **solo dentro de un
     horario** (p. ej. de 9:00 a 21:00, hora de España): si toca fuera, vuelve a mirar cada 15 minutos (consulta la hora
     en timeapi.io; si no responde, envía igual).
   - **Condición** (tiene una etiqueta, te sigue, su mensaje contiene…), **Etiqueta** y **Fin**.
   Arrastra desde un punto ● hasta otro bloque para unirlos; selecciona una flecha y pulsa Supr para quitarla.
   **Desde el chat de JARVIS o por Telegram** también vale: «hazme una automatización para la siguiente publicación con
   la palabra GUÍA que mande mi lead magnet de prompts y pregunte a qué se dedica». JARVIS diseña el flujo
   (`crear_automatizacion`) y lo deja **en pausa**: revísalo en el tablero y pulsa **Reanudar** para activarlo.
4. En cada tarjeta: **Abrir tablero**, **Pausar / Reanudar**, **Resultados**, **Duplicar** (la copia queda en pausa) y **Eliminar**.
5. **Embudo** (botón de arriba): por cada automatización, cuántos la activaron, a cuántos les llegó, cuántos
   pulsaron un botón y cuántos llegaron al final, con el % de cada paso.

Límites de Meta: el mensaje privado sale una sola vez por comentario y como mucho 7 días después; después, solo se le
puede escribir en las 24 horas siguientes a su último mensaje (una espera más larga puede hacer que no llegue). Si
tienes ManyChat u otro bot en la misma cuenta con las mismas palabras, la persona recibiría dos mensajes.

Cómo se monta en Zernio: el primer mensaje es una «comment automation» (respuesta pública, sígueme primero, botones) y
cada botón con camino arranca un «workflow» con lo que cuelga de él; «por privado» es un solo workflow. Si los cambias
en la web de Zernio, al guardar en JARVIS se sobrescriben.

### Bandeja de entrada

Los chats de Instagram (y de Facebook o WhatsApp si los conectas en Zernio), con filtros: abiertos o cerrados, no
leídos, por etiqueta y buscador. Al abrir uno ves la conversación, puedes responder (con emojis, una plantilla o botones
con enlace) y a la derecha tienes a la persona: si te sigue, sus etiquetas (añadir y quitar), **Pausar automatizaciones**
(30 min, 1 h, 4 h, 24 h o hasta que la reanudes, para hablar tú sin que salte el bot), **Bloquear**, **Ficha** y
**Cerrar** (pasa a «Cerrados»; si la persona vuelve a escribir, se reabre sola).
Meta deja responder 24 h después de su último mensaje; pasado eso, JARVIS lo envía como respuesta de una persona
(`HUMAN_AGENT`), que Meta permite hasta 7 días. Encima del cuadro de texto ves cuánto tiempo te queda. No se puede
escribir primero a alguien que nunca te ha escrito.

### Contactos

Todas las personas que han pasado por tus automatizaciones o te han escrito, con filtros (buscador, etiqueta,
automatización en la que entró, suscritos / en pausa / bloqueados y fecha de alta). **Descargar CSV** baja exactamente
lo filtrado (se abre en Excel o Google Sheets, separado por `;`) con estas columnas: usuario, enlace a su perfil
de Instagram, fecha de entrada (cuando pidió su primer recurso), fecha del último mensaje, **cuántos recursos ha pedido**
y cuáles. Si de alguien no se conoce el usuario (Zernio a veces solo da su nombre visible), sale su nombre. El filtro
«automatización» usa también estos recursos pedidos. Los recursos salen de lo que comentaron en tus automatizaciones y de los flujos
en los que entraron; JARVIS los va guardando (cada pocos minutos y al descargar), así que no se pierden aunque Zernio
solo enseñe los últimos. Pulsa en una persona para ver su ficha: datos, etiquetas, recursos pedidos con fecha, campos y
respuestas, todo el historial de mensajes y **Abrir el chat**.

### Pipeline de ventas

En **Contactos** puedes cambiar entre **Lista** y **Pipeline**. El pipeline tiene una columna por fase: Iniciada,
Conexión, Descubrimiento, Cualificación, Propuesta de llamada, Pendiente de agendar, Agendado, Ganado y Perdido.
Arrastra una tarjeta para moverla (o cambia la fase desde la ficha). Con **Columnas** añades las tuyas, las renombras,
las reordenas y escribes **cuándo pasa alguien ahí**; las predeterminadas no se pueden borrar.

**Mover solas con IA** (activado por defecto): cada 15 minutos JARVIS lee las conversaciones con mensajes nuevos (como
mucho 12 cada vez) y, con Claude Code, decide en qué fase está cada persona según el «cuándo pasa aquí» de cada
columna. Reglas: solo mueve hacia delante (o a Ganado/Perdido), nunca saca a nadie de Ganado o Perdido, y si moviste
tú a alguien no lo toca hasta que haya mensajes nuevos. En la tarjeta verás ✦ y el motivo. **Leer conversaciones
ahora** lo hace al momento. Necesita Claude Code con la sesión iniciada en el VPS (usa el modelo más ligero).

### Tareas

En la ficha de una persona (Contactos, Pipeline o Bandeja → **Ficha**) puedes asignarle una tarea con fecha. Todas
salen en **Manychat → Tareas** (tarea, persona y fecha; atrasadas en rojo) y también en las tareas de JARVIS, en la
categoría **Ventas**.

### Plantillas

Respuestas que repites (precio, cómo funciona, enlace a la llamada…), con carpeta y hasta 3 botones con enlace. Se
pegan en la bandeja (botón **Plantilla**) y en los bloques Mensaje del tablero (**Usar plantilla**).

### Configuración

- **Bloqueos**: escribe el usuario de Instagram (o pega el enlace a su perfil) y nunca se le activará ninguna
  automatización. Si aún no te ha escrito, queda *pendiente* y se aplica solo en cuanto aparezca (JARVIS lo mira cada
  5 minutos). Cómo funciona: la persona queda bloqueada en Zernio y con la etiqueta `jarvis-bloqueado`, y todos los
  flujos comprueban esa etiqueta antes del primer paso (al guardar JARVIS actualiza solo las automatizaciones que ya
  tenías). La primera respuesta privada a un comentario la manda Zernio directamente; JARVIS la marca como bloqueada en
  Zernio para que no la envíe, pero si alguna vez llegara, el resto del flujo ya no sigue.
- **Canales**: las cuentas conectadas en Zernio. Facebook y WhatsApp se conectan en zernio.com.
- **Campos personalizados**: ver y crear (texto, número, fecha, sí/no o lista de opciones).
- **Etiquetas**: las que usan tus contactos y cuántos tiene cada una.

Etiquetas internas que pone JARVIS y no se muestran: `jarvis-bloqueado`, `jarvis-pausado` y `jarvis-auto-<n>`
(en qué automatización entró, para el filtro y el embudo).

## Motor de reels (Laboratorio → Motor)

Graba una vez y publica todo el mes: de una grabación salen muchos reels de prueba. Dos modos:

**Hooks + cuerpos** (grabaste el cuerpo del guion y varios hooks):
1. **El bruto:** sube el cuerpo (sin el hook). JARVIS lo transcribe (ElevenLabs) y lo parte en frases. La última es la
   llamada a la acción; toca otras para marcarlas también (van siempre al final).
2. **Los cuerpos:** entero (sin pausas), corto (el arranque y la conclusión), hasta la mitad, al grano (sin la
   introducción) y el resultado primero. Elige cuáles usar.
3. **Los hooks:** cada uno va delante de cada cuerpo: 5 × 5 = 25 vídeos.
4. **El texto del pie:** el mismo para todos o, si lo marcas, JARVIS escribe uno distinto para cada versión (con la misma
   llamada a la acción).

**Tus grabaciones:** arriba del todo están todas las grabaciones guardadas (con su miniatura, la fecha, cuántos vídeos
tiene y cuántos has validado). «Nueva grabación» empieza otra y, para volver a una anterior, la tocas: sigue donde la
dejaste. El nombre se cambia en el paso 1.
El vídeo (y el de arriba en «Doble pantalla») se sube o se coge **de la biblioteca** con el botón «De la biblioteca»
de la zona para soltarlo: se usa su vídeo tal cual y la pieza se queda en la biblioteca (no la borres mientras trabajas
con esa grabación).
Si eliges un vídeo **que ya se transcribió** (en otra grabación, o el mismo vídeo subido otra vez con otro nombre),
llega ya transcrito, con el tiempo de cada palabra: no hace falta volver a transcribirlo (el Motor lo reconoce por el
contenido del archivo, no por el nombre).

**Un vídeo, muchos títulos** (solo tienes un vídeo hablando a cámara). El vídeo sale entero, tal cual, y cambia el título
de cada versión. La página va en **5 pasos en pestañas** (arriba, de izquierda a derecha): solo se ve el paso abierto y
al pie tienes «Anterior» / «Siguiente». Cada pestaña dice cómo va (transcrito, cuántos títulos, cuántos vídeos por montar)
y se acuerda del paso en el que te quedaste en cada grabación:

1. **El vídeo:** lo subes y se transcribe con el tiempo de cada palabra. Eliges el tipo de edición (talking head, doble
   pantalla u horizontal). En horizontal eliges también el fondo: negro de serie, blanco, cualquier color o difuminado
   (tu propio vídeo desenfocado). Se puede cambiar luego en el paso 2 y en cada vídeo («Editar»).
2. **Los títulos:** antes de que JARVIS escriba nada eliges:
   - **¿Cuántos títulos?** (de 1 a 10; con ganchos, por gancho).
   - **¿Empezar con ganchos?** Uno de los arranques es siempre **sin gancho** (el vídeo tal cual); los demás empiezan
     con una frase del propio vídeo (por ejemplo, «2 ganchos + el vídeo tal cual»).
   - Con ganchos, **los títulos de cada gancho:** «Los mismos en todos» o «Distintos en cada gancho» (JARVIS escribe
     unos pensados para lo que abre cada gancho).

   Y pulsas **«Generar los títulos»** («Generar de nuevo» los sustituye; los vídeos ya validados no se tocan).
   Debajo salen **los vídeos que salen**: una tarjeta por arranque (sin gancho, gancho 1, gancho 2…) con sus títulos.
   **Cada título es un vídeo.** En cada tarjeta puedes **editar** el título (se guarda al salir del cuadro), **añadir**
   otros («Añadir un título…»), **quitarlo** (papelera; si ya tenía vídeo sin validar, se va con él) y verlo con el
   **ojo** (vista previa: tu vídeo con el gancho, el título y los subtítulos encima, tal y como saldrá).
   **Los ganchos:** «Cambiar en la transcripción» abre todo lo que dices; tocas la primera palabra y la última (o
   arrastras) para elegir el trozo, lo escuchas con «Escuchar» y lo usas. Así lo alargas, lo acortas o eliges otro
   distinto (lo subrayado ya es otro de tus ganchos). Con **«Añadir otro trozo»** el gancho lleva varios trozos de
   distintas partes del vídeo: se montan seguidos, en el orden en que los eliges (numerados; toca uno para retocarlo o
   quítalo con la ×), y «Escuchar todo» los reproduce juntos. Si sale de su sitio, cada trozo se quita del suyo. «Otro con IA» le pide a JARVIS uno nuevo en su lugar. También
   eliges si sale de su sitio (que no se oiga dos veces) o lo quitas con la papelera. Si falta un gancho, lo eliges tú
   en la transcripción o «Buscar con IA».
   **El estilo:** tipografía (10 libres: Instrument Serif, Inter, Montserrat, Poppins, Archivo Black, Anton, Bebas Neue,
   Oswald, Playfair Display y DM Serif Display), color de la letra, caja detrás (sí o no, y de qué color) y tamaño. De
   serie, como los textos de Instagram: Instrument Serif en negro sobre una caja blanca por línea, a 64 px, a 290 px de
   arriba («Negro sobre blanco» lo deja así). **Arrastra el título** en la vista previa para moverlo (o «Centrar»,
   «Arriba», «Abajo»). La vista previa respeta el tipo de edición (también horizontal y doble pantalla). El bloque nunca
   pasa de 305 px de alto: si no cabe, se encoge. Archivos `V01-T1.mp4` (sin gancho) y `V01-G1-T2.mp4` (gancho 1,
   título 2).
3. **Los subtítulos (opcionales):** lo que dices, en frases cortas (hasta 4 palabras o 22 letras, se corta en las pausas
   y en los signos), al tiempo exacto del vídeo montado. Eliges tipografía, color de letra y de borde, MAYÚSCULAS, tamaño,
   altura (arrástralos arriba o abajo o usa «Arriba», «Centro», «Abajo», «Muy abajo») y el **movimiento**: fijos, con
   rebote al entrar, karaoke (la palabra que dices se ilumina en tu color) o palabra a palabra. «Ver 10 segundos»
   reproduce el principio de tu vídeo con los subtítulos y el título encima.
   Debajo está **la transcripción**: toca una palabra (con Mayús, varias seguidas) para **escucharla**, **corregir el
   texto** (sale así en los subtítulos; si escribes tantas palabras como había, cada una conserva su tiempo para el
   karaoke) o **quitarla del vídeo** (arranques en falso, frases repetidas). **«Quitar muletillas»** marca de una vez
   los «eh», «em», «mmm» y la primera de dos palabras repetidas seguidas, y **«Quitar los silencios de más de…»** corta
   las pausas largas (0,3, 0,6, 1 o 1,5 s). Lo quitado se ve tachado, te dice cuánto dura el vídeo después y la vista
   previa se lo salta. Vale para todos los vídeos de la grabación que montes a partir de ahí (los ya montados no
   cambian: vuelve a montarlos o edítalos). «Volver a ponerlo todo» y «Texto original» lo deshacen.
4. **El caption** de cada vídeo (agrupados por arranque): **una sola frase**, la primera línea que engancha, con un dato
   que dices en el vídeo y el ángulo de su título. **Nunca se repite**: si dos vídeos salen con la misma frase (o una
   se queda vacía, como al añadir un título a mano), JARVIS reescribe solo las repetidas en segundo plano; las que
   escribes tú no las toca. «Escribir con IA» (en uno) o «Escribir todos con IA» la vuelven a escribir, distinta de las
   demás. Al final va siempre tu cierre, que escribes una vez.
5. **Los vídeos:** cuántos salen («Montar») y, debajo, los ya montados. En cada uno:
   - **Verlo** (también «En grande», con su caption) y **descargarlo**.
   - **Editarlo:** título, gancho (ninguno, otro de tus ganchos o un trozo que eliges en la transcripción, y si sale de
     su sitio), estilo del título, subtítulos (sí o no y su estilo), tipo de edición y caption, con vista previa. Se
     vuelve a montar solo ese vídeo (si solo cambias el caption, no hace falta montarlo).
   - **Eliminarlo** (papelera).
   - **Validarlo** («lo veo bien») y elegir qué se hace con él: **guardarlo en la biblioteca** (listo, sin fecha),
     **mandarlo al Loop Engine** (entra en la rotación y el Engine lo programa cuando haga falta), **programarlo tú**
     (día y hora, en el feed), **publicarlo ahora** (en el feed) o **como reel de prueba** (ahora o el día y la hora
     que elijas; lo pasas tú al feed o Instagram solo si funciona). Luego se ve su estado (en la biblioteca, en el
     Loop Engine, programado, publicado con enlace) y lo puedes cambiar con «Cambiar destino».
   - **Si reinicias JARVIS a mitad de un montaje** (p. ej. al actualizar), al arrancar retoma solo los vídeos que se
     quedaron montándose o en espera (unos segundos después). Una transcripción o una búsqueda de clips cortada no se
     retoma: la grabación lo avisa y vuelves a pulsar el botón.
   - **Versionarlo** (icono de chispas): hace una **copia** del vídeo con otro zoom y encuadre (104–112 %), otro
     color, un ritmo un poco más rápido (2–6 %, sin cambiar el tono de la voz) y los subtítulos algo más arriba o
     abajo, sin música. El original se queda como está; la copia sale al lado («… · variante 1») por revisar. Sirve
     para que dos reels de prueba no sean el mismo vídeo. Cada copia lleva una variación distinta.
   «Validar los N» valida todos los que están por revisar a la vez (a la biblioteca o al Engine).
   «Compartir como reels de prueba» abre la lista de los vídeos montados de la grabación que aún no están publicados
   ni programados (todos marcados): **eliges cuáles** y se programan como **reels de prueba**: **todos ahora** (se publican ya, uno detrás de otro; como
   mucho 50, lo que Instagram deja al día por la API) o **repartidos por días** (desde qué día, cuántos al día y a qué
   horas: las de la cola del Laboratorio o, si pides más al día, repartidas entre las 8:00 y las 23:00; puedes
   cambiarlas). Eliges también si pasan al feed tú o Instagram solo si van bien. Salen en orden (gancho y título).
   **Reel de prueba y Loop Engine a la vez:** un vídeo validado puede estar en los dos sitios. «Al Loop Engine» en su
   tarjeta lo mete en la publicación diaria aunque ya haya salido o esté programado como reel de prueba (dice «También
   en el Loop Engine»; el icono del bucle lo saca). Y lo que está en el Loop Engine entra en «Compartir como reels de
   prueba». El Loop Engine publica su propia copia, en el feed, cuando le toca. Un reel de prueba cuenta para él como
   **nuevo** (no ha salido en tu feed) y no entra solo: solo si lo pides. Ojo: si Instagram ya lo pasó al feed (prueba
   automática o porque lo pasaste tú), el Loop Engine no lo sabe y puede volver a publicarlo.

Las vistas previas son las mismas páginas con las que el servidor dibuja los textos del vídeo (con el navegador; ffmpeg
los pone encima), así que el vídeo sale como lo ves. El estilo se guarda en cada grabación y las nuevas empiezan con el
último que usaste. Archivos `V01-T1.mp4`, `V01-T2.mp4`… (1080×1920, 30 fps, H.264 alta calidad, AAC). Cada vídeo montado se puede ver
**en grande** (botón «En grande»), con su caption y el botón de validar.

**Revisión** de cada archivo: que se abre, que es 1080×1920, que dura lo que debe y que el título cabe donde lo pusiste.
Además JARVIS mira 3 fotogramas y avisa si el título tapa los ojos o la boca («Tapa la cara»): muévelo y vuelve a
montarlo (editarlo), o elimínalo.

(Las grabaciones antiguas de «clips cortados del vídeo» se pueden pasar al vídeo entero con un botón. Las de la versión
anterior, con títulos marcados, pasan solas a una lista de títulos por arranque: los vídeos ya montados se quedan.)

Con gancho (paso 2, «¿Empezar con ganchos?»), la versión empieza con un fragmento del propio vídeo que hace de
gancho, y se quita el arranque original («Hola, soy…»): después del gancho, el vídeo sigue en la primera frase que hace
avanzar lo que cuentas (se puede mantener el arranque con un botón).

Qué tiene que tener el fragmento (se lo pide a JARVIS y lo que se puede medir se comprueba solo):

| Criterio | Cómo se comprueba |
| --- | --- |
| Se entiende solo | Se descarta si empieza por «esto», «eso», «y», «pero», «por eso», «entonces»… |
| Dura de 4 a 12 segundos (frase completa) | Se descarta si dura menos de 3 o más de 12,5; luego la ajustas tú |
| Deja algo abierto | Una frase incompleta, una contradicción, una pregunta, un resultado sin explicar (lo elige JARVIS) |
| Es concreto | Un número, una hora, un nombre o una escena (JARVIS dice cuál) |
| Arranca fuerte | Las palabras sin peso del principio («bueno», «pues», «eh») se quitan solas |
| Sigue siendo verdad fuera de contexto | Si empieza a mitad de frase, se avisa para comprobarlo |
| Meta lo acepta | Si el título, el gancho o el fragmento parecen «tú + condición personal», se avisa |

Dónde suele buscarlo JARVIS: una afirmación que va contra lo que se suele decir, un resultado con cifra, el principio de
una anécdota con hora o lugar, una pregunta al público, un par de opuestos y, sobre todo, el desenlace de una historia.

Cada versión se monta de una de tres formas: **avance** (un fragmento del medio al principio), **desenlace primero** (el
resultado de una historia y luego la historia) o **pregunta y respuesta diferida** (la pregunta al principio y la
respuesta en su sitio). El fragmento puede salir de su sitio original (no se oye dos veces) o quedarse también ahí y hacer
de recompensa al volver a oírse; se cambia con un botón. Tampoco vale un fragmento de lo primero que se oye después del
gancho. El que no cumple se descarta y esa versión empieza directamente en el vídeo.

**En los dos modos:**
- **Tipo de edición:** talking head (a pantalla completa), doble pantalla (arriba un vídeo, como tu pantalla o un b-roll,
  y abajo tú) u horizontal (entero, sin recortar, sobre un fondo negro
  de serie; puedes poner el color que quieras o difuminado).
- **Las versiones** van a Contenido (carpeta `Motor/<nombre>`); las validas o las eliminas desde el paso 5.
- Ya no hay panel lateral de cola: lo que validas va a la biblioteca, al Loop Engine (que lo programa) o lo programas
  tú. (La cola antigua sigue disponible por la API, `/api/motor/cola`.)

## Frases (Laboratorio → Frases)

**Tipos de mensaje en el chat.** Cada mensaje puede ser *Texto*, *Audio* (nota de voz con su duración y, si quieres, la transcripción debajo, como en WhatsApp) o *Foto* (con pie opcional y la opción *Difuminarla*, que la deja ilegible en la imagen final). La transcripción y el pie de foto van al caption como el resto de lo que dice la persona.

**Fondo del chat.** En Mensaje WhatsApp puedes subir una imagen (por ejemplo, una captura del fondo de tu WhatsApp) que tapa todo el fondo del chat, recortada al cuadrado desde el centro. Sin ella, salen los garabatos de siempre.

**Mandártelas por WhatsApp:** ver `docs/WHATSAPP.md`.

**Letras incluidas.** Las imágenes no usan las fuentes del ordenador: JARVIS lleva dentro Roboto (chats de WhatsApp) e Inter (posts estilo tweet y notas de iPhone), ambas con licencia SIL OFL 1.1 (`web/src/assets/fuentes/`). Así salen iguales en cualquier PC. Las imágenes ya validadas no cambian: edítalas y vuelve a validarlas para rehacerlas con la letra nueva.

Siete subsecciones: **Post Instagram** (frases estilo tweet), **Mensaje WhatsApp** (chats), **Notas iPhone**, **Carrusel**, **Comentarios IG**, **Recordatorios** y **Notion**. Cada una con su lista y sus botones; JARVIS recuerda en cuál estabas.

Todas las imágenes salen en **JPG** (la API de Instagram no acepta PNG). Las que se hicieron antes en PNG se pasan a JPG solas al publicarlas o programarlas en Instagram.

- **Carrusel**: de 2 a 10 láminas estilo tweet con tu cabecera. Al validar salen todas las imágenes en una pieza «carrusel», que en Instagram se publica como carrusel. Al Loop Engine y como reel de prueba va como un reel con las láminas seguidas (de 3 a 5 s cada una), porque el Loop Engine publica un archivo por pieza. Por WhatsApp te llegan todas.
- **Comentarios IG**: un hilo de comentarios en modo oscuro. Los tuyos salen con tu usuario, tu foto y tu verificado (los de Post Instagram); detrás de otro comentario, como respuesta con sangría. Caption: el primer comentario de otra persona, entre comillas, con su usuario.
- **Recordatorios**: una lista de Recordatorios de iPhone con su color. «[ ] » por hacer, «[x] » hecho y una línea que empieza por «— » es la nota del de arriba.
- **Notion**: icono, ruta, título, una propiedad (p. ej. «Estado: En marcha») y el texto con «## » encabezado, casillas, «- » viñetas, «1. » listas y «> » citas.
- **Mensaje WhatsApp, modo claro u oscuro**: cada chat elige su modo. El oscuro es el de WhatsApp (fondo casi negro, burbujas #202c33 y #005c4b, texto claro). Cada modo tiene su propio fondo: una imagen tuya o, sin ella, los garabatos (más marcados que antes). Con imagen, «Dibujos» la marca más (de tal cual a ×4) sin cambiar el color de fondo: las capturas del fondo de WhatsApp salen muy suaves.
- **Mensaje WhatsApp**: la foto de perfil de la persona se puede difuminar («Difuminar su foto»), para tapar a quién es en una conversación real.

Imágenes 1080×1350 con fondo negro estilo tweet: tu foto, tu nombre con el sello azul, tu usuario, el icono de Instagram y la frase.

- **Tu cabecera** (arriba en Laboratorio → Frases): foto, nombre, usuario, sello y el icono. Vale para las imágenes que hagas desde ese momento; las ya hechas no cambian.
- **Escribirla tú**: el cuadro de texto; deja una línea en blanco entre párrafos.
- **Sacarlas de un vídeo**: en la grabación del Motor, paso «Los vídeos», «Sacar frases del vídeo» (de 1 a 12). JARVIS las escribe con tu transcripción y quedan **por validar**.
- **Validar**: hace la imagen y la deja en la biblioteca (carpeta Frases) con el caption = la frase + tu cierre. Si editas una ya validada, vuelve a por validar y la imagen anterior se quita si no se había publicado.
- **Al Loop Engine**: las imágenes entran en el fondo como fotos (se publican con un audio del banco).
- **Como reels de prueba**: Instagram solo admite reels de prueba en vídeo, así que cada imagen se convierte en un reel 1080×1920 de los segundos de foto del Engine, con fondo difuminado y un audio del banco, y se programa como cualquier reel de prueba.
- La letra es Segoe UI, la de Windows: en tu PC sale igual que tu plantilla.
- **Ver en grande**: clic en cualquier imagen o vista previa; clic o Esc para cerrar.
- **A Instagram** (icono de Instagram en la imagen, o «A Instagram» con varias elegidas): la publica ya o la programa en el feed como post de imagen, con su caption. Con varias programadas, la primera a la hora que elijas y cada una de las demás una hora después.
- **Mandártela por WhatsApp** (icono de enviar): la primera vez te pide tu número (con el prefijo del país; se cambia en «WhatsApp: +…» junto a los botones). En el ordenador copia la imagen y abre tu chat en WhatsApp Web: la pegas (Ctrl+V) y la envías. En el móvil abre el menú de compartir. WhatsApp no deja que JARVIS la envíe solo sin su API de empresa.

### Notas de iPhone (Laboratorio → Frases → «Nueva nota»)

Imágenes 1080×1350 que imitan la app Notas del iPhone: barra de estado, «‹ Notas» y los iconos en amarillo, la fecha, el título en negrita y el texto.

- **Título** y **texto**: empieza una línea con «1. » para una lista numerada o con «- » para viñetas (con sangría, como en Notas); una línea vacía deja un espacio. Si no cabe, el texto se hace más pequeño.
- **Casillas**: «Añadir casilla» (o una línea que empiece por «[ ] ») pone el círculo de Notas; márcalas o desmárcalas en «Marcar las casillas» (o escribe «[x] »). Las marcadas salen en amarillo con el check.
- **Fecha de la nota** (por defecto, la de ahora) y **hora del móvil** (por defecto 9:41).
- Luego, como las frases: validar, editar, al Loop Engine o como reels de prueba. El caption es el título y el texto, más tu cierre.

### Chats estilo WhatsApp (Laboratorio → Frases → «Nuevo chat»)

Testimonios 1080×1080 con el fondo de WhatsApp: los mensajes de la persona a la izquierda (en blanco, con su nombre en naranja) y los tuyos a la derecha (en verde, con el doble check azul).

- **La persona**: su nombre y, si quieres, su foto. Sin foto sale un círculo naranja con la inicial del nombre.
- **Colores**: el de la persona (su círculo con la inicial y su nombre), el de sus burbujas y el de las tuyas, con muestras rápidas o cualquier otro. Si la burbuja es oscura, el texto sale en blanco. «Colores de WhatsApp» los devuelve a los de siempre.
- **Los mensajes**: cada uno es «Suyo» o «Tuyo», con su hora y, si quieres, reacciones (emojis). Añade los que quieras (hasta 12) con «Mensaje suyo» / «Mensaje tuyo» y ordénalos con las flechas. Los vacíos no salen. Si la conversación es larga, todo se hace más pequeño para que quepa.
- Se ve en directo mientras lo escribes. Luego, como las frases: validar, editar, al Loop Engine o como reels de prueba. El caption es lo que dice la persona entre comillas, su nombre y tu cierre.


## Loop Engine (pestaña Loop Engine)

Antes se llamaba «Rotación» y luego «Reel AI Engine» (por dentro, las rutas siguen siendo `/api/rotacion/*`). La
pestaña **Contenido** tiene el calendario y la biblioteca; **Loop Engine** tiene tres apartados: el mismo
**Calendario**, la **Publicación diaria** (lo que se describe en esta sección) y los **Reels de prueba**.

### Reels de prueba (Loop Engine → Reels de prueba)

- **Los que tienes en prueba**, publicados y programados, con sus métricas (visualizaciones, alcance, me gusta,
  comentarios, compartidos, guardados y tiempo medio de visionado; llegan con cada sincronización de Instagram).
  Se filtran (publicados / programados) y se ordenan (recientes, más vistos, más alcance).
- **Pasar al feed:** Meta no deja hacerlo por la API, así que el botón abre el reel en Instagram y lo compartes con tus
  seguidores desde la app. Los de prueba automática los pasa Instagram solo si funcionan.
- **Eliminar:** lo borra de Instagram (no se puede deshacer) y el vídeo vuelve a la biblioteca, sin fecha. Meta solo
  lo deja con el permiso `instagram_manage_contents`: si conectaste Instagram antes de esta versión, **vuelve a
  conectarlo** (Instagram → Conectar) y acepta el permiso para gestionar tu contenido. Con «Facebook Login para
  empresas» (`META_CONFIG_ID`), añade ese permiso a la configuración en Meta. Uno programado que aún no ha salido se
  **quita** de la programación (vuelve a la biblioteca).
- **Mandar a prueba:** eliges vídeos sin publicar ni programar (de la biblioteca o del Laboratorio, en el orden en
  que los marcas) y cómo salen: todos ahora o repartidos por días, a qué horas y quién los pasa al feed.

Un sistema para publicar muchos reels al día reciclando tu contenido, solo, sin nadie detrás.

- **Los contenedores del día** (lo primero que ves en el Engine; sustituyen a «Hoy / Mañana», que se ve en el
  calendario). Durante el día se va juntando lo que se programará en las **revisiones del día** («Revisiones del día» en
  Ajustes: 12:00, 17:00 y 23:00 por defecto; «Revisar ahora» hace una al momento). En cada revisión se traen las
  stories y se añaden a sus contenedores las stories de hoy, lo nuevo sin programar y lo publicado hoy; entre una y
  otra no entra nada nuevo, solo se quita lo que ya no vale (lo programado, lo borrado, las stories de otro día). A la
  hora de Ajustes («Programar cada día a las», 23:00 por defecto) se programa:
  - **Entrada** (no se ve como columna: es un paso interno): todo lo que llega. Las stories se traen en cada revisión; JARVIS mira cada una y decide si **sirve** (se
    entiende sola y vale otro día; le pone un nombre corto, que es el que verás en la biblioteca y el calendario), si
    **no sirve** (cuentas atrás, «hoy a las…», encuestas, reposts… → Residuos) o si **duda** (→ Pendiente). Lo que
    añades de la biblioteca o del Laboratorio entra en su contenedor en la siguiente revisión.
  - **Clasificados:** *Stories de hoy* (solo las publicadas en Instagram ese día: las de ayer y otros días no
    aparecen) y *Aún no han salido* (lo que has subido o se ha editado en el Laboratorio y aún no está programado ni ha
    salido nunca, tampoco publicado en Instagram o programado a mano en el calendario fuera del Engine: sale delante, apartando
    republicaciones; las versiones de un mismo vídeo del Laboratorio cuentan como uno solo, así que si una ya está
    programada o ha salido, ninguna aparece aquí; en los contenedores va siempre la versión que toca, en su orden: sin
    gancho · título 1, gancho 1 · título 1… con la marca «2/12 · Gancho 1 · título 1») y
    *Ya publicadas* (lo que se publica hoy: en cada revisión entra lo que ya ha salido en Instagram ese día, se
    publicara desde el Engine o desde el calendario y aunque su plan fuera de otro día, en el orden en que salió,
    para volver a programarse en el siguiente hueco libre; de un vídeo del Laboratorio con varias versiones no vuelve la
    misma, sino la siguiente que toca. Al día siguiente se vacía y se llena con lo de ese día; el resto de huecos
    libres los llena la programación con lo publicado hace más tiempo, con la mezcla y los turnos de clientes. Aquí
    se ve **todo** lo publicado ese día, esté o no en el Engine: lo de la biblioteca que no estaba en el Engine entra
    en él solo en cada revisión (también hay un botón para meterlo ya); debajo, en gris y solo para verlo, va lo que
    no se reprograma desde aquí, con la hora a la que salió y el motivo: «Ya vuelve: día y hora» si ya está
    programado otra vez (o la siguiente versión de su vídeo), en residuos, en pausa, o publicado fuera de JARVIS
    —con enlace a Instagram; súbelo a la biblioteca para que pueda volver—. Su nota dice cuántas han salido hoy en
    Instagram, para que cuadre con lo que ves allí). En cada uno puedes cambiar el orden (↑ ↓: lo de arriba sale antes), darle a una su día y su
    hora (🕒) o mandarla a Residuos (✕). Desde el fondo, «Al contenedor» mete una pieza concreta. La explicación de
    cada columna está en su título (pasa el ratón por encima).
  - **Publicación:** a la hora de programar, todo lo clasificado pasa aquí y se reparte en el calendario (primero lo
    que tiene tu hora; luego lo nuevo y las stories delante; lo publicado en los huecos libres), con el nombre de su
    reel. Lo que no cupo espera aquí, delante de todo, a la siguiente.
  - **Pendiente:** lo que JARVIS no sabe si sirve (con el motivo). Tú decides: «Sirve» o «A residuos».
  - **Residuos:** lo que no sirve o no quieres. No se programa; «Recuperar» lo devuelve y «Vaciar residuos» lo borra
    del Engine (las stories, también de la biblioteca, y no se vuelven a traer).
  - Cada 15 minutos, sin programar nada nuevo, el Engine marca lo pendiente para Instagram, mira la entrada y los
    clientes, arregla los días mal repartidos de hoy y mañana (solo esos dos: los vuelve a llenar al momento con lo
    mismo que tenían y con lo ya publicado; los de más adelante los arregla y rellena la programación de la noche) y
    quita de los contenedores lo que ya no vale (lo nuevo entra en las revisiones). Un día recién repartido se da por
    bueno tal como ha salido: si el fondo no da para alternar mejor los tipos, no se vacía una y otra vez.
  - Si a la hora de programar JARVIS estaba apagado (o el ordenador dormido), la programación se hace en cuanto
    vuelve a estar en marcha, aunque sea ya el día siguiente.
    **Programar ahora** hace al momento lo de la hora de programar.

- **El fondo:** lo que entra en el Engine. Cada noche entran solas las stories del día (se guardan también en la
  biblioteca, en `Stories/<fecha>`), y puedes añadir lo que ya tengas en la biblioteca («Añadir de la biblioteca»).
  Todo entra directo, sin clasificar: no hay tipos. Lo que no quieras que salga lo pausas o lo eliminas (las stories
  eliminadas no se vuelven a bajar). Lo que antes se quedaba «Por decidir» por su tipo entró en el Engine al actualizar.
- **Autopublicación:** el Engine es una cola que se publica sola. Programa por delante todo lo que cabe en los huecos
  libres (30 al día de 7:00 a 22:00 y 7 días por delante, se puede cambiar en Ajustes), sin esperar a la noche:
  **Programar ya** lo hace al momento y, con el Engine en marcha, lo repasa solo cada 15 minutos.
  En cada repaso vuelve a completar hoy y mañana con lo que ya se ha publicado (y con la versión que toque de los
  vídeos del Laboratorio), así que si un día se rehace y se queda corto porque no hay con qué llenarlo sin juntar
  clientes, se llena en cuanto sale lo de hoy, sin esperar a la programación de la noche.
  - Los huecos libres se llenan, por este orden, con lo que aún no ha salido nunca, las stories nuevas y lo ya publicado
    que lleva más tiempo sin salir. Cada pieza está una sola vez en la cola: cuando se publica, vuelve a programarse
    sola en el siguiente hueco libre, al final. Por eso la cola da para tantos días como piezas distintas hay en el
    fondo entre las publicaciones al día (las versiones de un mismo vídeo cuentan como una): con 300 piezas a 30 al
    día, unos 10 días, aunque en Ajustes pongas más días por delante (el Engine lo avisa arriba).
  - El objetivo del día cuenta también lo que ya ha salido o está programado ese día por otro lado; y si borras del
    calendario una publicación del Engine o la llevas a otro día, su hueco queda libre y se vuelve a llenar.
  - Lo nuevo (lo que añades, lo validado en el Laboratorio, las stories) se pone delante: ocupa el hueco de las
    republicaciones más cercanas (al menos 30 min por delante), que se retrasan al final de la cola. Lo nuevo ya
    programado no se mueve.
  - **Cada día lleva su mezcla:** JARVIS detecta solo qué vídeos son de **clientes hablando** (mira dos fotogramas, el
    título y su texto; las fotos nunca lo son, y lo que sabe de una versión del Laboratorio vale para todas). En un día
    nunca salen dos clientes seguidos ni más clientes que lo demás + 1. Si no hay bastante de lo demás, se reutiliza
    lo que no es de clientes (primero lo que no está en la cola y luego lo publicado hace más tiempo), pero nada sale
    dos veces el mismo día: si aun así falta, el día sale más corto antes que con clientes seguidos (el Engine avisa).
    **Los testimonios van por turnos de cliente:** al mirarlos, JARVIS apunta quién es cada cliente (nombre y apellido
    del título, el texto o la imagen). Un día nunca lleva dos testimonios del mismo cliente si hay otros, y sale primero
    el cliente que hace más tiempo que no sale; cuando han salido todos, vuelve a empezar con el siguiente vídeo de cada
    uno. El nombre se corrige en la pieza del fondo (el mismo nombre = la misma persona; sin nombre, cada vídeo cuenta
    como uno distinto; el que pones tú ya no lo cambia JARVIS). Los días con un cliente repetido se rehacen solos.
    **El título manda:** el fondo y el plan enseñan el título que tiene la pieza en la biblioteca. Si le cambias el
    título (p. ej. le pones el nombre del cliente), en la siguiente vuelta JARVIS vuelve a mirar ese vídeo (y sus
    versiones) y usa el nombre del título; lo que marcaste tú a mano se respeta. Al actualizar, lo ya mirado cuyo
    título se cambió después de entrar en el Engine se vuelve a mirar una vez. Si JARVIS dice que es un cliente pero no
    sabe quién, y el título lleva el nombre de un cliente que ya conoce, es esa persona.
    **«Nombre - tema» es un cliente:** si el mismo nombre va delante de un guion en dos o más títulos (p. ej. «Rober -
    Beneficio personal» y «Rober - Antes y después»), son testimonios de Rober aunque JARVIS no lo haya visto (lo que
    marcaste tú a mano se respeta; palabras como «Reflexión - …» o «Tips - …» no cuentan como nombres). **Nunca salen
    dos testimonios de la misma persona el mismo día**: si no hay bastantes clientes distintos, ese día sale otra cosa.
    Los días que ya estaban mal se rehacen al empezar cada vuelta, sin esperar a que JARVIS termine de mirar.
    **Los tipos se alternan:** cada pieza tiene un tipo (testimonio de cliente, reflexión, pantallazo de éxito, tú
    hablando u otro). JARVIS lo pone solo al mirarla (las stories, al entrar), y lo cambias tú en la pieza del fondo o
    desde el calendario. Cada día se reparte entre los tipos por turnos (uno de cada antes de repetir; los testimonios,
    como mucho lo que les toca) y nunca van dos del mismo tipo seguidos; los días que no cumplen se rehacen solos. En
    «El fondo» ves cuántas piezas hay de cada tipo, y en el calendario cada publicación lleva una marca con su color.
    **En el calendario** cada publicación del Engine se llama como su reel (el título de la biblioteca; si lo cambias
    allí, se cambia también en lo programado, salvo que le hayas puesto tú otro título en el calendario). Las de
    clientes llevan una marca verde con las iniciales del cliente. Al abrir una, las flechas ‹ › de arriba (o Alt + ← / →)
    pasan a la publicación anterior o siguiente sin cerrar la ventana, y desde ahí puedes corregir «Cliente hablando» y
    el nombre. Los días mal repartidos se rehacen todos en cada vuelta, también mientras JARVIS mira vídeos (esos días se
    vuelven a llenar al terminar). Si JARVIS no puede mirar los vídeos, el Engine lo avisa con el motivo.
    Los clientes que no caben esperan, delante, al siguiente día con hueco. Mientras JARVIS tiene vídeos por mirar, los
    que no ha mirado cuentan como posibles clientes y solo se preparan hoy y mañana (así termina antes de mirar). Si JARVIS se equivoca, en el fondo pulsas
    «Cliente hablando» / «No es cliente» en la pieza y ya no lo cambia. Los días ya programados que tenían clientes
    juntos se rehacen solos (lo que aún no ha salido y está al menos a 30 min).
  - Fotos y vídeos también se alternan.
- **Cada noche** (a las 23:00, se puede cambiar) trae las stories y las pone delante en la cola.
- **Las versiones del Laboratorio** (el mismo vídeo con otros ganchos y títulos) no salen todas de golpe: cuentan como
  una sola pieza y en cada vuelta al fondo sale la siguiente, en este orden: sin gancho · título 1, gancho 1 · título 1,
  gancho 2 · título 1… y, al acabar los ganchos, lo mismo con el título 2. Al terminar todas, vuelve a empezar. Cada
  corte de una grabación va por su cuenta.
- **Caption:** uno nuevo para cada publicación (JARVIS mira la foto, o un fotograma del vídeo, junto con su texto
  y lo que se dice, y lo escribe con tu voz), y debajo tu
  cierre fijo (Ajustes → Cierre del caption).
- **Audio:** las fotos salen como un vídeo de 7 s. Las fotos llevan un audio de tu banco (van rotando); los vídeos
  mantienen su sonido y solo llevan uno del banco si no tienen audio. Por la API no se puede usar la música
  de Instagram: sube audios propios o libres de derechos.
- Si algo se programó cuando aún no se podía publicar (p. ej. faltaba Supabase), se queda esperando y el Engine lo
  avisa arriba; en cuanto se arregla, lo marca solo para salir en Instagram en la siguiente vuelta (o al pulsar
  «Programar ya»). Lo que ya pasó de hora no se publica tarde.
- JARVIS las publica solo a su hora. Ves el plan de hoy y de mañana con su estado, el cupo de publicaciones de Meta y lo
  último que ha hecho. Con «En pausa» no prepara días nuevos (lo ya programado sigue saliendo).
- Si antes lo hacía otro asistente (p. ej. Grok), quítale esa tarea antes de ponerla en marcha para no publicar dos
  veces.
- **Aprender de los resultados** (Ajustes, encendido por defecto): mide cada publicación del Engine 24 h después de
  salir, con las reproducciones que trae Instagram. Cada pieza del fondo tiene su media (de sus últimas 5 salidas) frente
  a la mediana del fondo:
  - las que van ×1,3 o más («van muy bien») salen siempre, justo después de lo nuevo;
  - las que van ×0,6 o menos, medidas al menos 2 veces («flojas»), descansan 3 días entre salida y salida (si no hay
    con qué llenar el día, salen igual);
  - las mejores piezas van a las franjas horarias que mejor funcionan en tu cuenta (últimos 30 días), sin dejar de
    alternar clientes, fotos y vídeos.
  Hasta que no hay 10 publicaciones medidas no cambia nada. El cuadro «Lo que va aprendiendo» enseña cuántas van muy
  bien, cuántas son flojas (y cuántas descansan), las que aún no se han medido y la mejor hora; al pulsar se ven cuáles
  son. Apagado, se republica todo cada día como antes.

### El panel de control (arriba del todo en Loop Engine)

Cuenta todo lo que sale en tu Instagram, lo programe el Engine, Grok o tú (lo que JARVIS ve al sincronizar Instagram,
más lo que ha publicado él y aún no ha llegado en la sincronización):

- **Publicadas hoy** frente a las del día, cuántas quedan por salir, la próxima y las que han fallado.
- **Este mes** frente al objetivo (por defecto, las del día × los días del mes; se cambia en Ajustes → Objetivo del
  mes), si vas por delante o por detrás del ritmo y en cuánto acabarías siguiendo así.
- **Media de reproducciones** del mes frente al mes pasado y los últimos 7 días frente a los 7 anteriores. No cuenta lo
  publicado hace menos de 24 h, que aún está subiendo.
- **Reproducciones del mes**, **mañana** (cuántas hay ya programadas y cuántas faltan), seguidores nuevos, historias y
  el cupo de publicaciones de Meta.
- **Pulso diario** de los últimos 14 días, **las mejores horas** (media de reproducciones según la hora a la que salió),
  **lo que más se ha visto** del mes y, si algo ha fallado hoy, la lista con su motivo y el botón «Reintentar»; si no, las
  más flojas (candidatas a sacar del Engine o a cambiarles el gancho).
- Las métricas se actualizan con la sincronización de Instagram (cada 6 h) o con «Actualizar métricas».

## Inicio: el panel con lo imprescindible

La primera pestaña de The Content Office es un panel con lo más importante de todo el sistema, que se actualiza solo
cada minuto:

- **Avisos** arriba, solo si hay algo que atender: Instagram caducado o sin conectar, publicaciones que han fallado hoy,
  mañana incompleto (a partir del mediodía), el cupo de Meta casi lleno, una sincronización fallida o Meta Ads sin responder.
- **Cuatro tarjetas grandes**: publicadas hoy (frente al objetivo diario), este mes (frente al objetivo mensual, con la
  marca de dónde deberías ir), la media de reproducciones (y el cambio frente al mes pasado) y los seguidores (con los nuevos del mes).
- **Lo próximo que sale** en Instagram y **cómo está todo**: Instagram, el Loop Engine, el último acceso de Grok, si
  JARVIS está trabajando y los recordatorios de hoy.
- **Publicaciones de los últimos 14 días**, **Meta Ads de los últimos 7 días** (gasto, clics, CTR, CPC y la campaña que más
  gasta) y **lo más visto del mes**.

Todo sale de `GET /api/inicio/panel` (y `GET /api/inicio/ads` para Meta Ads). Las secciones están en la barra de la
izquierda; en el móvil, arriba, detrás del botón de menú.
