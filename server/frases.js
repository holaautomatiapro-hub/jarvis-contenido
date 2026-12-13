// Frases estilo tweet (Laboratorio → Frases): imágenes 1080×1350 con tu foto, tu nombre, tu usuario y una frase. Las
// escribes tú o las saca JARVIS de lo que dices en un vídeo del Laboratorio; las validas (o las editas) y JARVIS hace
// la imagen. Cada imagen va a la biblioteca y desde ahí al Loop Engine o, convertida en un reel corto, a reel de prueba.
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, createReadStream, readFileSync, existsSync, statSync } from 'node:fs';
import { htmlFrase, parrafos, PLANTILLA_FRASE, ANCHO_FRASE, ALTO_FRASE } from '../web/src/lib/frase.js';
import { htmlChat, contrasteFondo, LADO_CHAT, MAX_BURBUJAS, TEMAS_CHAT, temaChat, esColor, tipoBurbuja, conContenido, duracionAudio } from '../web/src/lib/chat.js';
import { htmlNota, lineasNota, ANCHO_NOTA, ALTO_NOTA } from '../web/src/lib/nota.js';
import { htmlComentarios, ANCHO_COMENTARIOS, ALTO_COMENTARIOS, MAX_COMENTARIOS, conTexto } from '../web/src/lib/comentarios.js';
import { htmlNotificaciones, ANCHO_NOTIS, ALTO_NOTIS, MAX_NOTIS, MAX_LAMINAS_NOTIS, APPS_NOTI } from '../web/src/lib/notificaciones.js';
import { htmlRecordatorios, tareasRecordatorios, COLORES_RECORDATORIOS, ANCHO_RECORDATORIOS, ALTO_RECORDATORIOS } from '../web/src/lib/recordatorios.js';
import { htmlNotion, lineasNotion, ANCHO_NOTION, ALTO_NOTION } from '../web/src/lib/notion.js';
import { urlsFuentes } from './fuentes.js';
import { lanzarNavegador, rutaFfmpeg } from './diseno/motor.js';
import { argsFoto, argsFotos } from './rotacion.js';

const rows = (stmt, ...a) => stmt.all(...a).map((r) => ({ ...r }));
export class FrasesError extends Error {
  constructor(m) { super(m); this.publico = true; }
}
const MAX_TEXTO = 600;
export const MAX_LAMINAS = 10;
// Los formatos que guardan sus datos en `datos` (JSON); el post estilo tweet ('frase') solo lleva el texto
const CON_DATOS = new Set(['chat', 'nota', 'carrusel', 'comentarios', 'recordatorios', 'notion', 'notificaciones']);

export function promptFrases({ transcripcion, n, quien = '', evitar = [] }) {
  return `Saca ${n} frases para publicar en Instagram como imagen estilo tweet${quien ? ` (de ${quien})` : ''}, a partir de lo que se dice en este vídeo:

${String(transcripcion).slice(0, 9000)}
${evitar.length ? `\nEstas ya están hechas: no repitas ninguna ni su idea:\n${evitar.slice(0, 40).map((x) => `- ${String(x).replace(/\s+/g, ' ').slice(0, 200)}`).join('\n')}\n` : ''}
Cada frase:
- Una idea fuerte del vídeo, dicha como la diría quien habla: directa, en segunda persona (tú), sin rodeos.
- 1 a 3 párrafos cortos; en total, como mucho 45 palabras. El último párrafo remata la idea.
- Sin emojis, sin hashtags, sin comillas, sin llamadas a la acción y sin inventar datos que no estén en el vídeo.
- Todas distintas: otra idea u otro ángulo en cada una.
Ejemplo del estilo (no lo copies):
["Lo que te diferencia de tu competencia no es tu programa, ni tus resultados, ni siquiera tu propuesta única de valor.", "Lo que te diferencia de la competencia es tu forma de ser.", "Las personas no compran programas, compran personas."]
Español de España. Responde SOLO con un JSON: {"frases":[["párrafo 1","párrafo 2"],["párrafo 1"]]}`;
}
export function leerFrases(respuesta) {
  const t = String(respuesta || '');
  const m = t.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    const o = JSON.parse(m[0]);
    const l = (Array.isArray(o.frases) ? o.frases : []).map((f) => parrafos(f).join('\n\n')).filter((f) => f && f.length <= MAX_TEXTO);
    return l.length ? l : null;
  } catch { return null; }
}

