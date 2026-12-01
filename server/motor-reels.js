import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createReadStream, existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { rutaFfmpeg } from './diseno/motor.js';
import { transcribir as sttTranscribir, sttConfigurado } from './stt.js';
import { ajustes, rows } from './db.js';
import { enMadrid } from './stories-drive.js';

// Motor de reels (Laboratorio → Motor): grabas UNA vez (el cuerpo del guion y varios hooks) y salen muchas versiones
// distintas para publicarlas como reels de prueba, poco a poco, todo el mes.
//
// 1. El bruto: el cuerpo del guion. Se transcribe (ElevenLabs, con el tiempo de cada palabra) y se parte en frases.
//    La última frase es la llamada a la acción (se puede cambiar).
// 2. Los cuerpos: el motor monta el cuerpo de 5 maneras (entero, corto, hasta la mitad, al grano, el resultado primero),
//    siempre con la llamada a la acción al final.
// 3. Los hooks: cada hook se pone delante de cada cuerpo. 5 hooks × 5 cuerpos = 25 versiones de una grabación.
// 4. Las versiones se montan con ffmpeg (1080×1920), van a Contenido (carpeta Motor/<nombre>, fase «editar») y se
//    aprueban o descartan una a una.
// 5. La cola: las aprobadas se reparten en el calendario (cuántas al día y a qué horas) como reels de prueba, y JARVIS
//    las publica solo con la conexión de Instagram.

export class MotorError extends Error {
  constructor(m) { super(m); this.publico = true; }
}

export const CUERPOS = [
  { id: 'entero', nombre: 'Entero', ayuda: 'Todo el guion, sin pausas' },
  { id: 'corto', nombre: 'Corto', ayuda: 'El arranque y la conclusión' },
  { id: 'mitad', nombre: 'Hasta la mitad', ayuda: 'La primera mitad del guion' },
  { id: 'grano', nombre: 'Al grano', ayuda: 'Sin la introducción: empieza por lo importante' },
  { id: 'resultado', nombre: 'El resultado primero', ayuda: 'Abre con la conclusión y luego cuenta el resto' },
];
const DURACION_MAX = 15 * 60; // lo que Instagram admite en un reel

// ---------- Frases y cuerpos (sin ffmpeg: se prueban solos) ----------

