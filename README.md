# JARVIS de contenido

Sistema operativo de IA para creadores de contenido, para **Windows**. Dashboard local con voz, memoria en Obsidian, Claude Code como motor y Hermes por Telegram para usarlo desde el móvil.

> Estado: **fase 12**. Todo gira alrededor de la **pieza de contenido**: de la idea al calendario, con su estrategia (pilar, objetivo, gancho y CTA), lo que sale de ella y sus versiones para otras redes. Pestañas: **Inicio** (tu día: tu semana con los huecos, tu ritmo y los días que tienes cubiertos, qué se publica hoy y lo que falta producir, además de tareas y recordatorios), **Tareas**, **Contenido** (calendario único, lista, biblioteca, banco de ideas y pipeline), **Laboratorio** (el Motor de reels: graba una vez y publica todo el mes), **Notas**, **Chat**, **Skills** (6 flujos completos y 22 skills útiles), **Instagram**, **Competencia**, **Meta Ads** y **Apps** (Hermes por Telegram), además del MCP `jarvis` que comparten Claude Code y Hermes y el instalador de un solo prompt.

## Instalar (Windows)

**Con un solo prompt**: abre Claude Code y pega el prompt de **[INSTALAR-JARVIS.md](INSTALAR-JARVIS.md)**. Lo instala todo, te guía con las claves (sin pasarlas por el chat), Instagram y Telegram, y revisa que funciona.

**A mano**: [docs/INSTALACION-WINDOWS.md](docs/INSTALACION-WINDOWS.md). En resumen:

```powershell
git clone https://github.com/holaautomatiapro-hub/jarvis-contenido.git JARVIS
cd JARVIS
powershell -ExecutionPolicy Bypass -File instalar.ps1   # instala, crea el vault y deja JARVIS arrancando con Windows
npm run claves                                           # tus claves, una a una
powershell -ExecutionPolicy Bypass -File instalar.ps1 -Reiniciar
npm run doctor                                           # qué está listo y qué falta
```

Después, ábrelo con el acceso directo **JARVIS** del escritorio o en http://localhost:3333. `iniciar-jarvis.bat` lo abre con la ventana visible, útil para ver errores.

**Modo claro u oscuro y tu color**: el botón de la paleta, arriba a la derecha. Eliges oscuro, claro o el del sistema, y cambias el azul por cualquier color (de la lista, con el selector o con su código hex).

## Inicio: tu día

- **Tu semana**: los 7 días con lo que sale cada uno. Un día en que publicas sin nada programado es un **hueco**: pulsa «Hueco · tapar» y elige una pieza de la biblioteca que aún no tiene día. Arriba ves **hasta cuándo tienes cubierto** (días de publicación seguidos con algo programado).
- **Tu ritmo**: en «Ritmo» pones cuántas piezas de cada tipo quieres a la semana (p. ej. 4 reels, 2 carruseles, 5 stories) y qué días publicas. Las barras enseñan lo publicado (verde) y lo programado (azul) frente a tu objetivo.
- **Hoy se publica**: copia el caption (o el texto de la versión para otra red), descarga los archivos y márcala como publicada sin salir de Inicio. Lo que Instagram publica solo no hace falta marcarlo.
- **Por producir**: lo que tiene día en las próximas dos semanas y aún no está listo, con lo urgente (2 días o menos) en rojo.
- Los contadores: lo publicado esta semana, lo programado en 7 días, lo listo sin fecha y las ideas en el banco.
- Hermes usa lo mismo (`mi_semana`) en el plan diario de las 8:45 y en la planificación del domingo. Ojo: si ya tenías Hermes configurado, sus tareas programadas siguen con el texto anterior (Configurar Hermes no toca las que ya existen). Para usar el nuevo, borra en Hermes `jarvis-plan-diario` y `jarvis-semana-domingo` (`hermes cron list` las enseña) y vuelve a pulsar **Configurar Hermes** en Apps.

## Un solo chat para todo

Ya no hace falta un chat de Claude Code para cada cosa. Abre `claude` dentro de tu vault (o usa la pestaña **Chat**) y pide lo que quieras; para cada trabajo hay una skill de flujo completo que va de principio a fin y lo deja en la biblioteca, con su estrategia y con día:

