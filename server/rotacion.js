import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createReadStream, createWriteStream, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { rutaFfmpeg } from './diseno/motor.js';
import { transcribir as sttTranscribir, sttConfigurado } from './stt.js';
import { ajustes, rows } from './db.js';
import { createGraph } from './integrations/meta.js';

// Rotación (Contenido → Rotación): un sistema propio para publicar muchos reels al día reciclando tu contenido.
//
// 1. El fondo: lo que entra en la rotación. Cada noche entran solas las stories del día (se guardan en la biblioteca)
//    y también se puede añadir lo que ya tienes en la biblioteca. Cada pieza tiene un tipo (grabado por ti, testimonio,
//    captura de éxito, reflexión, personal, CTA); JARVIS lo pone mirándola y tú lo puedes cambiar.
// 2. El plan: cada noche, después de traer las stories, JARVIS prepara las publicaciones del día siguiente (30 por
//    defecto, de 7:00 a 22:00): los huecos libres se llenan con lo que aún no ha salido, las stories nuevas y lo
//    publicado que lleva más tiempo sin salir. Las versiones de un vídeo del Laboratorio salen de una en una (agrupar).
//    Los tipos se van alternando.
// 3. Cada publicación lleva un caption nuevo (JARVIS lo escribe para esa pieza) y, al final, tu cierre fijo. Las
//    fotos salen como un vídeo corto; los vídeos en los que no hablas tú ni un cliente llevan un audio de tu banco.
// 4. JARVIS las publica solas a su hora con la conexión de Instagram (el publicador de siempre).

export class RotacionError extends Error {
  constructor(m) { super(m); this.publico = true; }
}

// story: si las stories de ese tipo entran solas (las demás se descartan al clasificarlas y no se guardan)
export const TIPOS = [
  { id: 'grabado', nombre: 'Grabado por mí', audio: false, story: false },
  { id: 'testimonio', nombre: 'Testimonio', audio: false, story: true },
  { id: 'exito', nombre: 'Captura de éxito', audio: true, story: true },
  { id: 'reflexion', nombre: 'Reflexión', audio: true, story: true },
  { id: 'personal', nombre: 'Personal', audio: true, story: true },
  { id: 'cta', nombre: 'CTA', audio: true, story: false },
];
const TIPO = Object.fromEntries(TIPOS.map((t) => [t.id, t]));
export const AJUSTES = { activa: false, porDia: 30, porDelante: 7, desde: '07:00', hasta: '22:00', ingesta: '23:00', cierre: '', conAudio: Object.fromEntries(TIPOS.map((t) => [t.id, t.audio])), deStories: Object.fromEntries(TIPOS.map((t) => [t.id, t.story])), segundosFoto: 7, objetivoMes: 0, aprender: true };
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

// Alterna los tipos: va cogiendo del tipo que más le queda y nunca repite el de justo antes si puede evitarlo
export function alternar(items, semilla) {
  const grupos = new Map();
  for (const it of barajar(items, semilla)) grupos.set(it.tipo, [...(grupos.get(it.tipo) || []), it]);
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
  const usable = fondo.filter((f) => f.activa && TIPO[f.tipo]);
  const limite = aprender && fecha ? sumarDia(fecha, -(APRENDER.descanso + 1)) : null;
  const descansa = (f) => Boolean(limite && f.nivel === 'floja' && f.ultima && f.ultima > limite);
  const enMarcha = usable.filter((f) => !descansa(f));
  const mejorPrimero = (a, b) => (b.ratio ?? 1) - (a.ratio ?? 1);
  const antiguo = (a, b) => String(a.ultima || '').localeCompare(String(b.ultima || '')) || a.veces - b.veces || a.id - b.id;
  const nuevos = enMarcha.filter((f) => !f.veces).sort((a, b) => Number(Boolean(b.pendiente)) - Number(Boolean(a.pendiente)));
  const top = aprender ? enMarcha.filter((f) => f.nivel === 'top' && f.veces).sort(mejorPrimero) : [];
  const orden = [...nuevos.filter((f) => !f.story_id), ...nuevos.filter((f) => f.story_id), ...top];
  const elegidos = orden.slice(0, n);
  const sobran = orden.slice(n).filter((f) => !f.veces);
  if (elegidos.length < n) {
    const ya = new Set(elegidos.map((f) => f.id));
    elegidos.push(...enMarcha.filter((f) => !ya.has(f.id)).sort(antiguo).slice(0, n - elegidos.length));
    // Si aun así falta, salen también las que descansaban (el día se llena igual)
    if (elegidos.length < n) elegidos.push(...usable.filter(descansa).sort(antiguo).slice(0, n - elegidos.length));
  }
  return { elegidos, pendientes: sobran.map((f) => f.id), descansan: usable.filter((f) => descansa(f) && !elegidos.includes(f)).map((f) => f.id) };
}