// Sacar de un vídeo varias piezas a la vez: posts estilo tweet, un carrusel que lo resume, una nota de iPhone con lista
// y un checklist (Recordatorios)
export const FORMATOS_VIDEO = ['frase', 'carrusel', 'nota', 'recordatorios'];
export function promptPiezas({ transcripcion, formatos = ['frase'], n = 4, quien = '', evitar = [] }) {
  const t = String(transcripcion).slice(0, 9000);
  const pide = [];
  const forma = [];
  if (formatos.includes('frase')) {
    pide.push(`- "frases": ${n} frases para publicar como imagen estilo tweet: una idea fuerte cada una, dicha como la diría quien habla (directa, en segunda persona, sin rodeos); 1 a 3 párrafos cortos, como mucho 45 palabras; el último remata la idea; todas distintas.`);
    forma.push('"frases":[["párrafo 1","párrafo 2"],["párrafo 1"]]');
  }
  if (formatos.includes('carrusel')) {
    pide.push('- "carrusel": un carrusel de 5 a 7 láminas que resuma el vídeo: lámina 1, el gancho (la promesa o el problema); en medio, una idea por lámina en el orden del vídeo; la última, el remate y una invitación a escribirte. Cada lámina, 1 a 3 párrafos cortos, como mucho 40 palabras.');
    forma.push('"carrusel":[["párrafo 1","párrafo 2"],["párrafo 1"]]');
  }
  if (formatos.includes('nota')) {
    pide.push('- "nota": una nota de iPhone con lo práctico del vídeo: "titulo" corto (como mucho 10 palabras) y "cuerpo" con una lista numerada ("1. …" cada línea, de 3 a 7 puntos, como mucho 15 palabras cada uno) y, si encaja, una línea en blanco y una frase final que remate.');
    forma.push('"nota":{"titulo":"…","cuerpo":"1. …\\n2. …\\n\\nRemate"}');
  }
  if (formatos.includes('recordatorios')) {
    pide.push('- "checklist": una lista de tareas sacada del vídeo, como la tendría quien aplica lo que dice: "titulo" corto y "tareas" (de 4 a 7, como mucho 10 palabras cada una, empezando por un verbo).');
    forma.push('"checklist":{"titulo":"…","tareas":["…","…"]}');
  }
  return `A partir de lo que se dice en este vídeo${quien ? ` (de ${quien})` : ''}, prepara piezas para Instagram:

${t}
${evitar.length ? `\nEstas ya están hechas: no repitas ninguna ni su idea:\n${evitar.slice(0, 40).map((x) => `- ${String(x).replace(/\s+/g, ' ').slice(0, 200)}`).join('\n')}\n` : ''}
Lo que necesito:
${pide.join('\n')}

En todo: sin emojis, sin hashtags, sin inventar datos, cifras ni nombres que no estén en el vídeo. Español de España.
Responde SOLO con un JSON: {${forma.join(',')}}`;
}
export function leerPiezas(respuesta) {
  const m = String(respuesta || '').match(/\{[\s\S]*\}/);
  if (!m) return null;
  let o;
  try { o = JSON.parse(m[0]); } catch { return null; }
  const out = [];
  for (const f of Array.isArray(o.frases) ? o.frases : []) { const t = parrafos(f).join('\n\n'); if (t && t.length <= MAX_TEXTO) out.push({ tipo: 'frase', texto: t }); }
  const lam = (Array.isArray(o.carrusel) ? o.carrusel : []).map((x) => parrafos(x).join('\n\n')).filter((x) => x && x.length <= MAX_TEXTO);
  if (lam.length >= 2) out.push({ tipo: 'carrusel', datos: { laminas: lam.slice(0, 10) } });
  if (o.nota && (o.nota.titulo || o.nota.cuerpo)) out.push({ tipo: 'nota', datos: { titulo: String(o.nota.titulo || ''), cuerpo: String(o.nota.cuerpo || '') } });
  const tareas = (Array.isArray(o.checklist?.tareas) ? o.checklist.tareas : []).map((x) => String(x || '').replace(/\s+/g, ' ').trim()).filter(Boolean);
  if (tareas.length) out.push({ tipo: 'recordatorios', datos: { titulo: String(o.checklist.titulo || ''), cuerpo: tareas.map((x) => `[ ] ${x}`).join('\n') } });
  return out.length ? out : null;
}