| Antes (un chat para cada cosa) | Ahora, en el mismo chat | Skill |
| --- | --- | --- |
| Carruseles y stories | «Hazme un carrusel sobre…» | `flujo-carrusel-stories` |
| Lead magnets | «Hazme un checklist para regalar» | `flujo-lead-magnet` |

- El diseño lo hace el propio chat con tu sistema de diseño. Las imágenes y los lead magnets los hace el **Laboratorio** del dashboard: el chat le pasa el encargo, te enseña lo que se para a revisar y le pasa tu respuesta. Nunca da el visto bueno por ti.
- JARVIS tiene que estar abierto (el Laboratorio vive en el dashboard). Publicar un lead magnet sigue siendo un botón tuyo (Contenido → Lead magnets).
- Herramientas del MCP: `laboratorio_estado`, `laboratorio_subir`, `laboratorio_encargar`, `laboratorio_chat`, `laboratorio_responder`, `asignar_leadmagnet` y `exportar_diseno`.

## Resultados: qué te funciona

- **Cada pieza unida a su publicación de Instagram** (con Facebook y Windsor a la vez no se duplica nada: comparten el id de Instagram). JARVIS las une solo cuando está claro: las que publica él, por el enlace de Instagram puesto en «URL del vídeo», por el caption (aunque lleve negritas) o, si no hay duda, por el día y el formato. Lo que une pasa a *Publicado*. Las que no, desde la ficha: «Elegir su publicación» (o «No está en Instagram», y no se vuelve a unir sola).
- **En la ficha**: alcance, visualizaciones, guardados, compartidos, comentarios e interacción, frente a la media de su formato. En la **Lista**, el alcance de cada pieza.
- **Instagram → Qué me funciona**: por pilar, objetivo, formato y CTA (alcance medio, frente a tu media, interacción y guardados + compartidos por cada 1.000 personas), los mejores y peores ganchos y unas conclusiones en una frase. Solo saca conclusiones con 3 piezas o más por grupo. Todo son datos: no inventa.
- **Informe semanal** en `07-Diario` cada lunes, solo (aunque Instagram no esté conectado, con lo publicado): números frente a la semana anterior, ritmo, días sin publicar, lo mejor y lo peor, qué te funciona y los huecos y lo que falta producir de la semana que empieza. También a mano, con «Informe de la semana pasada».
- Por el MCP: `que_me_funciona`, `resultados_pieza` e `informe_semanal`.

## Tareas (pestaña Tareas)

- Cada tarea tiene **título, descripción, prioridad** (alta, media o baja), **estado** (sin empezar, en proceso o terminada) y **fecha de finalización**: un día concreto, una semana o un mes (o sin fecha).
- **Tablero** con las tres columnas (arrastra las tarjetas para cambiar el estado) o **Lista**. Pulsa una tarea para verla, **modificarla** o **eliminarla**.
- **Filtros** por estado, prioridad y fecha (atrasadas, hoy, esta semana, el mes que viene, sin fecha o entre dos fechas) y buscador. Los contadores de arriba también filtran.
- Por Telegram: "añade para esta semana, prioridad alta: grabar el reel de rutinas".

## Contenido y Loop Engine

**Contenido** tiene el **Calendario** y la **Biblioteca**. **Loop Engine** (tu contenido reciclado en bucle) tiene el
mismo **Calendario**, la **Publicación diaria** y los **Reels de prueba** (los que tienes en prueba con sus métricas,
pasarlos al feed, borrarlos y mandar más). Detalle en [docs/INSTAGRAM.md](docs/INSTAGRAM.md).

