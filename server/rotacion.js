import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createReadStream, createWriteStream, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { rutaFfmpeg } from './diseno/motor.js';
import { transcribir as sttTranscribir } from './stt.js';
import { ajustes, rows } from './db.js';
import { createGraph } from './integrations/meta.js';

// Loop Engine (antes Rotación): un sistema propio para publicar muchos reels al día reciclando tu contenido.
//
// 1. El fondo: lo que entra en el Engine. Cada noche entran solas las stories del día (se guardan en la biblioteca) y
//    también se puede añadir lo que ya tienes en la biblioteca. Sin tipos ni clasificar: entra todo tal cual.
// 2. La cola (autopublicación): los huecos libres se llenan hasta los días por delante de Ajustes con lo que aún no ha
//    salido, las stories nuevas y lo publicado que lleva más tiempo sin salir. Lo publicado vuelve al final de la cola y
//    lo nuevo se pone delante. Las versiones de un vídeo del Laboratorio salen de una en una (agrupar). Cada día lleva su
//    mezcla: JARVIS detecta solo los vídeos de clientes hablando y nunca salen dos seguidos ni más que lo demás + 1
//    (mezclar); si falta de lo otro, se reutiliza lo publicado hace más tiempo. Fotos y vídeos también se alternan.
// 3. Cada publicación lleva un caption nuevo (JARVIS lo escribe mirando la foto o un fotograma) y, al final, tu cierre
//    fijo. Las fotos salen como un vídeo corto con un audio de tu banco; los vídeos, con su sonido (si no tienen, con
//    uno del banco).
// 4. JARVIS las publica solas a su hora con la conexión de Instagram (el publicador de siempre).

export class RotacionError extends Error {
  constructor(m) { super(m); this.publico = true; }
}

export const AJUSTES = { activa: false, porDia: 30, porDelante: 7, desde: '07:00', hasta: '22:00', ingesta: '23:00', revisiones: '12:00, 17:00, 23:00', cierre: '', segundosFoto: 7, objetivoMes: 0, aprender: true };
const AUDIO = /\.(mp3|m4a|aac|wav|ogg)$/i;
const VIDEO = /^video\//;
const IMAGEN = /^image\//;

// ---------- Funciones puras (se prueban solas) ----------

const DIA_MS = 86_400_000;
const diaLocal = (iso) => new Date(iso).toLocaleDateString('sv-SE');
const sumarDia = (f, n) => { const d = new Date(`${f}T12:00:00`); d.setDate(d.getDate() + n); return d.toLocaleDateString('sv-SE'); };
// Franjas horarias para medir qué horas funcionan mejor
export const FRANJAS = [[6, 9], [9, 12], [12, 15], [15, 18], [18, 21], [21, 24]];
const aMin = (h) => { const [a, b] = String(h).split(':').map(Number); return a * 60 + b; };
const aHora = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
// Las horas del día: n huecos repartidos de «desde» a «hasta» (los dos incluidos)
export function huecos(desde, hasta, n) {
  const d = aMin(desde);
  const h = aMin(hasta);
  if (!(h > d) || n < 1) throw new RotacionError('La franja tiene que empezar antes de acabar');
  if (n === 1) return [aHora(d)];
  return Array.from({ length: n }, (_, i) => aHora(d + Math.round((i * (h - d)) / (n - 1))));
}

// Un aleatorio con semilla (el mismo día da el mismo orden; otro día, otro)
function aleatorio(semilla) {
  let s = [...String(semilla)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 2166136261) || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}
export function barajar(lista, semilla) {
  const r = aleatorio(semilla);
  const l = [...lista];
  for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; }
  return l;
}

// Alterna los grupos: va cogiendo del grupo que más le queda y nunca repite el de justo antes si puede evitarlo
// Grupos: los tipos de contenido (testimonio de cliente, reflexión, pantallazo de éxito, tú hablando, otro); lo que aún no
// tiene tipo, por fotos y vídeos (clase) o, si se pasa, el tipo de antes
export const esCliente = (it) => it?.cliente === true || it?.cliente === 1;
export const TIPOS = { testimonio: 'Testimonio de cliente', reflexion: 'Reflexión', exito: 'Pantallazo de éxito', yo: 'Tú hablando', otro: 'Otro' };
export const leerTipo = (x) => { const t = String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim(); return t in TIPOS ? t : null; };
// El tipo de una pieza: un cliente hablando es siempre un testimonio; lo demás, el que le puso JARVIS o tú
export const tipoDe = (it) => (esCliente(it) ? 'testimonio' : it?.categoria && it.categoria !== 'testimonio' ? it.categoria : null);
const grupo = (it) => tipoDe(it) ?? it.clase ?? it.tipo;

// De una lista ya ordenada, n repartidos por tipos: cada vez, del tipo que menos lleva (a igualdad, el que va antes en la
// lista). ya: lo que ya se ha elegido (cuenta para el reparto).
export function porTipos(lista, n, ya = []) {
  const cuenta = new Map();
  for (const f of ya) cuenta.set(grupo(f), (cuenta.get(grupo(f)) || 0) + 1);
  const colas = new Map();
  lista.forEach((f, i) => { const g = grupo(f); if (!colas.has(g)) colas.set(g, { l: [], i }); colas.get(g).l.push(f); });
  const out = [];
  while (out.length < n) {
    const vivos = [...colas.entries()].filter(([, c]) => c.l.length);
    if (!vivos.length) break;
    vivos.sort((a, b) => (cuenta.get(a[0]) || 0) - (cuenta.get(b[0]) || 0) || lista.indexOf(a[1].l[0]) - lista.indexOf(b[1].l[0]));
    const [g, c] = vivos[0];
    out.push(c.l.shift());
    cuenta.set(g, (cuenta.get(g) || 0) + 1);
  }
  return out;
}
// Cuántos tipos distintos hay para repartir
export const cuantosTipos = (lista) => new Set(lista.map(grupo)).size;
export function alternar(items, semilla) {
  const grupos = new Map();
  for (const it of barajar(items, semilla)) grupos.set(grupo(it), [...(grupos.get(grupo(it)) || []), it]);
  const out = [];
  let anterior = null;
  while (out.length < items.length) {
    const tipos = [...grupos.entries()].filter(([, g]) => g.length).sort((a, b) => b[1].length - a[1].length);
    const [tipo, g] = tipos.find(([t]) => t !== anterior) || tipos[0];
    out.push(g.shift());
    anterior = tipo;
  }
  return out;
}

// ---------- Aprender de los resultados ----------
// Con las reproducciones de lo que ya ha salido (solo lo que lleva 24 h o más, que ya ha cogido sus vistas):
//  - cada pieza del fondo tiene su media (de sus últimas 5 salidas) frente a la mediana del fondo (ratio);
//  - las que van muy por encima (×1,3 o más) salen siempre y van delante; las que van muy por debajo (×0,6 o menos,
//    medidas al menos 2 veces) descansan 3 días entre salida y salida (salen igual si no hay con qué llenar el día);
//  - las mejores piezas van a las horas que mejor funcionan en tu cuenta.
// Hasta que no hay al menos 10 salidas medidas, no cambia nada.
export const APRENDER = { minMedidas: 10, top: 1.3, floja: 0.6, minFloja: 2, descanso: 3, ultimas: 5, minFranja: 3 };
const mediana = (l) => { if (!l.length) return null; const o = [...l].sort((a, b) => a - b); const m = Math.floor(o.length / 2); return o.length % 2 ? o[m] : (o[m - 1] + o[m]) / 2; };

// medidas: [{ fondo_id, views, fecha (ISO de la publicación) }]
export function rendimiento({ medidas = [], ahora = new Date() }) {
  const maduras = medidas.filter((x) => x.views != null && x.fecha && ahora - new Date(x.fecha) >= 86_400_000)
    .sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)));
  const grupos = new Map();
  for (const x of maduras) {
    const g = grupos.get(x.fondo_id) || [];
    if (g.length < APRENDER.ultimas) g.push(Number(x.views));
    grupos.set(x.fondo_id, g);
  }
  const medias = new Map([...grupos].map(([id, g]) => [id, { media: Math.round(g.reduce((a, v) => a + v, 0) / g.length), n: g.length }]));
  const base = mediana([...medias.values()].map((m) => m.media));
  const activo = maduras.length >= APRENDER.minMedidas && base > 0;
  const porFondo = new Map();
  for (const [id, m] of medias) {
    const ratio = base > 0 ? Math.round((m.media / base) * 100) / 100 : null;
    const nivel = !activo || ratio == null ? 'normal' : ratio >= APRENDER.top ? 'top' : ratio <= APRENDER.floja && m.n >= APRENDER.minFloja ? 'floja' : 'normal';
    porFondo.set(id, { ...m, ratio, nivel });
  }
  return { activo, base: base == null ? null : Math.round(base), medidas: maduras.length, porFondo };
}

// Cuánto rinde cada franja horaria frente a la media de la cuenta (últimos 30 días, ya maduras). null = sin datos.
export function valorFranjas({ media = [], ahora = new Date() }) {
  const desde = ahora - 30 * 86_400_000;
  const l = media.filter((x) => x.views != null && x.fecha && new Date(x.fecha) >= desde && ahora - new Date(x.fecha) >= 86_400_000);
  if (l.length < APRENDER.minMedidas) return FRANJAS.map(() => null);
  const total = l.reduce((a, x) => a + x.views, 0) / l.length;
  return FRANJAS.map(([a, b]) => {
    const v = l.filter((x) => { const h = new Date(x.fecha).getHours(); return h >= a && h < b; }).map((x) => x.views);
    return v.length >= APRENDER.minFranja && total > 0 ? Math.round((v.reduce((s, x) => s + x, 0) / v.length / total) * 100) / 100 : null;
  });
}
const franjaDe = (hora) => FRANJAS.findIndex(([a, b]) => { const h = Number(String(hora).slice(0, 2)); return h >= a && h < b; });

// Qué sale el día D en los huecos libres: primero lo que aún no ha salido nunca (lo que ya esperaba hueco, delante),
// después las stories nuevas y, para llenar el día, lo publicado que lleva más tiempo sin salir. Lo nuevo que no cabe
// queda pendiente para el siguiente día con hueco.
// fondo: [{ id, tipo, veces, ultima, pendiente, activa, story_id?, nivel?, ratio? }] (las familias del Motor ya agrupadas)
// Con aprender: lo que va muy bien sale siempre (tras lo nuevo) y lo que va muy flojo descansa (ver APRENDER).
export function elegir({ fondo, n, aprender = false, fecha = null }) {
  const usable = fondo.filter((f) => f.activa);
  const limite = aprender && fecha ? sumarDia(fecha, -(APRENDER.descanso + 1)) : null;
  const descansa = (f) => Boolean(limite && f.nivel === 'floja' && f.ultima && f.ultima > limite);
  const enMarcha = usable.filter((f) => !descansa(f));
  const mejorPrimero = (a, b) => (b.ratio ?? 1) - (a.ratio ?? 1);
  const nuevos = enMarcha.filter((f) => !f.veces).sort((a, b) => Number(Boolean(b.pendiente)) - Number(Boolean(a.pendiente)) || (a.prioridad ?? 1e9) - (b.prioridad ?? 1e9));
  const top = aprender ? enMarcha.filter((f) => f.nivel === 'top' && f.veces).sort(mejorPrimero) : [];
  // Lo nuevo primero y lo que mejor va después, cada uno repartido por tipos
  const nuevosEnOrden = [...nuevos.filter((f) => !f.story_id), ...nuevos.filter((f) => f.story_id)];
  const elegidos = porTipos(nuevosEnOrden, n);
  elegidos.push(...porTipos(top, n - elegidos.length, elegidos));
  const sobran = nuevosEnOrden.filter((f) => !elegidos.includes(f));
  if (elegidos.length < n) {
    const ya = new Set(elegidos.map((f) => f.id));
    elegidos.push(...porTipos(enMarcha.filter((f) => !ya.has(f.id)).sort(porPrioridad), n - elegidos.length, elegidos));
    // Si aun así falta, salen también las que descansaban (el día se llena igual)
    if (elegidos.length < n) elegidos.push(...usable.filter(descansa).sort(antiguo).slice(0, n - elegidos.length));
  }
  return { elegidos, pendientes: sobran.map((f) => f.id), descansan: usable.filter((f) => descansa(f) && !elegidos.includes(f)).map((f) => f.id) };
}

// Lo publicado (o programado) hace más tiempo, primero
const antiguo = (a, b) => String(a.ultima || '').localeCompare(String(b.ultima || '')) || (a.veces || 0) - (b.veces || 0) || a.id - b.id;
// Lo que pusiste delante en los contenedores, primero; luego lo de hace más tiempo
const porPrioridad = (a, b) => (a.prioridad ?? 1e9) - (b.prioridad ?? 1e9) || antiguo(a, b);

// La mezcla de un día: como mucho tantos clientes hablando como lo demás + 1, así nunca van dos seguidos (los coloca
// alternar). Si de lo elegido no hay bastante de lo otro, se reutiliza de la reserva (lo que no es de clientes, lo
// publicado hace más tiempo primero) y, si tampoco queda, el día sale más corto antes que con clientes seguidos.
// yaClientes / yaOtros: lo que ese día ya tenía programado. fuera: los clientes que no caben (esperan a otro día).
// tope: cuántos testimonios como mucho ese día (lo que toca al repartir el día entre los tipos que hay)
export function mezclar({ elegidos, n, reserva = [], yaClientes = 0, yaOtros = 0, tope = Infinity }) {
  const C = elegidos.filter(esCliente);
  const O = elegidos.filter((f) => !esCliente(f));
  const usados = new Set(elegidos.map((f) => f.id));
  const R = reserva.filter((f) => !esCliente(f) && !usados.has(f.id));
  const out = [];
  let c = yaClientes;
  let o = yaOtros;
  let reutilizadas = 0;
  while (out.length < n) {
    if (C.length && c <= o && c < tope) { out.push(C.shift()); c++; } else if (O.length) { out.push(O.shift()); o++; } else if (C.length && R.length) { out.push(R.shift()); o++; reutilizadas++; } else break;
  }
  return { elegidos: out, fuera: C.map((f) => f.id), reutilizadas };
}

// n horas repartidas entre las dadas (si sobran huecos, no todas por la mañana)
const repartir = (horas, n) => (horas.length > n ? [...new Set(Array.from({ length: n }, (_, i) => horas[n === 1 ? 0 : Math.round((i * (horas.length - 1)) / (n - 1))]))] : horas);

// Encajar lo nuevo en los huecos de un día que ya tenía cosas: en cada hueco (en orden), si al lado hay un cliente va
// algo que no lo es (y si no queda, el hueco se queda libre); si no, del grupo al que más le queda. Entre lo que vale,
// primero lo que no es del mismo tipo que lo de al lado (para no dejar dos del mismo tipo seguidos).
// existentes: [{ hora, cliente, tipo? }]
export function encajar({ items, horas, existentes = [] }) {
  const quedan = [...items];
  const asignado = new Map();
  const clienteEn = (h) => (asignado.has(h) ? esCliente(asignado.get(h)) : existentes.find((e) => e.hora === h)?.cliente || false);
  const tipoEn = (h) => (asignado.has(h) ? grupo(asignado.get(h)) : existentes.find((e) => e.hora === h)?.tipo ?? null);
  const todas = [...new Set([...horas, ...existentes.map((e) => e.hora)])].sort();
  for (const h of [...horas].sort()) {
    if (!quedan.length) break;
    const i = todas.indexOf(h);
    const junto = clienteEn(todas[i - 1]) || clienteEn(todas[i + 1]);
    const nC = quedan.filter(esCliente).length;
    const quiere = junto ? false : nC >= quedan.length - nC;
    const alLado = [tipoEn(todas[i - 1]), tipoEn(todas[i + 1])].filter(Boolean);
    const distinto = quedan.findIndex((x) => esCliente(x) === quiere && !alLado.includes(grupo(x)));
    const k = distinto >= 0 ? distinto : quedan.findIndex((x) => esCliente(x) === quiere);
    if (k < 0 && junto) continue;
    asignado.set(h, quedan.splice(k >= 0 ? k : 0, 1)[0]);
  }
  return [...asignado.entries()].map(([hora, item]) => ({ item, hora })).sort((a, b) => a.hora.localeCompare(b.hora));
}

// La entrada: JARVIS mira cada story nueva y dice si sirve para republicarla como reel otro día, si no sirve (va a
// residuos) o si no lo sabe (queda pendiente para que decidas tú), con un nombre corto para el calendario
const LISTA_TIPOS = `"testimonio" (un cliente o alumno, no el dueño de la cuenta, cuenta su experiencia o sus resultados), "reflexion" (una idea, opinión o reflexión, en texto o hablada), "exito" (pantallazo o captura de un resultado: ventas, mensajes, métricas, pagos…), "yo" (el dueño de la cuenta hablando a cámara: consejos, explicaciones, su día a día) u "otro"`;
export function promptEntrada(items) {
  return `Estas son ${items.length} stories de Instagram del dueño de la cuenta (su negocio está en CLAUDE.md). Se quieren republicar como reels otro día. Antes, abre con la herramienta Read la imagen de cada una (la story o un fotograma).

Para cada una decide:
- "sirve": se entiende sola y tiene valor cualquier otro día (un consejo, una reflexión, un resultado, el día a día, un testimonio…).
- "no": no tiene sentido fuera de ese día o no aporta: cuentas atrás, «hoy a las…», directos o eventos con fecha, encuestas o preguntas con stickers, «link en la story», repost del contenido de otra persona, pantallas en negro o casi vacías, sorteos ya cerrados.
- "duda": no estás seguro (p. ej. depende de otra story que no ves, o habla de algo que quizá ya pasó).

${items.map((it, i) => `${i + 1}. ${[it.contexto && `Texto: «${String(it.contexto).slice(0, 300)}»`, it.vista && `Imagen: ${it.vista}`].filter(Boolean).join(' · ') || 'sin datos'}`).join('\n')}

Di también de qué tipo es: ${LISTA_TIPOS}.

Responde SOLO con un JSON: {"stories":[{"decision":"sirve","tipo":"reflexion","nombre":"De qué va, en pocas palabras","motivo":"por qué, en una frase"}, …]} con ${items.length} elementos en el mismo orden. El nombre, de 3 a 8 palabras, sin comillas ni emojis.`;
}
export function leerEntrada(respuesta, n) {
  const t = String(respuesta || '');
  try {
    const d = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1));
    if (!Array.isArray(d.stories) || d.stories.length < n) return null;
    return d.stories.slice(0, n).map((x) => ({
      decision: ['sirve', 'no', 'duda'].includes(String(x?.decision || '').toLowerCase()) ? String(x.decision).toLowerCase() : 'duda',
      nombre: String(x?.nombre || '').replace(/["«»]/g, '').trim().slice(0, 80) || null,
      tipo: leerTipo(x?.tipo),
      motivo: String(x?.motivo || '').trim().slice(0, 200) || null,
    }));
  } catch { return null; }
}

// Lo que se le pide a JARVIS para saber qué vídeos son de clientes hablando (mira un fotograma de cada uno)
export function promptClientes(items, conocidos = []) {
  return `Para cada una de estas ${items.length} publicaciones de Instagram (vídeos o fotos), di de qué tipo es: ${LISTA_TIPOS}.

Y di si es un CLIENTE hablando y, si lo es, QUIÉN es (nombre y apellido si aparecen en el título, el texto o la imagen): un testimonio en el que un cliente o alumno (no el dueño de la cuenta) cuenta su experiencia o sus resultados, a cámara, en una videollamada o en una entrevista. NO cuentan: el dueño de la cuenta hablando (su negocio está en CLAUDE.md), capturas de pantalla, textos, b-roll o vídeos en los que no habla nadie. Antes, abre con la herramienta Read las imágenes de cada uno (fotogramas del vídeo). Fíjate en quién habla: si el título lleva el nombre de otra persona o habla alguien que no es el dueño de la cuenta contando su experiencia, es un cliente. El título lo pone el dueño de la cuenta: si dice quién es el cliente, usa ese nombre (manda sobre lo que creas ver).

${conocidos.length ? `Clientes que ya conoces (si es uno de ellos, escribe su nombre EXACTAMENTE igual): ${conocidos.slice(0, 200).join(', ')}.\n\n` : ''}${items.map((it, i) => `${i + 1}. ${[it.titulo && `Título: «${String(it.titulo).slice(0, 120)}»`, it.contexto && `Texto: «${String(it.contexto).slice(0, 300)}»`, it.vistas?.length && `Imágenes: ${it.vistas.join(' ')}`, it.vista && `Imagen: ${it.vista}`].filter(Boolean).join(' · ') || 'sin datos'}`).join('\n')}

Responde SOLO con un JSON: {"clientes":[{"tipo": "testimonio", "cliente": true, "nombre": "Nombre Apellido"}, {"tipo": "reflexion", "cliente": false, "nombre": null}, …]} con ${items.length} elementos en el mismo orden (nombre null si es cliente pero no sabes quién es; un testimonio es siempre un cliente).`;
}
export function leerClientes(respuesta, n) {
  const t = String(respuesta || '');
  try {
    const d = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1));
    const si = (v) => v === true || v === 1 || v === 'true';
    return Array.isArray(d.clientes) && d.clientes.length >= n
      ? d.clientes.slice(0, n).map((v) => {
        if (!v || typeof v !== 'object') return { cliente: si(v), nombre: null, tipo: si(v) ? 'testimonio' : null };
        const tipo = leerTipo(v.tipo);
        const cliente = si(v.cliente) || (v.cliente == null && tipo === 'testimonio');
        return { cliente, nombre: cliente && v.nombre ? String(v.nombre).trim().slice(0, 80) || null : null, tipo: cliente ? 'testimonio' : tipo === 'testimonio' ? 'otro' : tipo };
      })
      : null;
  } catch { return null; }
}

// «Rober - Beneficio personal» → «Rober»: el nombre delante de un guion en el título (si parece un nombre)
// Palabras que van delante de un guion y no son el nombre de nadie («Reflexión - …», «Tips - …»)
const NO_SON_NOMBRES = new Set('reflexion reflexiones exito exitos resultado resultados testimonio testimonios tip tips consejo consejos story stories reel reels video videos semana dia hoy clase clases live directo directos mentoria podcast yo mio parte capitulo episodio tema idea ideas pregunta preguntas faq caso casos frase frases motivacion historia historias sorteo oferta lanzamiento'.split(' '));
export function personaDelTitulo(titulo) {
  const m = String(titulo || '').match(/^\s*([^\-–—·|:]{2,30}?)\s+[-–—]\s+\S/);
  if (!m) return null;
  const n = m[1].trim();
  const llano = n.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  return /\d/.test(n) || n.split(/\s+/).length > 3 || !/^\p{Lu}/u.test(n) || llano.split(/\s+/).some((w) => NO_SON_NOMBRES.has(w)) ? null : n;
}

// El caption fijo de un cliente (Ajustes → Captions de clientes): primero el mismo nombre (sin mirar mayúsculas ni
// tildes); si no, el único cuyo nombre va dentro del otro («Rober» ↔ «Rober García»)
const llanoNombre = (x) => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9ñ]+/g, ' ').trim();
export function captionDeCliente(persona, lista = []) {
  const n = llanoNombre(persona);
  if (!n) return null;
  const validas = (lista || []).filter((x) => llanoNombre(x?.nombre) && String(x?.caption || '').trim());
  const igual = validas.find((x) => llanoNombre(x.nombre) === n);
  if (igual) return String(igual.caption).trim();
  const dentro = (a, b) => ` ${b} `.includes(` ${a} `);
  const parecidas = validas.filter((x) => { const m = llanoNombre(x.nombre); return dentro(m, n) || dentro(n, m); });
  return parecidas.length === 1 ? String(parecidas[0].caption).trim() : null;
}
// El caption entero: el del cliente (o el que escribe JARVIS) y tu cierre, salvo que ya lo lleve
export function unirCaption(cuerpo, cierre) {
  const [a, b] = [String(cuerpo || '').trim(), String(cierre || '').trim()];
  if (a && b && llanoNombre(a).includes(llanoNombre(b))) return a;
  return [a, b].filter(Boolean).join('\n\n') || null;
}