// Las versiones de un mismo vídeo del Laboratorio (el mismo vídeo con otros ganchos y títulos) salen de una en una: la
// familia cuenta como una sola pieza y, cada vez que le toca (una vez por vuelta al fondo), sale su siguiente versión:
// sin gancho · título 1, gancho 1 · título 1, gancho 2 · título 1… y luego lo mismo con el título 2; al acabar, vuelta a
// empezar. ocupadas: ids del fondo que ya están en el plan (si una versión está, la familia entera también).
export function agrupar(fondo, ocupadas = new Set()) {
  const sueltas = [];
  const familias = new Map();
  for (const f of fondo) {
    if (!f.familia) { if (!ocupadas.has(f.id)) sueltas.push(f); continue; }
    familias.set(f.familia, [...(familias.get(f.familia) || []), f]);
  }
  const reps = [];
  for (const g of familias.values()) {
    if (g.some((f) => ocupadas.has(f.id))) continue;
    const vivas = g.filter((f) => f.activa && TIPO[f.tipo]);
    if (!vivas.length) continue;
    const sig = [...vivas].sort((a, b) => (a.veces || 0) - (b.veces || 0) || (a.orden ?? 0) - (b.orden ?? 0) || a.id - b.id)[0];
    reps.push({ ...sig, veces: g.reduce((s, f) => s + (f.veces || 0), 0), ultima: g.map((f) => f.ultima).filter(Boolean).sort().pop() || null, pendiente: g.some((f) => f.pendiente), versiones: g.length });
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
  const choques = (i) => [i - 1, i + 1].filter((k) => pares[k] && pares[k].item.tipo === pares[i].item.tipo).length;
  const parecido = (a, b) => Math.abs((a.ratio ?? 1) - (b.ratio ?? 1)) <= 0.25;
  const cambiar = (i, vecino) => {
    const mismaFranja = (k) => franjaDe(pares[k].hora) === franjaDe(pares[i].hora);
    const cands = pares.map((_, k) => k).filter((k) => k !== i && k !== vecino && pares[k].item.tipo !== pares[i].item.tipo && (mismaFranja(k) || parecido(pares[k].item, pares[i].item)))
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
    if (pares[i].item.tipo === pares[i - 1].item.tipo) cambiar(i, i - 1) || cambiar(i - 1, i);
  }
  return pares;
}

export function promptTipo({ fotos, transcripcion = '' }) {
  return `Abre con la herramienta Read ${fotos.length === 1 ? 'esta imagen' : `estas ${fotos.length} imágenes (fotogramas de un mismo vídeo)`}:
${fotos.join('\n')}
${transcripcion ? `\nLo que se dice en el vídeo: «${transcripcion.slice(0, 1500)}»\n` : ''}
Es una story de Instagram de la persona (coach de negocio online). Clasifícala en UNO de estos tipos:
- grabado: la persona sale hablando a cámara
- testimonio: un cliente habla, o es un testimonio de un cliente (vídeo o mensaje suyo contando su resultado)
- exito: captura de un resultado (pagos, ventas, mensajes de clientes contentos, cifras, agendas llenas)
- reflexion: una frase, idea u opinión escrita
- personal: su día a día, vida personal, viajes, familia, deporte
- cta: invita a hacer algo (comentar una palabra, escribir por privado, apuntarse, reservar)
Responde SOLO con un JSON: {"tipo": "…", "descripcion": "qué se ve o se dice, en una frase, con los datos concretos que aparezcan"}`;
}
export function leerTipo(respuesta) {
  const t = String(respuesta || '');
  try {
    const d = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1));
    if (!TIPO[d.tipo]) return null;
    return { tipo: d.tipo, descripcion: String(d.descripcion || '').replace(/\s+/g, ' ').trim().slice(0, 300) || null };
  } catch { return null; }
}