- **Calendario** del mes: arrastra las piezas de un día a otro, doble clic (o **+**) en un día para crear una, y **De la biblioteca** para programar algo que ya tienes.
- **Lista**: próximos, sin fecha y anteriores, con buscador y filtros por tipo, estado, **pilar** y **objetivo**.
- **Biblioteca**: lo que tiene archivos o está en marcha y aún no tiene día (también lo que guardabas en reserva). Arrastra vídeos, fotos o **carpetas enteras** (eliges si son un carrusel, stories o piezas sueltas), ordénalas en carpetas y **subcarpetas** (dentro de una carpeta, «+ Subcarpeta»; al borrar una, sus piezas suben a la de arriba), junta varias en un carrusel y **Programa** cada una.
- **Engine**: cada noche trae tus stories del día y las pone delante en la cola; todo lo del fondo va sin clasificar (el caption lo escribe JARVIS mirando la foto o un fotograma). Cada día lleva su mezcla: JARVIS detecta solo los vídeos de clientes hablando y nunca salen dos seguidos ni más que lo demás + 1; si falta de lo demás, reutiliza lo publicado hace más tiempo (nunca dos veces el mismo día) y los días ya programados con clientes juntos se rehacen solos. El Engine es una **cola que se publica sola**: programa ya todos los huecos libres (7 días por delante, se cambia en Ajustes; «Programar ya» lo hace al momento y, en marcha, lo repasa cada 15 minutos), lo que se publica vuelve a programarse solo al final de la cola y lo nuevo se pone delante, retrasando las republicaciones. Los huecos se llenan con lo que aún no ha salido, las stories nuevas y lo publicado que lleva más tiempo sin salir; las versiones de un vídeo del Laboratorio salen todas, en orden (sin gancho · título 1, gancho 1 · título 1… y luego el título 2), como mucho una cada 3 días por vídeo; cuando han salido todas, vuelven a salir de una en una por vuelta. Lo que no quieras que salga lo pausas o lo eliminas; las stories eliminadas no se vuelven a bajar. El objetivo diario cuenta todo lo que sale en Instagram ese día (Engine, Grok o tú). Su panel enseña lo publicado hoy y este mes, los **días completos por delante** y las historias del mes.
- **Manychat** (con Zernio): automatizaciones de Instagram (comentan una palabra en tu publicación o responden a una story y les llega un mensaje privado con tu recurso, diseñado en un tablero de bloques, con «sígueme primero», preguntas, pausa, duplicar, «la siguiente publicación» y embudo), bandeja de entrada para responder, contactos con ficha y descarga en CSV, plantillas y bloqueos por usuario (docs/INSTAGRAM.md).
- **Pipeline**: el tablero por fases (de serie idea → guion → grabar → editar → listo → publicado). Con **Editar fases** añades, renombras, ordenas o borras fases; Idea, Listo y Publicado se renombran pero no se borran.
- La ficha de cada pieza guarda tipo, estado, fecha y hora, objetivo (atraer, nutrir o convertir), caption, lead magnet y sus archivos (el pilar, el gancho y el CTA los apunta JARVIS por detrás para saber qué te funciona). Tiene tres botones: **Generar portada**, **Generar lead magnet** (le das unas instrucciones y JARVIS lo hace para esa pieza; luego lo publicas en Laboratorio → Lead magnets y el enlace va solo a la pieza) y **Generar vídeo** si son fotos o **Generar imagen** si son vídeos (si sale de un diseño, se vuelve a exportar desde él; si no, cada foto pasa a un vídeo corto o de cada vídeo se saca un fotograma). La otra versión se ve antes y solo cambia la pieza si pulsas «Usar esta versión».
- **De dónde sale**: una pieza puede salir de otra (el clip de un vídeo largo, el carrusel de un reel) o de un trabajo del Laboratorio. La ficha lo enseña, lista lo que ha salido de ella y tiene «+ Sacar otra pieza de esta».
- **Generar portada** (en la ficha de la pieza): tus plantillas son tus propias portadas de referencia (de serie, **Carrusel** 4:5 y **Testimonio** 9:16; sube su imagen una vez y añade las que quieras). Pones el título, lo que quieras distinto (p. ej. «fondo blanco con letras negras») y, si quieres, una foto: JARVIS copia el diseño de la referencia y solo cambia lo que pidas. Se añade sola: en un reel queda como su portada (se manda a Instagram al publicar); en un carrusel o un post, como primera imagen.
- **Al elegir qué publicar** en el calendario, navegas por las carpetas y subcarpetas de la biblioteca.
- **Publicar en Instagram** (con Instagram conectado con Facebook): marca «Publicar sola en Instagram» y se publica a su hora como foto, reel, carrusel o story, o pulsa «Publicar ahora». Solo lo activas tú desde el dashboard (Hermes y Claude Code no pueden) y JARVIS tiene que estar abierto. Se programa desde **Programar** (biblioteca o calendario). Guía: [docs/INSTAGRAM.md](docs/INSTAGRAM.md#publicar-en-instagram-desde-jarvis).

## Laboratorio (pestaña Laboratorio)

- **Replicar**: pega el enlace de un post, carrusel o reel de **cualquier cuenta profesional** y JARVIS lo trae (slides, caption y, si es un reel, su transcripción; si Instagram no da el vídeo, lo descargas y lo subes). Eliges qué quieres (carrusel, stories, reel o post), le dices lo que quieras cambiar y escribe **tu versión**: la misma estructura con tu voz, tus ejemplos y tu oferta, sin frases suyas. Los carruseles y stories salen **diseñados con tu sistema de diseño** y en la biblioteca, unidos a su pieza; los reels, con su guion en `02-Guiones` listo para grabar. También desde el Chat: pega el enlace y dile qué quieres (skill `flujo-replicar`).
- **Diseño**: elige un guion y una plantilla de **tu sistema de diseño** y Claude te prepara el carrusel o las stories. Mientras lo diseña ves una **barra de progreso** con el paso en el que va, lo que lleva, lo que le queda (según lo que tardaron los anteriores) y cuándo dio la última señal, y lo puedes **parar**. JARVIS revisa que nada se salga ni se pise, lo ajustas en el chat y lo exportas a la biblioteca en **JPG o vídeo MP4** (7 s por diapositiva) para programarlo o publicarlo. Tu sistema (marca, fuentes, plantillas y ejemplos) se importa en un .zip y se queda en tu vault. Guía: [docs/DISENO.md](docs/DISENO.md).
- **Lo que JARVIS ha aprendido de ti** (arriba en Diseño): cuando corriges un carrusel o un texto y es un gusto tuyo (no solo de esa pieza), JARVIS lo apunta y lo tiene en cuenta en todo lo que hace después (Diseño, Replicar, el Chat y los guiones). Lo ves, lo cambias, lo quitas o añades reglas a mano.
- **Solo se rehace lo que cambia**: si Claude cambia una diapositiva, solo se vuelve a dibujar esa; y al exportar, solo se sacan las que han cambiado desde la última vez (marcadas como «cambiada») y se sustituyen en la pieza de la biblioteca. Con el ✓ de cada diapositiva eliges tú cuáles volver a exportar.
- Los **vídeos de la biblioteca** (MP4 del móvil o grabaciones de pantalla) se pueden poner dentro de un diseño: JARVIS los convierte solo para dibujarlos.
- **Motor de reels** (Laboratorio): de una grabación, muchas versiones para reels de prueba (hooks × cuerpos, o un vídeo con muchos títulos: eliges cuántos y si son los mismos en cada gancho, los editas, añades o quitas con vista previa, y los ganchos los eliges en tu transcripción o con IA; en 5 pasos en pestañas, con subtítulos con tu tipografía, colores y movimiento). Cada grabación se guarda; cada vídeo se descarga, se edita, se elimina o se valida y va a la biblioteca, al Loop Engine o lo programas tú (feed o reel de prueba). Guía: [docs/INSTAGRAM.md](docs/INSTAGRAM.md).
- **Frases** (Laboratorio → Frases): imágenes 1080×1350 estilo tweet con tu foto, nombre y usuario. Escribes la frase o JARVIS te saca varias de un vídeo del Motor; las editas, las validas y se hacen las imágenes, que van a la biblioteca, al Loop Engine o, convertidas en reel corto con audio, a reels de prueba. También **chats estilo WhatsApp** (1080×1080) para testimonios: nombre y foto (o la inicial) de la persona, sus mensajes y los tuyos con su hora. Y **notas de iPhone** (1080×1350): título, texto con listas, fecha y hora.
- **Lead magnets**: guías, checklists, tests y generadores en una **página web** con tu sistema de diseño. JARVIS los escribe con tu voz, los revisa a 375 px y tú los **publicas** con un clic: en **tu dominio** (cada uno a su carpeta de tu repositorio de GitHub, y Vercel lo publica solo: `recursos.tudominio.com/<nombre>/`) o directamente en un proyecto de Vercel. El enlace se copia o se pone solo en la pieza que lo anuncia.
- **Imágenes**: con **Higgsfield** (tu cuenta y tus créditos), imágenes para tus diseños, **fotos contigo** (tu personaje entrenado con tus fotos), **B-roll** y animar una imagen. JARVIS mira el coste antes de generar y lo deja listo para pasar a la biblioteca.
- **Captions**: botón **B** para negrita que se ve en Instagram, selector de **emojis** y **Crear con IA** (JARVIS lo escribe con tu voz a partir de la transcripción del reel o de lo que dicen las slides del carrusel) al crear o programar un post.

## JARVIS en un VPS (24 h)

¿Quieres que publique y conteste por Telegram con el PC apagado? Instálalo en un VPS Linux y ábrelo desde tu PC o tu móvil por una red privada (Tailscale): **[docs/VPS.md](docs/VPS.md)**. `npm run exportar` y `npm run importar-copia` pasan todos tus datos de un equipo a otro.

## Hablar con JARVIS (pestaña Chat)

Necesitas **Claude Code** instalado y con tu sesión iniciada: abre una terminal, ejecuta `claude` una vez y entra con tu cuenta (Pro o Max). JARVIS lo usa en segundo plano, dentro de tu vault, así que lee `CLAUDE.md` y tiene el MCP `jarvis` conectado.

- **Modelo**: Normal (Sonnet, por defecto), Rápido (Haiku) o A fondo (Opus). Diseño y Laboratorio usan siempre Opus.
- **Adjuntar fotos y vídeos** (clip, arrastrar o pegar), en todos los chats: JARVIS ve la foto o unos fotogramas del vídeo, lee lo que se dice (con `ELEVENLABS_API_KEY`) y tiene su enlace por si lo quieres dentro de un diseño. Por ejemplo, en Diseño: «usa este vídeo en la portada».
- **Dictar**: el micro usa el reconocimiento de voz de Chrome o Edge (es-ES). **En voz alta**: con `ELEVENLABS_API_KEY` y `ELEVENLABS_VOICE_ID` en `.env` lee las respuestas con ElevenLabs; sin ellas, con la voz del navegador.
- JARVIS puede leer y escribir notas del vault y buscar en la web, pero **no puede ejecutar comandos** en tu PC (Bash está desactivado).

## Skills de contenido (pestaña Skills)

28 skills, pocas y buenas: 6 flujos completos y 22 para tareas sueltas (ganchos, guiones, carruseles, historias, formatos, ideas, reescritura, CTA, métricas, competencia y Meta Ads). Las de análisis trabajan con tus datos reales del MCP (`metricas_instagram`, `competencia_mejores`…). Viven en tu vault, en `.claude/skills/<nombre>/SKILL.md` (formato abierto de agentskills.io, que entienden Claude Code y Hermes).

- **Chat para guiones**: antes de escribir lee `_voz.md` y busca en tus transcripciones e ideas, y te dice de qué nota sale cada idea. Con "Guardar en el vault" lo guarda en `02-Guiones` y mueve la pieza a Guion.
- **Usar**: cualquier skill se lanza desde su botón y se completa en el chat.
- **Tus propias skills**: crea una carpeta con su `SKILL.md` en `.claude/skills/` y aparece en "Otras" con la etiqueta "tuya". Si editas una skill de JARVIS, tus cambios se respetan: las actualizaciones solo añaden skills nuevas. Las que JARVIS ya no trae se apartan a `.claude/skills-archivadas/` (no se borran: para recuperar una, muévela de vuelta a `.claude/skills/`).
- **Perfil de voz**: la skill `perfil-de-voz` escribe `_voz.md` a partir de `03-Transcripciones`. Las transcripciones llegarán solas al conectar Instagram (fase 5).
- Para editar el catálogo base: `skills/catalogo.js` y `npm run skills`.

## Instagram (pestaña Instagram)

Conecta tu cuenta siguiendo **[docs/INSTAGRAM.md](docs/INSTAGRAM.md)**: con una app de Meta en modo desarrollo (sin revisión) o, más fácil, con **Windsor.ai** (`WINDSOR_API_KEY` con `npm run claves`). Hasta entonces verás datos de ejemplo.

- **Rendimiento de la cuenta**: alcance, visualizaciones, interacción, seguidores, guardados y compartidos frente al periodo anterior; evolución diaria; distribución por formato; y los temas, ganchos y formatos que mejor funcionan.
- **Análisis de contenido**: cada pieza con sus métricas, su tema y su alcance frente a tu media. Se puede ordenar y buscar.
- Con Windsor, además, **todas las métricas de la cuenta** día a día (visitas al perfil, clics en la web, cuentas que interactúan, impresiones…) y las de tus **historias**.
- Cada 6 horas JARVIS **sincroniza**, **transcribe tus reels** en `03-Transcripciones` (con ElevenLabs), **clasifica los temas** y, con 5 transcripciones o más, **crea tu perfil de voz**.
- Por MCP (Claude Code y Hermes) pregunta con `metricas_instagram`: "¿qué contenido funcionó mejor este mes?".

## Competencia (pestaña Competencia)

Los perfiles iniciales salen de `COMPETIDORES` en `.env` (usuarios separados por comas); después se añaden y quitan desde la pestaña. Necesita Instagram conectado: la API oficial (Business Discovery) solo deja ver **perfiles profesionales públicos** y da texto, likes, comentarios, formato y fecha. **No da su alcance** ni sus vídeos.

- Calculado al momento: **mejores ganchos** por engagement (interacciones / seguidores), **formatos ganadores** y **frecuencia** de publicación.
- Con **Analizar con JARVIS** (y solo cada semana): **temas que más funcionan**, **patrones** e **ideas adaptadas a tu negocio**, guardados también como nota en `04-Competencia`. Cada idea se guarda en tu pipeline con un clic.
- Mientras no haya datos reales verás un ejemplo con perfiles **ficticios**: JARVIS nunca inventa datos de cuentas reales.

## Meta Ads (pestaña Meta Ads)

Guía: **[docs/META-ADS.md](docs/META-ADS.md)**. Usa la conexión de Instagram; solo falta elegir la cuenta publicitaria (y verificar tu identidad en Meta para la Ad Library).

- **Asistente en chat**: gasto, CTR, CPC y resultados por campaña; qué reel impulsar; ángulos de la competencia.
- **Ad Library** de tus competidores: los anuncios que más tiempo llevan activos (los que les funcionan).
- **Contenido orgánico para impulsar**: tus piezas que se guardan, comparten e interactúan más que tu media.
- **Campañas**: JARVIS solo propone borradores. Tú pulsas **Crear en pausa** y la activas tú en el Administrador de anuncios. Ninguna herramienta de JARVIS puede crear ni activar campañas, el código bloquea cualquier cosa que no esté en pausa y hay un tope de presupuesto diario (`ADS_PRESUPUESTO_MAX_DIA`).

## Trabajando en… (barra de arriba)

Mientras JARVIS hace algo (un diseño, una portada, el chat, el Laboratorio, una actualización), arriba sale **Trabajando** con lo que está haciendo, cuánto lleva y cómo va. Puedes irte a otra pestaña o cerrar la ventana: sigue trabajando, y al terminar sale en «Hecho hace poco». Pulsando cada trabajo vas a donde está. Las **portadas** de una pieza ya guardada se añaden solas a la pieza al terminar («Seguir en segundo plano»).

## Actualizar JARVIS (pestaña Apps)

Arriba en Apps: **Buscar actualizaciones** mira en GitHub qué cambios nuevos hay y los lista. En el VPS, **Actualizar ahora** ejecuta el instalador por ti (descarga, prepara y reinicia; tarda unos minutos y la página se corta un momento al reiniciar). En el PC con Windows te dice qué ejecutar.

## Hermes por Telegram (pestaña Apps)

Guía paso a paso: **[docs/HERMES.md](docs/HERMES.md)**. Hermes es JARVIS en el móvil: le escribes o le mandas notas de voz por Telegram y usa la misma memoria, skills y datos que el dashboard.

- **Configurar Hermes** (en Apps, o `npm run hermes`) copia la personalidad (`hermes/SOUL.md`), conecta el MCP `jarvis`, añade las skills del vault, pone la hora de Madrid y crea 4 tareas programadas: plan del día (8:45), informe del lunes (9:10), competencia del jueves (9:40) y planificación del domingo (18:50).
- La pestaña Apps enseña qué falta por configurar, si el bot está en marcha, las próximas ejecuciones y lo último que ha llegado por Telegram.
- Hermes necesita su propio modelo (API key de Anthropic u OpenRouter, con coste aparte): no puede usar la suscripción de Claude Pro.

## Dónde se guardan tus datos

- **Notas, ideas y guiones**: en tu vault de Obsidian, por defecto `Documentos\JARVIS-Vault`. Se crea solo la primera vez que arrancas JARVIS. Ábrelo en Obsidian con "Abrir carpeta como vault". Puedes cambiar la ruta con `VAULT_PATH` en `.env`.
- **Tareas, pipeline, actividad, métricas de Instagram y la conexión con Meta**: en `data\jarvis.db` (SQLite), dentro de la carpeta de JARVIS. No la compartas: contiene el token de tu página.
- **Vídeos y fotos de la pestaña Contenido**: en `data\contenido\`, también en tu PC. Solo se ven desde el dashboard.
- **Tu sistema de diseño**: en el vault, en `_diseno\`. Las vistas previas de los diseños, en `.jarvis\disenos\` dentro del vault.

Los contadores de Inicio son siempre reales (empiezan en cero).

## MCP `jarvis` (puente con Claude Code y Hermes)

`mcp/jarvis-mcp.js` da acceso a la memoria y al pipeline: `capturar_idea`, `crear_nota`, `buscar_notas`, `leer_nota`, `editar_nota`, `borrar_nota`, `listar_notas`, `crear_pieza` y `mover_pieza` (con pilar, objetivo, gancho, CTA y de qué pieza sale), `ver_pilares`, `mi_semana` (huecos, ritmo, días cubiertos y lo que falta producir), `que_me_funciona`, `resultados_pieza`, `informe_semanal`, `listar_pipeline`, `anadir_tarea`, `actualizar_tarea`, `completar_tarea`, `listar_tareas`, `borrar_tarea`, `tareas_de_hoy`, `resumen_del_dia` y los recordatorios diarios (`crear_recordatorio`, `recordatorios_de_hoy`, `marcar_recordatorio`…), además de las de Instagram, competencia, Meta Ads, otras redes (`guardar_versiones`, `versiones_de_pieza`, `calendario_publicaciones` —piezas y versiones juntas—, `programar_version`) y diseño (`ver_kit_diseno`, `leer_archivo_kit`, `listar_medios`, `listar_disenos`, `ver_diseno`, `crear_diseno`, `guardar_diseno`). Lo que se guarda por el MCP aparece al momento en el dashboard.

- **Claude Code**: el vault ya incluye `.mcp.json`, así que al abrir `claude` dentro del vault tiene el MCP conectado y lee `CLAUDE.md` (la personalidad de JARVIS). Si tu vault es anterior a la fase 12, copia en tu `CLAUDE.md` la línea sobre la estrategia de las piezas de `vault-template/CLAUDE.md` (las actualizaciones no tocan tu `CLAUDE.md`).
- **Hermes**: lo conecta **Configurar Hermes** (ver arriba), con `JARVIS_ORIGEN=hermes` para que lo que llegue por Telegram salga marcado como tal.

## Desarrollo

```bash
npm install
npm run dev      # servidor (3333) + interfaz con recarga en caliente (5173)
npm run build    # compila la interfaz en web/dist
npm start        # sirve la versión compilada en http://localhost:3333
npm test         # tests de datos, API y MCP
```

## Estructura

```
web/             interfaz (Vite + React). Tokens de color en web/src/theme.css
server/          servidor local (Express + WebSocket), base de datos, vault y lógica de JARVIS
server/diseno/   Diseño: kit (sistema de diseño), motor (HTML + GSAP → JPG/MP4 con Edge/Chrome y ffmpeg) y diseños
diseno/          sistema de diseño de ejemplo (el que se usa hasta que importas el tuyo)
mcp/             MCP jarvis para Claude Code y Hermes
hermes/          personalidad de JARVIS para Hermes (SOUL.md)
scripts/         claves, doctor, preparar (lo usa el instalador), configurar-hermes, generador de skills y modo desarrollo
assets/          icono de JARVIS para el acceso directo
instalar.ps1     instalador para Windows (también -Reiniciar, -Parar, -Desinstalar)
vault-template/  plantilla del vault: CLAUDE.md (personalidad), _voz.md y carpetas
test/            tests (node --test)
docs/            guías: instalación en Windows, estilo, Instagram, Meta Ads, Hermes, VPS y Diseño
```
