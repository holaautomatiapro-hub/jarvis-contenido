// Frases estilo tweet (Laboratorio → Frases): imágenes 1080×1350 con tu foto, tu nombre, tu usuario y una frase. Las
// escribes tú o las saca JARVIS de lo que dices en un vídeo del Laboratorio; las validas (o las editas) y JARVIS hace
// la imagen. Cada imagen va a la biblioteca y desde ahí al Loop Engine o, convertida en un reel corto, a reel de prueba.
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, createReadStream, readFileSync, existsSync, statSync } from 'node:fs';
import { htmlFrase, parrafos, PLANTILLA_FRASE, ANCHO_FRASE, ALTO_FRASE } from '../web/src/lib/frase.js';
import { htmlChat, LADO_CHAT, MAX_BURBUJAS, COLORES_CHAT, esColor, tipoBurbuja, conContenido, duracionAudio } from '../web/src/lib/chat.js';
import { htmlNota, lineasNota, ANCHO_NOTA, ALTO_NOTA } from '../web/src/lib/nota.js';
import { urlsFuentes } from './fuentes.js';
import { lanzarNavegador, rutaFfmpeg } from './diseno/motor.js';
import { argsFoto } from './rotacion.js';

const rows = (stmt, ...a) => stmt.all(...a).map((r) => ({ ...r }));
export class FrasesError extends Error {
  constructor(m) { super(m); this.publico = true; }
}
const MAX_TEXTO = 600;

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
  const resumenPieza = (p) => (p ? { id: p.id, fecha: p.fecha || null, hora: p.hora || null, ig_estado: p.ig_estado || null, ig_prueba: p.ig_prueba || null, ig_permalink: p.ig_permalink || null, archivo: p.archivos?.[0] || null } : null);
  const datosDe = (f) => { try { return f.datos ? JSON.parse(f.datos) : null; } catch { return null; } };
  const ficha = (f, engine) => ({
    id: f.id, tipo: f.tipo || 'frase', datos: datosDe(f), texto: f.texto, estado: f.estado, error: f.error, proyecto_id: f.proyecto_id, creado: f.creado,
    imagen: resumenPieza(piezaDe(f.pieza_id)), video: resumenPieza(piezaDe(f.video_pieza_id)),
    enEngine: Boolean(f.pieza_id && engine.has(f.pieza_id)),
  });
  const leer = (id) => {
    const f = db.prepare('SELECT * FROM frases WHERE id = ?').get(Number(id));
    if (!f) throw new FrasesError('Esa frase ya no está');
    return { ...f };
  };
  function listar({ proyecto = null } = {}) {
    const engine = enEngine();
    const l = proyecto ? rows(db.prepare('SELECT * FROM frases WHERE proyecto_id = ? ORDER BY id DESC'), Number(proyecto)) : rows(db.prepare('SELECT * FROM frases ORDER BY id DESC'));
    return { plantilla: plantilla(), frases: l.map((f) => ficha(f, engine)), sacando: [...sacando], cierre: motor?.firma?.().cierre || '', whatsapp: aj.leer('frases_whatsapp', '') || '', whatsappDirecto: Boolean(evolution?.configurado?.()), fondoChat: fondoChat(), instagram: Boolean(publicadorIg?.estado?.().disponible) };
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
    const colores = Object.fromEntries(Object.keys(COLORES_CHAT).map((k) => [k, esColor(d.colores?.[k]) ? d.colores[k].toLowerCase() : COLORES_CHAT[k]]));
    const datos = { persona: { nombre, foto: f ? { path: f.path, url: f.url, nombre: f.nombre, mime: f.mime } : null }, burbujas, colores };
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
  const validarDe = (tipo) => (tipo === 'chat' ? chatValido : notaValida);
  function crear({ texto, proyecto_id = null, tipo = 'frase', datos = null } = {}) {
    if (tipo === 'chat' || tipo === 'nota') {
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
    const c = f.tipo === 'chat' || f.tipo === 'nota' ? validarDe(f.tipo)(datos || {}) : { texto: textoValido(texto), datos: null };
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
  const fondoChat = () => { const a = aj.leer('frases_fondo_chat', null); return a?.path && archivos.existe(a.path) ? a : null; };
  // El caption de un chat: lo que dice la persona, entre comillas; el de una frase, la frase. Y tu cierre.
  const cuerpoCaption = (f) => {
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
  const tituloDe = (f) => { const t = f.tipo === 'chat' ? `Chat · ${f.texto}` : f.tipo === 'nota' ? `Nota · ${datosDe(f)?.titulo || f.texto}` : parrafos(f.texto)[0] || 'Frase'; return t.length > 80 ? `${t.slice(0, 77)}…` : t; };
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
        try {
          if (f.tipo === 'chat') {
            const d = datosDe(f) || {};
            await pg.setViewportSize({ width: LADO_CHAT, height: LADO_CHAT });
            // Las fotos de los mensajes, dentro de la página (el navegador del servidor no entra en la biblioteca)
            const conFotos = { ...d, burbujas: (d.burbujas || []).map((b) => (b.foto ? { ...b, foto: { datos: enLinea(b.foto) } } : b)) };
            await pg.setContent(htmlChat({ datos: conFotos, foto: enLinea(d.persona?.foto), fondo: enLinea(fondoChat()), fuentes: urlsFuentes() }));
          } else if (f.tipo === 'nota') {
            await pg.setViewportSize({ width: ANCHO_NOTA, height: ALTO_NOTA });
            await pg.setContent(htmlNota({ datos: datosDe(f) || {}, fuentes: urlsFuentes() }));
          } else {
            await pg.setViewportSize({ width: ANCHO_FRASE, height: ALTO_FRASE });
            await pg.setContent(htmlFrase({ plantilla: p, texto: f.texto, avatar, fuentes: urlsFuentes() }));
          }
          await pg.waitForFunction(() => window.__listo, null, { timeout: 20_000 });
          const salida = path.join(tmp, `frase-${f.id}.png`);
          await pg.screenshot({ path: salida });
          const a = await archivos.guardar(createReadStream(salida), { nombre: `frase-${f.id}.png`, mime: 'image/png' });
          const pieza = jarvis.crearPieza({ titulo: tituloDe(f), estado: 'listo', formato: 'post', carpeta: 'Frases', caption: caption(f), archivos: [a], origen_ref: `frase:${f.id}`, origen: 'dashboard', registrarActividad: false });
          db.prepare("UPDATE frases SET estado = 'hecha', pieza_id = ?, error = NULL WHERE id = ?").run(pieza.id, f.id);
          hechas++;
        } catch (e) {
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
  function sacarDeVideo(proyectoId, { n = 6 } = {}) {
    if (!redactar) throw new FrasesError('JARVIS no puede escribir ahora (falta Claude)');
    if (!motor?.palabras) throw new FrasesError('El Laboratorio no está disponible');
    const pid = Number(proyectoId);
    if (sacando.has(pid)) throw new FrasesError('JARVIS ya está sacando frases de este vídeo');
    const palabras = motor.palabras(pid).palabras || [];
    if (!palabras.length) throw new FrasesError('Primero transcribe el vídeo');
    const cuantas = Math.min(12, Math.max(1, Math.round(Number(n) || 6)));
    const transcripcion = palabras.map((w) => w[2]).join(' ');
    const evitar = rows(db.prepare("SELECT texto FROM frases WHERE proyecto_id = ? AND tipo = 'frase'"), pid).map((x) => x.texto);
    sacando.add(pid);
    alCambiar();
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
  function alEngine({ ids = [] } = {}) {
    if (!rotacion) throw new FrasesError('El Loop Engine no está disponible');
    const piezas = (Array.isArray(ids) ? ids : [ids]).map((id) => hecha(id).pieza_id);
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
    const img = piezaDe(f.pieza_id)?.archivos?.[0];
    if (!img || !archivos.existe(img.path)) throw new FrasesError('La imagen de esa frase ya no está');
    let audio = null;
    try { const l = rotacion?.audios?.() || []; if (l.length) audio = rotacion.rutaAudio(l[turnoAudio++ % l.length].nombre); } catch { /* sin audios */ }
    const segundos = Number(rotacion?.config?.().segundosFoto) || 7;
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'jarvis-frase-reel-'));
    try {
      const salida = path.join(tmp, `frase-${f.id}.mp4`);
      await ejecutarFf(await ff(), argsFoto({ foto: archivos.ruta(img.path), audio, segundos, salida }));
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

  function ponerFondoChat({ fondo = null } = {}) {
    if (fondo && (!/^image\//.test(String(fondo.mime || '')) || !fondo.path || !archivos.existe(fondo.path))) throw new FrasesError('El fondo tiene que ser una imagen subida');
    if (fondo) aj.guardar('frases_fondo_chat', { path: fondo.path, url: fondo.url, nombre: fondo.nombre, mime: fondo.mime });
    else aj.borrar('frases_fondo_chat');
    alCambiar();
    return { fondoChat: fondoChat() };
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
      const img = piezaDe(f.pieza_id)?.archivos?.[0];
      if (f.estado !== 'hecha' || !img?.path || !archivos.existe(img.path)) { fallos.push(`${f.id}: primero valídala`); continue; }
      try {
        await evolution.enviarImagen({ numero, base64: readFileSync(archivos.ruta(img.path)).toString('base64'), nombre: img.nombre || `imagen-${f.id}.png`, mime: img.mime || 'image/png' });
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
  function aInstagram({ ids = [], cuando = 'programar', fecha = null, hora = null } = {}) {
    const lista = (Array.isArray(ids) ? ids : [ids]).map((id) => hecha(id));
    if (!lista.length) throw new FrasesError('Elige al menos una imagen');
    if (lista.some((f) => piezaDe(f.pieza_id)?.ig_estado === 'publicado')) throw new FrasesError(lista.length > 1 ? 'Alguna de esas imágenes ya está publicada en Instagram' : 'Esa imagen ya está publicada en Instagram');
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