// Quién es: el mismo cliente con distinta forma de escribirlo (mayúsculas, tildes) es la misma persona; sin nombre,
// cada vídeo (o cada vídeo del Laboratorio con sus versiones) cuenta como una persona distinta
export const clavePersona = (f) => {
  const n = String(f?.persona || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  return n ? `p:${n}` : `f:${f?.familia || f?.id}`;
};
// Los testimonios van por turnos de cliente: primero los clientes que hace más tiempo que no salen (o que nunca han
// salido) y, de cada uno, su mejor vídeo (lo que aún no ha salido, luego lo que mejor va, luego lo más antiguo). Cuando
// han salido todos, vuelve a empezar con el siguiente vídeo de cada uno. ultima: Map clave → última fecha en el plan.
export function ordenClientes(clientes, ultima = new Map()) {
  const grupos = new Map();
  for (const f of clientes) { const k = clavePersona(f); grupos.set(k, [...(grupos.get(k) || []), f]); }
  const mejor = (a, b) => Number(Boolean(a.veces)) - Number(Boolean(b.veces)) || Number(Boolean(b.pendiente)) - Number(Boolean(a.pendiente)) || (b.ratio ?? 1) - (a.ratio ?? 1) || antiguo(a, b);
  const personas = [...grupos.entries()].map(([k, l]) => ({ l: [...l].sort(mejor), u: ultima.get(k) || '' }))
    .sort((a, b) => a.u.localeCompare(b.u) || a.l[0].id - b.l[0].id);
  const out = [];
  for (let r = 0; personas.some((p) => p.l[r]); r++) for (const p of personas) if (p.l[r]) out.push(p.l[r]);
  return out;
}

// Las versiones de un mismo vídeo del Laboratorio (el mismo vídeo con otros ganchos y títulos) salen de una en una, en
// orden: sin gancho · título 1, gancho 1 · título 1, gancho 2 · título 1… y luego lo mismo con el título 2; al acabar,
// vuelta a empezar. ocupadas: ids del fondo que ya están en el plan.
// Sin famFuera (la forma de antes): si una versión está en el plan, la familia entera también.
// Con famFuera (al programar un día): las familias que ya tienen una versión ese día no entran (una al día como mucho);
// las demás dan su siguiente versión que no esté ya en la cola. Mientras queden versiones sin salir ninguna vez, la
// siguiente cuenta como nueva (sale delante, como lo nuevo); cuando han salido todas, la familia vuelve a contar como
// una sola pieza ya publicada.
export function agrupar(fondo, ocupadas = new Set(), famFuera = null) {
  const sueltas = [];
  const familias = new Map();
  for (const f of fondo) {
    if (!f.familia) { if (!ocupadas.has(f.id)) sueltas.push(f); continue; }
    familias.set(f.familia, [...(familias.get(f.familia) || []), f]);
  }
  const reps = [];
  for (const [fam, g] of familias.entries()) {
    if (famFuera ? famFuera.has(fam) : g.some((f) => ocupadas.has(f.id))) continue;
    const vivas = g.filter((f) => f.activa && (!famFuera || !ocupadas.has(f.id)));
    if (!vivas.length) continue;
    const sig = [...vivas].sort((a, b) => (a.veces || 0) - (b.veces || 0) || (a.orden ?? 0) - (b.orden ?? 0) || a.id - b.id)[0];
    reps.push({ ...sig, veces: famFuera && !sig.veces ? 0 : g.reduce((s, f) => s + (f.veces || 0), 0), ultima: g.map((f) => f.ultima).filter(Boolean).sort().pop() || null, pendiente: g.some((f) => f.pendiente), versiones: g.length });
  }
  return [...sueltas, ...reps].sort((a, b) => a.id - b.id);
}

// A qué hora sale cada una: sin datos, en el orden que alterna los tipos; aprendiendo, las mejores piezas en las
// mejores franjas (y dentro de cada franja se vuelven a alternar los tipos)
export function colocar({ items, horas, semilla, valores = null }) {
  const orden = alternar(items, semilla);
  const usar = orden.length < horas.length ? orden.map((_, i) => horas[orden.length === 1 ? 0 : Math.round((i * (horas.length - 1)) / (orden.length - 1))]) : horas.slice(0, orden.length);
  if (!valores || !valores.some((v) => v != null)) return orden.map((item, i) => ({ item, hora: usar[i] }));
  const valorHora = (h) => valores[franjaDe(h)] ?? 1;
  const horasBuenas = usar.map((h, i) => ({ h, i })).sort((a, b) => valorHora(b.h) - valorHora(a.h) || a.i - b.i).map((x) => x.h);
  const piezas = orden.map((item, i) => ({ item, i })).sort((a, b) => (b.item.ratio ?? 1) - (a.item.ratio ?? 1) || a.i - b.i).map((x) => x.item);
  const asignadas = piezas.map((item, k) => ({ item, hora: horasBuenas[k] }));
  // Dentro de cada franja (todas sus horas rinden igual) se alternan los tipos
  const pares = [];
  for (const fr of [...new Set(asignadas.map((x) => franjaDe(x.hora)))]) {
    const grupo = asignadas.filter((x) => franjaDe(x.hora) === fr);
    const hs = grupo.map((x) => x.hora).sort();
    alternar(grupo.map((x) => x.item), `${semilla}-${fr}`).forEach((item, k) => pares.push({ item, hora: hs[k] }));
  }
  pares.sort((a, b) => a.hora.localeCompare(b.hora));
  // Si aún quedan dos del mismo tipo seguidas, se cambia una por otra de su franja o, si no, por una que rinda parecido
  const choques = (i) => [i - 1, i + 1].filter((k) => pares[k] && grupo(pares[k].item) === grupo(pares[i].item)).length;
  const parecido = (a, b) => Math.abs((a.ratio ?? 1) - (b.ratio ?? 1)) <= 0.25;
  const cambiar = (i, vecino) => {
    const mismaFranja = (k) => franjaDe(pares[k].hora) === franjaDe(pares[i].hora);
    const cands = pares.map((_, k) => k).filter((k) => k !== i && k !== vecino && grupo(pares[k].item) !== grupo(pares[i].item) && (mismaFranja(k) || parecido(pares[k].item, pares[i].item)))
      .sort((x, y) => mismaFranja(y) - mismaFranja(x) || Math.abs(x - i) - Math.abs(y - i));
    for (const k of cands) {
      const antes = choques(i) + choques(k);
      [pares[i].item, pares[k].item] = [pares[k].item, pares[i].item];
      if (choques(i) + choques(k) < antes) return true;
      [pares[i].item, pares[k].item] = [pares[k].item, pares[i].item];
    }
    return false;
  };
  for (let i = 1; i < pares.length; i++) {
    if (grupo(pares[i].item) === grupo(pares[i - 1].item)) cambiar(i, i - 1) || cambiar(i - 1, i);
  }
  return pares;
}

// items: [{ descripcion?, transcripcion?, contexto?, vista? }] · vista: una imagen (la foto o un fotograma) para que JARVIS
// la mire cuando no hay descripción
export function promptCaptions(items) {
  const conVista = items.some((it) => it.vista);
  return `Escribe un caption de Instagram para cada uno de estos ${items.length} reels (se publican hoy, uno detrás de otro).${conVista ? ' Antes, abre con la herramienta Read la imagen de cada uno que la tenga, para ver de qué va.' : ''} Solo la parte de arriba: un gancho y 1-3 frases cortas sobre lo que se ve en ese reel. SIN llamada a la acción, sin hashtags y sin despedida: debajo va un cierre fijo que ya la lleva. Con su voz (_voz.md) y su negocio (CLAUDE.md), en español de España. Solo datos que se vean o aparezcan en la descripción: nunca inventes cifras ni nombres. Sin textos entre paréntesis. Que no se parezcan entre sí.

${items.map((it, i) => `${i + 1}. ${[it.descripcion, it.contexto && `Texto que lo acompañaba: «${String(it.contexto).slice(0, 300)}»`, it.transcripcion && `Dice: «${it.transcripcion.slice(0, 400)}»`, it.vista && `Imagen: ${it.vista}`].filter(Boolean).join(' · ') || 'sin descripción'}`).join('\n')}

Responde SOLO con un JSON: {"captions":["…", "…"]} con ${items.length} captions en el mismo orden.`;
}
export function leerCaptions(respuesta, n) {
  const t = String(respuesta || '');
  try {
    const d = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1));
    const l = (d.captions || []).map((c) => String(c || '').replace(/\s*\([^)]*\)\s*/g, ' ').replace(/[ \t]+/g, ' ').trim().slice(0, 1500));
    return l.length >= n ? l.slice(0, n) : null;
  } catch { return null; }
}