// palabras: [[inicio, fin, texto], …] → frases { inicio, fin, texto }. Corta en el punto (. ? ! …), en una pausa larga
// y, si la frase se alarga mucho, en la siguiente coma.
export function frases(palabras, { pausa = 0.7, largo = 22 } = {}) {
  const out = [];
  let actual = null;
  const cerrar = () => { if (actual?.palabras.length) out.push({ inicio: actual.inicio, fin: actual.fin, texto: actual.palabras.join(' ') }); actual = null; };
  for (const [ini, fin, t] of palabras || []) {
    const texto = String(t || '').trim();
    if (!texto || !Number.isFinite(ini) || !Number.isFinite(fin)) continue;
    if (actual && ini - actual.fin >= pausa) cerrar();
    if (!actual) actual = { inicio: ini, fin, palabras: [] };
    actual.palabras.push(texto);
    actual.fin = fin;
    if (/[.?!…]["»”)]*$/.test(texto) || (actual.palabras.length >= largo && /[,;:]$/.test(texto))) cerrar();
  }
  cerrar();
  return out.map((f, i) => ({ i, inicio: +f.inicio.toFixed(2), fin: +f.fin.toFixed(2), texto: f.texto }));
}

const duracionDe = (frs, bloques) => bloques.reduce((s, i) => s + (frs[i].fin - frs[i].inicio), 0);

// Hasta dónde llegar para cubrir una parte de la duración (al menos 1 frase)
function hastaParte(frs, ids, parte) {
  const total = duracionDe(frs, ids);
  const out = [];
  let acum = 0;
  for (const i of ids) {
    if (out.length && acum >= total * parte) break;
    out.push(i);
    acum += frs[i].fin - frs[i].inicio;
  }
  return out;
}

// Los 5 montajes del cuerpo. cta: índices de las frases que son la llamada a la acción (van siempre al final).
// Un montaje que sale igual que otro (cuerpos cortos) queda marcado con igualQue y no se usa.
export function montarCuerpos(frs, cta = []) {
  const esCta = new Set((cta || []).map(Number).filter((i) => i >= 0 && i < frs.length));
  const cont = frs.map((f) => f.i).filter((i) => !esCta.has(i));
  const fin = [...esCta].sort((a, b) => a - b);
  const conCta = (ids) => [...ids, ...fin];
  const n = cont.length;
  const ultimo = cont[n - 1];
  const montajes = {
    entero: cont,
    corto: n >= 3 ? [...hastaParte(frs, cont.slice(0, -1), 1 / 3), ultimo] : cont,
    mitad: n >= 2 ? hastaParte(frs, cont, 0.5) : cont,
    grano: n >= 3 ? cont.slice(1) : cont,
    resultado: n >= 2 ? [ultimo, ...cont.slice(0, -1)] : cont,
  };
  const vistos = new Map();
  return CUERPOS.map((c) => {
    const bloques = conCta([...new Set(montajes[c.id])]);
    const clave = bloques.join(',');
    const igualQue = vistos.get(clave) || null;
    if (!igualQue) vistos.set(clave, c.id);
    return { ...c, bloques, duracion: +duracionDe(frs, bloques).toFixed(1), igualQue };
  });
}

// Los trozos del vídeo que hay que coger, con un pelín de margen. Dos frases seguidas van en un solo trozo si entre
// ellas casi no hay pausa; si la hay, se corta (así no quedan silencios).
export function tramos(frs, bloques, { antes = 0.08, despues = 0.15, pausa = 0.3 } = {}) {
  const out = [];
  let prev = null;
  for (const i of bloques) {
    const f = frs[i];
    const ini = Math.max(0, f.inicio - antes);
    const fin = f.fin + despues;
    const ultimo = out[out.length - 1];
    if (ultimo && prev !== null && i === prev + 1 && f.inicio - frs[prev].fin < pausa - 1e-6) ultimo[1] = Math.max(ultimo[1], fin);
    else out.push([ini, fin]);
    prev = i;
  }
  return out.map(([a, b]) => [+a.toFixed(3), +b.toFixed(3)]);
}

// ---------- ffmpeg ----------

// Cada entrada a 1080×1920: si no es vertical, encima de una copia difuminada (sin bandas negras)
const NORMALIZAR = (e, salida) => `[${e}:v]split[${salida}f][${salida}p];`
  + `[${salida}f]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=20:2[${salida}b];`
  + `[${salida}p]scale=1080:1920:force_original_aspect_ratio=decrease[${salida}c];`
  + `[${salida}b][${salida}c]overlay=(W-w)/2:(H-h)/2,setsar=1,fps=30,format=yuv420p`;
const AUDIO = 'aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo';

// hook: { ruta, audio, duracion } o null; cuerpo: { ruta, audio }; trozos: [[ini, fin], …] del cuerpo
export function argsRender({ hook, cuerpo, trozos, salida }) {
  const entradas = [];
  const filtros = [];
  const partes = [];
  let e = 0;
  if (hook) {
    entradas.push('-i', hook.ruta);
    filtros.push(`${NORMALIZAR(e, 'h')}[hv]`);
    filtros.push(hook.audio ? `[${e}:a]${AUDIO}[ha]` : `anullsrc=r=48000:cl=stereo,atrim=0:${Number(hook.duracion || 1).toFixed(3)}[ha]`);
    partes.push('[hv][ha]');
    e++;
  }
  entradas.push('-i', cuerpo.ruta);
  const k = trozos.length;
  filtros.push(`${NORMALIZAR(e, 'c')}${k > 1 ? `,split=${k}${trozos.map((_, i) => `[cv${i}]`).join('')}` : '[cv0]'}`);
  if (cuerpo.audio) filtros.push(`[${e}:a]${AUDIO}${k > 1 ? `,asplit=${k}${trozos.map((_, i) => `[ca${i}]`).join('')}` : '[ca0]'}`);
  trozos.forEach(([a, b], i) => {
    filtros.push(`[cv${i}]trim=start=${a}:end=${b},setpts=PTS-STARTPTS[v${i}]`);
    filtros.push(cuerpo.audio ? `[ca${i}]atrim=start=${a}:end=${b},asetpts=PTS-STARTPTS[a${i}]` : `anullsrc=r=48000:cl=stereo,atrim=0:${(b - a).toFixed(3)}[a${i}]`);
    partes.push(`[v${i}][a${i}]`);
  });
  filtros.push(`${partes.join('')}concat=n=${partes.length}:v=1:a=1[v][a]`);
  return ['-v', 'error', '-y', ...entradas, '-filter_complex', filtros.join(';'), '-map', '[v]', '-map', '[a]',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-pix_fmt', 'yuv420p', '-r', '30',
    '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', salida];
}

function correr(bin, args, ejecutar, { conSalida = false, limite = 30 * 60_000 } = {}) {
  return new Promise((ok, mal) => {
    const p = ejecutar(bin, args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
    let err = '';
    p.stderr?.on('data', (d) => { if (err.length < 40000) err += d; });
    const t = setTimeout(() => p.kill('SIGKILL'), limite);
    p.on('error', (e) => { clearTimeout(t); mal(new MotorError(e.code === 'ENOENT' ? 'No encuentro ffmpeg: ejecuta  npm install  en la carpeta de JARVIS' : e.message)); });
    p.on('close', (c) => { clearTimeout(t); if (c === 0 || conSalida) ok(err); else mal(new MotorError(`ffmpeg no ha podido montar el vídeo: ${err.trim().split('\n').slice(-2).join(' ').slice(0, 240)}`)); });
  });
}

// ---------- La cola ----------

const sumarDias = (dia, n) => { const d = new Date(`${dia}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export const HORAS_POR_DEFECTO = ['10:00', '13:00', '17:00', '20:00', '22:00'];

// Reparte las pendientes desde el día `desde`: como mucho porDia al día, en las horas dadas, sin pisar las horas ya
// ocupadas (ocupados: Map fecha → Set de horas)
export function planCola({ pendientes, ocupados = new Map(), desde, porDia, horas }) {
  const slots = [...new Set((horas || []).filter((h) => /^\d{2}:\d{2}$/.test(h)))].sort().slice(0, Math.max(1, porDia));
  if (!slots.length) throw new MotorError('Pon al menos una hora para publicar.');
  const plan = [];
  let dia = desde;
  for (let i = 0, guarda = 0; i < pendientes.length && guarda < 3660; guarda++) {
    const usadas = ocupados.get(dia) || new Set();
    for (const h of slots) {
      if (i >= pendientes.length) break;
      if (usadas.has(h)) continue;
      plan.push({ id: pendientes[i++], fecha: dia, hora: h });
    }
    dia = sumarDias(dia, 1);
  }
  return plan;
}

// ---------- El motor ----------

export function createMotor({ db, jarvis, archivos, publicadorIg = null, env = process.env, ff = rutaFfmpeg, ejecutar = spawn, transcribirImpl = sttTranscribir, ahora = () => Date.now(), alCambiar = () => {}, log = () => {} }) {
  db.exec(`CREATE TABLE IF NOT EXISTS motor_proyectos (
    id INTEGER PRIMARY KEY,
    nombre TEXT NOT NULL,
    creado TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    bruto TEXT,
    frases TEXT,
    cta TEXT,
    cuerpos TEXT,
    hooks TEXT,
    caption TEXT,
    estado TEXT NOT NULL DEFAULT 'nuevo',
    error TEXT
  );
  CREATE TABLE IF NOT EXISTS motor_versiones (
    id INTEGER PRIMARY KEY,
    proyecto_id INTEGER NOT NULL,
    hook INTEGER NOT NULL,
    cuerpo TEXT NOT NULL,
    pieza_id INTEGER,
    estado TEXT NOT NULL DEFAULT 'pendiente',
    error TEXT,
    creado TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  )`);
  const aj = ajustes(db);
  const json = (v, d) => { try { return v ? JSON.parse(v) : d; } catch { return d; } };
  const leer = (id) => {
    const p = db.prepare('SELECT * FROM motor_proyectos WHERE id = ?').get(Number(id));
    if (!p) throw new MotorError('Ese proyecto del motor ya no existe');
    return { ...p, bruto: json(p.bruto, null), frases: json(p.frases, []), cta: json(p.cta, []), cuerpos: json(p.cuerpos, CUERPOS.map((c) => c.id)), hooks: json(p.hooks, []) };
  };
  const guardar = (id, campos) => {
    const set = Object.fromEntries(Object.entries(campos).map(([k, v]) => [k, v !== null && typeof v === 'object' ? JSON.stringify(v) : v]));
    const k = Object.keys(set);
    if (k.length) db.prepare(`UPDATE motor_proyectos SET ${k.map((x) => `${x} = ?`).join(', ')} WHERE id = ?`).run(...k.map((x) => set[x] ?? null), Number(id));
  };
  const piezaDe = (id) => { try { return id ? jarvis.leerPieza(id) : null; } catch { return null; } };
  const archivoValido = (a, que) => {
    if (!a?.path || !archivos.existe(a.path)) throw new MotorError(`No encuentro ${que}: vuelve a subirlo`);
    if (!/^video\//.test(a.mime || '') && !/\.(mp4|mov|m4v|webm)$/i.test(a.path)) throw new MotorError(`${que[0].toUpperCase()}${que.slice(1)} tiene que ser un vídeo`);
    return { path: a.path, url: a.url, nombre: String(a.nombre || '').slice(0, 200), mime: a.mime || 'video/mp4', tamano: a.tamano || null };
  };

  // ---------- Proyectos ----------
  function crear({ nombre } = {}) {
    const n = String(nombre || '').trim().slice(0, 60) || `Grabación ${new Date(ahora()).toLocaleDateString('es-ES')}`;
    const { lastInsertRowid } = db.prepare('INSERT INTO motor_proyectos (nombre, cuerpos) VALUES (?, ?)').run(n, JSON.stringify(CUERPOS.map((c) => c.id)));
    alCambiar();
    return proyecto(lastInsertRowid);
  }
  function actualizar(id, cambios = {}) {
    const p = leer(id);
    const set = {};
    if ('nombre' in cambios) set.nombre = String(cambios.nombre || '').trim().slice(0, 60) || p.nombre;
    if ('bruto' in cambios) {
      set.bruto = cambios.bruto ? archivoValido(cambios.bruto, 'el vídeo del cuerpo') : null;
      if (set.bruto?.path !== p.bruto?.path) Object.assign(set, { frases: [], cta: [], estado: 'nuevo', error: null });
    }
    if ('hooks' in cambios) {
      if (!Array.isArray(cambios.hooks)) throw new MotorError('"hooks" debe ser una lista de vídeos');
      if (cambios.hooks.length > 20) throw new MotorError('Como mucho 20 hooks por grabación');
      set.hooks = cambios.hooks.map((h, i) => archivoValido(h, `el hook ${i + 1}`));
    }
    if ('cta' in cambios) set.cta = [...new Set((cambios.cta || []).map(Number).filter((i) => Number.isInteger(i) && i >= 0 && i < p.frases.length))];
    if ('cuerpos' in cambios) set.cuerpos = CUERPOS.map((c) => c.id).filter((c) => (cambios.cuerpos || []).includes(c));
    if ('caption' in cambios) set.caption = String(cambios.caption || '').slice(0, 2200);
    guardar(p.id, set);
    alCambiar();
    return proyecto(p.id);
  }
  function borrar(id) {
    const p = leer(id);
    // Las versiones sin aprobar se van con el proyecto; las aprobadas se quedan en Contenido
    for (const v of rows(db.prepare("SELECT * FROM motor_versiones WHERE proyecto_id = ? AND estado != 'aprobada'"), p.id)) quitarVersion(v);
    db.prepare('DELETE FROM motor_versiones WHERE proyecto_id = ?').run(p.id);
    db.prepare('DELETE FROM motor_proyectos WHERE id = ?').run(p.id);
    alCambiar();
    return { ok: true };
  }

  // ---------- Transcribir el bruto ----------
  const enMarcha = new Set();
  async function info(ruta) {
    const err = await correr(await ff(), ['-hide_banner', '-i', ruta], ejecutar, { conSalida: true, limite: 60_000 }).catch(() => '');
    const m = String(err).match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
    return { duracion: m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null, audio: /Stream #.*Audio:/.test(err) };
  }
  function transcribir(id) {
    const p = leer(id);
    if (!p.bruto) throw new MotorError('Primero sube el vídeo del cuerpo');
    if (!sttConfigurado(env)) throw new MotorError('Para transcribir hace falta la clave de ElevenLabs (en el VPS: npm run claves → ElevenLabs).');
    if (enMarcha.has(`t${p.id}`)) throw new MotorError('Ya se está transcribiendo');
    enMarcha.add(`t${p.id}`);
    guardar(p.id, { estado: 'transcribiendo', error: null });
    alCambiar();
    (async () => {
      const tmp = mkdtempSync(path.join(os.tmpdir(), 'jarvis-motor-'));
      try {
        const origen = archivos.ruta(p.bruto.path);
        const d = await info(origen);
        if (!d.audio) throw new MotorError('El vídeo del cuerpo no tiene sonido: no se puede partir en frases');
        const audio = path.join(tmp, 'audio.mp3');
        await correr(await ff(), ['-v', 'error', '-y', '-i', origen, '-vn', '-ac', '1', '-ar', '16000', '-b:a', '48k', audio], ejecutar);
        let palabras = [];
        await transcribirImpl(readFileSync(audio), { nombre: 'audio.mp3', tipo: 'audio/mpeg', env, alPalabras: (w) => { palabras = w; } });
        const frs = frases(palabras);
        if (!frs.length) throw new MotorError('No he entendido ninguna frase en el vídeo del cuerpo');
        guardar(p.id, { frases: frs, cta: [frs.length - 1], estado: 'listo', error: null });
        log(`Motor: «${p.nombre}» transcrito (${frs.length} frases)`);
      } catch (e) {
        guardar(p.id, { estado: 'nuevo', error: e.publico ? e.message : `No se pudo transcribir: ${e.message}` });
      } finally {
        rmSync(tmp, { recursive: true, force: true });
        enMarcha.delete(`t${p.id}`);
        alCambiar();
      }
    })();
    return proyecto(p.id);
  }

  // ---------- Las versiones ----------
  const nombreCuerpo = (id) => CUERPOS.find((c) => c.id === id)?.nombre || id;
  const carpetaDe = (p) => `Motor/${p.nombre.replace(/\//g, '-')}`;
  function quitarVersion(v) {
    if (v.pieza_id) {
      try {
        const { pieza } = jarvis.borrarPieza(v.pieza_id);
        for (const a of pieza?.archivos || []) archivos.borrar(a.path);
      } catch { /* ya no estaba */ }
    }
  }
  function crearVersiones(id) {
    const p = leer(id);
    if (!p.bruto) throw new MotorError('Primero sube el vídeo del cuerpo');
    if (!p.frases.length) throw new MotorError('Primero transcribe el cuerpo (para partirlo en frases)');
    const usar = montarCuerpos(p.frases, p.cta).filter((c) => p.cuerpos.includes(c.id) && !c.igualQue && c.bloques.length);
    if (!usar.length) throw new MotorError('Elige al menos un cuerpo');
    if (enMarcha.has(`v${p.id}`)) throw new MotorError('Ya se están creando las versiones de esta grabación');
    for (const h of p.hooks) archivoValido(h, 'un hook');
    // Las que ya existen (misma combinación) no se repiten
    const ya = new Set(rows(db.prepare('SELECT hook, cuerpo FROM motor_versiones WHERE proyecto_id = ?'), p.id).map((v) => `${v.hook}:${v.cuerpo}`));
    const hooks = p.hooks.length ? p.hooks.map((_, i) => i) : [-1];
    const nuevas = [];
    for (const h of hooks) for (const c of usar) if (!ya.has(`${h}:${c.id}`)) nuevas.push(db.prepare('INSERT INTO motor_versiones (proyecto_id, hook, cuerpo) VALUES (?, ?, ?)').run(p.id, h, c.id).lastInsertRowid);
    if (!nuevas.length) throw new MotorError('Esas versiones ya están creadas. Añade otro hook o elige otro cuerpo.');
    guardar(p.id, { estado: 'creando', error: null });
    enMarcha.add(`v${p.id}`);
    alCambiar();
    (async () => {
      const cuerpoInfo = await info(archivos.ruta(p.bruto.path));
      const infos = new Map();
      for (const vid of nuevas) {
        const v = db.prepare('SELECT * FROM motor_versiones WHERE id = ?').get(vid);
        if (!v) continue; // descartada mientras tanto
        const tmp = mkdtempSync(path.join(os.tmpdir(), 'jarvis-motor-'));
        try {
          db.prepare("UPDATE motor_versiones SET estado = 'montando' WHERE id = ?").run(vid);
          alCambiar();
          const c = usar.find((x) => x.id === v.cuerpo);
          let hook = null;
          if (v.hook >= 0) {
            const h = p.hooks[v.hook];
            if (!infos.has(h.path)) infos.set(h.path, await info(archivos.ruta(h.path)));
            hook = { ruta: archivos.ruta(h.path), ...infos.get(h.path) };
          }
          const trozos = tramos(p.frases, c.bloques).map(([a, b]) => [a, cuerpoInfo.duracion ? Math.min(b, cuerpoInfo.duracion) : b]);
          const total = trozos.reduce((s, [a, b]) => s + (b - a), 0) + (hook?.duracion || 0);
          if (total > DURACION_MAX) throw new MotorError('Esta versión pasa de 15 minutos (lo máximo de un reel)');
          const salida = path.join(tmp, 'version.mp4');
          await correr(await ff(), argsRender({ hook, cuerpo: { ruta: archivos.ruta(p.bruto.path), audio: cuerpoInfo.audio }, trozos, salida }), ejecutar);
          if (!existsSync(salida) || !statSync(salida).size) throw new MotorError('ffmpeg no ha generado el vídeo');
          const etiqueta = `${v.hook >= 0 ? `Hook ${v.hook + 1}` : 'Sin hook'} · ${nombreCuerpo(v.cuerpo)}`;
          const base = `${p.nombre}-${v.hook >= 0 ? `h${v.hook + 1}` : 'sinhook'}-${v.cuerpo}`.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
          const a = await archivos.guardar(createReadStream(salida), { nombre: `${base}.mp4`, mime: 'video/mp4' });
          if (!db.prepare('SELECT id FROM motor_versiones WHERE id = ?').get(vid)) { archivos.borrar(a.path); continue; }
          const pieza = jarvis.crearPieza({ titulo: `${p.nombre} · ${etiqueta}`, estado: 'editar', formato: 'reel', carpeta: carpetaDe(p), caption: p.caption || null, archivos: [a], origen: 'dashboard', registrarActividad: false });
          db.prepare("UPDATE motor_versiones SET estado = 'lista', pieza_id = ?, error = NULL WHERE id = ?").run(pieza.id, vid);
        } catch (e) {
          db.prepare("UPDATE motor_versiones SET estado = 'error', error = ? WHERE id = ?").run(e.publico ? e.message : `No se pudo montar: ${e.message}`, vid);
        } finally {
          rmSync(tmp, { recursive: true, force: true });
          alCambiar();
        }
      }
      enMarcha.delete(`v${p.id}`);
      try { guardar(p.id, { estado: 'listo' }); } catch { /* borrado */ }
      log(`Motor: «${p.nombre}», versiones montadas`);
      alCambiar();
    })().catch((e) => { enMarcha.delete(`v${p.id}`); try { guardar(p.id, { estado: 'listo', error: e.message }); } catch { /* borrado */ } alCambiar(); });
    return proyecto(p.id);
  }
  const version = (id) => {
    const v = db.prepare('SELECT * FROM motor_versiones WHERE id = ?').get(Number(id));
    if (!v) throw new MotorError('Esa versión ya no existe');
    return v;
  };
  function aprobar(id) {
    const v = version(id);
    if (v.estado !== 'lista' && v.estado !== 'aprobada') throw new MotorError('Esa versión aún no está montada');
    if (v.pieza_id) jarvis.actualizarPieza(v.pieza_id, { estado: 'listo' });
    db.prepare("UPDATE motor_versiones SET estado = 'aprobada' WHERE id = ?").run(v.id);
    alCambiar();
    return { ok: true };
  }
  function aprobarTodas(proyectoId) {
    const vs = rows(db.prepare("SELECT * FROM motor_versiones WHERE proyecto_id = ? AND estado = 'lista'"), Number(proyectoId));
    for (const v of vs) aprobar(v.id);
    return { aprobadas: vs.length };
  }
  function descartar(id) {
    const v = version(id);
    if (v.estado === 'montando') throw new MotorError('Espera a que termine de montarse');
    quitarVersion(v);
    db.prepare('DELETE FROM motor_versiones WHERE id = ?').run(v.id);
    alCambiar();
    return { ok: true };
  }

  // ---------- La cola y el calendario ----------
  const COLA = { porDia: 3, horas: HORAS_POR_DEFECTO, prueba: 'manual', publicar: true };
  const cola = () => ({ ...COLA, ...aj.leer('motor_cola', {}) });
  function ponerCola(c = {}) {
    const actual = cola();
    const porDia = Math.round(Number(c.porDia ?? actual.porDia));
    if (!(porDia >= 1 && porDia <= 50)) throw new MotorError('Entre 1 y 50 reels al día');
    const horas = Array.isArray(c.horas) ? [...new Set(c.horas.map(String).filter((h) => /^([01]\d|2[0-3]):[0-5]\d$/.test(h)))].sort() : actual.horas;
    if (horas.length < porDia) throw new MotorError(`Para ${porDia} al día hacen falta al menos ${porDia} horas distintas`);
    const prueba = 'prueba' in c ? (['manual', 'automatica'].includes(c.prueba) ? c.prueba : null) : actual.prueba;
    aj.guardar('motor_cola', { porDia, horas, prueba, publicar: 'publicar' in c ? Boolean(c.publicar) : actual.publicar });
    alCambiar();
    return cola();
  }
  const hoy = () => enMadrid(ahora()).dia;
  const versionesConPieza = () => rows(db.prepare("SELECT v.*, p.nombre AS proyecto FROM motor_versiones v JOIN motor_proyectos p ON p.id = v.proyecto_id WHERE v.estado = 'aprobada'"))
    .map((v) => ({ ...v, pieza: piezaDe(v.pieza_id) })).filter((v) => v.pieza);
  function programar() {
    const c = cola();
    const pendientes = versionesConPieza().filter((v) => !v.pieza.fecha && v.pieza.ig_estado !== 'publicado').sort((a, b) => a.id - b.id);
    if (!pendientes.length) throw new MotorError('No hay versiones aprobadas sin fecha');
    const ocupados = new Map();
    for (const p of jarvis.listarPiezas()) if (p.fecha && p.hora) { if (!ocupados.has(p.fecha)) ocupados.set(p.fecha, new Set()); ocupados.get(p.fecha).add(p.hora); }
    const plan = planCola({ pendientes: pendientes.map((v) => v.pieza.id), ocupados, desde: enMadrid(ahora() + 24 * 3600_000).dia, porDia: c.porDia, horas: c.horas });
    const errores = [];
    for (const { id, fecha, hora } of plan) {
      jarvis.actualizarPieza(id, { fecha, hora, ig_prueba: c.prueba });
      if (c.publicar && publicadorIg) {
        try { publicadorIg.marcar(id, true); } catch (e) { errores.push(`#${id}: ${e.message}`); }
      }
    }
    alCambiar();
    return { programadas: plan.length, desde: plan[0]?.fecha || null, hasta: plan[plan.length - 1]?.fecha || null, errores: errores.slice(0, 10) };
  }
  function resumenCola() {
    const c = cola();
    const d = hoy();
    const mes = d.slice(0, 7);
    const vs = versionesConPieza();
    const publicada = (p) => p.ig_estado === 'publicado' || p.estado === 'publicado';
    const enCola = vs.filter((v) => !v.pieza.fecha && !publicada(v.pieza));
    const programadas = vs.filter((v) => v.pieza.fecha && v.pieza.fecha >= d && !publicada(v.pieza));
    const publicadas = vs.filter((v) => publicada(v.pieza));
    const hasta = programadas.reduce((m, v) => (v.pieza.fecha > m ? v.pieza.fecha : m), '');
    const dias = {};
    for (const v of vs) {
      const f = v.pieza.fecha;
      if (!f) continue;
      dias[f] ||= { programadas: 0, publicadas: 0, error: 0 };
      if (publicada(v.pieza)) dias[f].publicadas++;
      else if (v.pieza.ig_estado === 'error') dias[f].error++;
      else dias[f].programadas++;
    }
    const diasCubiertos = hasta ? Math.round((Date.parse(`${hasta}T12:00:00Z`) - Date.parse(`${d}T12:00:00Z`)) / 86400_000) : 0;
    // Para tener el próximo mes cubierto al ritmo elegido
    const faltan = Math.max(0, 30 * c.porDia - programadas.length - enCola.length);
    return {
      ...c,
      hoy: d,
      enCola: enCola.length,
      programadas: programadas.length,
      publicadasMes: publicadas.filter((v) => String(v.pieza.fecha || '').startsWith(mes)).length,
      hasta: hasta || null,
      diasCubiertos,
      faltan,
      dias,
      fuera: publicadas.sort((a, b) => String(b.pieza.fecha || '').localeCompare(String(a.pieza.fecha || '')) || b.id - a.id).slice(0, 20)
        .map((v) => ({ id: v.id, titulo: v.pieza.titulo, fecha: v.pieza.fecha, hora: v.pieza.hora, enlace: v.pieza.ig_permalink || null, prueba: v.pieza.ig_prueba || null })),
      conErrores: vs.filter((v) => v.pieza.ig_estado === 'error').map((v) => ({ id: v.id, titulo: v.pieza.titulo, error: v.pieza.ig_error || 'Error al publicar' })).slice(0, 10),
    };
  }

  // ---------- Lo que ve la página ----------
  function proyecto(id) {
    const p = leer(id);
    const versiones = rows(db.prepare('SELECT * FROM motor_versiones WHERE proyecto_id = ? ORDER BY hook, id'), p.id).map((v) => {
      const pz = piezaDe(v.pieza_id);
      return { id: v.id, hook: v.hook, cuerpo: v.cuerpo, etiqueta: `${v.hook >= 0 ? `Hook ${v.hook + 1}` : 'Sin hook'} · ${nombreCuerpo(v.cuerpo)}`, estado: v.estado, error: v.error, pieza: pz ? { id: pz.id, titulo: pz.titulo, fecha: pz.fecha, hora: pz.hora, estado: pz.estado, ig_estado: pz.ig_estado || null, archivo: pz.archivos?.[0] || null } : null };
    });
    const cuerpos = p.frases.length ? montarCuerpos(p.frases, p.cta) : [];
    const usables = cuerpos.filter((c) => p.cuerpos.includes(c.id) && !c.igualQue && c.bloques.length).length;
    const hechas = new Set(versiones.map((v) => `${v.hook}:${v.cuerpo}`));
    const nuevas = (p.hooks.length ? p.hooks.map((_, i) => i) : [-1]).reduce((n, h) => n + cuerpos.filter((c) => p.cuerpos.includes(c.id) && !c.igualQue && c.bloques.length && !hechas.has(`${h}:${c.id}`)).length, 0);
    return { ...p, cuerposMontados: cuerpos, total: Math.max(1, p.hooks.length) * usables, nuevas, versiones, trabajando: enMarcha.has(`v${p.id}`) || enMarcha.has(`t${p.id}`) };
  }
  function estado() {
    const proyectos = rows(db.prepare('SELECT id FROM motor_proyectos ORDER BY id DESC')).map((p) => proyecto(p.id));
    return { proyectos, cuerpos: CUERPOS, cola: resumenCola(), transcripcion: sttConfigurado(env), instagram: publicadorIg?.estado?.() || { disponible: false } };
  }

  return { estado, crear, actualizar, borrar, transcribir, crearVersiones, aprobar, aprobarTodas, descartar, cola, ponerCola, programar, resumenCola, proyecto };
}