function correr(bin, args, limite = 120_000) {
  return new Promise((ok, mal) => {
    const p = spawn(bin, args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
    let err = '';
    p.stderr?.on('data', (d) => { if (err.length < 20000) err += d; });
    const t = setTimeout(() => p.kill('SIGKILL'), limite);
    p.on('error', (e) => { clearTimeout(t); mal(new FrasesError(e.code === 'ENOENT' ? 'No encuentro ffmpeg' : e.message)); });
    p.on('close', (c) => { clearTimeout(t); if (c === 0) ok(); else mal(new FrasesError(`ffmpeg: ${err.trim().split('\n').slice(-1)[0]?.slice(0, 200) || c}`)); });
  });
}

export function createFrases({ db, jarvis, archivos, aj, motor = null, rotacion = null, publicadorIg = null, evolution = null, redactar = null, lanzar = lanzarNavegador, ff = rutaFfmpeg, ejecutarFf = correr, alCambiar = () => {}, log = () => {} }) {
  db.exec(`CREATE TABLE IF NOT EXISTS frases (
    id INTEGER PRIMARY KEY,
    texto TEXT NOT NULL,
    estado TEXT NOT NULL DEFAULT 'borrador',
    proyecto_id INTEGER,
    pieza_id INTEGER,
    video_pieza_id INTEGER,
    error TEXT,
    creado TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  )`);
  // Testimonios estilo WhatsApp: tipo 'chat', con la persona y las burbujas en `datos` (JSON)
  try { db.exec("ALTER TABLE frases ADD COLUMN tipo TEXT NOT NULL DEFAULT 'frase'"); } catch { /* ya está */ }
  try { db.exec('ALTER TABLE frases ADD COLUMN datos TEXT'); } catch { /* ya está */ }
  const sacando = new Set();
  const plantilla = () => ({ ...PLANTILLA_FRASE, ...aj.leer('frases_plantilla', {}) });
  function ponerPlantilla(c = {}) {
    const p = plantilla();
    const nueva = {
      nombre: 'nombre' in c ? String(c.nombre || '').trim().slice(0, 60) : p.nombre,
      usuario: 'usuario' in c ? String(c.usuario || '').trim().slice(0, 40) : p.usuario,
      verificado: 'verificado' in c ? Boolean(c.verificado) : p.verificado,
      icono: 'icono' in c ? Boolean(c.icono) : p.icono,
      avatar: p.avatar,
    };
    if (!nueva.nombre) throw new FrasesError('Escribe el nombre');
    if ('avatar' in c) {
      const a = c.avatar;
      if (a && (!/^image\//.test(String(a.mime || '')) || !a.path || !archivos.existe(a.path))) throw new FrasesError('La foto tiene que ser una imagen subida');
      nueva.avatar = a ? { path: a.path, url: a.url, nombre: a.nombre, mime: a.mime } : null;
    }
    aj.guardar('frases_plantilla', nueva);
    alCambiar();
    return nueva;
  }
  const piezaDe = (id) => { if (!id) return null; try { return jarvis.leerPieza(id); } catch { return null; } };
  const enEngine = () => { try { return new Set(rows(db.prepare('SELECT pieza_id FROM rotacion_fondo WHERE pieza_id IS NOT NULL')).map((r) => r.pieza_id)); } catch { return new Set(); } };
  const resumenPieza = (p) => (p ? { id: p.id, caption: p.caption || '', fecha: p.fecha || null, hora: p.hora || null, ig_estado: p.ig_estado || null, ig_prueba: p.ig_prueba || null, ig_permalink: p.ig_permalink || null, archivo: p.archivos?.[0] || null, archivos: p.archivos || [] } : null);
  const datosDe = (f) => { try { return f.datos ? JSON.parse(f.datos) : null; } catch { return null; } };
  const ficha = (f, engine) => ({
    id: f.id, tipo: f.tipo || 'frase', datos: datosDe(f), texto: f.texto, estado: f.estado, error: f.error, proyecto_id: f.proyecto_id, creado: f.creado,
    imagen: resumenPieza(piezaDe(f.pieza_id)), video: resumenPieza(piezaDe(f.video_pieza_id)),
    enEngine: Boolean((f.pieza_id && engine.has(f.pieza_id)) || (f.tipo === 'carrusel' && f.video_pieza_id && engine.has(f.video_pieza_id))),
  });
  const leer = (id) => {
    const f = db.prepare('SELECT * FROM frases WHERE id = ?').get(Number(id));
    if (!f) throw new FrasesError('Esa frase ya no está');
    return { ...f };
  };
  function listar({ proyecto = null } = {}) {
    const engine = enEngine();
    const l = proyecto ? rows(db.prepare('SELECT * FROM frases WHERE proyecto_id = ? ORDER BY id DESC'), Number(proyecto)) : rows(db.prepare('SELECT * FROM frases ORDER BY id DESC'));
    return { plantilla: plantilla(), frases: l.map((f) => ficha(f, engine)), sacando: [...sacando], cierre: motor?.firma?.().cierre || '', whatsapp: aj.leer('frases_whatsapp', '') || '', whatsappDirecto: Boolean(evolution?.configurado?.()), fondoChat: fondoChat(), fondoChatOscuro: fondoChat('oscuro'), instagram: Boolean(publicadorIg?.estado?.().disponible) };
  }
  const textoValido = (t) => {
    const x = parrafos(t).join('\n\n');
    if (!x) throw new FrasesError('Escribe la frase');
    if (x.length > MAX_TEXTO) throw new FrasesError(`Como mucho ${MAX_TEXTO} caracteres`);
    return x;
  };
  // Un chat: la persona (nombre y, si quieres, su foto; si no, sale la inicial) y las burbujas, suyas o tuyas, con su hora
  function chatValido(d = {}) {
    const nombre = String(d.persona?.nombre || '').trim().slice(0, 40);
    if (!nombre) throw new FrasesError('Escribe el nombre de la persona');
    const f = d.persona?.foto;
    if (f && (!/^image\//.test(String(f.mime || '')) || !f.path || !archivos.existe(f.path))) throw new FrasesError('La foto tiene que ser una imagen subida');
    const burbujas = (Array.isArray(d.burbujas) ? d.burbujas : []).map((b) => {
      const tipo = tipoBurbuja(b);
      const x = {
        de: b?.de === 'yo' ? 'yo' : 'ellos',
        texto: String(b?.texto || '').replace(/\r/g, '').trim().slice(0, 500),
        hora: String(b?.hora || '').trim().slice(0, 8),
        reacciones: String(b?.reacciones || '').replace(/\s+/g, '').slice(0, 40),
      };
      if (tipo === 'audio') return { ...x, tipo, duracion: duracionAudio(b.duracion) };
      if (tipo === 'foto') {
        const ft = b.foto;
        if (!ft) return { ...x, tipo, foto: null };
        if (!/^image\//.test(String(ft.mime || '')) || !ft.path || !archivos.existe(ft.path)) throw new FrasesError('La foto de un mensaje tiene que ser una imagen subida');
        return { ...x, tipo, foto: { path: ft.path, url: ft.url, nombre: ft.nombre, mime: ft.mime }, difuminar: Boolean(b.difuminar) };
      }
      return x;
    }).filter(conContenido);
    if (!burbujas.length) throw new FrasesError('Escribe al menos un mensaje');
    if (burbujas.length > MAX_BURBUJAS) throw new FrasesError(`Como mucho ${MAX_BURBUJAS} mensajes`);
    const tema = temaChat(d);
    const base = TEMAS_CHAT[tema];
    const colores = Object.fromEntries(Object.keys(base).map((k) => [k, esColor(d.colores?.[k]) ? d.colores[k].toLowerCase() : base[k]]));
    // Tu foto en este chat (para tus notas de voz); sin ella se usa la de tu cabecera de Post Instagram
    const mf = d.yo?.foto || null;
    if (mf && (!/^image\//.test(String(mf.mime || '')) || !mf.path || !archivos.existe(mf.path))) throw new FrasesError('Tu foto tiene que ser una imagen subida');
    const yo = mf ? { foto: { path: mf.path, url: mf.url, nombre: mf.nombre, mime: mf.mime } } : null;
    const datos = { persona: { nombre, foto: f ? { path: f.path, url: f.url, nombre: f.nombre, mime: f.mime } : null, difuminar: Boolean(f && d.persona?.difuminar) }, ...(yo ? { yo } : {}), burbujas, colores, tema };
    const suyos = burbujas.filter((b) => b.de === 'ellos' && b.texto).map((b) => b.texto);
    return { datos, texto: `${nombre}: ${(suyos.length ? suyos : burbujas.map((b) => b.texto || (b.tipo === 'audio' ? 'nota de voz' : b.tipo === 'foto' ? 'foto' : '')).filter(Boolean)).join(' ')}`.slice(0, MAX_TEXTO) };
  }
  // Una nota de iPhone: título, texto (con «1. » o «- » para listas), la fecha de arriba y la hora de la barra
  function notaValida(d = {}) {
    const titulo = String(d.titulo || '').replace(/\s+/g, ' ').trim().slice(0, 140);
    const cuerpo = String(d.cuerpo || '').replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, 1500);
    if (!titulo && !cuerpo) throw new FrasesError('Escribe el título o el texto de la nota');
    const datos = { titulo, cuerpo, fecha: String(d.fecha || '').trim().slice(0, 60), hora: String(d.hora || '').trim().slice(0, 8) };
    return { datos, texto: [titulo, cuerpo.replace(/\s+/g, ' ')].filter(Boolean).join(' · ').slice(0, MAX_TEXTO) };
  }
  const corto = (t, n) => String(t ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
  const largo = (t, n) => String(t ?? '').replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, n);
  // Un carrusel: de 2 a 10 láminas con tu cabecera, cada una con su texto (como un post estilo tweet)
  function carruselValido(d = {}) {
    const laminas = (Array.isArray(d.laminas) ? d.laminas : []).map((t) => parrafos(t).join('\n\n')).filter(Boolean);
    if (laminas.length < 2) throw new FrasesError('Un carrusel lleva al menos 2 láminas con texto');
    if (laminas.length > MAX_LAMINAS) throw new FrasesError(`Como mucho ${MAX_LAMINAS} láminas`);
    if (laminas.some((t) => t.length > MAX_TEXTO)) throw new FrasesError(`Como mucho ${MAX_TEXTO} caracteres por lámina`);
    return { datos: { laminas }, texto: laminas[0].replace(/\s+/g, ' ').slice(0, MAX_TEXTO) };
  }
  // Comentarios de Instagram: los de tus seguidores y tus respuestas (con tu cabecera)
  function comentariosValidos(d = {}) {
    const comentarios = (Array.isArray(d.comentarios) ? d.comentarios : []).map((c) => ({
      usuario: corto(c?.usuario, 30).replace(/^@/, ''), texto: largo(c?.texto, 400), hace: corto(c?.hace, 12), likes: corto(c?.likes, 10),
      rojo: Boolean(c?.rojo), tuyo: Boolean(c?.tuyo), respuestas: corto(c?.respuestas, 6),
    })).filter(conTexto);
    if (!comentarios.length) throw new FrasesError('Escribe al menos un comentario');
    if (comentarios.length > MAX_COMENTARIOS) throw new FrasesError(`Como mucho ${MAX_COMENTARIOS} comentarios`);
    const suyo = comentarios.find((c) => !c.tuyo) || comentarios[0];
    return { datos: { comentarios, caja: d.caja !== false }, texto: `${suyo.tuyo ? 'Tú' : `@${suyo.usuario || 'usuario'}`}: ${suyo.texto.replace(/\s+/g, ' ')}`.slice(0, MAX_TEXTO) };
  }
  // Recordatorios de iPhone: título, las tareas (marcadas o no) y su color
  function recordatoriosValido(d = {}) {
    const titulo = corto(d.titulo, 60);
    const cuerpo = largo(d.cuerpo, 1500);
    const tareas = tareasRecordatorios(cuerpo);
    if (!tareas.length) throw new FrasesError('Escribe al menos un recordatorio');
    const color = esColor(d.color) ? d.color.toLowerCase() : COLORES_RECORDATORIOS[0];
    return { datos: { titulo, cuerpo, color, hora: corto(d.hora, 8) }, texto: [titulo, tareas.map((t) => t.texto).join(' · ')].filter(Boolean).join(': ').slice(0, MAX_TEXTO) };
  }
  // Una página de Notion: ruta, icono, título, una propiedad y el texto
  function notionValido(d = {}) {
    const titulo = corto(d.titulo, 140);
    const cuerpo = largo(d.cuerpo, 1500);
    if (!titulo && !cuerpo) throw new FrasesError('Escribe el título o el texto de la página');
    const datos = { ruta: corto(d.ruta, 80), icono: corto(d.icono, 8), titulo, propiedad: corto(d.propiedad, 30), valor: corto(d.valor, 30), cuerpo };
    return { datos, texto: [titulo, cuerpo.replace(/\s+/g, ' ')].filter(Boolean).join(' · ').slice(0, MAX_TEXTO) };
  }
  // Notificaciones del móvil: una o varias láminas (carrusel), cada una con notificaciones apiladas. Los iconos y las
  // fotos son imágenes que sube el usuario
  const fotoValida = (a, que) => {
    if (!a) return null;
    if (!/^image\//.test(String(a.mime || '')) || !a.path || !archivos.existe(a.path)) throw new FrasesError(`${que} tiene que ser una imagen subida`);
    return { path: a.path, url: a.url, nombre: a.nombre, mime: a.mime };
  };
  function notificacionesValida(d = {}) {
    const laminas = (Array.isArray(d.laminas) ? d.laminas : []).map((l) => ({
      titulo: corto(l?.titulo, 140),
      notis: (Array.isArray(l?.notis) ? l.notis : []).map((n) => ({
        app: APPS_NOTI[n?.app] ? n.app : 'otra', nombre: corto(n?.nombre, 30), cuenta: corto(n?.cuenta, 40), cuando: corto(n?.cuando, 16),
        remitente: corto(n?.remitente, 60), texto: corto(n?.texto, 220), icono: fotoValida(n?.icono, 'El icono'), imagen: fotoValida(n?.imagen, 'La imagen de la notificación'),
      })).filter((n) => n.texto || n.remitente),
    })).filter((l) => l.notis.length || l.titulo);
    if (!laminas.some((l) => l.notis.length)) throw new FrasesError('Escribe al menos una notificación');
    if (laminas.length > MAX_LAMINAS_NOTIS) throw new FrasesError(`Como mucho ${MAX_LAMINAS_NOTIS} láminas`);
    if (laminas.some((l) => l.notis.length > MAX_NOTIS)) throw new FrasesError(`Como mucho ${MAX_NOTIS} notificaciones por lámina`);
    const datos = { hora: corto(d.hora, 8), fecha: corto(d.fecha, 60), oscurecer: Math.min(80, Math.max(0, Math.round(Number(d.oscurecer ?? 35)) || 0)), fondo: fotoValida(d.fondo, 'El fondo'), laminas };
    const n0 = laminas.flatMap((l) => l.notis)[0];
    return { datos, texto: (laminas[0].titulo || `${n0.nombre || 'Notificación'}: ${[n0.remitente, n0.texto].filter(Boolean).join(' · ')}`).slice(0, MAX_TEXTO) };
  }
  const VALIDAR = { notificaciones: notificacionesValida, chat: chatValido, nota: notaValida, carrusel: carruselValido, comentarios: comentariosValidos, recordatorios: recordatoriosValido, notion: notionValido };
  const validarDe = (tipo) => VALIDAR[tipo];
  function crear({ texto, proyecto_id = null, tipo = 'frase', datos = null } = {}) {
    if (CON_DATOS.has(tipo)) {
      const c = validarDe(tipo)(datos || {});
      const id = db.prepare('INSERT INTO frases (texto, tipo, datos) VALUES (?, ?, ?)').run(c.texto, tipo, JSON.stringify(c.datos)).lastInsertRowid;
      alCambiar();
      return ficha(leer(id), enEngine());
    }
    const id = db.prepare('INSERT INTO frases (texto, proyecto_id) VALUES (?, ?)').run(textoValido(texto), proyecto_id ? Number(proyecto_id) : null).lastInsertRowid;
    alCambiar();
    return ficha(leer(id), enEngine());
  }
  // Quitar la imagen (y su reel) que aún no han salido ni están programados; lo publicado o programado se deja
  function soltar(f) {
    for (const pid of [f.pieza_id, f.video_pieza_id]) {
      const p = piezaDe(pid);
      if (!p || p.fecha || ['publicado', 'procesando'].includes(p.ig_estado)) continue;
      try { const fondo = db.prepare('SELECT id FROM rotacion_fondo WHERE pieza_id = ?').get(p.id); if (fondo && rotacion?.eliminarFondo) rotacion.eliminarFondo(fondo.id); } catch { /* sin Engine */ }
      try { const { pieza } = jarvis.borrarPieza(p.id); for (const a of pieza?.archivos || []) archivos.borrar(a.path); } catch { /* ya no estaba */ }
    }
  }
  // Editar el texto: si ya tenía imagen, vuelve a borrador (la imagen vieja se quita si no ha salido)
  function editar(id, { texto, datos } = {}) {
    const f = leer(id);
    const c = CON_DATOS.has(f.tipo) ? validarDe(f.tipo)(datos || {}) : { texto: textoValido(texto), datos: null };
    if (f.estado === 'hecha') soltar(f);
    db.prepare("UPDATE frases SET texto = ?, datos = ?, estado = 'borrador', pieza_id = NULL, video_pieza_id = NULL, error = NULL WHERE id = ?").run(c.texto, c.datos ? JSON.stringify(c.datos) : null, f.id);
    alCambiar();
    return ficha(leer(f.id), enEngine());
  }
  function borrar(id) {
    const f = leer(id);
    soltar(f);
    db.prepare('DELETE FROM frases WHERE id = ?').run(f.id);
    alCambiar();
    return { ok: true };
  }

  // La foto en la página, dentro (el navegador no lee archivos del disco)
  const enLinea = (a) => {
    if (!a?.path || !archivos.existe(a.path)) return null;
    return `data:${a.mime || 'image/jpeg'};base64,${readFileSync(archivos.ruta(a.path)).toString('base64')}`;
  };
  const avatarDatos = (p) => enLinea(p.avatar);
  // El fondo de los chats de WhatsApp: una imagen que subes tú (sin ella, los garabatos de siempre)
  // Uno para el modo claro y otro para el oscuro (el claro no pega con burbujas oscuras)
  const claveFondo = (tema) => (tema === 'oscuro' ? 'frases_fondo_chat_oscuro' : 'frases_fondo_chat');
  const fondoChat = (tema = 'claro') => { const a = aj.leer(claveFondo(tema), null); return a?.path && archivos.existe(a.path) ? { ...a, contraste: contrasteFondo(a.contraste) } : null; };
  // El caption de un chat: lo que dice la persona, entre comillas; el de una frase, la frase. Y tu cierre.
  const cuerpoCaption = (f) => {
    const d0 = datosDe(f) || {};
    if (f.tipo === 'carrusel') return (d0.laminas || []).join('\n\n');
    if (f.tipo === 'comentarios') {
      const c = (d0.comentarios || []).find((x) => !x.tuyo);
      return c ? `«${c.texto}»\n\n— @${c.usuario || 'usuario'}` : '';
    }
    if (f.tipo === 'notificaciones') return (d0.laminas || []).map((l) => [l.titulo, ...(l.notis || []).map((n) => `${n.nombre || 'Notificación'}: ${[n.remitente, n.texto].filter(Boolean).join(' · ')}`)].filter(Boolean).join('\n')).join('\n\n');
    if (f.tipo === 'recordatorios') return [d0.titulo, tareasRecordatorios(d0.cuerpo).map((t) => `${t.hecha ? '✅' : '◻️'} ${t.texto}`).join('\n')].filter(Boolean).join('\n\n');
    if (f.tipo === 'notion') {
      const l = lineasNotion(d0.cuerpo).map((x) => (x.tipo === 'blanco' ? '' : x.tipo === 'casilla' ? `${x.marcada ? '✅' : '◻️'} ${x.texto}` : x.tipo === 'item' ? `${x.marca} ${x.texto}` : x.tipo === 'cita' ? `“${x.texto}”` : x.texto)).join('\n').replace(/\n{3,}/g, '\n\n').trim();
      return [d0.titulo, l].filter(Boolean).join('\n\n');
    }
    if (f.tipo === 'nota') {
      const d = datosDe(f) || {};
      const l = lineasNota(d.cuerpo).map((x) => (x.tipo === 'blanco' ? '' : x.tipo === 'casilla' ? `${x.marcada ? '✅' : '◻️'} ${x.texto}` : x.tipo === 'item' ? `${x.marca} ${x.texto}` : x.texto)).join('\n').replace(/\n{3,}/g, '\n\n').trim();
      return [d.titulo, l].filter(Boolean).join('\n\n');
    }
    if (f.tipo !== 'chat') return parrafos(f.texto).join('\n\n');
    const d = datosDe(f) || {};
    const suyos = (d.burbujas || []).filter((b) => b.de === 'ellos' && b.texto).map((b) => b.texto);
    return suyos.length ? `«${suyos.join(' ')}»\n\n— ${d.persona?.nombre || ''}` : '';
  };
  const caption = (f) => [cuerpoCaption(f), motor?.firma?.().cierre || ''].filter(Boolean).join('\n\n');
  const PREFIJO = { notificaciones: 'Notificaciones', chat: 'Chat', nota: 'Nota', carrusel: 'Carrusel', comentarios: 'Comentarios', recordatorios: 'Recordatorios', notion: 'Notion' };
  const tituloDe = (f) => { const t = PREFIJO[f.tipo] ? `${PREFIJO[f.tipo]} · ${datosDe(f)?.titulo || f.texto}` : parrafos(f.texto)[0] || 'Frase'; return t.length > 80 ? `${t.slice(0, 77)}…` : t; };
  // Las páginas que se fotografían para cada formato (la misma que la vista previa)
  function paginas(f, p, avatar) {
    const d = datosDe(f) || {};
    const fuentes = urlsFuentes();
    if (f.tipo === 'chat') {
      // Las fotos de los mensajes, dentro de la página (el navegador del servidor no entra en la biblioteca)
      const conFotos = { ...d, burbujas: (d.burbujas || []).map((b) => (b.foto ? { ...b, foto: { datos: enLinea(b.foto) } } : b)) };
      return [{ w: LADO_CHAT, h: LADO_CHAT, html: htmlChat({ datos: conFotos, foto: enLinea(d.persona?.foto), miFoto: enLinea(d.yo?.foto) || avatar, fondo: enLinea(fondoChat(temaChat(d))), contraste: fondoChat(temaChat(d))?.contraste, fuentes }) }];
    }
    if (f.tipo === 'nota') return [{ w: ANCHO_NOTA, h: ALTO_NOTA, html: htmlNota({ datos: d, fuentes }) }];
    if (f.tipo === 'carrusel') return (d.laminas || []).map((t) => ({ w: ANCHO_FRASE, h: ALTO_FRASE, html: htmlFrase({ plantilla: p, texto: t, avatar, fuentes }) }));
    if (f.tipo === 'comentarios') return [{ w: ANCHO_COMENTARIOS, h: ALTO_COMENTARIOS, html: htmlComentarios({ datos: d, plantilla: p, avatar, fuentes }) }];
    if (f.tipo === 'notificaciones') {
      // Los iconos, las fotos y el fondo, dentro de la página
      const conFotos = { ...d, fondo: d.fondo ? { datos: enLinea(d.fondo) } : null };
      return (d.laminas || []).map((l) => ({ w: ANCHO_NOTIS, h: ALTO_NOTIS, html: htmlNotificaciones({ datos: conFotos, lamina: { ...l, notis: (l.notis || []).map((n) => ({ ...n, icono: n.icono ? { datos: enLinea(n.icono) } : null, imagen: n.imagen ? { datos: enLinea(n.imagen) } : null })) }, fuentes }) }));
    }
    if (f.tipo === 'recordatorios') return [{ w: ANCHO_RECORDATORIOS, h: ALTO_RECORDATORIOS, html: htmlRecordatorios({ datos: d, fuentes }) }];
    if (f.tipo === 'notion') return [{ w: ANCHO_NOTION, h: ALTO_NOTION, html: htmlNotion({ datos: d, fuentes }) }];
    return [{ w: ANCHO_FRASE, h: ALTO_FRASE, html: htmlFrase({ plantilla: p, texto: f.texto, avatar, fuentes }) }];
  }
  // Validar: JARVIS hace la imagen de cada una (en el navegador, igual que la vista previa) y la deja en la biblioteca
  async function aprobar({ ids = [] } = {}) {
    const lista = [...new Set((Array.isArray(ids) ? ids : [ids]).map(Number))].map((id) => leer(id)).filter((f) => f.estado !== 'hecha');
    if (!lista.length) throw new FrasesError('No hay frases por validar');
    const p = plantilla();
    const avatar = avatarDatos(p);
    const nav = await lanzar({ log });
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'jarvis-frases-'));
    let hechas = 0;
    try {
      const pg = await nav.newPage({ viewport: { width: ANCHO_FRASE, height: ALTO_FRASE }, deviceScaleFactor: 1 });
      for (const f of lista) {
        // Cada página de la imagen (un carrusel tiene varias), en JPG: la API de Instagram no acepta PNG
        const hechos = [];
        try {
          const ps = paginas(f, p, avatar);
          for (let n = 0; n < ps.length; n++) {
            await pg.setViewportSize({ width: ps[n].w, height: ps[n].h });
            await pg.setContent(ps[n].html);
            await pg.waitForFunction(() => window.__listo, null, { timeout: 20_000 });
            const nombre = ps.length > 1 ? `frase-${f.id}-${n + 1}.jpg` : `frase-${f.id}.jpg`;
            const salida = path.join(tmp, nombre);
            await pg.screenshot({ path: salida, type: 'jpeg', quality: 92 });
            hechos.push(await archivos.guardar(createReadStream(salida), { nombre, mime: 'image/jpeg' }));
          }
          const pieza = jarvis.crearPieza({ titulo: tituloDe(f), estado: 'listo', formato: hechos.length > 1 ? 'carrusel' : 'post', carpeta: 'Frases', caption: caption(f), archivos: hechos, origen_ref: `frase:${f.id}`, origen: 'dashboard', registrarActividad: false });
          db.prepare("UPDATE frases SET estado = 'hecha', pieza_id = ?, error = NULL WHERE id = ?").run(pieza.id, f.id);
          hechas++;
        } catch (e) {
          for (const a of hechos) { try { archivos.borrar(a.path); } catch { /* ya no estaba */ } }
          db.prepare("UPDATE frases SET estado = 'error', error = ? WHERE id = ?").run(`No se ha podido hacer la imagen: ${e.message}`, f.id);
        }
      }
      await pg.close().catch(() => {});
    } finally {
      rmSync(tmp, { recursive: true, force: true });
      await nav.close?.().catch(() => {});
      alCambiar();
    }
    if (!hechas) throw new FrasesError('No se ha podido hacer ninguna imagen');
    return { hechas, fallos: lista.length - hechas };
  }

  // JARVIS saca frases de lo que dices en un vídeo del Laboratorio (en segundo plano: tarda un poco)
  function sacarDeVideo(proyectoId, { n = 6, formatos = null } = {}) {
    if (!redactar) throw new FrasesError('JARVIS no puede escribir ahora (falta Claude)');
    if (!motor?.palabras) throw new FrasesError('El Laboratorio no está disponible');
    const pid = Number(proyectoId);
    if (sacando.has(pid)) throw new FrasesError('JARVIS ya está sacando frases de este vídeo');
    const palabras = motor.palabras(pid).palabras || [];
    if (!palabras.length) throw new FrasesError('Primero transcribe el vídeo');
    const cuantas = Math.min(12, Math.max(1, Math.round(Number(n) || 6)));
    const transcripcion = palabras.map((w) => w[2]).join(' ');
    const evitar = rows(db.prepare("SELECT texto FROM frases WHERE proyecto_id = ? AND tipo = 'frase'"), pid).map((x) => x.texto);
    const pedidos = Array.isArray(formatos) ? FORMATOS_VIDEO.filter((x) => formatos.includes(x)) : null;
    if (pedidos && !pedidos.length) throw new FrasesError('Elige al menos un formato');
    sacando.add(pid);
    alCambiar();
    if (pedidos && pedidos.some((x) => x !== 'frase')) {
      (async () => {
        try {
          const r = await redactar({ prompt: promptPiezas({ transcripcion, formatos: pedidos, n: cuantas, quien: motor.firma?.().quien || '', evitar }), limiteMs: 8 * 60_000 });
          const l = leerPiezas(r);
          if (!l) throw new Error('no ha devuelto las piezas en el formato esperado');
          let hechas = 0;
          const fallos = [];
          for (const x of l) {
            if (!pedidos.includes(x.tipo)) continue;
            if (x.tipo === 'frase') { db.prepare('INSERT INTO frases (texto, proyecto_id) VALUES (?, ?)').run(x.texto, pid); hechas++; continue; }
            try {
              const c = validarDe(x.tipo)(x.datos);
              db.prepare('INSERT INTO frases (texto, tipo, datos, proyecto_id) VALUES (?, ?, ?, ?)').run(c.texto, x.tipo, JSON.stringify(c.datos), pid);
              hechas++;
            } catch (e) { fallos.push(`${x.tipo}: ${e.message}`); }
          }
          log(`Frases: ${hechas} piezas sacadas del vídeo ${pid}${fallos.length ? ` · ${fallos.join('; ')}` : ''}`);
        } catch (e) {
          db.prepare("INSERT INTO frases (texto, proyecto_id, estado, error) VALUES (?, ?, 'error', ?)").run('(sin piezas)', pid, `JARVIS no ha podido sacar las piezas: ${e.message}`);
        } finally { sacando.delete(pid); alCambiar(); }
      })();
      return { ok: true, sacando: true };
    }
    (async () => {
      try {
        const r = await redactar({ prompt: promptFrases({ transcripcion, n: cuantas, quien: motor.firma?.().quien || '', evitar }), limiteMs: 5 * 60_000 });
        const l = leerFrases(r);
        if (!l) throw new Error('no ha devuelto las frases en el formato esperado');
        for (const t of l.slice(0, cuantas)) db.prepare('INSERT INTO frases (texto, proyecto_id) VALUES (?, ?)').run(t, pid);
        log(`Frases: ${l.length} sacadas del vídeo ${pid}`);
      } catch (e) {
        db.prepare("INSERT INTO frases (texto, proyecto_id, estado, error) VALUES (?, ?, 'error', ?)").run('(sin frase)', pid, `JARVIS no ha podido sacar las frases: ${e.message}`);
      } finally { sacando.delete(pid); alCambiar(); }
    })();
    return { ok: true, sacando: true };
  }

  const hecha = (id) => {
    const f = leer(id);
    if (f.estado !== 'hecha' || !piezaDe(f.pieza_id)) throw new FrasesError('Primero valida la frase para que JARVIS haga la imagen');
    return f;
  };
  // Al Loop Engine: la imagen entra en la publicación diaria (las fotos salen con un audio del banco)
  // Un carrusel entra como su reel (las láminas seguidas): el Loop Engine publica un archivo por pieza
  async function alEngine({ ids = [] } = {}) {
    if (!rotacion) throw new FrasesError('El Loop Engine no está disponible');
    const piezas = [];
    for (const id of Array.isArray(ids) ? ids : [ids]) {
      // Entra la imagen (o las láminas del carrusel): el Engine la publica como post 4:5 o carrusel, no como reel
      const f = hecha(id);
      await aJpg(f);
      piezas.push(f.pieza_id);
    }
    const r = rotacion.anadirDeBiblioteca({ piezas });
    alCambiar();
    return r;
  }
  // El reel de la imagen (para reels de prueba, que tienen que ser vídeo): la imagen quieta unos segundos, con un audio
  // del banco del Loop Engine si hay
  let turnoAudio = 0;
  async function reelDe(f) {
    const ya = piezaDe(f.video_pieza_id);
    if (ya && !['publicado', 'procesando'].includes(ya.ig_estado) && !ya.fecha) return ya.id;
    const imgs = (piezaDe(f.pieza_id)?.archivos || []).filter((a) => /^image\//.test(a.mime || '') || /\.(jpe?g|png)$/i.test(a.nombre || ''));
    if (!imgs.length || imgs.some((a) => !archivos.existe(a.path))) throw new FrasesError('La imagen de esa frase ya no está');
    let audio = null;
    try { const l = rotacion?.audios?.() || []; if (l.length) audio = rotacion.rutaAudio(l[turnoAudio++ % l.length].nombre); } catch { /* sin audios */ }
    const segundos = Number(rotacion?.config?.().segundosFoto) || 7;
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'jarvis-frase-reel-'));
    try {
      const salida = path.join(tmp, `frase-${f.id}.mp4`);
      // Un carrusel: las láminas una detrás de otra (algo menos de tiempo cada una, para que se pueda leer sin aburrir)
      if (imgs.length > 1) await ejecutarFf(await ff(), argsFotos({ fotos: imgs.map((a) => archivos.ruta(a.path)), audio, segundos: Math.max(3, Math.min(segundos, 5)), salida }), 300_000);
      else await ejecutarFf(await ff(), argsFoto({ foto: archivos.ruta(imgs[0].path), audio, segundos, salida }));
      if (!existsSync(salida) || !statSync(salida).size) throw new FrasesError('No ha salido el vídeo');
      const a = await archivos.guardar(createReadStream(salida), { nombre: `frase-${f.id}.mp4`, mime: 'video/mp4' });
      const pieza = jarvis.crearPieza({ titulo: `${tituloDe(f)} (reel)`, estado: 'listo', formato: 'reel', carpeta: 'Frases', caption: caption(f), archivos: [a], origen_ref: `frase:${f.id}`, origen: 'dashboard', registrarActividad: false });
      db.prepare('UPDATE frases SET video_pieza_id = ? WHERE id = ?').run(pieza.id, f.id);
      return pieza.id;
    } finally { rmSync(tmp, { recursive: true, force: true }); }
  }
  // Como reels de prueba: cada imagen se convierte en un reel corto y se programa (o se publica ya)
  async function aPrueba({ ids = [], ...opciones } = {}) {
    if (!motor?.programarPruebas) throw new FrasesError('El Laboratorio no está disponible');
    const lista = (Array.isArray(ids) ? ids : [ids]).map((id) => hecha(id));
    if (!lista.length) throw new FrasesError('Elige al menos una frase');
    const piezas = [];
    for (const f of lista) piezas.push(await reelDe(f));
    const r = motor.programarPruebas({ ...opciones, piezas });
    alCambiar();
    return r;
  }

  function ponerFondoChat({ fondo = undefined, tema = 'claro', contraste = undefined } = {}) {
    const clave = claveFondo(tema);
    // Solo la intensidad de los dibujos, sin cambiar la imagen
    if (fondo === undefined) {
      const a = fondoChat(tema);
      if (!a) throw new FrasesError('Primero sube la imagen del fondo');
      aj.guardar(clave, { ...a, contraste: contrasteFondo(contraste) });
      alCambiar();
      return { fondoChat: fondoChat(), fondoChatOscuro: fondoChat('oscuro') };
    }
    if (fondo && (!/^image\//.test(String(fondo.mime || '')) || !fondo.path || !archivos.existe(fondo.path))) throw new FrasesError('El fondo tiene que ser una imagen subida');
    if (fondo) aj.guardar(clave, { path: fondo.path, url: fondo.url, nombre: fondo.nombre, mime: fondo.mime, contraste: contrasteFondo(contraste ?? fondoChat(tema)?.contraste) });
    else aj.borrar(clave);
    alCambiar();
    return { fondoChat: fondoChat(), fondoChatOscuro: fondoChat('oscuro') };
  }
  // Mandarte las imágenes por WhatsApp sin pasos a mano, con Evolution API (Ajustes → WhatsApp)
  async function enviarWhatsapp({ ids = [] } = {}) {
    if (!evolution?.configurado?.()) throw new FrasesError('Conecta tu WhatsApp en Ajustes para mandártelas directamente');
    const numero = aj.leer('frases_whatsapp', '');
    if (!numero) throw new FrasesError('Pon en Ajustes → WhatsApp el número al que te las mando');
    const lista = [...new Set((Array.isArray(ids) ? ids : [ids]).map(Number))].map((id) => leer(id));
    let enviadas = 0;
    const fallos = [];
    for (const f of lista) {
      const imgs = piezaDe(f.pieza_id)?.archivos || [];
      if (f.estado !== 'hecha' || !imgs.length || imgs.some((a) => !a?.path || !archivos.existe(a.path))) { fallos.push(`${f.id}: primero valídala`); continue; }
      try {
        for (const img of imgs) await evolution.enviarImagen({ numero, base64: readFileSync(archivos.ruta(img.path)).toString('base64'), nombre: img.nombre || `imagen-${f.id}.jpg`, mime: img.mime || 'image/jpeg' });
        enviadas++;
      } catch (e) {
        fallos.push(e.message);
        if (e.status === 401 || e.status === 502) break;
      }
    }
    if (!enviadas) throw new FrasesError(fallos[0] || 'No se ha podido mandar ninguna');
    return { enviadas, fallos: fallos.length, error: fallos[0] || null };
  }
  // El número de WhatsApp al que te mandas las imágenes (solo cifras, con el prefijo del país)
  function ponerWhatsapp({ numero = '' } = {}) {
    const n = String(numero || '').replace(/[^\d]/g, '').replace(/^00/, '');
    if (n && (n.length < 8 || n.length > 15)) throw new FrasesError('Escribe el número con el prefijo del país, por ejemplo 34 y el número');
    aj.guardar('frases_whatsapp', n);
    alCambiar();
    return { whatsapp: n };
  }
  // Publicar ya o programar en el feed de Instagram la imagen (no el reel). Varias con «programar»: la primera a esa
  // hora y cada una de las demás una hora después.
  // Las imágenes hechas antes de pasar a JPG eran PNG, y la API de Instagram solo acepta JPG: se convierten al publicar
  const esJpg = (a) => /^image\/jpe?g$/.test(a?.mime || '') || /\.jpe?g$/i.test(a?.nombre || '');
  async function aJpg(f) {
    const pz = piezaDe(f.pieza_id);
    const l = pz?.archivos || [];
    if (!l.length || l.every(esJpg)) return;
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'jarvis-frase-jpg-'));
    try {
      const nuevos = [];
      for (const [i, a] of l.entries()) {
        if (esJpg(a)) { nuevos.push(a); continue; }
        const nombre = `${String(a.nombre || `frase-${f.id}-${i + 1}`).replace(/\.[^.]+$/, '')}.jpg`;
        const salida = path.join(tmp, nombre);
        await ejecutarFf(await ff(), ['-v', 'error', '-y', '-i', archivos.ruta(a.path), '-q:v', '2', salida]);
        if (!existsSync(salida) || !statSync(salida).size) throw new FrasesError('No se ha podido pasar la imagen a JPG');
        nuevos.push(await archivos.guardar(createReadStream(salida), { nombre, mime: 'image/jpeg' }));
      }
      jarvis.actualizarPieza(pz.id, { archivos: nuevos });
      for (const a of l) if (!esJpg(a)) { try { archivos.borrar(a.path); } catch { /* ya no estaba */ } }
    } finally { rmSync(tmp, { recursive: true, force: true }); }
  }
  async function aInstagram({ ids = [], cuando = 'programar', fecha = null, hora = null, captions = null } = {}) {
    const lista = (Array.isArray(ids) ? ids : [ids]).map((id) => hecha(id));
    if (!lista.length) throw new FrasesError('Elige al menos una imagen');
    // El caption que escribes en la ventana (si lo cambias) es el que sale en Instagram
    const cambios = captions && typeof captions === 'object' ? captions : {};
    for (const f of lista) {
      const c = cambios[f.id];
      if (typeof c !== 'string') continue;
      if (c.length > 2200) throw new FrasesError('El caption de Instagram admite como mucho 2.200 caracteres');
    }
    if (lista.some((f) => piezaDe(f.pieza_id)?.ig_estado === 'publicado')) throw new FrasesError(lista.length > 1 ? 'Alguna de esas imágenes ya está publicada en Instagram' : 'Esa imagen ya está publicada en Instagram');
    if (cuando !== 'ahora') {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(fecha || ''))) throw new FrasesError('Elige el día');
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(hora || ''))) throw new FrasesError('Elige la hora');
    }
    for (const f of lista) await aJpg(f);
    for (const f of lista) if (typeof cambios[f.id] === 'string') jarvis.actualizarPieza(f.pieza_id, { caption: cambios[f.id].trim() });
    if (cuando === 'ahora') {
      if (!publicadorIg) throw new FrasesError('Instagram no está conectado');
      for (const f of lista) {
        jarvis.actualizarPieza(f.pieza_id, { estado: 'listo', ig_prueba: null });
        publicadorIg.publicarAhora(f.pieza_id);
      }
      alCambiar();
      return { n: lista.length, ahora: true };
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(fecha || ''))) throw new FrasesError('Elige el día');
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(hora || ''))) throw new FrasesError('Elige la hora');
    const [h0, m0] = hora.split(':').map(Number);
    if (h0 + lista.length - 1 > 23) throw new FrasesError(`Con ${lista.length} imágenes, una cada hora, la última pasaría de medianoche: empieza antes`);
    let aviso = publicadorIg ? null : 'Están en el calendario; Instagram no está conectado para publicarlas solas.';
    lista.forEach((f, i) => {
      const h = `${String(h0 + i).padStart(2, '0')}:${String(m0).padStart(2, '0')}`;
      jarvis.actualizarPieza(f.pieza_id, { estado: 'listo', fecha, hora: h, ig_prueba: null });
      if (publicadorIg) { try { publicadorIg.marcar(f.pieza_id, true); } catch (e) { aviso = `Está en el calendario, pero no se publicará sola: ${e.message}`; } }
    });
    alCambiar();
    return { n: lista.length, fecha, hora, aviso };
  }

  return { ponerFondoChat, enviarWhatsapp, ponerWhatsapp, aInstagram, plantilla, ponerPlantilla, listar, crear, editar, borrar, aprobar, sacarDeVideo, alEngine, aPrueba };
}