export function promptCaptions(items) {
  return `Escribe un caption de Instagram para cada uno de estos ${items.length} reels (se publican hoy, uno detrás de otro). Solo la parte de arriba: un gancho y 1-3 frases cortas sobre lo que se ve en ese reel. SIN llamada a la acción, sin hashtags y sin despedida: debajo va un cierre fijo que ya la lleva. Con su voz (_voz.md) y su negocio (CLAUDE.md), en español de España. Solo datos que aparezcan en la descripción: nunca inventes cifras ni nombres. Sin textos entre paréntesis. Que no se parezcan entre sí.

${items.map((it, i) => `${i + 1}. [${TIPO[it.tipo]?.nombre || it.tipo}] ${it.descripcion || 'sin descripción'}${it.transcripcion ? ` · Dice: «${it.transcripcion.slice(0, 400)}»` : ''}`).join('\n')}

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
const FONDO = '[0:v]split[f][p];[f]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=20:2[b];[p]scale=1080:1920:force_original_aspect_ratio=decrease[c];[b][c]overlay=(W-w)/2:(H-h)/2,setsar=1,fps=30,format=yuv420p[v]';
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

  // Hoy y mañana: lo programado para publicarse solo (lo cargue quien lo cargue)
  const programadas = (f) => piezas.filter((p) => p.publicar_ig && p.fecha === f);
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
  // Antes se borraban: las desechadas en las últimas 26 h se olvidan una vez para poder traerlas de nuevo (Instagram
  // da las stories durante 24 h)
  if (!aj.leer('rotacion_rescate_descartadas', false)) {
    try { db.prepare("DELETE FROM rotacion_descartadas WHERE creado >= datetime('now','localtime','-26 hours')").run(); } catch { /* nada */ }
    aj.guardar('rotacion_rescate_descartadas', true);
  }
  mkdirSync(dirAudios, { recursive: true });
  const config = () => {
    const c = { ...AJUSTES, ...aj.leer('rotacion', {}) };
    return { ...c, conAudio: { ...AJUSTES.conAudio, ...(c.conAudio || {}) }, deStories: { ...AJUSTES.deStories, ...(c.deStories || {}) } };
  };
  const dia = (d = ahora()) => d.toLocaleDateString('sv-SE');
  const sumar = (f, n) => { const d = new Date(`${f}T12:00:00`); d.setDate(d.getDate() + n); return d.toLocaleDateString('sv-SE'); };
  const apuntar = (que, detalle) => { db.prepare('INSERT INTO rotacion_registro (fecha, que, detalle) VALUES (?, ?, ?)').run(ahora().toISOString(), que, detalle ? String(detalle).slice(0, 1000) : null); };
  const json = (v, d) => { try { return v ? JSON.parse(v) : d; } catch { return d; } };
  const fila = (f) => (f ? { ...f, archivo: json(f.archivo, null), activa: Boolean(f.activa), pendiente: Boolean(f.pendiente), revisar: Boolean(f.revisar) } : null);
  const leerFondo = (id) => fila(db.prepare('SELECT * FROM rotacion_fondo WHERE id = ?').get(Number(id)));
  const piezaDe = (id) => { try { return id ? jarvis.leerPieza(id) : null; } catch { return null; } };

  // ---------- Ajustes ----------
  function ponerAjustes(c = {}) {
    const a = config();
    const n = { ...a };
    if ('activa' in c) n.activa = Boolean(c.activa);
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
    if (c.conAudio && typeof c.conAudio === 'object') for (const t of TIPOS) if (t.id in c.conAudio) n.conAudio[t.id] = Boolean(c.conAudio[t.id]);
    if (c.deStories && typeof c.deStories === 'object') for (const t of TIPOS) if (t.id in c.deStories) n.deStories[t.id] = Boolean(c.deStories[t.id]);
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
  // Lo que entró del Laboratorio se enlaza con su vídeo: misma grabación y mismo corte = misma familia
  function enlazarLaboratorio() {
    try {
      db.exec(`UPDATE rotacion_fondo SET
        familia = (SELECT 'motor:' || v.proyecto_id || ':' || COALESCE(v.clip, 0) FROM motor_versiones v WHERE v.pieza_id = rotacion_fondo.pieza_id ORDER BY v.id LIMIT 1),
        orden = (SELECT COALESCE(v.titulo, 0) * 100 + COALESCE(v.hook, 0) FROM motor_versiones v WHERE v.pieza_id = rotacion_fondo.pieza_id ORDER BY v.id LIMIT 1)
        WHERE familia IS NULL AND pieza_id IN (SELECT pieza_id FROM motor_versiones WHERE pieza_id IS NOT NULL)`);
    } catch { /* sin Laboratorio */ }
  }
  const candidatasPlan = (ocupadas) => { enlazarLaboratorio(); return agrupar(conTipo(), ocupadas); };

  // ---------- Lo aprendido: reproducciones de cada pieza del fondo y de cada franja horaria ----------
  function aprendizaje() {
    const leer = (sql, ...a) => { try { return rows(db.prepare(sql), ...a); } catch { return []; } };
    const r = rendimiento({ medidas: leer('SELECT pl.fondo_id, m.views, m.fecha FROM rotacion_plan pl JOIN piezas p ON p.id = pl.pieza_id JOIN ig_media m ON m.id = p.ig_media_id WHERE m.views IS NOT NULL'), ahora: ahora() });
    return { ...r, valores: valorFranjas({ media: leer('SELECT fecha, views FROM ig_media WHERE fecha >= ?', sumar(dia(), -32)), ahora: ahora() }) };
  }
  const descansaHasta = (f, ap) => (ap.activo && f.ultima && ap.porFondo.get(f.id)?.nivel === 'floja' ? sumar(f.ultima, APRENDER.descanso + 1) : null);
  const conRendimiento = (f, ap) => { const r = ap?.porFondo.get(f.id); return r ? { ...f, media: r.media, medida: r.n, ratio: r.ratio, nivel: r.nivel } : { ...f, media: null, medida: 0, ratio: null, nivel: null }; };
  function anadir({ pieza_id, archivo, tipo = null, descripcion = null, story_id = null }) {
    const { lastInsertRowid } = db.prepare('INSERT OR IGNORE INTO rotacion_fondo (pieza_id, archivo, tipo, descripcion, story_id) VALUES (?, ?, ?, ?, ?)')
      .run(pieza_id || null, JSON.stringify(archivo), TIPO[tipo] ? tipo : null, descripcion, story_id);
    return lastInsertRowid ? leerFondo(lastInsertRowid) : null;
  }
  // Lo de la biblioteca que puede entrar: con una foto o un vídeo, que no es ya del fondo ni una publicación de la rotación
  function candidatas() {
    const ya = new Set(rows(db.prepare('SELECT pieza_id FROM rotacion_fondo WHERE pieza_id IS NOT NULL')).map((r) => r.pieza_id));
    return jarvis.listarPiezas().filter((p) => !ya.has(p.id) && !String(p.origen_ref || '').startsWith('rotacion:') && p.archivos?.[0] && (VIDEO.test(p.archivos[0].mime) || IMAGEN.test(p.archivos[0].mime)))
      .map((p) => ({ id: p.id, titulo: p.titulo, carpeta: p.carpeta, archivo: p.archivos[0], estado: p.estado, fecha: p.fecha }));
  }
  function anadirDeBiblioteca({ piezas = [], tipo = null }) {
    const lista = (Array.isArray(piezas) ? piezas : []).map(Number).slice(0, 500);
    if (!lista.length) throw new RotacionError('Elige al menos una pieza');
    const nuevas = [];
    for (const id of lista) {
      const p = piezaDe(id);
      const a = p?.archivos?.[0];
      if (!a || !(VIDEO.test(a.mime) || IMAGEN.test(a.mime))) continue;
      if (db.prepare('SELECT id FROM rotacion_fondo WHERE pieza_id = ?').get(p.id)) continue;
      const f = anadir({ pieza_id: p.id, archivo: a, tipo });
      if (f) nuevas.push(f);
    }
    alCambiar();
    if (!tipo && nuevas.length) clasificarEnFondo(nuevas.map((f) => f.id));
    return { anadidas: nuevas.length };
  }
  function cambiarFondo(id, c = {}) {
    const f = leerFondo(id);
    if (!f) throw new RotacionError('Esa pieza ya no está en la rotación');
    if ('tipo' in c) {
      if (c.tipo !== null && !TIPO[c.tipo]) throw new RotacionError('Tipo no válido');
      db.prepare('UPDATE rotacion_fondo SET tipo = ?, error = NULL WHERE id = ?').run(c.tipo, f.id);
    }
    if ('activa' in c) db.prepare('UPDATE rotacion_fondo SET activa = ?, revisar = 0 WHERE id = ?').run(c.activa ? 1 : 0, f.id);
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
    return conTipo().filter((f) => (tipo === 'revisar' ? f.revisar : f.revisar ? false : tipo === 'sin' ? !f.tipo : tipo ? f.tipo === tipo : true)).map((f) => {
      const hasta = descansaHasta(f, ap);
      return { ...conRendimiento(f, ap), transcripcion: undefined, proxima: ultimoPlan.get(f.id) || null, descansaHasta: hasta && hasta > hoy ? hasta : null };
    }).filter((f) => (nivel === 'descansando' ? f.descansaHasta : nivel === 'sin-datos' ? !f.medida : nivel ? f.nivel === nivel : true))
      .sort((a, b) => (nivel ? (b.ratio ?? 0) - (a.ratio ?? 0) : 0) || b.id - a.id);
  }

  // ---------- Clasificar (JARVIS mira la imagen o unos fotogramas y, si es vídeo, lo que se dice) ----------
  const clasificando = new Set();
  async function info(ruta) {
    const err = await correr(await ff(), ['-hide_banner', '-i', ruta], ejecutar, { conSalida: true, limite: 60_000 }).catch(() => '');
    const m = String(err).match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
    return { duracion: m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null, audio: /Stream #.*Audio:/.test(err) };
  }
  async function clasificar(f) {
    if (!redactar || !dirRevision) throw new RotacionError('JARVIS (Claude Code) no está disponible para clasificar');
    const origen = archivos.ruta(f.archivo.path);
    const dir = path.join(dirRevision, `rot-${f.id}-${Date.now()}`);
    mkdirSync(dir, { recursive: true });
    try {
      let fotos = [];
      let transcripcion = f.transcripcion || '';
      if (IMAGEN.test(f.archivo.mime)) {
        const foto = path.join(dir, `imagen${path.extname(origen) || '.jpg'}`);
        await pipeline(createReadStream(origen), createWriteStream(foto));
        fotos = [foto];
      } else {
        const d = await info(origen);
        for (const [k, p] of [0.2, 0.6].entries()) {
          const foto = path.join(dir, `fotograma-${k + 1}.jpg`);
          await correr(await ff(), ['-v', 'error', '-y', '-ss', String(((d.duracion || 2) * p).toFixed(2)), '-i', origen, '-frames:v', '1', '-vf', 'scale=540:-2', '-q:v', '4', foto], ejecutar, { limite: 60_000 }).catch(() => {});
          if (existsSync(foto)) fotos.push(foto);
        }
        if (!transcripcion && d.audio && sttConfigurado(env)) {
          const audio = path.join(dir, 'audio.mp3');
          await correr(await ff(), ['-v', 'error', '-y', '-i', origen, '-vn', '-ac', '1', '-ar', '16000', '-b:a', '48k', audio], ejecutar).catch(() => {});
          if (existsSync(audio)) transcripcion = String(await transcribirImpl(readFileSync(audio), { nombre: 'audio.mp3', tipo: 'audio/mpeg', env }).catch(() => '') || '');
        }
      }
      if (!fotos.length) throw new RotacionError('No he podido sacar una imagen para mirarla');
      const r = leerTipo(await redactar({ prompt: promptTipo({ fotos, transcripcion }), limiteMs: 3 * 60_000 }));
      if (!r) throw new RotacionError('JARVIS no ha dicho de qué tipo es');
      db.prepare('UPDATE rotacion_fondo SET tipo = COALESCE(tipo, ?), descripcion = ?, transcripcion = ?, error = NULL WHERE id = ?').run(r.tipo, r.descripcion, transcripcion.slice(0, 3000) || null, f.id);
      const tipo = f.tipo || r.tipo;
      if (f.story_id && !config().deStories[tipo]) {
        db.prepare('UPDATE rotacion_fondo SET activa = 0, revisar = 1 WHERE id = ?').run(f.id);
        apuntar('stories', `Story apartada (${TIPO[tipo]?.nombre || tipo}): ese tipo no entra solo; está en «Por decidir» hasta que la metas o la elimines`);
        return { ...r, apartada: true };
      }
      return r;
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
  // Una story que eliminas: fuera del fondo y de la biblioteca, y apuntada para no volver a bajarla
  function descartarStory(f, tipo, motivo = null) {
    db.prepare('INSERT OR IGNORE INTO rotacion_descartadas (story_id, tipo) VALUES (?, ?)').run(String(f.story_id), tipo);
    db.prepare('DELETE FROM rotacion_fondo WHERE id = ?').run(f.id);
    const borrar = new Set([f.archivo?.path].filter(Boolean));
    if (f.pieza_id) { try { for (const a of jarvis.borrarPieza(f.pieza_id).pieza?.archivos || []) borrar.add(a.path); } catch { /* ya no estaba */ } }
    for (const r of borrar) { try { archivos.borrar(r); } catch { /* ya no estaba */ } }
    apuntar('stories', `Story eliminada (${TIPO[tipo]?.nombre || tipo || 'sin tipo'})${motivo ? `: ${motivo}` : ''}`);
  }
  // En segundo plano, de una en una
  function clasificarEnFondo(ids) {
    const lista = ids.map(Number).filter((id) => !clasificando.has(id));
    lista.forEach((id) => clasificando.add(id));
    (async () => {
      for (const id of lista) {
        const f = leerFondo(id);
        try { if (f) await clasificar(f); } catch (e) { db.prepare('UPDATE rotacion_fondo SET error = ? WHERE id = ?').run(e.publico ? e.message : `No se pudo clasificar: ${e.message}`, id); }
        clasificando.delete(id);
        alCambiar();
      }
    })();
    return { clasificando: lista.length };
  }

  // ---------- Traer las stories del día a la biblioteca y al fondo ----------
  async function ingerir() {
    if (!instagram?.stories) throw new RotacionError('Instagram no está conectado');
    const { stories } = await instagram.stories();
    const nuevas = [];
    let ya = 0;
    for (const s of stories) {
      if (db.prepare('SELECT id FROM rotacion_fondo WHERE story_id = ?').get(String(s.id)) || db.prepare('SELECT 1 FROM rotacion_descartadas WHERE story_id = ?').get(String(s.id))) { ya++; continue; }
      if (!s.media_url) continue;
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
    if (nuevas.length) clasificarEnFondo(nuevas);
    apuntar('stories', `${nuevas.length} nuevas, ${ya} ya estaban`);
    alCambiar();
    return { nuevas: nuevas.length, yaEstaban: ya };
  }

  // ---------- El plan de un día ----------
  const planDe = (fecha) => rows(db.prepare('SELECT * FROM rotacion_plan WHERE fecha = ? ORDER BY hora, id'), fecha);
  async function renderizar(f, tmp) {
    const c = config();
    const origen = archivos.ruta(f.archivo.path);
    const audio = c.conAudio[f.tipo] ? siguienteAudio() : null;
    const base = `rotacion-${f.id}-${Date.now()}`;
    if (IMAGEN.test(f.archivo.mime)) {
      const salida = path.join(tmp, `${base}.mp4`);
      await correr(await ff(), argsFoto({ foto: origen, audio, segundos: c.segundosFoto, salida }), ejecutar);
      return { archivo: await archivos.guardar(createReadStream(salida), { nombre: `${base}.mp4`, mime: 'video/mp4' }), nuevo: true, audio: audio ? path.basename(audio) : null };
    }
    if (!audio) return { archivo: f.archivo, nuevo: false, audio: null };
    const d = await info(origen);
    const salida = path.join(tmp, `${base}.mp4`);
    await correr(await ff(), argsVideoAudio({ video: origen, audio, duracion: d.duracion, salida }), ejecutar);
    return { archivo: await archivos.guardar(createReadStream(salida), { nombre: `${base}.mp4`, mime: 'video/mp4' }), nuevo: true, audio: path.basename(audio) };
  }

  let trabajando = false;
  let enCiclo = false;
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
      const libres = huecos(c.desde, c.hasta, c.porDia).filter((h) => !quedan.some((q) => q.hora === h));
      // Si es hoy, solo las horas que aún no han pasado
      const yaHora = ahora().toTimeString().slice(0, 5);
      let horas = fecha === dia() ? libres.filter((h) => h > yaHora) : libres;
      // Lo que ya está programado ese día por otro lado (Grok, tú…) también cuenta para el objetivo del día
      const delPlan = new Set(quedan.map((q) => q.pieza_id).filter(Boolean));
      const otras = jarvis.listarPiezas().filter((p) => p.fecha === fecha && p.publicar_ig && !delPlan.has(p.id) && p.ig_estado !== 'error').length;
      const caben = Math.max(0, c.porDia - otras - quedan.filter((q) => q.pieza_id).length);
      if (horas.length > caben) horas = caben ? [...new Set(Array.from({ length: caben }, (_, i) => horas[caben === 1 ? 0 : Math.round((i * (horas.length - 1)) / (caben - 1))]))] : [];
      if (!horas.length) return { fecha, programadas: 0, lleno: true };
      // Lo que ya está en la cola (programado y aún sin salir) no se repite: vuelve cuando se publique
      const usados = new Set([...quedan.map((q) => q.fondo_id), ...enCola()]);
      const ap = c.aprender ? aprendizaje() : null;
      const aprende = Boolean(ap?.activo);
      const soloIds = solo ? new Set(solo.map(Number)) : null;
      const { elegidos, pendientes, descansan } = elegir({ fondo: candidatasPlan(usados).filter((f) => !soloIds || soloIds.has(f.id)).map((f) => conRendimiento(f, ap)), n: horas.length, aprender: aprende, fecha });
      if (!elegidos.length) {
        if (quedan.length || soloIds) return { fecha, programadas: 0, nadaNuevo: true };
        throw new RotacionError('No hay nada en la rotación con su tipo: añade contenido o clasifícalo');
      }
      if (!soloIds) {
        db.prepare('UPDATE rotacion_fondo SET pendiente = 0').run();
        for (const id of pendientes) db.prepare('UPDATE rotacion_fondo SET pendiente = 1 WHERE id = ?').run(id);
      }
      // Los tipos alternados y, si está aprendiendo, lo mejor a las mejores horas. Si hay menos piezas que huecos, se
      // reparten por todo el día (no todas por la mañana)
      const pares = colocar({ items: elegidos, horas, semilla: fecha, valores: aprende ? ap.valores : null });
      const orden = pares.map((x) => x.item);
      const usar = pares.map((x) => x.hora);
      // Captions: uno nuevo para cada publicación (una sola petición a JARVIS) + el cierre fijo
      let cuerpos = null;
      if (redactar) {
        try { cuerpos = leerCaptions(await redactar({ prompt: promptCaptions(orden), limiteMs: 8 * 60_000 }), orden.length); } catch (e) { log(`Rotación: los captions no han salido (${e.message})`); }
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
          const caption = [cuerpos?.[i] || '', c.cierre].map((x) => String(x || '').trim()).filter(Boolean).join('\n\n') || null;
          const p = jarvis.crearPieza({ titulo: `${TIPO[f.tipo].nombre} · ${fecha} ${hora}`, estado: 'listo', formato: 'reel', carpeta: 'Rotación', archivos: [r.archivo], caption, fecha, hora, origen_ref: `rotacion:${f.id}`, origen: 'dashboard', registrarActividad: false });
          db.prepare('INSERT INTO rotacion_plan (fecha, hora, fondo_id, pieza_id, render) VALUES (?, ?, ?, ?, ?)').run(fecha, hora, f.id, p.id, r.nuevo ? r.archivo.path : null);
          db.prepare('UPDATE rotacion_fondo SET veces = veces + 1, ultima = ? WHERE id = ?').run(fecha, f.id);
          if (publicadorIg) {
            try { publicadorIg.marcar(p.id, true); } catch (e) { fallos.push(`${hora}: ${e.message}`); }
          }
          hechas++;
        } catch (e) {
          fallos.push(`${hora}: ${e.message}`);
          db.prepare('INSERT INTO rotacion_plan (fecha, hora, fondo_id, error) VALUES (?, ?, ?, ?)').run(fecha, hora, f.id, String(e.message).slice(0, 300));
        }
        alCambiar();
      }
      apuntar('plan', `${fecha}: ${hechas} programadas${pendientes.length ? `, ${pendientes.length} pendientes para el día siguiente` : ''}${fallos.length ? ` · ${fallos.length} con error: ${fallos.slice(0, 3).join(' · ')}` : ''}${cuerpos ? '' : ' · sin captions nuevos (solo el cierre)'}${aprende ? ` · aprendiendo: ${orden.filter((f) => f.nivel === 'top').length} de las que mejor van, ${descansan.length} flojas descansan` : ''}`);
      log(`Rotación: ${fecha}, ${hechas} programadas`);
      return { fecha, programadas: hechas, pendientes: pendientes.length, errores: fallos.slice(0, 10), captions: Boolean(cuerpos) };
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
      const nuevas = candidatasPlan(enPlanes).filter((f) => f.activa && TIPO[f.tipo] && !f.veces && !enPlanes.has(f.id)).map((f) => f.id);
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
  function desplazar(n) {
    if (n <= 0) return 0;
    const limite = new Date(ahora().getTime() + 30 * 60_000);
    const antes = db.prepare(`SELECT 1 FROM rotacion_plan p2 JOIN rotacion_fondo f2 ON f2.id = p2.fondo_id
      WHERE p2.pieza_id IS NOT NULL AND p2.id <> ? AND (p2.fondo_id = ? OR (? IS NOT NULL AND f2.familia = ?)) AND (p2.fecha < ? OR (p2.fecha = ? AND p2.hora < ?)) LIMIT 1`);
    let quitadas = 0;
    for (const pl of rows(db.prepare('SELECT pl.*, f.familia FROM rotacion_plan pl LEFT JOIN rotacion_fondo f ON f.id = pl.fondo_id WHERE pl.fecha >= ? AND pl.pieza_id IS NOT NULL ORDER BY pl.fecha, pl.hora, pl.id'), dia())) {
      if (quitadas >= n) break;
      const p = piezaDe(pl.pieza_id);
      if (!p || ['publicado', 'procesando', 'error'].includes(p.ig_estado)) continue;
      if (new Date(`${pl.fecha}T${p.hora || pl.hora}:00`) < limite) continue;
      if (!antes.get(pl.id, pl.fondo_id, pl.familia, pl.familia, pl.fecha, pl.fecha, pl.hora)) continue; // lo nuevo no se aparta
      try { const { pieza } = jarvis.borrarPieza(p.id); if (pl.render) for (const x of pieza?.archivos || []) archivos.borrar(x.path); } catch { /* ya no estaba */ }
      db.prepare('DELETE FROM rotacion_plan WHERE id = ?').run(pl.id);
      db.prepare('UPDATE rotacion_fondo SET veces = (SELECT COUNT(*) FROM rotacion_plan WHERE fondo_id = ? AND pieza_id IS NOT NULL), ultima = (SELECT MAX(fecha) FROM rotacion_plan WHERE fondo_id = ? AND pieza_id IS NOT NULL) WHERE id = ?').run(pl.fondo_id, pl.fondo_id, pl.fondo_id);
      quitadas++;
    }
    return quitadas;
  }

  // Llena los huecos libres desde ahora hasta los días por delante de Ajustes: primero los huecos que queden hoy, luego
  // mañana… Se para cuando ya no queda nada que no esté en la cola.
  async function rellenar() {
    const c = config();
    const dias = [];
    let errores = [];
    for (let k = 0; k <= c.porDelante; k++) {
      const d = sumar(dia(), k);
      let r;
      try { r = await planificar(d, { completar: true }); } catch (e) { if (e instanceof RotacionError && /No hay nada/.test(e.message)) break; throw e; }
      if (r.programadas) dias.push({ fecha: d, programadas: r.programadas });
      errores = errores.concat(r.errores || []);
      if (!r.programadas && !r.lleno && !r.yaEstaba) break; // fin de la cola
    }
    return { programadas: dias.reduce((s, x) => s + x.programadas, 0), dias, errores: errores.slice(0, 10) };
  }

  // La autopublicación: lo nuevo se pone delante (apartando republicaciones) y los huecos libres se llenan; lo que ya se
  // publicó vuelve así al final de la cola. Lo hace solo cada 15 minutos con el Engine en marcha, y al momento con
  // «Programar ya».
  async function ciclo() {
    if (enCiclo || trabajando) return { ocupado: true, programadas: 0, dias: [], adelantadas: 0 };
    enCiclo = true;
    try {
      const nuevas = agrupar((enlazarLaboratorio(), conTipo()), enCola()).filter((f) => f.activa && TIPO[f.tipo] && !f.veces).length;
      const apartadas = desplazar(nuevas);
      const r = await rellenar();
      if (r.programadas || apartadas) apuntar('cola', `${r.programadas} programadas (${r.dias.map((x) => `${x.fecha}: ${x.programadas}`).join(', ')})${apartadas ? ` · ${apartadas} republicaciones se retrasan para dejar sitio a lo nuevo` : ''}${r.errores.length ? ` · ${r.errores.length} con error` : ''}`);
      aj.guardar('rotacion_ciclo', ahora().getTime());
      return { ...r, adelantadas: Math.min(nuevas, apartadas), nuevas };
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

  // ---------- Solo: cada noche trae las stories y prepara mañana; si un día se quedó sin plan, lo hace ----------
  async function revisar() {
    const c = config();
    if (!c.activa || trabajando || enCiclo) return null;
    const hoy = dia();
    const hora = ahora().toTimeString().slice(0, 5);
    if (hora >= c.ingesta && aj.leer('rotacion_noche') !== hoy) {
      aj.guardar('rotacion_noche', hoy);
      try { await ingerir(); } catch (e) { apuntar('error', `Stories: ${e.message}`); }
      // Que JARVIS termine de clasificar lo nuevo antes de ponerlo en la cola (como mucho 10 minutos)
      for (let i = 0; i < 300 && clasificando.size; i++) await new Promise((ok) => setTimeout(ok, esperaMs));
      try { await ciclo(); } catch (e) { apuntar('error', `Cola: ${e.message}`); }
      try { limpiar(); } catch { /* otra vez será */ }
      return 'noche';
    }
    // Cada 15 minutos: lo publicado vuelve a la cola y lo nuevo (lo que añades, lo del Laboratorio) se pone delante
    if (ahora().getTime() - Number(aj.leer('rotacion_ciclo', 0)) >= 15 * 60_000) {
      try { await ciclo(); } catch (e) { apuntar('error', `Cola: ${e.message}`); aj.guardar('rotacion_ciclo', ahora().getTime()); }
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
      return { id: pl.id, hora: p?.hora || pl.hora, tipo: f?.tipo || null, fondo: f ? { id: f.id, descripcion: f.descripcion, archivo: f.archivo, nivel: r?.nivel || null, ratio: r?.ratio ?? null } : null, pieza: p ? { id: p.id, titulo: p.titulo, caption: p.caption, archivo: p.archivos?.[0] || null, ig_estado: p.ig_estado || null, ig_error: p.ig_error || null, ig_permalink: p.ig_permalink || null } : null, error: pl.error };
    }).sort((a, b) => a.hora.localeCompare(b.hora));
  }
  async function estado() {
    const c = config();
    const hoy = dia();
    const todos = conTipo();
    const porTipo = Object.fromEntries(TIPOS.map((t) => [t.id, todos.filter((f) => f.tipo === t.id && f.activa).length]));
    const planHoy = verPlan(hoy);
    const ya = ahora().toTimeString().slice(0, 5);
    return {
      ajustes: c,
      tipos: TIPOS,
      huecos: huecos(c.desde, c.hasta, c.porDia),
      audios: audios(),
      aprendizaje: (() => {
        const ap = aprendizaje();
        const hoyD = dia();
        const l = todos.filter((f) => f.activa && f.tipo).map((f) => ({ ...conRendimiento(f, ap), hasta: descansaHasta(f, ap) }));
        const mejores = FRANJAS.map(([a, b], i) => ({ desde: a, hasta: b, valor: ap.valores[i] })).filter((x) => x.valor != null).sort((a, b) => b.valor - a.valor).slice(0, 2);
        return { activa: c.aprender, activo: ap.activo, base: ap.base, medidas: ap.medidas, faltan: Math.max(0, APRENDER.minMedidas - ap.medidas), top: l.filter((f) => f.nivel === 'top').length, flojas: l.filter((f) => f.nivel === 'floja').length, descansando: l.filter((f) => f.hasta && f.hasta > hoyD).length, sinDatos: l.filter((f) => !f.medida).length, mejoresHoras: mejores, reglas: APRENDER };
      })(),
      fondo: { total: todos.length, activos: todos.filter((f) => f.activa && f.tipo).length, sinTipo: todos.filter((f) => !f.tipo && !f.revisar).length, revisar: todos.filter((f) => f.revisar).length, clasificando: clasificando.size, porTipo, pendientes: todos.filter((f) => f.pendiente).length },
      hoy: { fecha: hoy, plan: planHoy, publicadas: planHoy.filter((x) => x.pieza?.ig_estado === 'publicado').length, proxima: planHoy.find((x) => x.hora > ya && x.pieza?.ig_estado !== 'publicado')?.hora || null },
      manana: { fecha: sumar(hoy, 1), plan: verPlan(sumar(hoy, 1)) },
      cola: (() => { const fs = rows(db.prepare('SELECT fecha, pieza_id FROM rotacion_plan WHERE fecha >= ? AND pieza_id IS NOT NULL'), hoy).filter((pl) => { const p = piezaDe(pl.pieza_id); return p && p.ig_estado !== 'publicado' && p.ig_estado !== 'error'; }); return { total: fs.length, hasta: fs.map((x) => x.fecha).sort().pop() || null }; })(),
      trabajando: trabajando || enCiclo,
      registro: rows(db.prepare('SELECT * FROM rotacion_registro ORDER BY id DESC LIMIT 15')),
      cupo: await cupoMeta(),
      jarvis: Boolean(redactar),
      instagram: publicadorIg?.estado?.() || { disponible: false },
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
    return { activa: c.activa, trabajando: trabajando || enCiclo, clasificando: clasificando.size, publicadas: plan.filter((x) => x.pieza?.ig_estado === 'publicado').length, total: plan.length, proxima: plan.find((x) => x.hora > ya && x.pieza?.ig_estado !== 'publicado')?.hora || null };
  }

  return { actividad, estado, panel, reintentar, ponerAjustes, config, audios, subirAudio, rutaAudio, borrarAudio, fondo, candidatas, anadirDeBiblioteca, cambiarFondo, quitarFondo, eliminarFondo, eliminarVarias, meterVarias, clasificarEnFondo, ingerir, planificar, completarYRepartir, ciclo, rellenar, revisar, iniciar, parar, limpiar, verPlan, dia, sumar };
}