// ---------- ffmpeg ----------
function correr(bin, args, ejecutar, { conSalida = false, limite = 10 * 60_000 } = {}) {
  return new Promise((ok, mal) => {
    const p = ejecutar(bin, args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
    let err = '';
    p.stderr?.on('data', (d) => { if (err.length < 30000) err += d; });
    const t = setTimeout(() => p.kill('SIGKILL'), limite);
    p.on('error', (e) => { clearTimeout(t); mal(new RotacionError(e.code === 'ENOENT' ? 'No encuentro ffmpeg' : e.message)); });
    p.on('close', (c) => { clearTimeout(t); if (c === 0 || conSalida) ok(err); else mal(new RotacionError(`ffmpeg: ${err.trim().split('\n').slice(-1)[0]?.slice(0, 200) || c}`)); });
  });
}
// La foto en vertical (1080×1920), entera y centrada; lo que sobra, en negro (antes, la misma foto difuminada)
const FONDO = '[0:v]scale=1080:1920:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=1080:1920:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps=30,format=yuv420p[v]';
// Varias fotos (un carrusel) → un vídeo vertical: cada una unos segundos, seguidas, con un audio por encima
export function argsFotos({ fotos, audio, segundos, salida }) {
  const n = fotos.length;
  const total = n * segundos;
  const ent = fotos.flatMap((f) => ['-loop', '1', '-t', String(segundos), '-i', f]);
  const aud = audio ? ['-stream_loop', '-1', '-i', audio] : ['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo'];
  const fade = audio ? `,afade=t=in:d=0.3,afade=t=out:st=${Math.max(0, total - 0.6)}:d=0.6` : '';
  const vs = fotos.map((_, i) => FONDO.replace('[0:v]', `[${i}:v]`).replace(/\[(f|p|b|c|v)\]/g, `[$1${i}]`)).join(';');
  const filtro = `${vs};${fotos.map((_, i) => `[v${i}]`).join('')}concat=n=${n}:v=1:a=0[v];[${n}:a]aresample=48000,aformat=channel_layouts=stereo${fade}[a]`;
  return ['-v', 'error', '-y', ...ent, ...aud, '-filter_complex', filtro, '-map', '[v]', '-map', '[a]', '-t', String(total), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', salida];
}
// Una foto → vídeo vertical de unos segundos (con su audio o en silencio)
export function argsFoto({ foto, audio, segundos, salida }) {
  const s = String(segundos);
  const aud = audio ? ['-stream_loop', '-1', '-i', audio] : ['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo'];
  const fade = audio ? `,afade=t=in:d=0.3,afade=t=out:st=${Math.max(0, segundos - 0.6)}:d=0.6` : '';
  return ['-v', 'error', '-y', '-loop', '1', '-t', s, '-i', foto, ...aud, '-filter_complex', `${FONDO};[1:a]aresample=48000,aformat=channel_layouts=stereo${fade}[a]`,
    '-map', '[v]', '-map', '[a]', '-t', s, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', salida];
}
// Un vídeo con el audio del banco en lugar del suyo (el vídeo no se recomprime)
export function argsVideoAudio({ video, audio, duracion, salida }) {
  const fade = duracion ? `afade=t=in:d=0.3,afade=t=out:st=${Math.max(0, duracion - 0.6).toFixed(2)}:d=0.6,` : '';
  return ['-v', 'error', '-y', '-i', video, '-stream_loop', '-1', '-i', audio, '-filter_complex', `[1:a]${fade}aresample=48000,aformat=channel_layouts=stereo[a]`,
    '-map', '0:v:0', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-shortest', '-movflags', '+faststart', salida];
}

// ---------- La rotación ----------
// ---------- El panel de control (cifras de todo lo que sale en Instagram, lo programe la rotación, Grok o tú) ----------
// Cuenta con lo que JARVIS ve en Instagram (ig_media, que se sincroniza cada pocas horas) y con lo que ha publicado él
// mismo (por si la sincronización aún no ha pasado). Las medias de reproducciones dejan fuera lo publicado hace menos de
// 24 h, que todavía está subiendo y bajaría la media sin motivo.
const mediaDe = (l) => (l.length ? Math.round(l.reduce((a, x) => a + x, 0) / l.length) : null);
const variacion = (a, b) => (a == null || !b ? null : Math.round((a / b - 1) * 100));

export function resumenPanel({ media = [], piezas = [], historias = [], serie = [], porDia = 30, objetivoMes = 0, ahora = new Date() }) {
  const hoy = ahora.toLocaleDateString('sv-SE');
  const yaHora = ahora.toTimeString().slice(0, 5);
  const mes = hoy.slice(0, 7);
  const [y, m] = mes.split('-').map(Number);
  const diasMes = new Date(y, m, 0).getDate();
  const diaN = Number(hoy.slice(8));
  const mesAntes = new Date(y, m - 2, 15).toLocaleDateString('sv-SE').slice(0, 7);
  const objetivo = objetivoMes > 0 ? objetivoMes : porDia * diasMes;

  // Todo lo publicado: lo de Instagram + lo que publicó JARVIS y aún no ha llegado en la sincronización
  const pubs = media.filter((x) => x.fecha).map((x) => {
    const d = new Date(x.fecha);
    return { id: x.id, dia: diaLocal(x.fecha), hora: d.getHours(), madura: ahora - d >= DIA_MS, views: x.views ?? null, alcance: x.alcance ?? null, permalink: x.permalink || null, miniatura: x.miniatura || null, caption: x.caption || '', formato: x.formato || null };
  });
  const vistos = new Set(pubs.map((x) => x.id));
  for (const p of piezas) {
    if (p.ig_estado !== 'publicado' || !p.ig_publicado_en || (p.ig_media_id && vistos.has(p.ig_media_id))) continue;
    const d = new Date(p.ig_publicado_en);
    pubs.push({ id: p.ig_media_id || `pieza-${p.id}`, dia: diaLocal(p.ig_publicado_en), hora: d.getHours(), madura: ahora - d >= DIA_MS, views: null, alcance: null, permalink: p.ig_permalink || null, miniatura: null, caption: p.titulo || '', formato: null });
  }
  const delDia = (f) => pubs.filter((x) => x.dia === f);
  const delMes = (mm) => pubs.filter((x) => x.dia.startsWith(mm));
  const conVistas = (l) => l.filter((x) => x.madura && x.views != null).map((x) => x.views);

  // Hoy y mañana: lo programado para publicarse solo (lo cargue quien lo cargue). Al publicarse, a la pieza se le quita
  // la casilla, pero sigue contando como programada de ese día.
  const programadas = (f) => piezas.filter((p) => (p.publicar_ig || p.ig_estado === 'publicado') && p.fecha === f);
  const progHoy = programadas(hoy);
  const pendientesHoy = progHoy.filter((p) => !p.ig_estado || p.ig_estado === 'procesando');
  const fallidas = progHoy.filter((p) => p.ig_estado === 'error').map((p) => ({ id: p.id, titulo: p.titulo, hora: p.hora || null, error: p.ig_error || null }))
    .sort((a, b) => String(a.hora).localeCompare(String(b.hora)));
  const proxima = pendientesHoy.map((p) => p.hora).filter((h) => h && h > yaHora).sort()[0] || null;
  const publicadasHoy = delDia(hoy).length;

  // El mes: cuántas, el ritmo que haría falta a estas alturas y cómo acabaría siguiendo así
  const esteMes = delMes(mes);
  const antesDeHoy = esteMes.length - publicadasHoy;
  const mediaDiaria = diaN > 1 ? antesDeHoy / (diaN - 1) : publicadasHoy;
  // Lo que tocaría llevar: los días ya pasados completos + lo de hoy cuya hora ya llegó
  const cupoDia = objetivo / diasMes;
  const esperado = Math.round(cupoDia * (diaN - 1) + Math.min(cupoDia, progHoy.filter((p) => p.hora && p.hora <= yaHora).length));
  const proyeccion = Math.round(esteMes.length + pendientesHoy.length + mediaDiaria * (diasMes - diaN));

  const vMes = conVistas(esteMes);
  const vAntes = conVistas(delMes(mesAntes));
  const hace7 = sumarDia(hoy, -7);
  const v7 = conVistas(pubs.filter((x) => x.dia > hace7));
  const v7antes = conVistas(pubs.filter((x) => x.dia <= hace7 && x.dia > sumarDia(hoy, -14)));

  // Pulso de los últimos 14 días
  const pulso = Array.from({ length: 14 }, (_, i) => {
    const f = sumarDia(hoy, i - 13);
    const l = delDia(f);
    const v = l.filter((x) => x.views != null).map((x) => x.views);
    return { fecha: f, publicadas: l.length, vistas: v.length ? v.reduce((a, x) => a + x, 0) : null, media: mediaDe(v) };
  });

  // A qué horas funcionan mejor (últimos 30 días, ya maduras)
  const hace30 = sumarDia(hoy, -30);
  const recientes = pubs.filter((x) => x.dia > hace30 && x.madura && x.views != null);
  const franjas = FRANJAS.map(([a, b]) => {
    const v = recientes.filter((x) => x.hora >= a && x.hora < b).map((x) => x.views);
    return { desde: a, hasta: b, publicaciones: v.length, media: mediaDe(v) };
  });

  const ordenadas = esteMes.filter((x) => x.views != null).sort((a, b) => b.views - a.views);
  const ficha = (x) => ({ id: x.id, dia: x.dia, views: x.views, alcance: x.alcance, permalink: x.permalink, miniatura: x.miniatura, formato: x.formato, caption: String(x.caption).split('\n')[0].slice(0, 120) });

  const seguidores = [...serie].filter((s) => s.metrica === 'seguidores').sort((a, b) => a.fecha.localeCompare(b.fecha)).at(-1)?.valor ?? null;
  const nuevos = serie.filter((s) => s.metrica === 'nuevos' && s.fecha.startsWith(mes));

  // Cuántos días seguidos, desde mañana, tienen ya todo lo del objetivo programado (y el primero que no)
  let dias = 0;
  while (dias < 366 && programadas(sumarDia(hoy, dias + 1)).length >= porDia) dias++;
  const hueco = sumarDia(hoy, dias + 1);
  const adelante = { dias, hasta: dias ? sumarDia(hoy, dias) : null, siguiente: { fecha: hueco, programadas: programadas(hueco).length } };

  return {
    fecha: hoy, porDia, diasMes, dia: diaN, adelante,
    hoy: { publicadas: publicadasHoy, programadas: progHoy.length, pendientes: pendientesHoy.length, fallidas, proxima },
    manana: { programadas: programadas(sumarDia(hoy, 1)).length },
    mes: { publicadas: esteMes.length, objetivo, automatico: !(objetivoMes > 0), esperado, diferencia: esteMes.length - esperado, proyeccion, mediaDiaria: Math.round(mediaDiaria * 10) / 10 },
    vistas: {
      media: mediaDe(vMes), con: vMes.length, total: esteMes.reduce((a, x) => a + (x.views || 0), 0),
      mediaAntes: mediaDe(vAntes), cambio: variacion(mediaDe(vMes), mediaDe(vAntes)),
      media7: mediaDe(v7), cambio7: variacion(mediaDe(v7), mediaDe(v7antes)),
      alcance: esteMes.reduce((a, x) => a + (x.alcance || 0), 0),
      sinMadurar: esteMes.filter((x) => !x.madura).length,
    },
    seguidores: { total: seguidores, nuevosMes: nuevos.length ? nuevos.reduce((a, s) => a + s.valor, 0) : null },
    historias: { mes: historias.filter((h) => h.fecha && diaLocal(h.fecha).startsWith(mes)).length, hoy: historias.filter((h) => h.fecha && diaLocal(h.fecha) === hoy).length },
    pulso, franjas,
    mejores: ordenadas.slice(0, 5).map(ficha),
    peores: ordenadas.filter((x) => x.madura).slice(-3).reverse().map(ficha),
  };
}

export function createRotacion({ db, jarvis, archivos, publicadorIg = null, instagram = null, dirAudios, dirRevision = null, redactar = null, env = process.env, ff = rutaFfmpeg, ejecutar = spawn, fetchImpl = fetch, transcribirImpl = sttTranscribir, ahora = () => new Date(), esperaMs = 2000, alCambiar = () => {}, log = () => {} }) {
  db.exec(`CREATE TABLE IF NOT EXISTS rotacion_fondo (
    id INTEGER PRIMARY KEY,
    pieza_id INTEGER,
    archivo TEXT NOT NULL,
    tipo TEXT,
    descripcion TEXT,
    transcripcion TEXT,
    story_id TEXT UNIQUE,
    creado TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    veces INTEGER NOT NULL DEFAULT 0,
    ultima TEXT,
    pendiente INTEGER NOT NULL DEFAULT 0,
    activa INTEGER NOT NULL DEFAULT 1,
    error TEXT
  );
  CREATE TABLE IF NOT EXISTS rotacion_descartadas (
    story_id TEXT PRIMARY KEY,
    tipo TEXT,
    creado TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  );
  CREATE TABLE IF NOT EXISTS rotacion_plan (
    id INTEGER PRIMARY KEY,
    fecha TEXT NOT NULL,
    hora TEXT NOT NULL,
    fondo_id INTEGER NOT NULL,
    pieza_id INTEGER,
    render TEXT,
    error TEXT
  );
  CREATE TABLE IF NOT EXISTS rotacion_registro (
    id INTEGER PRIMARY KEY,
    fecha TEXT NOT NULL,
    que TEXT NOT NULL,
    detalle TEXT
  )`);
  const aj = ajustes(db);
  // Las stories de un tipo que no entra solo se quedan apartadas («Por decidir») hasta que tú las metes o las eliminas
  const columnas = new Set(rows(db.prepare('PRAGMA table_info(rotacion_fondo)')).map((c) => c.name));
  if (!columnas.has('revisar')) db.exec('ALTER TABLE rotacion_fondo ADD COLUMN revisar INTEGER NOT NULL DEFAULT 0');
  // Las versiones de un mismo vídeo del Laboratorio forman una familia (ver agrupar): orden = título × 100 + gancho
  if (!columnas.has('familia')) db.exec('ALTER TABLE rotacion_fondo ADD COLUMN familia TEXT');
  if (!columnas.has('orden')) db.exec('ALTER TABLE rotacion_fondo ADD COLUMN orden INTEGER');
  // Clientes hablando: null = JARVIS aún no lo ha mirado; cliente_fijo = lo has dicho tú (JARVIS no lo cambia).
  // Lo que ya tenía tipo de antes: testimonio = cliente; el resto lo mira JARVIS (aquellos tipos se pusieron pensando en
  // stories y muchos vídeos de clientes quedaron como «éxito» o «grabado»).
  if (!columnas.has('cliente')) {
    db.exec('ALTER TABLE rotacion_fondo ADD COLUMN cliente INTEGER');
    db.exec('ALTER TABLE rotacion_fondo ADD COLUMN cliente_fijo INTEGER NOT NULL DEFAULT 0');
    try { db.exec("UPDATE rotacion_fondo SET cliente = 1 WHERE tipo = 'testimonio'"); } catch { /* nada */ }
    aj.guardar('rotacion_clientes_v2', true);
  }
  // La primera versión daba por «no es cliente» todo vídeo con otro tipo de antes: JARVIS los vuelve a mirar (una vez).
  // Lo que marcaste tú se queda.
  if (!aj.leer('rotacion_clientes_v2', false)) {
    try {
      for (const f of rows(db.prepare('SELECT id, archivo FROM rotacion_fondo WHERE cliente = 0 AND cliente_fijo = 0'))) {
        let mime = '';
        try { mime = JSON.parse(f.archivo)?.mime || ''; } catch { /* sin archivo */ }
        if (!IMAGEN.test(mime)) db.prepare('UPDATE rotacion_fondo SET cliente = NULL WHERE id = ?').run(f.id);
      }
    } catch { /* nada */ }
    aj.guardar('rotacion_clientes_v2', true);
  }
  // Quién es el cliente (null = aún no se ha preguntado; '' = no se sabe): para que salgan por turnos
  if (!columnas.has('persona')) db.exec('ALTER TABLE rotacion_fondo ADD COLUMN persona TEXT');
  // El nombre que le pusiste tú (JARVIS no lo cambia) y el título de la biblioteca que tenía cuando JARVIS lo miró: si
  // cambias el título en la biblioteca, lo vuelve a mirar
  if (!columnas.has('persona_fija')) db.exec('ALTER TABLE rotacion_fondo ADD COLUMN persona_fija INTEGER NOT NULL DEFAULT 0');
  if (!columnas.has('titulo_visto')) db.exec('ALTER TABLE rotacion_fondo ADD COLUMN titulo_visto TEXT');
  // Si una story sirve para republicarla (null = en la entrada, JARVIS aún no la ha mirado). Lo de antes, sirve.
  if (!columnas.has('nota')) db.exec('ALTER TABLE rotacion_fondo ADD COLUMN nota TEXT');
  // El tipo de contenido (testimonio, reflexión, éxito, tú hablando, otro): null = JARVIS aún no lo ha mirado;
  // categoria_fija = lo has dicho tú
  if (!columnas.has('categoria')) { db.exec('ALTER TABLE rotacion_fondo ADD COLUMN categoria TEXT'); db.exec('ALTER TABLE rotacion_fondo ADD COLUMN categoria_fija INTEGER NOT NULL DEFAULT 0'); }
  if (!columnas.has('util')) { db.exec('ALTER TABLE rotacion_fondo ADD COLUMN util INTEGER'); db.exec('UPDATE rotacion_fondo SET util = 1'); }
  // Una vez: lo que ya estaba mirado y cuyo título se cambió en la biblioteca después de entrar en el Engine se vuelve a
  // mirar (no se sabe qué título vio JARVIS); a lo demás se le apunta el título de ahora
  if (!aj.leer('rotacion_titulos_v1', false)) {
    try {
      const otraVez = new Set();
      for (const f of rows(db.prepare(`SELECT f.id, f.familia, f.archivo, f.creado, p.actualizado FROM rotacion_fondo f JOIN piezas p ON p.id = f.pieza_id
        WHERE f.story_id IS NULL AND f.cliente IS NOT NULL`))) {
        let mime = '';
        try { mime = JSON.parse(f.archivo)?.mime || ''; } catch { /* sin archivo */ }
        if (!IMAGEN.test(mime) && f.actualizado && f.creado && f.actualizado > f.creado) otraVez.add(f.familia || f.id);
      }
      for (const k of otraVez) {
        const donde = typeof k === 'string' ? 'familia = ?' : 'id = ?';
        db.prepare(`UPDATE rotacion_fondo SET cliente = CASE WHEN cliente_fijo = 1 THEN cliente ELSE NULL END, persona = NULL WHERE ${donde}`).run(k);
      }
      db.prepare('UPDATE rotacion_fondo SET titulo_visto = (SELECT COALESCE(p.titulo, \'\') FROM piezas p WHERE p.id = rotacion_fondo.pieza_id) WHERE cliente IS NOT NULL AND pieza_id IS NOT NULL').run();
    } catch { /* nada */ }
    aj.guardar('rotacion_titulos_v1', true);
  }
  // Las que se programaron pero no se pudieron marcar para Instagram (p. ej. faltaba Supabase): se reintenta en cada vuelta
  const colPlan = new Set(rows(db.prepare('PRAGMA table_info(rotacion_plan)')).map((c) => c.name));
  // El título que le puso el Engine a la pieza (el del reel en la biblioteca): si lo cambias tú en el calendario, ya no lo toca
  if (!colPlan.has('titulo_auto')) db.exec('ALTER TABLE rotacion_plan ADD COLUMN titulo_auto TEXT');
  if (!colPlan.has('sin_marcar')) {
    db.exec('ALTER TABLE rotacion_plan ADD COLUMN sin_marcar INTEGER NOT NULL DEFAULT 0');
    // Las de antes de esta columna: lo programado por delante que se quedó sin la casilla de Instagram
    try {
      db.prepare(`UPDATE rotacion_plan SET sin_marcar = 1 WHERE pieza_id IS NOT NULL AND fecha >= date('now','localtime')
        AND pieza_id IN (SELECT id FROM piezas WHERE COALESCE(publicar_ig, 0) = 0 AND ig_estado IS NULL)`).run();
    } catch { /* nada */ }
  }
  // Antes se borraban: las desechadas en las últimas 26 h se olvidan una vez para poder traerlas de nuevo (Instagram
  // da las stories durante 24 h)
  if (!aj.leer('rotacion_rescate_descartadas', false)) {
    try { db.prepare("DELETE FROM rotacion_descartadas WHERE creado >= datetime('now','localtime','-26 hours')").run(); } catch { /* nada */ }
    aj.guardar('rotacion_rescate_descartadas', true);
  }
  // Sin tipos: lo que se apartó «Por decidir» por su tipo entra en el Engine (una vez)
  if (!aj.leer('rotacion_sin_tipos', false)) {
    try { db.prepare('UPDATE rotacion_fondo SET activa = 1, revisar = 0 WHERE revisar = 1').run(); } catch { /* nada */ }
    aj.guardar('rotacion_sin_tipos', true);
  }
  // Los contenedores del día: lo que se programará a la hora de Ajustes (stories de hoy, lo que aún no ha salido y lo
  // ya publicado que vuelve), con su orden y, si la eliges tú, su fecha y hora. «fuera»: lo que has quitado hasta esa hora
  db.exec(`CREATE TABLE IF NOT EXISTS rotacion_caja (
    fondo_id INTEGER PRIMARY KEY,
    caja TEXT NOT NULL,
    orden REAL NOT NULL DEFAULT 0,
    fecha TEXT,
    hora TEXT,
    fijo INTEGER NOT NULL DEFAULT 0,
    creado TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  );
  CREATE TABLE IF NOT EXISTS rotacion_caja_fuera (fondo_id INTEGER PRIMARY KEY)`);
  const colFuera = new Set(rows(db.prepare('PRAGMA table_info(rotacion_caja_fuera)')).map((c) => c.name));
  if (!colFuera.has('motivo')) db.exec('ALTER TABLE rotacion_caja_fuera ADD COLUMN motivo TEXT');
  mkdirSync(dirAudios, { recursive: true });
  const config = () => {
    const { conAudio, deStories, ...c } = { ...AJUSTES, ...aj.leer('rotacion', {}) }; // conAudio y deStories: de cuando había tipos
    return c;
  };
  const dia = (d = ahora()) => d.toLocaleDateString('sv-SE');
  const sumar = (f, n) => { const d = new Date(`${f}T12:00:00`); d.setDate(d.getDate() + n); return d.toLocaleDateString('sv-SE'); };
  const apuntar = (que, detalle) => { db.prepare('INSERT INTO rotacion_registro (fecha, que, detalle) VALUES (?, ?, ?)').run(ahora().toISOString(), que, detalle ? String(detalle).slice(0, 1000) : null); };
  const json = (v, d) => { try { return v ? JSON.parse(v) : d; } catch { return d; } };
  const fila = (f) => (f ? { ...f, archivo: json(f.archivo, null), activa: Boolean(f.activa), pendiente: Boolean(f.pendiente), revisar: Boolean(f.revisar), cliente: f.cliente == null ? null : Boolean(f.cliente), cliente_fijo: Boolean(f.cliente_fijo), persona_fija: Boolean(f.persona_fija) } : null);
  const leerFondo = (id) => fila(db.prepare('SELECT * FROM rotacion_fondo WHERE id = ?').get(Number(id)));
  const piezaDe = (id) => { try { return id ? jarvis.leerPieza(id) : null; } catch { return null; } };

  // ---------- Ajustes ----------
  function ponerAjustes(c = {}) {
    const a = config();
    const n = { ...a };
    if ('activa' in c) {
      n.activa = Boolean(c.activa);
      // Al ponerlo en marcha (otra vez), la programación empieza a su hora: no se recupera la de los días en pausa
      if (n.activa && !a.activa && aj.leer('rotacion_noche') && aj.leer('rotacion_noche') < sumar(dia(), -1)) aj.guardar('rotacion_noche', sumar(dia(), -1));
    }
    if ('porDia' in c) {
      const v = Math.round(Number(c.porDia));
      if (!(v >= 1 && v <= 50)) throw new RotacionError('Entre 1 y 50 publicaciones al día');
      n.porDia = v;
    }
    for (const k of ['desde', 'hasta', 'ingesta']) {
      if (k in c) {
        if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(c[k]))) throw new RotacionError('Las horas van como 07:00');
        n[k] = String(c[k]);
      }
    }
    if ('revisiones' in c) {
      const l = String(c.revisiones || '').split(/[\s,;]+/).filter(Boolean);
      if (l.some((h) => !/^([01]\d|2[0-3]):[0-5]\d$/.test(h))) throw new RotacionError('Las revisiones van como 12:00, 17:00, 23:00');
      n.revisiones = [...new Set(l)].sort().join(', ');
    }
    if ('porDelante' in c) {
      const v = Math.round(Number(c.porDelante));
      if (!(v >= 1 && v <= 30)) throw new RotacionError('De 1 a 30 días programados por delante');
      n.porDelante = v;
    }
    huecos(n.desde, n.hasta, n.porDia);
    if ('cierre' in c) n.cierre = String(c.cierre || '').slice(0, 2000);
    if ('segundosFoto' in c) {
      const s = Math.round(Number(c.segundosFoto));
      if (!(s >= 3 && s <= 30)) throw new RotacionError('Una foto dura entre 3 y 30 segundos');
      n.segundosFoto = s;
    }
    if ('aprender' in c) n.aprender = Boolean(c.aprender);
    if ('objetivoMes' in c) {
      const o = Math.round(Number(c.objetivoMes) || 0);
      if (!(o >= 0 && o <= 5000)) throw new RotacionError('El objetivo del mes va de 0 (automático) a 5000');
      n.objetivoMes = o;
    }
    aj.guardar('rotacion', n);
    alCambiar();
    return config();
  }

  // ---------- El banco de audios ----------
  const audios = () => readdirSync(dirAudios).filter((n) => AUDIO.test(n) && !n.startsWith('.')).sort((a, b) => a.localeCompare(b, 'es'))
    .map((n) => ({ nombre: n, tamano: statSync(path.join(dirAudios, n)).size }));
  async function subirAudio(stream, nombre) {
    const n = String(nombre || '').replace(/[^\p{L}\p{N}._ -]+/gu, '').trim().slice(0, 120);
    if (!AUDIO.test(n)) throw new RotacionError('Sube un audio (mp3, m4a, aac, wav u ogg)');
    let final = n;
    for (let i = 2; existsSync(path.join(dirAudios, final)); i++) final = n.replace(/(\.[^.]+)$/, `-${i}$1`);
    const destino = path.join(dirAudios, final);
    let tam = 0;
    try {
      await pipeline(stream, async function* (f) { for await (const t of f) { tam += t.length; if (tam > 50 * 1024 ** 2) throw new RotacionError('El audio pesa más de 50 MB'); yield t; } }, createWriteStream(destino));
    } catch (e) { rmSync(destino, { force: true }); throw e instanceof RotacionError ? e : new RotacionError(`No se pudo guardar «${n}»`); }
    if (!tam) { rmSync(destino, { force: true }); throw new RotacionError('El audio está vacío'); }
    alCambiar();
    return { nombre: final, tamano: tam };
  }
  const rutaAudio = (n) => {
    const f = path.join(dirAudios, path.basename(String(n || '')));
    if (!AUDIO.test(f) || !existsSync(f)) throw new RotacionError('Ese audio ya no está');
    return f;
  };
  function borrarAudio(n) { rmSync(rutaAudio(n), { force: true }); alCambiar(); return { ok: true }; }
  // El siguiente audio del banco (van rotando)
  function siguienteAudio() {
    const l = audios();
    if (!l.length) return null;
    const i = (Number(aj.leer('rotacion_audio_i', 0)) || 0) % l.length;
    aj.guardar('rotacion_audio_i', i + 1);
    return path.join(dirAudios, l[i].nombre);
  }

  // ---------- El fondo ----------
  const conTipo = () => rows(db.prepare('SELECT * FROM rotacion_fondo')).map(fila);
  const esFoto = (f) => IMAGEN.test(f.archivo?.mime || '');
  // Lo que entró del Laboratorio se enlaza con su vídeo: misma grabación y mismo corte = misma familia
  function enlazarLaboratorio() {
    try {
      db.exec(`UPDATE rotacion_fondo SET
        familia = (SELECT 'motor:' || v.proyecto_id || ':' || COALESCE(v.clip, 0) FROM motor_versiones v WHERE v.pieza_id = rotacion_fondo.pieza_id ORDER BY v.id LIMIT 1),
        orden = (SELECT COALESCE(v.titulo, 0) * 100 + COALESCE(v.hook, 0) FROM motor_versiones v WHERE v.pieza_id = rotacion_fondo.pieza_id ORDER BY v.id LIMIT 1)
        WHERE familia IS NULL AND pieza_id IN (SELECT pieza_id FROM motor_versiones WHERE pieza_id IS NOT NULL)`);
    } catch { /* sin Laboratorio */ }
  }
  // Fuera de la programación: lo que está en residuos y lo que aún está en la entrada (JARVIS no ha visto si sirve)
  const fueraHoy = () => new Set([...rows(db.prepare('SELECT fondo_id FROM rotacion_caja_fuera')).map((r) => r.fondo_id), ...rows(db.prepare('SELECT id FROM rotacion_fondo WHERE util IS NULL')).map((r) => r.id)]);
  const candidatasPlan = (ocupadas, famFuera = null) => { enlazarLaboratorio(); return agrupar(conTipo(), new Set([...ocupadas, ...fueraHoy()]), famFuera); };
  // El orden que le diste en los contenedores (lo de antes, primero)
  // El orden de los contenedores (por pieza y, de las versiones del Laboratorio, por vídeo: sale la versión que toca)
  const prioridadCajas = () => {
    const m = new Map();
    rows(db.prepare('SELECT c.fondo_id, f.familia FROM rotacion_caja c LEFT JOIN rotacion_fondo f ON f.id = c.fondo_id ORDER BY c.orden, c.fondo_id')).forEach((r, i) => {
      m.set(r.fondo_id, i);
      if (r.familia && !m.has(`fam:${r.familia}`)) m.set(`fam:${r.familia}`, i);
    });
    return m;
  };

  // ---------- Lo aprendido: reproducciones de cada pieza del fondo y de cada franja horaria ----------
  function aprendizaje() {
    const leer = (sql, ...a) => { try { return rows(db.prepare(sql), ...a); } catch { return []; } };
    const r = rendimiento({ medidas: leer('SELECT pl.fondo_id, m.views, m.fecha FROM rotacion_plan pl JOIN piezas p ON p.id = pl.pieza_id JOIN ig_media m ON m.id = p.ig_media_id WHERE m.views IS NOT NULL'), ahora: ahora() });
    return { ...r, valores: valorFranjas({ media: leer('SELECT fecha, views FROM ig_media WHERE fecha >= ?', sumar(dia(), -32)), ahora: ahora() }) };
  }
  const descansaHasta = (f, ap) => (ap.activo && f.ultima && ap.porFondo.get(f.id)?.nivel === 'floja' ? sumar(f.ultima, APRENDER.descanso + 1) : null);
  const conRendimiento = (f, ap) => { const r = ap?.porFondo.get(f.id); return r ? { ...f, media: r.media, medida: r.n, ratio: r.ratio, nivel: r.nivel } : { ...f, media: null, medida: 0, ratio: null, nivel: null }; };
  function anadir({ pieza_id, archivo, descripcion = null, story_id = null }) {
    const { lastInsertRowid } = db.prepare('INSERT OR IGNORE INTO rotacion_fondo (pieza_id, archivo, descripcion, story_id, util) VALUES (?, ?, ?, ?, ?)')
      .run(pieza_id || null, JSON.stringify(archivo), descripcion, story_id, story_id && redactar ? null : 1);
    return lastInsertRowid ? leerFondo(lastInsertRowid) : null;
  }
  // Lo de la biblioteca que puede entrar: con una foto o un vídeo, que no es ya del fondo ni una publicación de la rotación
  function candidatas() {
    const ya = new Set(rows(db.prepare('SELECT pieza_id FROM rotacion_fondo WHERE pieza_id IS NOT NULL')).map((r) => r.pieza_id));
    return jarvis.listarPiezas().filter((p) => !ya.has(p.id) && !String(p.origen_ref || '').startsWith('rotacion:') && p.archivos?.[0] && (VIDEO.test(p.archivos[0].mime) || IMAGEN.test(p.archivos[0].mime)))
      .map((p) => ({ id: p.id, titulo: p.titulo, carpeta: p.carpeta, archivo: p.archivos[0], estado: p.estado, fecha: p.fecha }));
  }
  function anadirDeBiblioteca({ piezas = [] }) {
    const lista = (Array.isArray(piezas) ? piezas : []).map(Number).slice(0, 500);
    if (!lista.length) throw new RotacionError('Elige al menos una pieza');
    const nuevas = [];
    for (const id of lista) {
      const p = piezaDe(id);
      const a = p?.archivos?.[0];
      if (!a || !(VIDEO.test(a.mime) || IMAGEN.test(a.mime))) continue;
      if (db.prepare('SELECT id FROM rotacion_fondo WHERE pieza_id = ?').get(p.id)) continue;
      const f = anadir({ pieza_id: p.id, archivo: a });
      if (f) nuevas.push(f);
    }
    cajasAlDia(true);
    alCambiar();
    return { anadidas: nuevas.length };
  }
  // Para el calendario: de cada pieza del fondo, si es un cliente hablando y quién
  function marcas() {
    const porFondo = {};
    for (const f of conTipo()) porFondo[f.id] = { cliente: f.cliente, persona: f.persona || null, fijo: f.cliente_fijo, personaFija: f.persona_fija, contenido: tipoDe(f), contenidoFijo: f.categoria_fija };
    return { porFondo };
  }
  function cambiarFondo(id, c = {}) {
    const f = leerFondo(id);
    if (!f) throw new RotacionError('Esa pieza ya no está en la rotación');
    if ('activa' in c) db.prepare('UPDATE rotacion_fondo SET activa = ?, revisar = 0 WHERE id = ?').run(c.activa ? 1 : 0, f.id);
    if ('cliente' in c) {
      marcarCliente(f, Boolean(c.cliente), true);
      // Si deja de ser un testimonio, JARVIS vuelve a mirar de qué tipo es
      if (!c.cliente) db.prepare(`UPDATE rotacion_fondo SET categoria = NULL, categoria_fija = 0 WHERE ${f.familia ? 'familia = ?' : 'id = ?'} AND categoria = 'testimonio'`).run(f.familia || f.id);
    }
    if ('persona' in c) ponerPersona(f, String(c.persona || '').trim().slice(0, 80), true);
    if ('tipo' in c) {
      const t = leerTipo(c.tipo);
      if (!t) throw new RotacionError(`Tipo no válido (${Object.keys(TIPOS).join(', ')})`);
      // Un testimonio es un cliente hablando; cualquier otro tipo, no
      if ((t === 'testimonio') !== esCliente(f)) marcarCliente(f, t === 'testimonio', true);
      ponerCategoria(f, t, true);
    }
    alCambiar();
    return leerFondo(f.id);
  }
  // Eliminar del todo: una story se borra de la biblioteca y se apunta para no volver a traerla; lo demás solo sale del
  // Engine (sigue en la biblioteca)
  function eliminarFondo(id) {
    const f = leerFondo(id);
    if (!f) return { ok: true };
    if (f.story_id) descartarStory(f, f.tipo, 'eliminada por ti');
    else db.prepare('DELETE FROM rotacion_fondo WHERE id = ?').run(f.id);
    alCambiar();
    return { ok: true };
  }
  function eliminarVarias(ids = []) {
    const lista = (Array.isArray(ids) ? ids : []).map(Number).filter(Boolean).slice(0, 500);
    for (const id of lista) eliminarFondo(id);
    return { eliminadas: lista.length };
  }
  function meterVarias(ids = []) {
    const lista = (Array.isArray(ids) ? ids : []).map(Number).filter(Boolean).slice(0, 500);
    for (const id of lista) db.prepare('UPDATE rotacion_fondo SET activa = 1, revisar = 0 WHERE id = ?').run(id);
    alCambiar();
    return { metidas: lista.length };
  }
  function quitarFondo(id) {
    db.prepare('DELETE FROM rotacion_fondo WHERE id = ?').run(Number(id));
    alCambiar();
    return { ok: true };
  }
  function fondo({ tipo = null, nivel = null } = {}) {
    enlazarLaboratorio();
    const ultimoPlan = new Map(rows(db.prepare('SELECT fondo_id, MAX(fecha) AS f FROM rotacion_plan GROUP BY fondo_id')).map((r) => [r.fondo_id, r.f]));
    const ap = aprendizaje();
    const hoy = dia();
    const vale = { foto: esFoto, video: (f) => !esFoto(f), cliente: esCliente, otros: (f) => !esCliente(f), sintipo: (f) => !tipoDe(f), ...Object.fromEntries(Object.keys(TIPOS).map((t) => [t, (f) => tipoDe(f) === t])) }[tipo] || (() => true);
    return conTipo().filter((f) => (tipo === 'revisar' ? f.revisar : f.revisar ? false : vale(f))).map((f) => {
      const hasta = descansaHasta(f, ap);
      return { ...conRendimiento(f, ap), contenido: tipoDe(f), titulo: tituloDe(f), transcripcion: undefined, proxima: ultimoPlan.get(f.id) || null, descansaHasta: hasta && hasta > hoy ? hasta : null };
    }).filter((f) => (nivel === 'descansando' ? f.descansaHasta : nivel === 'sin-datos' ? !f.medida : nivel ? f.nivel === nivel : true))
      .sort((a, b) => (nivel ? (b.ratio ?? 0) - (a.ratio ?? 0) : 0) || b.id - a.id);
  }

  // ---------- Info de un vídeo (duración y si tiene sonido) ----------
  async function info(ruta) {
    const err = await correr(await ff(), ['-hide_banner', '-i', ruta], ejecutar, { conSalida: true, limite: 60_000 }).catch(() => '');
    const m = String(err).match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
    return { duracion: m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null, audio: /Stream #.*Audio:/.test(err) };
  }
  // Una story que eliminas: fuera del fondo y de la biblioteca, y apuntada para no volver a bajarla
  function descartarStory(f, tipo, motivo = null) {
    db.prepare('INSERT OR IGNORE INTO rotacion_descartadas (story_id, tipo) VALUES (?, ?)').run(String(f.story_id), tipo);
    db.prepare('DELETE FROM rotacion_fondo WHERE id = ?').run(f.id);
    const borrar = new Set([f.archivo?.path].filter(Boolean));
    if (f.pieza_id) { try { for (const a of jarvis.borrarPieza(f.pieza_id).pieza?.archivos || []) borrar.add(a.path); } catch { /* ya no estaba */ } }
    for (const r of borrar) { try { archivos.borrar(r); } catch { /* ya no estaba */ } }
    apuntar('stories', `Story eliminada${motivo ? `: ${motivo}` : ''}`);
  }
  // ---------- Traer las stories del día a la biblioteca y al fondo ----------
  async function ingerir() {
    if (!instagram?.stories) throw new RotacionError('Instagram no está conectado');
    const { stories } = await instagram.stories();
    const nuevas = [];
    let ya = 0, eliminadas = 0, sinArchivo = 0;
    for (const s of stories) {
      if (db.prepare('SELECT 1 FROM rotacion_descartadas WHERE story_id = ?').get(String(s.id))) { ya++; eliminadas++; continue; }
      if (db.prepare('SELECT id FROM rotacion_fondo WHERE story_id = ?').get(String(s.id))) { ya++; continue; }
      if (!s.media_url) { sinArchivo++; continue; } // Instagram no da el archivo (p. ej. lleva música con derechos)
      const video = s.tipo === 'video';
      const r = await fetchImpl(s.media_url, { signal: AbortSignal.timeout(5 * 60_000) });
      if (!r.ok || !r.body) { log(`Story ${s.id}: Instagram respondió ${r.status}`); continue; }
      const cuando = s.fecha ? new Date(s.fecha) : ahora();
      const f = cuando.toLocaleDateString('sv-SE');
      const h = cuando.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', hour12: false });
      const a = await archivos.guardar(Readable.fromWeb(r.body), { nombre: `story-${f}_${h.replace(':', '')}-${s.id}.${video ? 'mp4' : 'jpg'}`, mime: video ? 'video/mp4' : 'image/jpeg' });
      const p = jarvis.crearPieza({ titulo: `Story ${f} ${h}`, estado: 'listo', formato: 'reel', carpeta: `Stories/${f}`, archivos: [a], origen_ref: `story:${s.id}`, origen: 'dashboard', registrarActividad: false });
      const fo = anadir({ pieza_id: p.id, archivo: a, story_id: String(s.id) });
      if (fo) nuevas.push(fo.id);
    }
    apuntar('stories', `${nuevas.length} nuevas, ${ya} ya estaban${sinArchivo ? `, ${sinArchivo} que Instagram no deja descargar` : ''}`);
    alCambiar();
    return { nuevas: nuevas.length, yaEstaban: ya, eliminadas, sinArchivo };
  }

  // ---------- El plan de un día ----------
  const planDe = (fecha) => rows(db.prepare('SELECT * FROM rotacion_plan WHERE fecha = ? ORDER BY hora, id'), fecha);
  // Las imágenes de Laboratorio → Frases (post estilo tweet, chat, nota, carrusel…) salen tal cual, como post 4:5 o
  // carrusel, no como reel: son para leerse en el feed. Solo si son JPG (la API de Instagram no admite otra cosa)
  const esJpgA = (a) => /^image\/jpe?g$/.test(a?.mime || '') || /\.jpe?g$/i.test(a?.nombre || '');
  function postDeFrase(f) {
    const p = f.pieza_id ? piezaDe(f.pieza_id) : null;
    if (!p || !String(p.origen_ref || '').startsWith('frase:') || !['post', 'carrusel'].includes(p.formato)) return null;
    const l = p.archivos || [];
    if (!l.length || l.length > 10 || !l.every(esJpgA) || l.some((a) => !archivos.existe(a.path))) return null;
    return l;
  }
  async function renderizar(f, tmp) {
    const post = postDeFrase(f);
    if (post) return { archivo: post[0], archivos: post, formato: post.length > 1 ? 'carrusel' : 'post', nuevo: false, audio: null };
    const c = config();
    const origen = archivos.ruta(f.archivo.path);
    const base = `rotacion-${f.id}-${Date.now()}`;
    // Las fotos salen con un audio del banco; los vídeos, con su sonido (y si no tienen, con uno del banco)
    if (IMAGEN.test(f.archivo.mime)) {
      const audio = siguienteAudio();
      const salida = path.join(tmp, `${base}.mp4`);
      await correr(await ff(), argsFoto({ foto: origen, audio, segundos: c.segundosFoto, salida }), ejecutar);
      return { archivo: await archivos.guardar(createReadStream(salida), { nombre: `${base}.mp4`, mime: 'video/mp4' }), nuevo: true, audio: audio ? path.basename(audio) : null };
    }
    const d = await info(origen);
    const audio = d.audio ? null : siguienteAudio();
    if (!audio) return { archivo: f.archivo, nuevo: false, audio: null };
    const salida = path.join(tmp, `${base}.mp4`);
    await correr(await ff(), argsVideoAudio({ video: origen, audio, duracion: d.duracion, salida }), ejecutar);
    return { archivo: await archivos.guardar(createReadStream(salida), { nombre: `${base}.mp4`, mime: 'video/mp4' }), nuevo: true, audio: path.basename(audio) };
  }

  // Una imagen para que JARVIS vea de qué va: la propia foto o un fotograma del vídeo
  async function vistaDe(f, dir, k, en = 0.3) {
    mkdirSync(dir, { recursive: true });
    const origen = archivos.ruta(f.archivo.path);
    if (esFoto(f)) {
      const foto = path.join(dir, `${k + 1}${path.extname(origen) || '.jpg'}`);
      await pipeline(createReadStream(origen), createWriteStream(foto));
      return foto;
    }
    const d = await info(origen);
    const foto = path.join(dir, en === 0.3 ? `${k + 1}.jpg` : `${k + 1}-${Math.round(en * 100)}.jpg`);
    await correr(await ff(), ['-v', 'error', '-y', '-ss', String(((d.duracion || 2) * en).toFixed(2)), '-i', origen, '-frames:v', '1', '-vf', 'scale=540:-2', '-q:v', '4', foto], ejecutar, { limite: 60_000 }).catch(() => {});
    return existsSync(foto) ? foto : null;
  }

  let trabajando = false;
  let enCiclo = false;
  // Lo que ocupa un día: las publicaciones del Engine que siguen ese día en el calendario (si borras una o la llevas a
  // otro día, su hueco queda libre; una que dio error al prepararse tampoco lo ocupa) y lo demás que está programado para
  // salir solo o ya ha salido ese día por otro lado (al publicarse se le quita la casilla, pero sigue contando)
  function ocupacion(fecha, quedan = planDe(fecha), piezas = jarvis.listarPiezas()) {
    const porPieza = new Map(piezas.map((p) => [p.id, p]));
    const vivas = quedan.filter((q) => q.pieza_id && porPieza.get(q.pieza_id)?.fecha === fecha);
    const delPlan = new Set(quedan.map((q) => q.pieza_id).filter(Boolean));
    const otras = piezas.filter((p) => p.fecha === fecha && !delPlan.has(p.id) && p.ig_estado !== 'error' && (p.publicar_ig || p.ig_estado === 'publicado' || p.ig_estado === 'procesando')).length;
    return { vivas, otras };
  }
  // La cola: lo programado que aún no ha salido (hoy o más adelante). Lo publicado, lo que dio error o lo que se quedó
  // atrás sin salir puede volver a entrar.
  function enCola() {
    const ids = new Set();
    for (const pl of rows(db.prepare('SELECT fondo_id, pieza_id FROM rotacion_plan WHERE fecha >= ? AND pieza_id IS NOT NULL'), dia())) {
      const p = piezaDe(pl.pieza_id);
      if (p && p.ig_estado !== 'publicado' && p.ig_estado !== 'error') ids.add(pl.fondo_id);
    }
    return ids;
  }
  // completar: si ese día ya tiene plan, no se toca lo que hay y solo se añade en los huecos libres lo del fondo que
  // aún no está (p. ej. las stories que entraron después de preparar el día)
  // solo: solo esas piezas del fondo (para llevar lo nuevo que no cabe al siguiente día con hueco)
  async function planificar(fecha, { rehacer = false, completar = false, solo = null } = {}) {
    if (trabajando) throw new RotacionError('Ya se está preparando un plan: espera a que termine');
    const c = config();
    const yaHay = planDe(fecha);
    if (yaHay.length && !rehacer && !completar) return { fecha, programadas: 0, yaEstaba: true };
    trabajando = true;
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'jarvis-rotacion-'));
    try {
      // Rehacer: se quita lo que aún no ha salido de ese día
      if (rehacer) {
        for (const pl of yaHay) {
          const p = piezaDe(pl.pieza_id);
          if (p && (p.ig_estado === 'publicado' || p.ig_estado === 'procesando')) continue;
          if (p) { try { const { pieza } = jarvis.borrarPieza(p.id); if (pl.render) for (const a of pieza?.archivos || []) archivos.borrar(a.path); } catch { /* ya no estaba */ } }
          db.prepare('DELETE FROM rotacion_plan WHERE id = ?').run(pl.id);
        }
      }
      const quedan = planDe(fecha);
      const { vivas, otras } = ocupacion(fecha, quedan);
      const libres = huecos(c.desde, c.hasta, c.porDia).filter((h) => !vivas.some((q) => q.hora === h));
      // Si es hoy, solo las horas que aún no han pasado
      const yaHora = ahora().toTimeString().slice(0, 5);
      let horas = fecha === dia() ? libres.filter((h) => h > yaHora) : libres;
      // Lo que ya está programado (o ya ha salido) ese día por otro lado (Grok, tú…) también cuenta para el objetivo del día
      const caben = Math.max(0, c.porDia - otras - vivas.length);
      // Hoy se ha quedado corto (p. ej. JARVIS estaba apagado o se quitó algo) y ya no quedan horas fijas para lo que
      // falta: se reparte lo que falta entre ahora y el final de la franja, con al menos 10 minutos entre una y otra
      if (fecha === dia() && horas.length < caben) {
        const ini = Math.max(aMin(c.desde), aMin(yaHora) + 5);
        const fin = aMin(c.hasta);
        const n = Math.min(caben, Math.floor((fin - ini) / 10) + 1);
        if (fin > ini && n > horas.length) {
          const ocupadas = new Set(vivas.map((q) => q.hora));
          const densas = [...new Set(Array.from({ length: n }, (_, i) => aHora(n === 1 ? ini : ini + Math.round((i * (fin - ini)) / (n - 1)))))].filter((h) => !ocupadas.has(h));
          if (densas.length > horas.length) horas = densas;
        }
      }
      if (horas.length > caben) horas = caben ? [...new Set(Array.from({ length: caben }, (_, i) => horas[caben === 1 ? 0 : Math.round((i * (horas.length - 1)) / (caben - 1))]))] : [];
      if (!horas.length) return { fecha, programadas: 0, lleno: true };
      // Lo que ya está en la cola (programado y aún sin salir) no se repite: vuelve cuando se publique
      const usados = new Set([...quedan.map((q) => q.fondo_id), ...enCola()]);
      const ap = c.aprender ? aprendizaje() : null;
      const aprende = Boolean(ap?.activo);
      // solo: esas piezas del fondo y, de un vídeo del Laboratorio, cualquiera de sus versiones (sale la que toca, que
      // puede no ser la que estaba)
      const soloIds = solo ? new Set(solo.map(Number)) : null;
      const soloFam = soloIds ? new Set(rows(db.prepare('SELECT id, familia FROM rotacion_fondo WHERE familia IS NOT NULL')).filter((r) => soloIds.has(r.id)).map((r) => r.familia)) : null;
      const enSolo = (f) => !soloIds || soloIds.has(f.id) || Boolean(f.familia && soloFam.has(f.familia));
      const prio = prioridadCajas();
      const preparar = (f) => ({ ...conRendimiento(paraMezcla(f), ap), clase: esFoto(f) ? 'foto' : 'video', prioridad: prio.get(f.id) ?? (f.familia ? prio.get(`fam:${f.familia}`) : undefined) });
      // Los posts de Frases (imagen 4:5 o carrusel): como mucho uno al día y uno cada 3 días más o menos
      const bloqueoPost = postCerca(fecha);
      let conPost = false;
      // Las versiones de un vídeo del Laboratorio: como mucho una cada 3 días (programada o ya salida), cada vez la
      // siguiente que no esté ya en la cola
      const famDia = new Set(rows(db.prepare(`SELECT DISTINCT f.familia FROM rotacion_plan pl JOIN rotacion_fondo f ON f.id = pl.fondo_id
        WHERE pl.pieza_id IS NOT NULL AND f.familia IS NOT NULL AND pl.fecha > ? AND pl.fecha < ?`), sumar(fecha, -DIAS_ENTRE_VERSIONES), sumar(fecha, DIAS_ENTRE_VERSIONES)).map((r) => r.familia));
      const pool = candidatasPlan(usados, famDia).filter(enSolo).map(preparar).sort(porPrioridad)
        .filter((f) => { if (!postDeFrase(f)) return true; if (bloqueoPost || conPost) return false; conPost = true; return true; });
      // Lo que no es de clientes, como siempre; los clientes, por turnos (ordenClientes)
      const eleccion = elegir({ fondo: pool.filter((f) => !esCliente(f)), n: horas.length, aprender: aprende, fecha });
      const { pendientes, descansan } = eleccion;
      // Un solo testimonio de cada persona al día (si no hay bastantes clientes distintos, sale lo demás)
      const yaPersonas = new Set(vivas.map((q) => fondoMezcla().find((x) => x.id === q.fondo_id)).filter((f) => f && esCliente(f)).map(clavePersona));
      const turnos = ordenClientes(pool.filter((f) => f.activa && esCliente(f)), ultimaPorPersona()).filter((f) => { const k = clavePersona(f); if (yaPersonas.has(k)) return false; yaPersonas.add(k); return true; });
      if (!eleccion.elegidos.length && !turnos.length) {
        // Quedan piezas, pero son de clientes que ese día ya salen (uno de cada persona al día): este día no admite
        // más, pero la cola no se ha acabado; siguen al día siguiente
        if (pool.some((f) => f.activa)) return { fecha, programadas: 0, lleno: true, mezcla: true };
        if (quedan.length || soloIds) return { fecha, programadas: 0, nadaNuevo: true };
        throw new RotacionError('No hay nada en la rotación: añade contenido de la biblioteca');
      }
      // La mezcla del día: nunca dos clientes hablando seguidos; si falta de lo otro, se reutiliza lo que no es de
      // clientes (primero lo que no está en la cola; luego lo programado otro día, lo de hace más tiempo primero), nunca
      // dos veces el mismo día
      const porId = new Map(fondoMezcla().map((f) => [f.id, f]));
      const delDia = vivas.filter((q) => piezaDe(q.pieza_id)?.ig_estado !== 'error');
      const yaClientes = delDia.filter((q) => esCliente(porId.get(q.fondo_id))).length;
      const enPool = new Set(pool.map((f) => f.id));
      const reserva = soloIds ? [] : [
        ...pool.filter((f) => f.activa && !esCliente(f)).sort(antiguo),
        ...agrupar(fondoMezcla(), new Set([...quedan.map((q) => q.fondo_id), ...fueraHoy()])).filter((f) => f.activa && !esCliente(f) && !enPool.has(f.id)).map(preparar).sort(antiguo),
      ];
      // Los testimonios, como mucho lo que les toca al repartir el día entre los tipos que hay
      const tope = Math.max(1, Math.ceil((delDia.length + horas.length) / Math.max(1, cuantosTipos([...turnos, ...pool.filter((f) => f.activa)]))));
      const mz = mezclar({ elegidos: [...turnos, ...eleccion.elegidos], n: horas.length, reserva, yaClientes, yaOtros: delDia.length - yaClientes, tope });
      const elegidos = mz.elegidos;
      if (!elegidos.length) return { fecha, programadas: 0, lleno: true, mezcla: true };
      if (!soloIds) {
        db.prepare('UPDATE rotacion_fondo SET pendiente = 0').run();
        for (const id of pendientes) db.prepare('UPDATE rotacion_fondo SET pendiente = 1 WHERE id = ?').run(id);
      }
      // Clientes, fotos y vídeos alternados y, si está aprendiendo, lo mejor a las mejores horas. Si hay menos piezas que huecos, se
      // reparten por todo el día (no todas por la mañana)
      // Si el día ya tenía cosas, lo nuevo se encaja en los huecos sin dejar dos clientes juntos
      const pares = delDia.length
        ? encajar({ items: alternar(elegidos, fecha), horas: repartir(horas, elegidos.length), existentes: delDia.map((q) => ({ hora: piezaDe(q.pieza_id)?.hora || q.hora, cliente: esCliente(porId.get(q.fondo_id)), tipo: tipoDe(porId.get(q.fondo_id)) })) })
        : colocar({ items: elegidos, horas, semilla: fecha, valores: aprende ? ap.valores : null });
      const orden = pares.map((x) => x.item);
      const usar = pares.map((x) => x.hora);
      if (!orden.length) return { fecha, programadas: 0, lleno: true, mezcla: true };
      const { hechas, fallos, cuerpos } = await publicarEn(fecha, orden, usar, tmp);
      apuntar('plan', `${fecha}: ${hechas} programadas${mz.reutilizadas ? ` (${mz.reutilizadas} reutilizadas para no juntar clientes)` : ''}${(mz.fuera.length || orden.length < elegidos.length) && orden.length < horas.length ? ` · ${horas.length - orden.length} huecos sin llenar: falta contenido que no sea de clientes` : ''}${pendientes.length ? `, ${pendientes.length} pendientes para el día siguiente` : ''}${fallos.length ? ` · ${fallos.length} con error: ${fallos.slice(0, 3).join(' · ')}` : ''}${cuerpos ? '' : ' · sin captions nuevos (solo el cierre)'}${aprende ? ` · aprendiendo: ${orden.filter((f) => f.nivel === 'top').length} de las que mejor van, ${descansan.length} flojas descansan` : ''}`);
      log(`Rotación: ${fecha}, ${hechas} programadas`);
      return { fecha, programadas: hechas, pendientes: pendientes.length, errores: fallos.slice(0, 10), captions: Boolean(cuerpos), reutilizadas: mz.reutilizadas, ...(orden.length < horas.length && (mz.fuera.length || orden.length < elegidos.length) ? { lleno: true, mezcla: true } : {}) };
    } finally {
      trabajando = false;
      rmSync(tmp, { recursive: true, force: true });
      alCambiar();
    }
  }

  // Captions (una sola petición a JARVIS), vídeo y pieza programada de cada una, a su hora
  async function publicarEn(fecha, orden, usar, tmp) {
    const c = config();
    // Captions: uno nuevo para cada publicación (una sola petición a JARVIS) + el cierre fijo
    // Sin descripción, JARVIS mira la foto o un fotograma del vídeo
    let cuerpos = null;
    // Los testimonios de un cliente con caption propio (Ajustes) llevan ese, tal cual: no pasan por JARVIS
    const listaClientes = captionsClientes();
    const fijos = orden.map((f) => (esCliente(f) ? captionDeCliente(f.persona, listaClientes) : null));
    // Los pantallazos de éxito llevan solo tu caption predeterminado (el cierre), sin nada delante
    const soloCierre = orden.map((f) => tipoDe(f) === 'exito' && Boolean(String(c.cierre || '').trim()));
    const aRedactar = orden.map((f, i) => (fijos[i] || soloCierre[i] ? null : i)).filter((i) => i !== null);
    if (redactar && aRedactar.length) {
      const dirVista = dirRevision ? path.join(dirRevision, `rot-captions-${fecha}-${Date.now()}`) : null;
      try {
        const items = [];
        for (const k of aRedactar) {
          const f = orden[k];
          const pz = piezaDe(f.pieza_id);
          const it = { descripcion: f.descripcion, transcripcion: f.transcripcion, contexto: pz?.caption && !String(pz.origen_ref || '').startsWith('story:') ? pz.caption : null };
          if (!f.descripcion && dirVista) it.vista = await vistaDe(f, dirVista, k);
          items.push(it);
        }
        const escritos = leerCaptions(await redactar({ prompt: promptCaptions(items), limiteMs: (items.some((x) => x.vista) ? 12 : 8) * 60_000 }), items.length);
        if (escritos) { cuerpos = orden.map(() => null); aRedactar.forEach((k, j) => { cuerpos[k] = escritos[j] || null; }); }
      } catch (e) { log(`Rotación: los captions no han salido (${e.message})`); } finally { if (dirVista) rmSync(dirVista, { recursive: true, force: true }); }
    }
    // Las horas ocupadas por otras publicaciones de ese día se corren unos minutos
    const ocupadas = new Set(jarvis.listarPiezas().filter((p) => p.fecha === fecha && p.hora).map((p) => p.hora));
    let hechas = 0;
    const fallos = [];
    for (let i = 0; i < orden.length; i++) {
      const f = orden[i];
      let hora = usar[i];
      for (let k = 0; k < 10 && ocupadas.has(hora); k++) hora = aHora(aMin(hora) + 2);
      ocupadas.add(hora);
      try {
        const r = await renderizar(f, tmp);
        const caption = soloCierre[i] ? String(c.cierre).trim() : unirCaption(fijos[i] || cuerpos?.[i] || '', c.cierre);
        const titulo = nombreReel(f);
        const p = jarvis.crearPieza({ titulo, estado: 'listo', formato: r.formato || 'reel', carpeta: 'Rotación', archivos: r.archivos || [r.archivo], caption, fecha, hora, origen_ref: `rotacion:${f.id}`, origen: 'dashboard', registrarActividad: false });
        const fila = db.prepare('INSERT INTO rotacion_plan (fecha, hora, fondo_id, pieza_id, render, titulo_auto) VALUES (?, ?, ?, ?, ?, ?)').run(fecha, hora, f.id, p.id, r.nuevo ? r.archivo.path : null, titulo);
        db.prepare('UPDATE rotacion_fondo SET veces = veces + 1, ultima = CASE WHEN ultima IS NULL OR ultima < ? THEN ? ELSE ultima END WHERE id = ?').run(fecha, fecha, f.id);
        if (publicadorIg) {
          try { publicadorIg.marcar(p.id, true); } catch (e) {
            fallos.push(`${hora}: ${e.message}`);
            db.prepare('UPDATE rotacion_plan SET sin_marcar = 1 WHERE id = ?').run(fila.lastInsertRowid);
          }
        }
        hechas++;
      } catch (e) {
        fallos.push(`${hora}: ${e.message}`);
        db.prepare('INSERT INTO rotacion_plan (fecha, hora, fondo_id, error) VALUES (?, ?, ?, ?)').run(fecha, hora, f.id, String(e.message).slice(0, 300));
      }
      alCambiar();
    }
    return { hechas, fallos, cuerpos: cuerpos || (fijos.some(Boolean) && !aRedactar.length ? fijos : null) };
  }

  // Captions de clientes (Ajustes): [{ nombre, caption }]. Al guardar, lo programado de ese cliente que aún no ha salido
  // se cambia al caption nuevo (si lo pides)
  const captionsClientes = () => (Array.isArray(aj.leer('captions_clientes', [])) ? aj.leer('captions_clientes', []) : []);
  function verCaptionsClientes() {
    return { lista: captionsClientes(), personas: personasConocidas().sort((a, b) => a.localeCompare(b, 'es')) };
  }
  function ponerCaptionsClientes({ lista = [], aplicar = true } = {}) {
    if (!Array.isArray(lista)) throw new RotacionError('Lista no válida');
    const vistos = new Set();
    const limpia = [];
    for (const x of lista) {
      const nombre = String(x?.nombre || '').trim().slice(0, 80);
      const caption = String(x?.caption || '').trim().slice(0, 2200);
      if (!nombre && !caption) continue;
      if (!nombre) throw new RotacionError('Falta el nombre de un cliente');
      if (!caption) throw new RotacionError(`Falta el caption de ${nombre}`);
      const k = llanoNombre(nombre);
      if (vistos.has(k)) throw new RotacionError(`${nombre} está dos veces`);
      vistos.add(k);
      limpia.push({ nombre, caption });
    }
    aj.guardar('captions_clientes', limpia);
    let cambiadas = 0;
    if (aplicar) {
      const c = config();
      const filas = rows(db.prepare(`SELECT pl.pieza_id, f.persona, f.cliente FROM rotacion_plan pl JOIN rotacion_fondo f ON f.id = pl.fondo_id
        WHERE pl.pieza_id IS NOT NULL AND pl.fecha >= ?`), dia());
      for (const r of filas) {
        if (!esCliente(r)) continue;
        const fijo = captionDeCliente(r.persona, limpia);
        if (!fijo) continue;
        const p = piezaDe(r.pieza_id);
        if (!p || p.estado === 'publicado' || ["publicado", "procesando"].includes(p.ig_estado) || p.ig_media_id) continue;
        const nuevo = unirCaption(fijo, c.cierre);
        if (p.caption === nuevo) continue;
        try { jarvis.actualizarPieza(p.id, { caption: nuevo }); cambiadas++; } catch { /* la siguiente */ }
      }
      if (cambiadas) alCambiar();
    }
    return { ...verCaptionsClientes(), cambiadas };
  }
  // Dejar de publicar en masa: el Engine se pone en pausa y se borra del calendario todo lo que tenía programado y aún no
  // ha salido (sus vídeos preparados también). Lo publicado y lo que se está publicando en ese momento no se toca; lo que
  // programaste tú fuera del Engine, tampoco. El fondo se queda como está, por si un día lo vuelves a poner en marcha.
  function vaciarProgramado() {
    ponerAjustes({ activa: false });
    let borradas = 0;
    for (const pl of rows(db.prepare('SELECT * FROM rotacion_plan WHERE fecha >= ? AND pieza_id IS NOT NULL ORDER BY fecha, hora'), sumar(dia(), -1))) {
      const p = piezaDe(pl.pieza_id);
      if (p && (['publicado', 'procesando'].includes(p.ig_estado) || p.ig_media_id || p.estado === 'publicado')) continue;
      if (p) quitarDelPlan(pl, p);
      else db.prepare('DELETE FROM rotacion_plan WHERE id = ?').run(pl.id);
      borradas++;
    }
    apuntar('plan', `Loop Engine en pausa y calendario vaciado: ${borradas} ${borradas === 1 ? 'publicación programada borrada' : 'publicaciones programadas borradas'}`);
    alCambiar();
    return { borradas };
  }

  // La cola sigue a tus Ajustes y a lo que pausas: lo pausado sale de lo programado y, si bajas las publicaciones al día,
  // lo que sobra de cada día vuelve a la cola (primero lo que se republica, de lo último del día hacia atrás). No se toca
  // lo publicado, lo que se está publicando, lo que sale en menos de 30 minutos ni lo que moviste tú a mano.
  function ajustarCola() {
    const c = config();
    const limite = new Date(ahora().getTime() + 30 * 60_000);
    const porId = new Map(conTipo().map((f) => [f.id, f]));
    const movible = (pl, p) => p && !['publicado', 'procesando'].includes(p.ig_estado) && !p.ig_media_id && p.estado !== 'publicado'
      && p.fecha === pl.fecha && (p.hora || pl.hora) === pl.hora && new Date(`${pl.fecha}T${pl.hora}:00`) >= limite;
    let pausadas = 0;
    let sobran = 0;
    for (const pl of rows(db.prepare('SELECT * FROM rotacion_plan WHERE fecha >= ? AND pieza_id IS NOT NULL ORDER BY fecha, hora'), dia())) {
      const f = porId.get(pl.fondo_id);
      if (f && f.activa) continue;
      const p = piezaDe(pl.pieza_id);
      if (!movible(pl, p)) continue;
      quitarDelPlan(pl, p);
      pausadas++;
    }
    const fechas = rows(db.prepare('SELECT DISTINCT fecha FROM rotacion_plan WHERE fecha >= ? AND pieza_id IS NOT NULL ORDER BY fecha'), dia()).map((r) => r.fecha);
    const antes = db.prepare('SELECT 1 FROM rotacion_plan WHERE fondo_id = ? AND id <> ? AND pieza_id IS NOT NULL AND (fecha < ? OR (fecha = ? AND hora < ?)) LIMIT 1');
    for (const fecha of fechas) {
      const { vivas, otras } = ocupacion(fecha);
      let exceso = vivas.length + otras - c.porDia;
      if (exceso <= 0) continue;
      const candidatas = [...vivas].sort((a, b) => b.hora.localeCompare(a.hora))
        .map((pl) => ({ pl, p: piezaDe(pl.pieza_id), repe: Boolean(antes.get(pl.fondo_id, pl.id, pl.fecha, pl.fecha, pl.hora)) || (porId.get(pl.fondo_id)?.veces || 0) > 1 }))
        .filter((x) => movible(x.pl, x.p));
      for (const x of [...candidatas.filter((y) => y.repe), ...candidatas.filter((y) => !y.repe)]) {
        if (exceso <= 0) break;
        quitarDelPlan(x.pl, x.p);
        exceso--;
        sobran++;
      }
    }
    if (pausadas) apuntar('plan', `${pausadas} ${pausadas === 1 ? 'pieza pausada sale' : 'piezas pausadas salen'} de lo programado`);
    if (sobran) apuntar('plan', `Ajustes: ${c.porDia} al día; ${sobran} ${sobran === 1 ? 'publicación sobraba y vuelve' : 'publicaciones sobraban y vuelven'} a la cola`);
    if (pausadas || sobran) alCambiar();
    return { pausadas, sobran };
  }

  // Una vez: los pantallazos de éxito ya programados que aún no han salido pasan a llevar solo tu caption predeterminado
  function exitosSoloCierre() {
    if (aj.leer('rotacion_exito_cierre_v1', false)) return 0;
    const cierre = String(config().cierre || '').trim();
    if (!cierre) return 0;
    let n = 0;
    for (const r of rows(db.prepare(`SELECT f.*, pl.pieza_id AS plan_pieza FROM rotacion_plan pl JOIN rotacion_fondo f ON f.id = pl.fondo_id WHERE pl.pieza_id IS NOT NULL AND pl.fecha >= ?`), dia())) {
      if (tipoDe(r) !== 'exito') continue;
      const p = piezaDe(r.plan_pieza);
      if (!p || p.estado === 'publicado' || ['publicado', 'procesando'].includes(p.ig_estado) || p.ig_media_id || p.caption === cierre) continue;
      try { jarvis.actualizarPieza(p.id, { caption: cierre }); n++; } catch { /* la siguiente */ }
    }
    aj.guardar('rotacion_exito_cierre_v1', true);
    if (n) { apuntar('plan', `Pantallazos de éxito: ${n} programados pasan a llevar solo tu caption predeterminado`); alCambiar(); }
    return n;
  }

  // Una vez: los vídeos de fotos (capturas) que siguen programados y aún no han salido se hicieron con la misma foto
  // difuminada de fondo; se rehacen con los huecos en negro. Mismo audio no: se toma el siguiente del banco.
  async function rehacerFotosEnNegro() {
    if (trabajando) return null;
    trabajando = true;
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'jarvis-rotacion-'));
    let rehechas = 0;
    const fallos = [];
    try {
      const filas = rows(db.prepare('SELECT * FROM rotacion_plan WHERE pieza_id IS NOT NULL AND render IS NOT NULL AND fecha >= ? ORDER BY fecha, hora'), dia());
      for (const pl of filas) {
        const f = leerFondo(pl.fondo_id);
        if (!f || !esFoto(f)) continue;
        const p = jarvis.leerPieza(pl.pieza_id);
        if (!p || p.ig_estado || p.estado === 'publicado') continue; // ya salió o se está publicando: no se toca
        const viejo = p.archivos?.[0]?.path;
        if (viejo !== pl.render) continue; // la cambiaste tú a mano: se respeta
        try {
          const r = await renderizar(f, tmp);
          jarvis.actualizarPieza(p.id, { archivos: [r.archivo, ...(p.archivos || []).slice(1)] }, 'rotacion');
          db.prepare('UPDATE rotacion_plan SET render = ? WHERE id = ?').run(r.archivo.path, pl.id);
          try { archivos.borrar(viejo); } catch { /* ya no estaba */ }
          rehechas++;
        } catch (e) { fallos.push(`${pl.fecha} ${pl.hora}: ${e.message}`); }
      }
      if (rehechas || fallos.length) apuntar('plan', `Fotos con huecos en negro: ${rehechas} rehechas${fallos.length ? ` · ${fallos.length} con error: ${fallos[0]}` : ''}`);
      return { rehechas, fallos };
    } finally {
      trabajando = false;
      rmSync(tmp, { recursive: true, force: true });
      if (rehechas) alCambiar();
    }
  }

  // ¿Hay un post de Frases programado (o ya salido) a menos de 3 días de esa fecha?
  const DIAS_ENTRE_POSTS = 3;
  const DIAS_ENTRE_VERSIONES = 3;
  const esPostPieza = (p) => ['post', 'carrusel'].includes(p?.formato);
  function postCerca(fecha, sin = null) {
    for (const pl of rows(db.prepare('SELECT id, pieza_id FROM rotacion_plan WHERE pieza_id IS NOT NULL AND fecha > ? AND fecha < ?'), sumar(fecha, -DIAS_ENTRE_POSTS), sumar(fecha, DIAS_ENTRE_POSTS))) {
      if (pl.id === sin) continue;
      const p = piezaDe(pl.pieza_id);
      if (p && p.ig_estado !== 'error' && esPostPieza(p)) return true;
    }
    return false;
  }
  // Los posts de Frases que quedaron muy juntos (varios el mismo día o a menos de 3 días): se deja el primero y los demás
  // vuelven a la cola; sus huecos se llenan con otras piezas. Lo publicado, lo que se está publicando y lo que moviste tú
  // a mano no se toca.
  async function espaciarPosts() {
    let ultimo = null;
    const dias = new Set();
    let quitados = 0;
    for (const pl of rows(db.prepare('SELECT * FROM rotacion_plan WHERE pieza_id IS NOT NULL AND fecha >= ? ORDER BY fecha, hora, id'), sumar(dia(), -(DIAS_ENTRE_POSTS - 1)))) {
      const p = piezaDe(pl.pieza_id);
      if (!p || p.ig_estado === 'error' || !esPostPieza(p)) continue;
      const fijo = p.ig_estado || p.fecha !== pl.fecha || p.hora !== pl.hora || pl.fecha < dia();
      if (!fijo && ultimo && pl.fecha < sumar(ultimo, DIAS_ENTRE_POSTS)) { quitarDelPlan(pl, p); dias.add(pl.fecha); quitados++; continue; }
      ultimo = pl.fecha;
    }
    for (const d of [...dias].sort()) { try { await planificar(d, { completar: true }); } catch (e) { log(`Rotación: ${e.message}`); } }
    if (quitados) apuntar('plan', `Posts de Frases: ${quitados} estaban muy juntos y vuelven a la cola (uno cada ${DIAS_ENTRE_POSTS} días)`);
    return quitados;
  }

  // Una vez: lo de Frases que ya estaba programado como reel (y aún no ha salido) pasa a post 4:5 o carrusel
  function frasesAPost() {
    let pasadas = 0;
    for (const pl of rows(db.prepare('SELECT * FROM rotacion_plan WHERE pieza_id IS NOT NULL AND render IS NOT NULL AND fecha >= ?'), dia())) {
      const f = leerFondo(pl.fondo_id);
      const imgs = f && postDeFrase(f);
      if (!imgs) continue;
      const p = jarvis.leerPieza(pl.pieza_id);
      if (!p || p.ig_estado || p.estado === 'publicado' || p.archivos?.[0]?.path !== pl.render) continue; // salió, se está publicando o la cambiaste tú
      jarvis.actualizarPieza(p.id, { archivos: imgs, formato: imgs.length > 1 ? 'carrusel' : 'post' }, 'rotacion');
      db.prepare('UPDATE rotacion_plan SET render = NULL WHERE id = ?').run(pl.id);
      try { archivos.borrar(pl.render); } catch { /* ya no estaba */ }
      pasadas++;
    }
    if (pasadas) { apuntar('plan', `Frases: ${pasadas} programadas pasan de reel a post`); alCambiar(); }
    return pasadas;
  }

  // Una sola, a la fecha y hora que dices tú (desde los contenedores)
  async function programarEn(f, fecha, hora) {
    if (trabajando) throw new RotacionError('Ya se está preparando un plan: espera a que termine');
    trabajando = true;
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'jarvis-rotacion-'));
    try {
      const r = await publicarEn(fecha, [f], [hora], tmp);
      apuntar('plan', `${fecha} ${hora}: «${nombreReel(f)}» a la hora que elegiste${r.fallos.length ? ` · error: ${r.fallos[0]}` : ''}`);
      return r;
    } finally {
      trabajando = false;
      rmSync(tmp, { recursive: true, force: true });
      alCambiar();
    }
  }

  // Completa mañana y, lo nuevo que no cabe (mañana ya está lleno), lo lleva al siguiente día con hueco. En ese día
  // solo entra lo nuevo: el resto del día lo completa la pasada de la noche anterior, como siempre.
  async function completarYRepartir(fecha) {
    const r = await planificar(fecha, { completar: true });
    const otros = [];
    for (let k = 1; k <= 30; k++) {
      const enPlanes = new Set(rows(db.prepare('SELECT fondo_id FROM rotacion_plan WHERE fecha >= ?'), fecha).map((x) => x.fondo_id));
      const nuevas = candidatasPlan(enPlanes).filter((f) => f.activa && !f.veces && !enPlanes.has(f.id)).map((f) => f.id);
      if (!nuevas.length) break;
      const d = sumar(fecha, k);
      const x = await planificar(d, { completar: true, solo: nuevas });
      if (x.programadas) otros.push({ fecha: d, programadas: x.programadas });
      else if (!x.lleno) break;
    }
    return { ...r, otrosDias: otros };
  }

  // Lo nuevo va delante: aparta tantas republicaciones (lo que ya había salido antes) como piezas nuevas haya, las más
  // cercanas (al menos 30 min por delante, para no pisar al publicador). Las apartadas vuelven a la cola y salen después.
  // Con la mezcla: un cliente nuevo solo aparta a un cliente que se republica (lo demás hace falta para separarlos); lo
  // nuevo que no es de clientes aparta cualquier republicación.
  function desplazar({ clientes = 0, otros = 0 } = {}) {
    if (clientes + otros <= 0) return 0;
    const porId = new Map(fondoMezcla().map((f) => [f.id, f]));
    const limite = new Date(ahora().getTime() + 30 * 60_000);
    const antes = db.prepare(`SELECT 1 FROM rotacion_plan p2 JOIN rotacion_fondo f2 ON f2.id = p2.fondo_id
      WHERE p2.pieza_id IS NOT NULL AND p2.id <> ? AND p2.fondo_id = ? AND (p2.fecha < ? OR (p2.fecha = ? AND p2.hora < ?)) LIMIT 1`);
    let quitadas = 0;
    let quedanC = clientes;
    let quedanO = otros;
    for (const pl of rows(db.prepare('SELECT pl.*, f.familia FROM rotacion_plan pl LEFT JOIN rotacion_fondo f ON f.id = pl.fondo_id WHERE pl.fecha >= ? AND pl.pieza_id IS NOT NULL ORDER BY pl.fecha, pl.hora, pl.id'), dia())) {
      if (!quedanC && !quedanO) break;
      const deCliente = esCliente(porId.get(pl.fondo_id));
      if (!quedanO && !deCliente) continue;
      const p = piezaDe(pl.pieza_id);
      if (!p || ['publicado', 'procesando', 'error'].includes(p.ig_estado)) continue;
      if (new Date(`${pl.fecha}T${p.hora || pl.hora}:00`) < limite) continue;
      if (!antes.get(pl.id, pl.fondo_id, pl.fecha, pl.fecha, pl.hora)) continue; // lo nuevo (también una versión que aún no ha salido) no se aparta
      quitarDelPlan(pl, p);
      if (deCliente && quedanC) quedanC--; else quedanO--;
      quitadas++;
    }
    return quitadas;
  }
  // Hoy y mañana no se quedan cortos: si les faltan publicaciones y todo el fondo ya está en la cola (no queda nada libre
  // con que llenarlos), se traen las del final de la cola (las de los últimos días programados) a sus huecos. Lo que no
  // encaje por la mezcla vuelve a la cola y la programación de la noche lo vuelve a poner al final.
  async function adelantarDelFinal(fecha) {
    const c = config();
    const desde = sumar(dia(), 1);
    const probadas = new Set();
    let traidas = 0;
    let faltaban = null;
    for (let vuelta = 0; vuelta < 4; vuelta++) {
      const { vivas, otras } = ocupacion(fecha);
      const faltan = c.porDia - otras - vivas.length;
      if (faltaban == null) faltaban = faltan;
      if (faltan <= 0) break;
      const traer = [];
      for (const pl of rows(db.prepare('SELECT * FROM rotacion_plan WHERE fecha > ? AND pieza_id IS NOT NULL ORDER BY fecha DESC, hora DESC, id DESC'), fecha > desde ? fecha : desde)) {
        if (traer.length >= faltan) break;
        if (probadas.has(pl.fondo_id)) continue;
        const p = piezaDe(pl.pieza_id);
        if (!p || p.ig_estado || p.fecha !== pl.fecha || p.hora !== pl.hora) continue; // ya sale, dio error o la moviste tú
        traer.push({ pl, p });
      }
      if (!traer.length) break;
      for (const { pl, p } of traer) { probadas.add(pl.fondo_id); quitarDelPlan(pl, p); }
      const r = await planificar(fecha, { completar: true, solo: traer.map((x) => x.pl.fondo_id) });
      traidas += r.programadas || 0;
      // Lo que no ha encajado (por la mezcla) vuelve a su día
      const yaEnPlan = new Set(rows(db.prepare('SELECT fondo_id FROM rotacion_plan WHERE fecha >= ? AND pieza_id IS NOT NULL'), dia()).map((x) => x.fondo_id));
      const porFecha = new Map();
      for (const { pl } of traer) if (!yaEnPlan.has(pl.fondo_id)) porFecha.set(pl.fecha, [...(porFecha.get(pl.fecha) || []), pl.fondo_id]);
      for (const [f, ids] of porFecha) { try { await planificar(f, { completar: true, solo: ids }); } catch { /* vuelve al final en la programación de la noche */ } }
      if (!r.programadas) break;
    }
    if (traidas) apuntar('cola', `${fecha}: le faltaban ${faltaban}; ${traidas} traídas del final de la cola`);
    return traidas;
  }
  // Quita una publicación del plan (aún sin salir) y la pieza vuelve a la cola
  function quitarDelPlan(pl, p) {
    try { const { pieza } = jarvis.borrarPieza(p.id); if (pl.render) for (const x of pieza?.archivos || []) archivos.borrar(x.path); } catch { /* ya no estaba */ }
    db.prepare('DELETE FROM rotacion_plan WHERE id = ?').run(pl.id);
    db.prepare('UPDATE rotacion_fondo SET veces = (SELECT COUNT(*) FROM rotacion_plan WHERE fondo_id = ? AND pieza_id IS NOT NULL), ultima = (SELECT MAX(fecha) FROM rotacion_plan WHERE fondo_id = ? AND pieza_id IS NOT NULL) WHERE id = ?').run(pl.fondo_id, pl.fondo_id, pl.fondo_id);
  }

  // Los días ya programados con más clientes hablando que lo demás + 1 o con dos clientes seguidos (p. ej. de antes de la
  // mezcla) se rehacen: lo que aún se puede mover (al menos 30 min por delante) vuelve a la cola y ese día se vuelve a
  // llenar con la mezcla. Un mismo día se rehace como mucho una vez cada 6 horas.
  const rehechos = new Map();
  // Lo programado de hoy en adelante, por días (sin lo que dio error)
  function diasDelPlan(porId = new Map(fondoMezcla().map((f) => [f.id, f]))) {
    const dias = new Map();
    for (const pl of rows(db.prepare('SELECT * FROM rotacion_plan WHERE fecha >= ? AND pieza_id IS NOT NULL ORDER BY fecha, hora'), dia())) {
      const p = piezaDe(pl.pieza_id);
      if (!p || p.ig_estado === 'error') continue;
      dias.set(pl.fecha, [...(dias.get(pl.fecha) || []), { pl, p, cliente: esCliente(porId.get(pl.fondo_id)), tipo: tipoDe(porId.get(pl.fondo_id)) }]);
    }
    return dias;
  }
  const enOrden = (l) => [...l].sort((a, b) => String(a.p.hora || a.pl.hora).localeCompare(String(b.p.hora || b.pl.hora)));
  // Cómo ha quedado un día por tipos: cuántas lleva, cuántas del tipo que más y cuántas veces van dos del mismo seguidas
  const huellaDe = (l) => {
    const cuenta = (t) => l.filter((x) => x.tipo === t).length;
    const orden = enOrden(l);
    return `${l.length}:${Math.max(0, ...l.map((x) => (x.tipo ? cuenta(x.tipo) : 0)))}:${orden.filter((x, i) => i > 0 && x.tipo && x.tipo === orden[i - 1].tipo).length}`;
  };
  // Un día recién repartido se da por bueno tal como ha salido: con lo que hay en el fondo no da para más variedad de
  // tipos, y rehacerlo solo lo vaciaría una y otra vez. Se vuelve a mirar si cambia lo que lleva (p. ej. JARVIS le pone
  // el tipo a algo que no lo tenía). Se guarda para que valga también al reiniciar.
  function bendecir(hasta = null) {
    const hoy = dia();
    const vistos = Object.fromEntries(Object.entries(aj.leer('rotacion_dias_vistos', {}) || {}).filter(([f]) => f >= hoy));
    for (const [fecha, l] of diasDelPlan()) if (!hasta || fecha <= hasta) vistos[fecha] = huellaDe(l);
    aj.guardar('rotacion_dias_vistos', vistos);
  }
  // alQuitar(fondo_id): cada publicación que vuelve a la cola
  function equilibrar({ hasta = null, alQuitar = null } = {}) {
    const limite = new Date(ahora().getTime() + 30 * 60_000);
    const porId = new Map(fondoMezcla().map((f) => [f.id, f]));
    const dias = diasDelPlan(porId);
    const vistos = aj.leer('rotacion_dias_vistos', {}) || {};
    // Cuántos tipos hay en el Engine (para saber si un día con dos del mismo tipo seguidos o con demasiados de uno tiene arreglo)
    const nTipos = new Set([...porId.values()].filter((f) => f.activa).map(tipoDe).filter(Boolean)).size;
    // Clientes que podrían salir y no están en la cola (para saber si un día con un cliente repetido tiene arreglo)
    let quitadas = 0;
    let nDias = 0;
    for (const [fecha, l] of dias) {
      if (hasta && fecha > hasta) continue;
      if (ahora().getTime() - (rehechos.get(fecha) || 0) < 6 * 3_600_000) continue;
      const movible = (x) => !['publicado', 'procesando'].includes(x.p.ig_estado) && new Date(`${fecha}T${x.p.hora || x.pl.hora}:00`) >= limite;
      const orden = enOrden(l);
      const c = l.filter((x) => x.cliente).length;
      const seguidos = orden.some((x, i) => i > 0 && x.cliente && orden[i - 1].cliente && movible(x) && movible(orden[i - 1]));
      const claves = l.filter((x) => x.cliente).map((x) => clavePersona(porId.get(x.pl.fondo_id)));
      const repetido = l.some((x) => x.cliente && movible(x) && claves.filter((k) => k === clavePersona(porId.get(x.pl.fondo_id))).length > 1);
      // Tipos: dos del mismo seguidos (si el día da para alternarlos) o muchos más de uno de lo que le toca
      const cuenta = (t) => l.filter((x) => x.tipo === t).length;
      let tiposSeguidos = nTipos > 1 && orden.some((x, i) => i > 0 && x.tipo && x.tipo === orden[i - 1].tipo && movible(x) && movible(orden[i - 1]) && cuenta(x.tipo) <= l.length - cuenta(x.tipo) + 1);
      let demasiados = nTipos > 1 && l.some((x) => x.tipo && movible(x) && cuenta(x.tipo) > Math.ceil(l.length / nTipos) + 1);
      if ((tiposSeguidos || demasiados) && vistos[fecha] === huellaDe(l)) { tiposSeguidos = false; demasiados = false; }
      if (c <= l.length - c + 1 && !seguidos && !repetido && !tiposSeguidos && !demasiados) continue;
      const movibles = l.filter(movible);
      if (!movibles.length || (!tiposSeguidos && !demasiados && !movibles.some((x) => x.cliente))) continue;
      for (const x of movibles) { quitarDelPlan(x.pl, x.p); alQuitar?.(x.pl.fondo_id); quitadas++; }
      rehechos.set(fecha, ahora().getTime());
      nDias++;
    }
    if (quitadas) apuntar('cola', `Mezcla: se rehacen ${nDias} ${nDias === 1 ? 'día que tenía' : 'días que tenían'} clientes juntos o repetidos o tipos sin alternar (${quitadas} publicaciones vuelven a la cola)`);
    return quitadas;
  }

  // JARVIS mira qué vídeos son de clientes hablando (un fotograma, el título y su texto), de 8 en 8. Las fotos nunca lo
  // son; lo que se sabe de una versión del Laboratorio vale para todas; lo que dices tú no se cambia. Si falla, espera
  // una hora para volver a intentarlo.
  let sinDetectarHasta = 0;
  let errorDetectar = null;
  // Para la mezcla, un vídeo que JARVIS aún no ha mirado cuenta como posible cliente mientras JARVIS pueda mirarlo (si
  // no puede, como lo demás, para no dejar los días medio vacíos)
  const dudoso = () => Boolean(redactar) && ahora().getTime() >= sinDetectarHasta;
  const paraMezcla = (f) => (f && f.cliente == null ? { ...f, cliente: !esFoto(f) && dudoso() } : f);
  const fondoMezcla = () => conTipo().map(paraMezcla);
  function marcarCliente(f, si, fijo = false) {
    const donde = f.familia ? 'familia = ?' : 'id = ?';
    db.prepare(`UPDATE rotacion_fondo SET cliente = ?, cliente_fijo = ? WHERE ${donde}${fijo ? '' : ' AND cliente_fijo = 0'}`).run(si ? 1 : 0, fijo ? 1 : 0, f.familia || f.id);
  }
  function ponerPersona(f, nombre, fija = false) {
    const donde = f.familia ? 'familia = ?' : 'id = ?';
    if (fija) db.prepare(`UPDATE rotacion_fondo SET persona = ?, persona_fija = 1 WHERE ${donde}`).run(nombre, f.familia || f.id);
    else db.prepare(`UPDATE rotacion_fondo SET persona = ? WHERE ${donde} AND persona_fija = 0`).run(nombre, f.familia || f.id);
  }
  function ponerCategoria(f, tipo, fija = false) {
    const donde = f.familia ? 'familia = ?' : 'id = ?';
    db.prepare(`UPDATE rotacion_fondo SET categoria = ?${fija ? ', categoria_fija = 1' : ''} WHERE ${donde}${fija ? '' : ' AND categoria_fija = 0'}`).run(tipo, f.familia || f.id);
  }
  // El título que tiene ahora en la biblioteca (las stories no tienen uno que sirva)
  const tituloDe = (f) => {
    if (!f?.pieza_id || f.story_id) return null;
    const pz = piezaDe(f.pieza_id);
    return pz && !String(pz.origen_ref || '').startsWith('story:') ? pz.titulo || null : null;
  };
  // El nombre del reel en el calendario: el título de la biblioteca (o su descripción, o el nombre del archivo)
  const nombreReel = (f) => {
    const pz = f.pieza_id ? piezaDe(f.pieza_id) : null;
    const propio = pz?.titulo && !/^Story \d{4}-\d{2}-\d{2}/.test(pz.titulo) ? pz.titulo : null; // las stories, con el nombre que les puso JARVIS
    return String(propio || f.descripcion || pz?.titulo || String(f.archivo?.nombre || '').replace(/\.[a-z0-9]+$/i, '') || 'Reel').trim().slice(0, 200);
  };
  // Las piezas del Engine llevan el nombre de su reel: las de antes («Engine · fecha hora») y las que siguen con el que
  // puso el Engine se ponen al día si el título de la biblioteca cambia (si lo cambiaste tú en el calendario, no se toca)
  function retitular() {
    let n = 0;
    const filas = rows(db.prepare(`SELECT pl.id, pl.fondo_id, pl.titulo_auto, p.id AS pieza, p.titulo FROM rotacion_plan pl JOIN piezas p ON p.id = pl.pieza_id
      WHERE p.titulo LIKE 'Engine · %' OR p.titulo = pl.titulo_auto`));
    for (const r of filas) {
      const f = leerFondo(r.fondo_id);
      if (!f) continue;
      const t = nombreReel(f);
      if (t !== r.titulo) { db.prepare('UPDATE piezas SET titulo = ? WHERE id = ?').run(t, r.pieza); n++; }
      if (t !== r.titulo_auto) db.prepare('UPDATE rotacion_plan SET titulo_auto = ? WHERE id = ?').run(t, r.id);
    }
    return n;
  }
  // Un cliente sin nombre cuyo título lleva el de un cliente ya conocido es esa persona
  function nombresEnTitulo() {
    // 1) «Nombre - …»: si el mismo nombre va delante en dos o más vídeos (o JARVIS ya vio que es un cliente), es un
    // cliente y es esa persona (lo que dijiste tú a mano se respeta)
    const filas = rows(db.prepare(`SELECT f.id, f.familia, f.archivo, f.cliente, f.cliente_fijo, f.persona, f.persona_fija, COALESCE(p.titulo, '') AS titulo
      FROM rotacion_fondo f JOIN piezas p ON p.id = f.pieza_id WHERE f.story_id IS NULL`)).filter((r) => !esFoto({ archivo: json(r.archivo, null) }));
    const veces = new Map();
    for (const r of filas) { r.quien = personaDelTitulo(r.titulo); if (r.quien) veces.set(clavePersona({ persona: r.quien }), (veces.get(clavePersona({ persona: r.quien })) || 0) + 1); }
    let cambios = 0;
    for (const r of filas) {
      if (!r.quien || (r.cliente_fijo && !r.cliente)) continue;
      if (!r.cliente && (veces.get(clavePersona({ persona: r.quien })) || 0) < 2) continue;
      if (!r.cliente) { marcarCliente(r, true); cambios++; }
      if (!r.persona_fija && clavePersona({ persona: r.persona }) !== clavePersona({ persona: r.quien })) { ponerPersona(r, r.quien); cambios++; }
    }
    if (cambios) log(`Rotación: ${cambios} cambios de cliente por el nombre del título («Nombre - …»)`);
    // 2) Un cliente sin nombre cuyo título lleva el de un cliente ya conocido es esa persona
    const norm = (x) => ` ${String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9ñ]+/g, ' ').trim()} `;
    const conocidos = personasConocidas().filter((x) => norm(x).trim().length >= 3).sort((a, b) => b.length - a.length);
    if (!conocidos.length) return 0;
    let n = 0;
    for (const r of rows(db.prepare(`SELECT f.id, f.familia, COALESCE(p.titulo, '') AS titulo FROM rotacion_fondo f JOIN piezas p ON p.id = f.pieza_id
      WHERE f.cliente = 1 AND COALESCE(f.persona, '') = '' AND f.persona_fija = 0 AND f.story_id IS NULL`))) {
      const t = norm(r.titulo);
      const quien = conocidos.find((x) => t.includes(norm(x)));
      if (quien) { ponerPersona(r, quien); n++; }
    }
    return n;
  }
  // Apunta el título que ha visto JARVIS en cada versión de la familia
  function verTitulos(f) {
    const filas = f.familia ? rows(db.prepare('SELECT id, pieza_id, story_id FROM rotacion_fondo WHERE familia = ?'), f.familia) : [f];
    for (const x of filas) db.prepare('UPDATE rotacion_fondo SET titulo_visto = ? WHERE id = ?').run(tituloDe(x) || '', x.id);
  }
  // Si el título de la biblioteca ha cambiado desde que JARVIS lo miró, se vuelve a mirar (sin tocar lo que dijiste tú)
  function titulosCambiados() {
    let n = 0;
    const filas = rows(db.prepare(`SELECT f.id, f.familia, f.archivo, f.titulo_visto, COALESCE(p.titulo, '') AS titulo FROM rotacion_fondo f JOIN piezas p ON p.id = f.pieza_id
      WHERE f.story_id IS NULL AND f.cliente IS NOT NULL AND (f.titulo_visto IS NULL OR f.titulo_visto <> COALESCE(p.titulo, ''))`));
    for (const r of filas) {
      db.prepare('UPDATE rotacion_fondo SET titulo_visto = ? WHERE id = ?').run(r.titulo, r.id);
      if (r.titulo_visto == null || esFoto({ archivo: json(r.archivo, null) })) continue; // marcado a mano sin que JARVIS lo mirara: se apunta el título y ya
      const donde = r.familia ? 'familia = ?' : 'id = ?';
      db.prepare(`UPDATE rotacion_fondo SET cliente = CASE WHEN cliente_fijo = 1 THEN cliente ELSE NULL END,
        persona = CASE WHEN persona_fija = 1 THEN persona ELSE NULL END, categoria = CASE WHEN categoria_fija = 1 THEN categoria ELSE NULL END WHERE ${donde}`).run(r.familia || r.id);
      n++;
    }
    if (n) log(`Rotación: ${n} ${n === 1 ? 'vídeo ha cambiado' : 'vídeos han cambiado'} de título en la biblioteca; JARVIS los vuelve a mirar`);
    return n;
  }
  // Los nombres ya conocidos, tal cual se escribieron (para que JARVIS use siempre la misma forma)
  const personasConocidas = () => [...new Set(rows(db.prepare("SELECT persona FROM rotacion_fondo WHERE persona IS NOT NULL AND persona <> '' AND cliente = 1")).map((r) => r.persona))];
  // Última vez que sale (o está programado) cada cliente
  function ultimaPorPersona() {
    const porId = new Map(conTipo().map((f) => [f.id, f]));
    const m = new Map();
    for (const r of rows(db.prepare('SELECT fondo_id, MAX(fecha) AS f FROM rotacion_plan WHERE pieza_id IS NOT NULL GROUP BY fondo_id'))) {
      const f = porId.get(r.fondo_id);
      if (!f) continue;
      const k = clavePersona(f);
      if (!m.has(k) || m.get(k) < r.f) m.set(k, r.f);
    }
    return m;
  }
  let sinJuzgarHasta = 0;
  async function juzgarEntrada({ max = 80, lote = 8 } = {}) {
    if (!redactar) { db.prepare('UPDATE rotacion_fondo SET util = 1 WHERE util IS NULL').run(); return { vistas: 0 }; }
    if (ahora().getTime() < sinJuzgarHasta) return { vistas: 0 };
    const faltan = conTipo().filter((f) => f.util == null).slice(0, max);
    let vistas = 0;
    const cuenta = { sirve: 0, no: 0, duda: 0 };
    for (let i = 0; i < faltan.length; i += lote) {
      const tanda = faltan.slice(i, i + lote);
      const dir = dirRevision ? path.join(dirRevision, `rot-entrada-${Date.now()}`) : null;
      try {
        const items = [];
        for (const [k, f] of tanda.entries()) items.push({ contexto: f.descripcion || null, vista: dir ? await vistaDe(f, dir, k) : null });
        const r = leerEntrada(await redactar({ prompt: promptEntrada(items), limiteMs: 8 * 60_000 }), tanda.length);
        if (!r) throw new Error('no ha respondido con el JSON');
        tanda.forEach((f, k) => {
          const x = r[k];
          cuenta[x.decision]++;
          // Se renombra en la biblioteca («Story 2026-12-10 21:30» → de qué va)
          const pz = piezaDe(f.pieza_id);
          if (x.nombre && pz && /^Story \d{4}-\d{2}-\d{2}/.test(pz.titulo || '')) db.prepare('UPDATE piezas SET titulo = ? WHERE id = ?').run(x.nombre, pz.id);
          // El tipo (si es un testimonio, lo confirma luego la detección de clientes)
          if (x.tipo && x.tipo !== 'testimonio') ponerCategoria(f, x.tipo);
          if (x.decision === 'sirve') db.prepare('UPDATE rotacion_fondo SET util = 1 WHERE id = ?').run(f.id);
          else if (x.decision === 'duda') db.prepare('UPDATE rotacion_fondo SET util = 1, revisar = 1, activa = 0, nota = ? WHERE id = ?').run(x.motivo, f.id);
          else {
            db.prepare('UPDATE rotacion_fondo SET util = 0 WHERE id = ?').run(f.id);
            db.prepare('INSERT INTO rotacion_caja_fuera (fondo_id, motivo) VALUES (?, ?) ON CONFLICT(fondo_id) DO UPDATE SET motivo = excluded.motivo').run(f.id, `JARVIS: ${x.motivo || 'no sirve para republicar'}`);
          }
        });
        vistas += tanda.length;
      } catch (e) {
        log(`Rotación: no se ha podido mirar la entrada (${e.message})`);
        sinJuzgarHasta = ahora().getTime() + 60 * 60_000;
        break;
      } finally { if (dir) rmSync(dir, { recursive: true, force: true }); }
    }
    if (vistas) apuntar('stories', `Entrada: ${cuenta.sirve} sirven, ${cuenta.duda} pendientes de que decidas, ${cuenta.no} a residuos`);
    return { vistas, ...cuenta };
  }
  async function detectarClientes({ max = 120, lote = 8 } = {}) {
    try { titulosCambiados(); } catch (e) { log(`Rotación: no se han podido comparar los títulos (${e.message})`); }
    for (const f of conTipo()) {
      if (f.categoria == null && f.familia) {
        const t = db.prepare('SELECT categoria FROM rotacion_fondo WHERE familia = ? AND categoria IS NOT NULL ORDER BY categoria_fija DESC LIMIT 1').get(f.familia);
        if (t) db.prepare('UPDATE rotacion_fondo SET categoria = ? WHERE id = ?').run(t.categoria, f.id);
      }
      if (f.cliente != null) continue;
      if (esFoto(f)) { db.prepare('UPDATE rotacion_fondo SET cliente = 0 WHERE id = ?').run(f.id); continue; }
      const sabida = f.familia && db.prepare('SELECT cliente, persona FROM rotacion_fondo WHERE familia = ? AND cliente IS NOT NULL ORDER BY cliente_fijo DESC, persona IS NULL LIMIT 1').get(f.familia);
      if (sabida) db.prepare('UPDATE rotacion_fondo SET cliente = ?, persona = ? WHERE id = ?').run(sabida.cliente, sabida.persona, f.id);
    }
    // Un cliente hablando es un testimonio (sin preguntar)
    db.prepare("UPDATE rotacion_fondo SET categoria = 'testimonio' WHERE cliente = 1 AND categoria IS NULL").run();
    if (!redactar || ahora().getTime() < sinDetectarHasta) return { revisadas: 0, clientes: 0 };
    // Lo que no se ha mirado, los clientes de los que aún no se sabe quiénes son (los de antes de los turnos) y lo que
    // aún no tiene tipo (fotos incluidas)
    const sinCliente = (f) => f.cliente == null || (f.cliente && f.persona == null);
    const faltan = agrupar(conTipo().filter((f) => sinCliente(f) || f.categoria == null)).sort((a, b) => Number(sinCliente(b)) - Number(sinCliente(a)) || a.id - b.id).slice(0, max);
    let revisadas = 0;
    let clientes = 0;
    for (let i = 0; i < faltan.length; i += lote) {
      const tanda = faltan.slice(i, i + lote);
      const dir = dirRevision ? path.join(dirRevision, `rot-clientes-${Date.now()}`) : null;
      try {
        const items = [];
        for (const [k, f] of tanda.entries()) {
          const pz = piezaDe(f.pieza_id);
          const story = String(pz?.origen_ref || '').startsWith('story:');
          const vistas = !dir ? [] : esFoto(f) ? [await vistaDe(f, dir, k)] : [await vistaDe(f, dir, k, 0.25), await vistaDe(f, dir, k, 0.65)];
          items.push({ titulo: story ? null : pz?.titulo, contexto: (!story && pz?.caption) || f.descripcion || null, vistas: vistas.filter(Boolean) });
        }
        const r = leerClientes(await redactar({ prompt: promptClientes(items, personasConocidas()), limiteMs: 8 * 60_000 }), tanda.length);
        if (!r) throw new Error('no ha respondido con el JSON');
        tanda.forEach((f, k) => {
          // Si ya se sabía si es cliente y quién es (solo faltaba el tipo), eso no se toca
          const soloTipo = f.cliente != null && !(f.cliente && f.persona == null);
          if (!soloTipo && !esFoto(f)) {
            marcarCliente(f, r[k].cliente);
            const es = f.cliente_fijo ? f.cliente : r[k].cliente;
            ponerPersona(f, es ? r[k].nombre || '' : '');
          }
          const es = soloTipo || esFoto(f) || f.cliente_fijo ? esCliente(f) : r[k].cliente;
          ponerCategoria(f, es ? 'testimonio' : r[k].tipo && r[k].tipo !== 'testimonio' ? r[k].tipo : 'otro');
          verTitulos(f);
        });
        revisadas += tanda.length;
        clientes += r.filter((x) => x.cliente).length;
      } catch (e) {
        log(`Rotación: no se ha podido ver qué vídeos son de clientes (${e.message})`);
        sinDetectarHasta = ahora().getTime() + 60 * 60_000;
        errorDetectar = String(e.message || e).slice(0, 300);
        break;
      } finally { if (dir) rmSync(dir, { recursive: true, force: true }); }
    }
    if (revisadas) errorDetectar = null;
    if (revisadas) apuntar('clientes', `JARVIS ha mirado ${revisadas} vídeos: ${clientes} con clientes hablando`);
    return { revisadas, clientes };
  }

  // Llena los huecos libres desde ahora hasta los días por delante de Ajustes: primero los huecos que queden hoy, luego
  // mañana… Se para cuando ya no queda nada que no esté en la cola.
  async function rellenar(porDelante = null) {
    const c = config();
    const dias = [];
    let errores = [];
    for (let k = 0; k <= (porDelante ?? c.porDelante); k++) {
      const d = sumar(dia(), k);
      let r;
      try { r = await planificar(d, { completar: true }); } catch (e) { if (e instanceof RotacionError && /No hay nada/.test(e.message)) break; throw e; }
      if (r.programadas) dias.push({ fecha: d, programadas: r.programadas });
      errores = errores.concat(r.errores || []);
      if (!r.programadas && !r.lleno && !r.yaEstaba) break; // fin de la cola (un día corto por la mezcla no lo es)
    }
    return { programadas: dias.reduce((s, x) => s + x.programadas, 0), dias, errores: errores.slice(0, 10) };
  }

  // La autopublicación: lo nuevo se pone delante (apartando republicaciones) y los huecos libres se llenan; lo que ya se
  // publicó vuelve así al final de la cola. Lo hace solo cada 15 minutos con el Engine en marcha, y al momento con
  // «Programar ya».
  // Lo programado que se quedó sin la casilla «Publicar sola en Instagram» (no se podía publicar entonces) se marca en
  // cuanto se puede. Lo que ya pasó de hora no se publica tarde.
  function remarcar() {
    if (!publicadorIg?.marcar || publicadorIg.estado?.()?.motivo) return { marcadas: 0, error: publicadorIg?.estado?.()?.motivo || null };
    const hoy = dia();
    const ya = ahora().toTimeString().slice(0, 5);
    let marcadas = 0;
    let error = null;
    for (const pl of rows(db.prepare('SELECT * FROM rotacion_plan WHERE sin_marcar = 1 ORDER BY fecha, hora'))) {
      const p = piezaDe(pl.pieza_id);
      const quitar = () => db.prepare('UPDATE rotacion_plan SET sin_marcar = 0 WHERE id = ?').run(pl.id);
      if (!p || p.publicar_ig || p.ig_estado || pl.fecha < hoy || (pl.fecha === hoy && (p.hora || pl.hora) <= ya)) { quitar(); continue; }
      try { publicadorIg.marcar(p.id, true); quitar(); marcadas++; } catch (e) { error = e.message; }
    }
    if (marcadas) apuntar('cola', `${marcadas} ${marcadas === 1 ? 'publicación programada se ha marcado' : 'publicaciones programadas se han marcado'} para salir solas en Instagram`);
    return { marcadas, error };
  }

  // ---------- Los contenedores del día ----------
  // Durante el día se va juntando lo que se programará a la hora de Ajustes: las stories de hoy, lo que aún no ha
  // salido (entra delante, apartando republicaciones) y lo ya publicado que vuelve a los huecos libres que quedan. Puedes
  // quitar o meter piezas, cambiar el orden y darle a una su fecha y hora.
  const CAJAS = ['publicacion', 'stories', 'nuevo', 'repe'];
  // El día de una story: el que tenía en Instagram (va en su carpeta «Stories/AAAA-MM-DD» y en su título)
  const diaStory = (f) => {
    const p = f.pieza_id ? piezaDe(f.pieza_id) : null;
    const m = /(\d{4}-\d{2}-\d{2})/.exec(`${p?.carpeta || ''} ${p?.titulo || ''}`);
    return m ? m[1] : String(f.creado || '').slice(0, 10);
  };
  const deHoyStory = (f) => diaStory(f) === dia();
  // Nuevo: lo que has subido o se ha editado en el Laboratorio y aún no ha salido ni está programado (tampoco a mano en
  // el calendario, fuera del Engine)
  const esNuevo = (f) => {
    if (f.veces || f.story_id) return false;
    const p = f.pieza_id ? piezaDe(f.pieza_id) : null;
    if (!p) return true;
    if (p.ig_estado === 'publicado' || p.ig_media_id) return false;
    return !(p.publicar_ig && p.fecha && p.fecha >= dia() && p.ig_estado !== 'error');
  };
  // Lo que ha salido hoy en Instagram del Engine: sus publicaciones (rotacion:N) y las piezas del fondo publicadas tal
  // cual (p. ej. una versión del Laboratorio programada desde el calendario), con la hora a la que salió.
  // Mapa fondo_id → hora. (No depende de la fecha del plan: cuenta el día en que salió de verdad.)
  const publicadasDeHoy = () => salidasDeHoy().porFondo;
  // Todo lo que ha salido hoy: lo del fondo (porFondo; veces = cuántas publicaciones son, que una pieza puede salir más
  // de una vez), lo de la biblioteca que no está en el Engine (sinFondo) y lo que se publicó fuera de JARVIS, que solo
  // se ve en Instagram (fueraDeJarvis: llega con la sincronización, cada pocas horas)
  function salidasDeHoy() {
    const hoy = dia();
    const desde = new Date(new Date(`${hoy}T00:00:00`).getTime() - 36 * 3600_000).toISOString();
    const delFondo = new Map(rows(db.prepare('SELECT id, pieza_id FROM rotacion_fondo WHERE pieza_id IS NOT NULL')).map((r) => [r.pieza_id, r.id]));
    const delPlan = new Map(rows(db.prepare('SELECT pieza_id, fondo_id FROM rotacion_plan WHERE pieza_id IS NOT NULL AND fecha >= ?'), sumar(hoy, -2)).map((r) => [r.pieza_id, r.fondo_id]));
    const out = new Map();
    const sinFondo = [];
    const medias = new Set();
    let veces = 0;
    for (const p of rows(db.prepare("SELECT id, titulo, origen_ref, fecha, hora, ig_publicado_en, ig_media_id FROM piezas WHERE (ig_estado = 'publicado' OR estado = 'publicado') AND (ig_publicado_en >= ? OR (ig_publicado_en IS NULL AND fecha = ?))"), desde, hoy)) {
      const cuando = p.ig_publicado_en ? new Date(p.ig_publicado_en) : null;
      if ((cuando ? dia(cuando) : p.fecha) !== hoy) continue;
      const m = /^rotacion:(\d+)$/.exec(String(p.origen_ref || ''));
      const id = m ? Number(m[1]) : delPlan.get(p.id) ?? delFondo.get(p.id);
      if (p.ig_media_id) medias.add(String(p.ig_media_id));
      if (!id) { sinFondo.push({ id: p.id, titulo: p.titulo || 'Sin título', hora: cuando ? cuando.toTimeString().slice(0, 5) : p.hora || '00:00' }); continue; }
      veces++;
      const h = cuando ? cuando.toTimeString().slice(0, 5) : p.hora || '00:00';
      if (!out.has(id) || h < out.get(id)) out.set(id, h);
    }
    let fueraDeJarvis = 0;
    let listaFuera = [];
    try {
      const propias = new Set(rows(db.prepare('SELECT ig_media_id AS id FROM piezas WHERE ig_media_id IS NOT NULL AND ig_publicado_en >= ?'), desde).map((r) => String(r.id)));
      listaFuera = rows(db.prepare('SELECT id, fecha, caption, permalink, miniatura, formato FROM ig_media WHERE fecha >= ?'), sumar(hoy, -2)).filter((x) => x.fecha && diaLocal(x.fecha) === hoy && !medias.has(String(x.id)) && !propias.has(String(x.id)));
      fueraDeJarvis = listaFuera.length;
    } catch { /* sin Instagram sincronizado */ }
    return { porFondo: out, veces, sinFondo, fueraDeJarvis, listaFuera };
  }
  // Lo del fondo que se publicó tal cual (fuera de la rotación) cuenta como ya salido: no es nuevo. Un reel de prueba no
  // cuenta: solo lo vio quien no te sigue, así que en el feed sigue siendo nuevo.
  function contarPublicadasFuera() {
    for (const r of rows(db.prepare("SELECT f.id, p.ig_publicado_en, p.fecha FROM rotacion_fondo f JOIN piezas p ON p.id = f.pieza_id WHERE f.veces = 0 AND f.story_id IS NULL AND p.ig_prueba IS NULL AND (p.ig_estado = 'publicado' OR p.estado = 'publicado')"))) {
      const d = r.ig_publicado_en ? dia(new Date(r.ig_publicado_en)) : r.fecha || dia();
      db.prepare('UPDATE rotacion_fondo SET veces = 1, ultima = CASE WHEN ultima IS NULL OR ultima < ? THEN ? ELSE ultima END WHERE id = ?').run(d, d, r.id);
    }
  }
  const cajaDe = (f) => (!f.veces ? (f.story_id ? 'stories' : 'nuevo') : 'repe');
  // Huecos libres de hoy (los que aún no han pasado) a los días por delante
  function libresHorizonte(dias = null) {
    const c = config();
    const ya = ahora().toTimeString().slice(0, 5);
    const piezas = jarvis.listarPiezas();
    let n = 0;
    for (let k = 0; k <= (dias ?? c.porDelante); k++) {
      const d = sumar(dia(), k);
      const { vivas, otras } = ocupacion(d, planDe(d), piezas);
      const caben = Math.max(0, c.porDia - otras - vivas.length);
      const horas = huecos(c.desde, c.hasta, c.porDia).filter((h) => !vivas.some((q) => q.hora === h) && (k > 0 || h > ya));
      n += Math.min(caben, horas.length);
    }
    return n;
  }
  // anadir: en las revisiones del día (y al programar) entra lo nuevo; el resto del tiempo solo se quita lo que ya no vale
  // Lo de la biblioteca que ha salido hoy y no estaba en el Engine entra en él (así puede volver a programarse)
  function meterPublicadasDeHoy() {
    const sal = salidasDeHoy();
    if (!sal.sinFondo.length) return 0;
    const vale = new Set(candidatas().map((p) => p.id));
    let n = 0;
    for (const x of sal.sinFondo) {
      if (!vale.has(x.id)) continue;
      const p = piezaDe(x.id);
      if (p?.ig_prueba) continue; // un reel de prueba entra en el Engine solo si lo pides tú (desde el Laboratorio)
      if (p?.archivos?.[0] && anadir({ pieza_id: p.id, archivo: p.archivos[0] })) n++;
    }
    if (n) apuntar('cola', `${n} ${n === 1 ? 'publicación de hoy que no estaba en el Engine ha entrado' : 'publicaciones de hoy que no estaban en el Engine han entrado'} (de la biblioteca)`);
    return n;
  }
  function llenarCajas({ anadir = false } = {}) {
    if (anadir) { try { meterPublicadasDeHoy(); } catch (e) { log(`Rotación: ${e.message}`); } }
    try { contarPublicadasFuera(); } catch (e) { log(`Rotación: ${e.message}`); }
    const cola = enCola();
    const fuera = fueraHoy();
    const porId = new Map(conTipo().map((f) => [f.id, f]));
    const caja = new Map(rows(db.prepare('SELECT * FROM rotacion_caja')).map((r) => [r.fondo_id, r]));
    const quitar = db.prepare('DELETE FROM rotacion_caja WHERE fondo_id = ?');
    // Las versiones de un mismo vídeo del Laboratorio son una sola pieza: si una ya está programada, ninguna está
    // libre, y si una ya ha salido, el vídeo ya no es nuevo
    const famDe = (f) => (f.familia ? `fam:${f.familia}` : `id:${f.id}`);
    const colaFam = new Set([...cola].map((id) => porId.get(id)).filter(Boolean).map(famDe));
    const vecesFam = new Map();
    for (const f of porId.values()) vecesFam.set(famDe(f), (vecesFam.get(famDe(f)) || 0) + (f.veces || 0));
    const cajaF = (f) => (vecesFam.get(famDe(f)) ? 'repe' : cajaDe(f));
    // Fuera lo que ya no vale: borrado, pausado, ya programado (o programada otra versión del mismo vídeo), quitado
    // por ti o repetido (dos versiones del mismo vídeo)
    const vistas = new Set();
    for (const r of [...caja.values()].sort((a, b) => a.orden - b.orden || a.fondo_id - b.fondo_id)) {
      const id = r.fondo_id;
      const f = porId.get(id);
      if (!f || !f.activa || f.revisar || cola.has(id) || colaFam.has(famDe(f)) || fuera.has(id) || vistas.has(famDe(f))) { quitar.run(id); caja.delete(id); continue; }
      // En «Stories de hoy», solo las de hoy; en «Aún no han salido», solo lo nuevo sin programar (salvo lo que pusiste tú)
      if (!r.fijo && !r.fecha && ((r.caja === 'stories' && !deHoyStory(f)) || (r.caja === 'nuevo' && !esNuevo(f)))) { quitar.run(id); caja.delete(id); continue; }
      vistas.add(famDe(f));
    }
    // De un vídeo del Laboratorio, en el contenedor va la versión que toca ahora (sin gancho · título 1, gancho 1 ·
    // título 1…; ver agrupar): cuando sale una, la siguiente vez va la siguiente. Si la elegiste tú, se queda la tuya.
    const toca = new Map(agrupar(conTipo().filter((f) => f.familia)).map((f) => [f.familia, f.id]));
    for (const [id, r] of [...caja]) {
      const f = porId.get(id);
      const sig = f?.familia ? toca.get(f.familia) : null;
      if (!sig || sig === id || r.fijo || caja.has(sig)) continue;
      db.prepare('UPDATE rotacion_caja SET fondo_id = ? WHERE fondo_id = ?').run(sig, id);
      caja.delete(id);
      caja.set(sig, { ...r, fondo_id: sig });
    }
    // Lo que sale a lo largo del día cambia de contenedor (p. ej. lo nuevo que ya se publicó vuelve como republicación)
    for (const [id, r] of caja) { const k = cajaF(porId.get(id)); if (r.caja !== 'publicacion' && k !== r.caja) { db.prepare('UPDATE rotacion_caja SET caja = ? WHERE fondo_id = ?').run(k, id); r.caja = k; } }
    let orden = Math.max(0, ...[...caja.values()].map((r) => r.orden)) + 1;
    const poner = db.prepare('INSERT OR IGNORE INTO rotacion_caja (fondo_id, caja, orden) VALUES (?, ?, ?)');
    const libresF = agrupar(conTipo(), new Set([...cola, ...fuera])).filter((f) => f.activa && !f.revisar);
    // Las stories de hoy y lo nuevo que aún no se ha programado entran todas (en las revisiones)
    if (anadir) for (const f of libresF.filter((x) => !x.veces && (x.story_id ? deHoyStory(x) : esNuevo(x)))) if (!caja.has(f.id) && !vistas.has(famDe(f))) { poner.run(f.id, cajaDe(f), orden++); caja.set(f.id, { fondo_id: f.id, caja: cajaDe(f), fijo: 0 }); vistas.add(famDe(f)); }
    // Lo ya publicado: lo que sale hoy entra aquí según se va publicando, para volver a programarse en el siguiente
    // hueco libre. De un vídeo del Laboratorio con varias versiones vuelve la siguiente que toca (agrupar), no la misma.
    // (El resto de huecos libres los llena la programación con lo publicado hace más tiempo, como siempre.)
    const hoyPub = new Map();
    for (const [id, h] of publicadasDeHoy()) {
      const f = porId.get(id);
      if (f && (!hoyPub.has(famDe(f)) || h < hoyPub.get(famDe(f)))) hoyPub.set(famDe(f), h);
    }
    // Las que puso el Engine y ya no son de hoy (p. ej. de ayer) salen; las que pusiste tú se quedan
    for (const r of rows(db.prepare("SELECT * FROM rotacion_caja WHERE caja = 'repe' AND fijo = 0 AND fecha IS NULL"))) {
      const f = porId.get(r.fondo_id);
      if (!f || !hoyPub.has(famDe(f))) { quitar.run(r.fondo_id); caja.delete(r.fondo_id); }
    }
    const deHoy = libresF.filter((f) => anadir && f.veces && hoyPub.has(famDe(f)) && !caja.has(f.id) && !vistas.has(famDe(f)))
      .sort((x, y) => hoyPub.get(famDe(x)).localeCompare(hoyPub.get(famDe(y))) || x.id - y.id);
    for (const f of deHoy) { poner.run(f.id, 'repe', orden++); caja.set(f.id, { fondo_id: f.id, caja: 'repe', fijo: 0 }); vistas.add(famDe(f)); }
    // En el orden en que salieron hoy (las que pusiste tú se quedan donde estén)
    const auto = rows(db.prepare("SELECT fondo_id, orden FROM rotacion_caja WHERE caja = 'repe' AND fijo = 0 AND fecha IS NULL ORDER BY orden, fondo_id"));
    const huecos = auto.map((r) => r.orden);
    const hora = (r) => hoyPub.get(famDe(porId.get(r.fondo_id))) || '';
    const ordenar = db.prepare('UPDATE rotacion_caja SET orden = ? WHERE fondo_id = ?');
    [...auto].sort((x, y) => hora(x).localeCompare(hora(y)) || x.orden - y.orden).forEach((r, i) => { if (r.orden !== huecos[i]) ordenar.run(huecos[i], r.fondo_id); });
  }
  // Al abrir el Engine y en cada vuelta se quita al momento lo que ya no vale (lo nuevo entra en las revisiones)
  let cajasLlenas = 0;
  function cajasAlDia(forzar = false, anadir = false) {
    if (!forzar && ahora().getTime() - cajasLlenas < 60_000) return;
    cajasLlenas = ahora().getTime();
    try { llenarCajas({ anadir }); } catch (e) { log(`Rotación: los contenedores no se han podido llenar (${e.message})`); }
  }
  function verCajas() {
    const porId = new Map(conTipo().map((f) => [f.id, f]));
    // De las versiones del Laboratorio: cuál es y en qué puesto va de su vídeo (en el orden en que salen)
    const familias = new Map();
    for (const f of porId.values()) if (f.familia) familias.set(f.familia, [...(familias.get(f.familia) || []), f]);
    for (const l of familias.values()) l.sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0) || a.id - b.id);
    const version = (f) => {
      const l = f.familia && familias.get(f.familia);
      if (!l || l.length < 2) return null;
      const g = (f.orden ?? 0) % 100;
      return { texto: `${g ? `Gancho ${g}` : 'Sin gancho'} · título ${Math.floor((f.orden ?? 0) / 100) + 1}`, puesto: l.indexOf(f) + 1, de: l.length };
    };
    const item = (r) => {
      const f = porId.get(r.fondo_id);
      if (!f) return null;
      const m = paraMezcla(f);
      return { id: f.id, version: version(f), titulo: nombreReel(f), archivo: f.archivo, clase: esFoto(f) ? 'foto' : 'video', contenido: tipoDe(m), cliente: esCliente(m), persona: esCliente(f) ? f.persona || null : null, veces: f.veces, ultima: f.ultima, fecha: r.fecha || null, hora: r.hora || null, fijo: Boolean(r.fijo) };
    };
    const filas = rows(db.prepare('SELECT * FROM rotacion_caja ORDER BY orden, fondo_id'));
    const out = Object.fromEntries(CAJAS.map((k) => [k, filas.filter((r) => r.caja === k).map(item).filter(Boolean)]));
    out.residuos = rows(db.prepare('SELECT fondo_id, motivo FROM rotacion_caja_fuera ORDER BY rowid DESC')).map((r) => { const x = item({ fondo_id: r.fondo_id }); return x && { ...x, motivo: r.motivo || null }; }).filter(Boolean);
    out.entrada = [...porId.values()].filter((f) => f.util == null).map((f) => item({ fondo_id: f.id }));
    out.pendiente = [...porId.values()].filter((f) => f.revisar).map((f) => ({ ...item({ fondo_id: f.id }), motivo: f.nota || null }));
    out.reparto = aj.leer('rotacion_reparto', null);
    // Lo que ha salido hoy (es lo que va en «Ya publicadas»)
    const sal = salidasDeHoy();
    out.publicadasHoy = sal.porFondo.size;
    // Todo lo de hoy se ve en «Ya publicadas»: lo que no está en su contenedor (ya vuelve a estar programado, o otra
    // versión del mismo vídeo; está en residuos o en pausa; aún no ha pasado la revisión; no está en el Engine o se
    // publicó fuera de JARVIS) va debajo, solo para verlo, con el motivo
    const famDe = (f) => (f.familia ? `fam:${f.familia}` : `id:${f.id}`);
    const enRepe = new Set(out.repe.map((x) => porId.get(x.id)).filter(Boolean).map(famDe));
    const vuelve = new Map();
    for (const pl of rows(db.prepare('SELECT fondo_id, pieza_id, fecha, hora FROM rotacion_plan WHERE fecha >= ? AND pieza_id IS NOT NULL ORDER BY fecha, hora'), dia())) {
      const f = porId.get(pl.fondo_id);
      const p = piezaDe(pl.pieza_id);
      if (!f || !p || ['publicado', 'error'].includes(p.ig_estado) || vuelve.has(famDe(f))) continue;
      vuelve.set(famDe(f), { fecha: p.fecha || pl.fecha, hora: p.hora || pl.hora, version: version(f)?.texto || null });
    }
    const enResiduos = new Set(out.residuos.map((x) => x.id));
    const vistasYa = new Set();
    const ya = [];
    for (const [id, h] of sal.porFondo) {
      const f = porId.get(id);
      if (!f || enRepe.has(famDe(f)) || vistasYa.has(famDe(f))) continue;
      vistasYa.add(famDe(f));
      const v = vuelve.get(famDe(f));
      const motivo = v ? `Ya vuelve: ${v.fecha} ${v.hora}${v.version && f.familia ? ` (${v.version})` : ''}`
        : enResiduos.has(id) ? 'Está en residuos: no se vuelve a programar' : !f.activa ? 'En pausa en el Engine' : 'Entra en la siguiente revisión';
      ya.push({ ...item({ fondo_id: id }), salio: h, motivo, vuelve: v || null, soloVer: true });
    }
    for (const x of sal.sinFondo) {
      const p = piezaDe(x.id);
      ya.push({ id: `pieza-${x.id}`, titulo: x.titulo, archivo: p?.archivos?.[0] || null, clase: IMAGEN.test(p?.archivos?.[0]?.mime || '') ? 'foto' : 'video', salio: x.hora, motivo: p?.archivos?.[0] ? 'De la biblioteca: entra en el Engine en la siguiente revisión' : 'Sin vídeo ni foto en la biblioteca: no se puede volver a programar', soloVer: true });
    }
    for (const m of sal.listaFuera) {
      ya.push({ id: `ig-${m.id}`, titulo: String(m.caption || 'Publicación de Instagram').split('\n')[0].slice(0, 90), archivo: null, miniatura: m.miniatura || null, permalink: m.permalink || null, clase: 'video', salio: new Date(m.fecha).toTimeString().slice(0, 5), motivo: 'Publicada fuera de JARVIS: súbela a la biblioteca para que pueda volver a programarse', soloVer: true });
    }
    out.repeYa = ya.sort((a, b) => String(a.salio).localeCompare(String(b.salio)));
    out.publicadasHoyFuera = out.repeYa.length;
    // El total de hoy en Instagram, para que cuadre con lo que ves allí: las publicaciones del fondo, lo de la
    // biblioteca que no está en el Engine (se puede añadir) y lo publicado fuera de JARVIS
    const anadibles = new Set(candidatas().map((p) => p.id));
    out.salidasHoy = { total: sal.veces + sal.sinFondo.length + sal.fueraDeJarvis, delFondo: sal.veces, sinFondo: sal.sinFondo.slice(0, 100).map((x) => ({ ...x, anadible: anadibles.has(x.id) })), fueraDeJarvis: sal.fueraDeJarvis };
    return out;
  }
  const idsDe = (ids) => (Array.isArray(ids) ? ids : []).map(Number).filter(Boolean).slice(0, 500);
  function meterEnCaja(ids) {
    const cola = enCola();
    let orden = Number(db.prepare('SELECT MAX(orden) AS m FROM rotacion_caja').get()?.m || 0) + 1;
    let n = 0;
    for (const id of idsDe(ids)) {
      const f = leerFondo(id);
      if (!f) continue;
      if (cola.has(f.id)) throw new RotacionError(`«${nombreReel(f)}» ya está programada`);
      if (f.familia && [...cola].some((id) => leerFondo(id)?.familia === f.familia)) throw new RotacionError(`Otra versión de «${nombreReel(f)}» ya está programada`);
      db.prepare('DELETE FROM rotacion_caja_fuera WHERE fondo_id = ?').run(f.id);
      if (!f.activa || f.revisar || f.util == null) db.prepare('UPDATE rotacion_fondo SET activa = 1, revisar = 0, util = 1 WHERE id = ?').run(f.id);
      db.prepare('INSERT INTO rotacion_caja (fondo_id, caja, orden, fijo) VALUES (?, ?, ?, 1) ON CONFLICT(fondo_id) DO UPDATE SET fijo = 1').run(f.id, cajaDe(f), orden++);
      n++;
    }
    llenarCajas();
    alCambiar();
    return { metidas: n, cajas: verCajas() };
  }
  // A residuos: no se programa hasta que lo recuperes (o lo vacías del todo)
  function quitarDeCaja(ids, motivo = 'lo has quitado tú') {
    for (const id of idsDe(ids)) {
      db.prepare('DELETE FROM rotacion_caja WHERE fondo_id = ?').run(id);
      db.prepare('UPDATE rotacion_fondo SET revisar = 0, util = COALESCE(util, 0) WHERE id = ?').run(id);
      db.prepare('INSERT INTO rotacion_caja_fuera (fondo_id, motivo) VALUES (?, ?) ON CONFLICT(fondo_id) DO UPDATE SET motivo = excluded.motivo').run(id, motivo);
    }
    llenarCajas();
    alCambiar();
    return { cajas: verCajas() };
  }
  // Recuperar de residuos, o «Sirve» desde la entrada o pendiente: entra en su contenedor
  function devolverACaja(ids) {
    for (const id of idsDe(ids)) {
      db.prepare('DELETE FROM rotacion_caja_fuera WHERE fondo_id = ?').run(id);
      db.prepare('UPDATE rotacion_fondo SET util = 1, revisar = 0, activa = 1, nota = NULL WHERE id = ?').run(id);
    }
    return meterEnCaja(ids);
  }
  // Vaciar residuos: las stories se borran de la biblioteca (y no se vuelven a traer); lo demás sale del Engine
  function vaciarResiduos(ids = null) {
    const lista = ids ? idsDe(ids) : rows(db.prepare('SELECT fondo_id FROM rotacion_caja_fuera')).map((r) => r.fondo_id);
    for (const id of lista) { db.prepare('DELETE FROM rotacion_caja_fuera WHERE fondo_id = ?').run(id); eliminarFondo(id); }
    return { borradas: lista.length, cajas: verCajas() };
  }
  // El orden de un contenedor: los ids en el orden nuevo
  function ordenarCaja(ids) {
    const l = idsDe(ids);
    const base = Math.min(...l.map((id) => Number(db.prepare('SELECT orden FROM rotacion_caja WHERE fondo_id = ?').get(id)?.orden ?? 0)));
    l.forEach((id, i) => db.prepare('UPDATE rotacion_caja SET orden = ? WHERE fondo_id = ?').run(base + i / 1000, id));
    // Se renumera todo para que no se acumulen decimales
    rows(db.prepare('SELECT fondo_id FROM rotacion_caja ORDER BY orden, fondo_id')).forEach((r, i) => db.prepare('UPDATE rotacion_caja SET orden = ? WHERE fondo_id = ?').run(i + 1, r.fondo_id));
    alCambiar();
    return { cajas: verCajas() };
  }
  // Fecha y hora elegidas por ti (null para que la ponga el Engine)
  function horaEnCaja(id, { fecha = null, hora = null } = {}) {
    const r = db.prepare('SELECT * FROM rotacion_caja WHERE fondo_id = ?').get(Number(id));
    if (!r) throw new RotacionError('Esa pieza no está en los contenedores');
    if (fecha || hora) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(fecha || '')) || !/^\d{2}:\d{2}$/.test(String(hora || ''))) throw new RotacionError('Pon el día y la hora');
      if (new Date(`${fecha}T${hora}:00`) <= ahora()) throw new RotacionError('Esa hora ya ha pasado');
      if (fecha > sumar(dia(), 60)) throw new RotacionError('Como mucho, a 60 días');
    }
    db.prepare('UPDATE rotacion_caja SET fecha = ?, hora = ?, fijo = 1 WHERE fondo_id = ?').run(fecha || null, hora || null, r.fondo_id);
    alCambiar();
    return { cajas: verCajas() };
  }
  // A la hora de programar: primero lo que tiene día y hora tuyos
  async function programarManuales() {
    let n = 0;
    for (const r of rows(db.prepare('SELECT * FROM rotacion_caja WHERE fecha IS NOT NULL AND hora IS NOT NULL ORDER BY fecha, hora'))) {
      const f = leerFondo(r.fondo_id);
      if (!f) { db.prepare('DELETE FROM rotacion_caja WHERE fondo_id = ?').run(r.fondo_id); continue; }
      if (new Date(`${r.fecha}T${r.hora}:00`) <= new Date(ahora().getTime() + 5 * 60_000)) { db.prepare('UPDATE rotacion_caja SET fecha = NULL, hora = NULL WHERE fondo_id = ?').run(r.fondo_id); continue; }
      const x = await programarEn(f, r.fecha, r.hora);
      if (x.hechas) { db.prepare('DELETE FROM rotacion_caja WHERE fondo_id = ?').run(r.fondo_id); n++; }
    }
    return n;
  }

  // Cada 15 minutos (sin programar nada nuevo: eso es a la hora de Ajustes): marca lo pendiente, mira qué vídeos son de
  // clientes, arregla los días mal repartidos de hoy y mañana con lo ya publicado y quita de los contenedores lo que ya
  // no vale. En las revisiones del día (anadir: 12:00, 17:00 y 23:00 por defecto) además trae las stories y llena los
  // contenedores: las stories de hoy, lo nuevo sin programar y lo publicado hoy.
  async function vuelta({ anadir = false } = {}) {
    if (enCiclo || trabajando) return { ocupado: true };
    enCiclo = true;
    try {
      remarcar();
      enlazarLaboratorio();
      // Lo rápido primero: los nombres de los títulos y los días mal repartidos (sin esperar a lo que tarda JARVIS)
      try { nombresEnTitulo(); } catch (e) { log(`Rotación: nombres (${e.message})`); }
      // Solo hoy y mañana: los días de más adelante los arregla la programación de la noche, que los vuelve a llenar
      // al momento (aquí se quedarían vacíos hasta entonces)
      try { ajustarCola(); } catch (e) { log(`Rotación: ajustar la cola (${e.message})`); }
      try { await espaciarPosts(); } catch (e) { log(`Rotación: posts (${e.message})`); }
      const manana = sumar(dia(), 1);
      const devueltas = [];
      const rehechas = equilibrar({ hasta: manana, alQuitar: (id) => devueltas.push(id) });
      // Hoy y mañana se mantienen llenos: lo que se ha quitado (al rehacer, porque lo borraste o lo moviste, o porque
      // dio error) se rellena ya con eso mismo y con lo publicado que no está en la cola (lo de hoy, según va saliendo).
      // Lo nuevo que aún no se había programado espera en su contenedor, como siempre.
      const nuevo = new Set(rows(db.prepare("SELECT fondo_id FROM rotacion_caja WHERE caja <> 'repe'")).map((r) => r.fondo_id));
      const solo = [...new Set([...devueltas, ...conTipo().filter((f) => f.activa && f.veces && !nuevo.has(f.id)).map((f) => f.id)])];
      let rellenadas = 0;
      for (let k = 0; k <= 1; k++) {
        try { rellenadas += (await planificar(sumar(dia(), k), { completar: true, solo })).programadas || 0; } catch (e) { log(`Rotación: ${e.message}`); }
        try { rellenadas += await adelantarDelFinal(sumar(dia(), k)); } catch (e) { log(`Rotación: adelantar (${e.message})`); }
      }
      if (rehechas || rellenadas) bendecir(manana);
      cajasAlDia(true);
      // Lo que pasó al traer las stories, para decírtelo (si Instagram falla, antes solo quedaba en la consola)
      let stories = null;
      if (anadir && instagram?.stories) {
        aj.guardar('rotacion_stories', ahora().getTime());
        try { stories = await ingerir(); } catch (e) { stories = { error: e.message }; log(`Rotación: stories (${e.message})`); apuntar('error', `Stories: ${e.message}`); }
      } else if (anadir) stories = { error: 'Instagram no está conectado' };
      try { await juzgarEntrada(); } catch (e) { log(`Rotación: entrada (${e.message})`); }
      const vistas = await detectarClientes();
      try { nombresEnTitulo(); } catch { /* nada */ }
      try { retitular(); } catch { /* nada */ }
      llenarCajas({ anadir });
      if (anadir) {
        aj.guardar('rotacion_revision', `${dia()} ${ahora().toTimeString().slice(0, 5)}`);
        const c = verCajas();
        apuntar('cola', `Revisión: ${c.stories.length} stories de hoy, ${c.nuevo.length} sin salir, ${c.repe.length} publicadas hoy`);
      }
      return { rehechas, clientesVistos: vistas.revisadas, revision: anadir, stories };
    } finally {
      enCiclo = false;
      aj.guardar('rotacion_ciclo', ahora().getTime());
      alCambiar();
    }
  }

  async function ciclo() {
    if (enCiclo || trabajando) return { ocupado: true, programadas: 0, dias: [], adelantadas: 0 };
    enCiclo = true;
    try {
      const { marcadas } = remarcar();
      enlazarLaboratorio();
      try { await juzgarEntrada(); } catch (e) { log(`Rotación: entrada (${e.message})`); }
      const vistas = await detectarClientes();
      try { nombresEnTitulo(); } catch (e) { log(`Rotación: no se han podido leer los nombres de los títulos (${e.message})`); }
      // Mientras JARVIS aún tiene vídeos por mirar, solo se preparan hoy y mañana: así la pasada acaba pronto y en la
      // siguiente sigue mirando (lo que no ha mirado cuenta como posible cliente)
      const mirando = dudoso() && conTipo().some((f) => f.activa && (f.cliente == null || (f.cliente && f.persona == null)));
      // Los días mal repartidos se rehacen todos (aunque JARVIS aún esté mirando: esos días se vuelven a llenar al terminar)
      const rehechas = equilibrar();
      // Lo que se publicó tal cual (fuera del Engine) sigue contando como ya salido aunque se le quite una programación
      try { contarPublicadasFuera(); } catch (e) { log(`Rotación: ${e.message}`); }
      // Un cliente nuevo solo adelanta si es de alguien que aún no ha salido (si no, espera su turno)
      const desdePlan = Number(db.prepare('SELECT MAX(id) AS m FROM rotacion_plan').get()?.m || 0);
      // Lo de los contenedores con día y hora tuyos, primero
      let manuales = 0;
      try { llenarCajas({ anadir: true }); aj.guardar('rotacion_revision', `${dia()} ${ahora().toTimeString().slice(0, 5)}`); manuales = await programarManuales(); } catch (e) { log(`Rotación: lo que tenía tu hora no se ha podido programar (${e.message})`); }
      const vistos = ultimaPorPersona();
      const lasNuevas = agrupar(fondoMezcla(), enCola()).filter((f) => f.activa && !f.veces && !(esCliente(f) && vistos.has(clavePersona(f))));
      const nuevas = lasNuevas.length;
      const apartadas = desplazar({ clientes: lasNuevas.filter(esCliente).length, otros: lasNuevas.filter((f) => !esCliente(f)).length });
      try { ajustarCola(); } catch (e) { log(`Rotación: ajustar la cola (${e.message})`); }
      try { await espaciarPosts(); } catch (e) { log(`Rotación: posts (${e.message})`); }
      const r = await rellenar(mirando ? 1 : null);
      for (let k = 0; k <= 1; k++) { try { r.programadas += await adelantarDelFinal(sumar(dia(), k)); } catch (e) { log(`Rotación: adelantar (${e.message})`); } }
      try { bendecir(); } catch (e) { log(`Rotación: ${e.message}`); }
      if (r.programadas || apartadas) apuntar('cola', `${r.programadas} programadas (${r.dias.map((x) => `${x.fecha}: ${x.programadas}`).join(', ')})${apartadas ? ` · ${apartadas} republicaciones se retrasan para dejar sitio a lo nuevo` : ''}${r.errores.length ? ` · ${r.errores.length} con error` : ''}`);
      try { retitular(); } catch (e) { log(`Rotación: no se han podido poner los nombres de los reels (${e.message})`); }
      // El contenedor de publicación: lo que ha repartido (con su nombre, día y hora) y lo que no ha cabido, que espera
      // ahí, delante de todo, a la siguiente vez
      try {
        const hechas = rows(db.prepare('SELECT pl.fecha, pl.hora, pl.fondo_id, p.titulo FROM rotacion_plan pl JOIN piezas p ON p.id = pl.pieza_id WHERE pl.id > ? ORDER BY pl.fecha, pl.hora'), desdePlan);
        aj.guardar('rotacion_reparto', { cuando: ahora().getTime(), items: hechas.slice(0, 200).map((x) => ({ id: x.fondo_id, titulo: x.titulo, fecha: x.fecha, hora: x.hora })), total: hechas.length });
        db.prepare("UPDATE rotacion_caja SET caja = 'publicacion', orden = orden - 100000 WHERE caja IN ('stories', 'nuevo')").run();
        db.prepare("DELETE FROM rotacion_caja WHERE caja = 'repe' AND fijo = 0").run();
      } catch (e) { log(`Rotación: el reparto no se ha podido apuntar (${e.message})`); }
      try { llenarCajas(); } catch (e) { log(`Rotación: los contenedores no se han podido llenar (${e.message})`); }
      aj.guardar('rotacion_ciclo', ahora().getTime());
      aj.guardar('rotacion_programado', ahora().getTime());
      return { ...r, manuales, adelantadas: Math.min(nuevas, apartadas), nuevas, marcadas, rehechas, clientesVistos: vistas.revisadas, mirando };
    } finally {
      enCiclo = false;
      alCambiar();
    }
  }

  // Los vídeos que se hicieron para publicaciones que ya salieron hace días se borran (ya están en Instagram)
  function limpiar() {
    const tope = sumar(dia(), -3);
    for (const pl of rows(db.prepare('SELECT * FROM rotacion_plan WHERE render IS NOT NULL AND fecha < ?'), tope)) {
      const p = piezaDe(pl.pieza_id);
      if (p && p.ig_estado !== 'publicado') continue;
      archivos.borrar(pl.render);
      db.prepare('UPDATE rotacion_plan SET render = NULL WHERE id = ?').run(pl.id);
    }
  }

  // Las horas de revisión de hoy y la última que ya ha pasado sin hacerse (null si no hay ninguna)
  const horasRevision = (c = config()) => String(c.revisiones || '').split(/[\s,;]+/).filter((h) => /^\d{2}:\d{2}$/.test(h)).sort();
  function revisionPendiente(c = config()) {
    const hora = ahora().toTimeString().slice(0, 5);
    const h = horasRevision(c).filter((x) => x <= hora).pop();
    return h && `${dia()} ${h}` > String(aj.leer('rotacion_revision', '')) ? h : null;
  }
  // «Revisar ahora»: lo mismo que a las horas de revisión
  async function revision() {
    if (enCiclo || trabajando) throw new RotacionError('El Engine está trabajando: prueba en un momento');
    const r = await vuelta({ anadir: true });
    return { ...r, cajas: verCajas() };
  }

  // ---------- Solo: cada noche trae las stories y programa; si a esa hora no estaba en marcha, lo hace al volver ----------
  // El día de la última programación que ya debería estar hecha: hoy si ya ha pasado la hora; si no, ayer
  const nocheQueToca = (c = config()) => (ahora().toTimeString().slice(0, 5) >= c.ingesta ? dia() : sumar(dia(), -1));
  async function revisar() {
    const c = config();
    if (!c.activa || trabajando || enCiclo) return null;
    if (!aj.leer('rotacion_frases_post_v1')) {
      aj.guardar('rotacion_frases_post_v1', true);
      try { frasesAPost(); } catch (e) { apuntar('error', `Frases a post: ${e.message}`); }
    }
    try { exitosSoloCierre(); } catch (e) { apuntar('error', `Caption de éxitos: ${e.message}`); }
    if (!aj.leer('rotacion_fotos_negro_v1')) {
      aj.guardar('rotacion_fotos_negro_v1', true);
      try { await rehacerFotosEnNegro(); } catch (e) { apuntar('error', `Fotos en negro: ${e.message}`); }
    }
    const hoy = dia();
    const hora = ahora().toTimeString().slice(0, 5);
    // La programación de cada día: a su hora o, si entonces JARVIS estaba apagado (o el ordenador dormido), en cuanto
    // vuelve a estar en marcha, aunque ya sea el día siguiente
    const toca = nocheQueToca(c);
    const hecha = aj.leer('rotacion_noche');
    if (!hecha && hora < c.ingesta) aj.guardar('rotacion_noche', toca); // recién puesto en marcha: empieza esta noche
    else if (!hecha || hecha < toca) {
      aj.guardar('rotacion_noche', toca);
      try { await ingerir(); } catch (e) { apuntar('error', `Stories: ${e.message}`); }
      try { await ciclo(); } catch (e) { apuntar('error', `Cola: ${e.message}`); }
      try { limpiar(); } catch { /* otra vez será */ }
      return 'noche';
    }
    // Las revisiones del día: traen las stories y llenan los contenedores (si hay varias pendientes, una sola vez)
    const rev = revisionPendiente(c);
    if (rev) {
      try { await vuelta({ anadir: true }); } catch (e) { apuntar('error', `Revisión de las ${rev}: ${e.message}`); aj.guardar('rotacion_revision', `${hoy} ${hora}`); }
      return 'revision';
    }
    // Cada 15 minutos se quita de los contenedores lo que ya no vale (se programan a la hora de Ajustes)
    if (ahora().getTime() - Number(aj.leer('rotacion_ciclo', 0)) >= 15 * 60_000) {
      try { await vuelta(); } catch (e) { apuntar('error', `Contenedores: ${e.message}`); aj.guardar('rotacion_ciclo', ahora().getTime()); }
      return 'cola';
    }
    return null;
  }
  let reloj = null;
  const iniciar = () => { if (!reloj) { reloj = setInterval(() => { revisar().catch(() => {}); }, 60_000); reloj.unref?.(); } };
  const parar = () => { clearInterval(reloj); reloj = null; };

  // ---------- El cupo de Meta (cuántas publicaciones por API quedan en 24 h) ----------
  let cupo = { t: 0, v: null };
  async function cupoMeta() {
    if (Date.now() - cupo.t < 10 * 60_000) return cupo.v;
    cupo = { t: Date.now(), v: null };
    try {
      const cx = instagram?.conexion?.();
      if (!cx?.token || !cx?.igUserId) return null;
      const g = createGraph({ token: cx.token, fetchImpl });
      const { data = [] } = await g.get(`${cx.igUserId}/content_publishing_limit`, { fields: 'quota_usage,config' });
      cupo.v = data[0] ? { usado: data[0].quota_usage ?? null, total: data[0].config?.quota_total ?? null } : null;
    } catch { cupo.v = null; }
    return cupo.v;
  }

  // ---------- Lo que ve la página ----------
  function verPlan(fecha, ap = aprendizaje()) {
    return planDe(fecha).map((pl) => {
      const f = leerFondo(pl.fondo_id);
      const r = f ? ap.porFondo.get(f.id) : null;
      const p = piezaDe(pl.pieza_id);
      return { id: pl.id, hora: p?.hora || pl.hora, clase: f ? (esFoto(f) ? 'foto' : 'video') : null, contenido: tipoDe(f), cliente: esCliente(f), persona: esCliente(f) ? f.persona || null : null, fondo: f ? { id: f.id, titulo: tituloDe(f), descripcion: f.descripcion, archivo: f.archivo, nivel: r?.nivel || null, ratio: r?.ratio ?? null } : null, pieza: p ? { id: p.id, fecha: p.fecha || null, titulo: p.titulo, caption: p.caption, archivo: p.archivos?.[0] || null, ig_estado: p.ig_estado || null, ig_error: p.ig_error || null, ig_permalink: p.ig_permalink || null } : null, error: pl.error };
    }).sort((a, b) => a.hora.localeCompare(b.hora));
  }
  async function estado() {
    const c = config();
    const hoy = dia();
    const todos = conTipo();
    const planHoy = verPlan(hoy);
    const ya = ahora().toTimeString().slice(0, 5);
    return {
      ajustes: c,
      huecos: huecos(c.desde, c.hasta, c.porDia),
      audios: audios(),
      aprendizaje: (() => {
        const ap = aprendizaje();
        const hoyD = dia();
        const l = todos.filter((f) => f.activa).map((f) => ({ ...conRendimiento(f, ap), hasta: descansaHasta(f, ap) }));
        const mejores = FRANJAS.map(([a, b], i) => ({ desde: a, hasta: b, valor: ap.valores[i] })).filter((x) => x.valor != null).sort((a, b) => b.valor - a.valor).slice(0, 2);
        return { activa: c.aprender, activo: ap.activo, base: ap.base, medidas: ap.medidas, faltan: Math.max(0, APRENDER.minMedidas - ap.medidas), top: l.filter((f) => f.nivel === 'top').length, flojas: l.filter((f) => f.nivel === 'floja').length, descansando: l.filter((f) => f.hasta && f.hasta > hoyD).length, sinDatos: l.filter((f) => !f.medida).length, mejoresHoras: mejores, reglas: APRENDER };
      })(),
      fondo: { total: todos.length, activos: todos.filter((f) => f.activa).length, fotos: todos.filter((f) => f.activa && esFoto(f)).length, videos: todos.filter((f) => f.activa && !esFoto(f)).length, clientes: todos.filter((f) => f.activa && esCliente(f)).length, otros: todos.filter((f) => f.activa && !esCliente(f)).length, sinMirar: todos.filter((f) => f.activa && (f.cliente == null || (f.cliente && f.persona == null))).length, personas: new Set(todos.filter((f) => f.activa && esCliente(f) && f.persona).map(clavePersona)).size, pausadas: todos.filter((f) => !f.activa && !f.revisar).length, revisar: todos.filter((f) => f.revisar).length, pendientes: todos.filter((f) => f.pendiente).length,
        tipos: Object.fromEntries([...Object.keys(TIPOS), null].map((t) => [t ?? 'sintipo', todos.filter((f) => f.activa && (tipoDe(f) ?? null) === t).length])) },
      hoy: { fecha: hoy, plan: planHoy, publicadas: planHoy.filter((x) => x.pieza?.ig_estado === 'publicado').length, proxima: planHoy.find((x) => x.hora > ya && x.pieza?.ig_estado !== 'publicado')?.hora || null },
      manana: { fecha: sumar(hoy, 1), plan: verPlan(sumar(hoy, 1)) },
      cola: (() => { const fs = rows(db.prepare('SELECT fecha, pieza_id FROM rotacion_plan WHERE fecha >= ? AND pieza_id IS NOT NULL'), hoy).filter((pl) => { const p = piezaDe(pl.pieza_id); return p && p.ig_estado !== 'publicado' && p.ig_estado !== 'error'; }); return { total: fs.length, hasta: fs.map((x) => x.fecha).sort().pop() || null }; })(),
      trabajando: trabajando || enCiclo,
      cajas: (() => { try { cajasAlDia(); return verCajas(); } catch { return null; } })(),
      programarA: c.ingesta,
      revisiones: horasRevision(c),
      proximaRevision: horasRevision(c).find((h) => h > ya) || null,
      ultimaRevision: aj.leer('rotacion_revision', null),
      ultimaProgramacion: Number(aj.leer('rotacion_programado', 0)) || null,
      libres: (() => { try { return libresHorizonte(); } catch { return null; } })(),
      // Para cuántos días da el fondo: cada pieza está en la cola una sola vez hasta que sale (las versiones de un mismo
      // vídeo del Laboratorio cuentan como una)
      capacidad: (() => { try { const n = agrupar(todos, fueraHoy()).filter((f) => f.activa && !f.revisar).length; return { piezas: n, dias: Math.floor(n / c.porDia) }; } catch { return null; } })(),
      sinPoderMirar: errorDetectar && ahora().getTime() < sinDetectarHasta ? errorDetectar : null,
      registro: rows(db.prepare('SELECT * FROM rotacion_registro ORDER BY id DESC LIMIT 15')),
      cupo: await cupoMeta(),
      jarvis: Boolean(redactar),
      instagram: publicadorIg?.estado?.() || { disponible: false },
      sinMarcar: db.prepare('SELECT COUNT(*) AS n FROM rotacion_plan WHERE sin_marcar = 1').get().n,
    };
  }

  // ---------- El panel de control ----------
  async function panel() {
    const c = config();
    const desde = sumar(dia(), -75);
    const leer = (sql, ...a) => { try { return rows(db.prepare(sql), ...a); } catch { return []; } };
    const r = resumenPanel({
      media: leer('SELECT id, formato, caption, permalink, miniatura, fecha, views, alcance FROM ig_media WHERE fecha >= ?', desde),
      piezas: leer('SELECT id, titulo, fecha, hora, publicar_ig, ig_estado, ig_error, ig_publicado_en, ig_media_id, ig_permalink FROM piezas WHERE (publicar_ig = 1 AND fecha >= ?) OR ig_publicado_en >= ?', sumar(dia(), -1), desde),
      historias: leer('SELECT fecha FROM ig_historias WHERE fecha >= ?', desde),
      serie: leer("SELECT fecha, metrica, valor FROM ig_serie WHERE fecha >= ? AND metrica IN ('nuevos', 'seguidores')", desde),
      porDia: c.porDia, objetivoMes: c.objetivoMes, ahora: ahora(),
    });
    const sync = aj.leer('instagram_sync', {});
    return { ...r, sync: { fin: sync.fin || null, error: sync.error || null }, cupo: await cupoMeta() };
  }

  // Volver a intentar las que fallaron (salen en cuanto el publicador pase, porque su hora ya llegó)
  function reintentar(ids = []) {
    if (!publicadorIg?.marcar) throw new RotacionError('La publicación en Instagram no está disponible');
    const errores = [];
    let n = 0;
    for (const id of ids.slice(0, 100)) {
      try { publicadorIg.marcar(Number(id), true); n++; } catch (e) { errores.push({ id, error: e.message }); }
    }
    if (n) apuntar('reintento', `${n} ${n === 1 ? 'publicación vuelve' : 'publicaciones vuelven'} a intentarse`);
    alCambiar();
    return { reintentadas: n, errores };
  }

  // Para La Oficina: qué está haciendo ahora mismo (sin consultar a Meta)
  function actividad() {
    const c = config();
    const plan = verPlan(dia());
    const ya = ahora().toTimeString().slice(0, 5);
    return { activa: c.activa, trabajando: trabajando || enCiclo, publicadas: plan.filter((x) => x.pieza?.ig_estado === 'publicado').length, total: plan.length, proxima: plan.find((x) => x.hora > ya && x.pieza?.ig_estado !== 'publicado')?.hora || null };
  }

  return { vaciarProgramado, ajustarCola, exitosSoloCierre, espaciarPosts, adelantarDelFinal, rehacerFotosEnNegro, frasesAPost, verCaptionsClientes, ponerCaptionsClientes, actividad, estado, panel, reintentar, ponerAjustes, config, audios, subirAudio, rutaAudio, borrarAudio, fondo, candidatas, anadirDeBiblioteca, cambiarFondo, marcas, llenarCajas, verCajas, meterEnCaja, quitarDeCaja, devolverACaja, vaciarResiduos, juzgarEntrada, ordenarCaja, horaEnCaja, vuelta, revision, quitarFondo, eliminarFondo, eliminarVarias, meterVarias, ingerir, planificar, completarYRepartir, ciclo, rellenar, revisar, iniciar, parar, limpiar, verPlan, dia, sumar };
}
