import { randomBytes } from 'node:crypto';
import { ajustes, rows } from './db.js';

// Copia de las stories de Instagram en Google Drive. Cada noche a las 23:00 (hora de Madrid) JARVIS lee las stories
// activas (las de las últimas 24 h) con su conexión de Instagram y sube cada imagen o vídeo a una carpeta de Drive como
// story-AAAA-MM-DD_HHMM-<id>.jpg/.mp4, dentro de una subcarpeta con su fecha (AAAA-MM-DD, la de Madrid; se crea si no
// existe). Las que ya estén (mismo id, en su subcarpeta o sueltas en la carpeta principal) no se vuelven a subir. No clasifica
// ni publica nada. Cada ejecución queda en un registro (cuántas subió o el error exacto).
//
// Acceso a Drive: OAuth con la cuenta de Google de la persona (una cuenta de servicio no tiene espacio propio y no puede
// crear archivos en el Drive de una cuenta de Gmail normal). Hacen falta GDRIVE_CLIENT_ID y GDRIVE_CLIENT_SECRET en el
// .env (un cliente OAuth «Aplicación web» de Google Cloud con la API de Drive activada); la autorización se guarda en
// los ajustes de JARVIS (el refresh token), nunca en el código.

export const ZONA = 'Europe/Madrid';
export const ALCANCE = 'https://www.googleapis.com/auth/drive';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const API = 'https://www.googleapis.com/drive/v3';
const SUBIDA = 'https://www.googleapis.com/upload/drive/v3';

export class DriveError extends Error {
  constructor(m) { super(m); this.publico = true; }
}

// Fecha y hora en Madrid de un instante: { dia: 'AAAA-MM-DD', hora: 'HH', minuto: 'MM' }
export function enMadrid(fecha) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(fecha)).map((x) => [x.type, x.value]));
  return { dia: `${p.year}-${p.month}-${p.day}`, hora: p.hour, minuto: p.minute };
}
export function nombreStory(s) {
  const m = enMadrid(s.fecha || Date.now());
  return `story-${m.dia}_${m.hora}${m.minuto}-${s.id}.${s.tipo === 'video' ? 'mp4' : 'jpg'}`;
}
// El id de la story a partir del nombre del archivo (con o sin extensión)
export const idDeNombre = (n) => /^story-\d{4}-\d{2}-\d{2}_\d{4}-([^.]+)(\.\w+)?$/.exec(String(n || ''))?.[1] || null;

export function createStoriesDrive({ db, instagram, env = process.env, fetchImpl = fetch, ahora = () => Date.now(), log = () => {} }) {
  db.exec(`CREATE TABLE IF NOT EXISTS drive_stories_registro (
    id INTEGER PRIMARY KEY,
    fecha TEXT NOT NULL,
    origen TEXT NOT NULL,
    subidas INTEGER NOT NULL DEFAULT 0,
    ya_estaban INTEGER NOT NULL DEFAULT 0,
    error TEXT,
    detalle TEXT
  )`);
  const aj = ajustes(db);
  // La carpeta de Drive: la del .env o la que se guarda al conectar (/api/drive/conectar?carpeta=…)
  const carpeta = () => String(env.GDRIVE_STORIES_CARPETA || aj.leer('gdrive_carpeta', '') || '').trim();
  function ponerCarpeta(id) {
    const v = String(id || '').trim().replace(/^https:\/\/drive\.google\.com\/drive\/(u\/\d+\/)?folders\//, '').replace(/[?#].*$/, '');
    if (!/^[A-Za-z0-9_-]{10,}$/.test(v)) throw new DriveError('Ese no parece el id de una carpeta de Drive (lo que va después de /folders/ en su enlace).');
    aj.guardar('gdrive_carpeta', v);
    return estado();
  }
  const cliente = () => ({ id: String(env.GDRIVE_CLIENT_ID || '').trim(), secreto: String(env.GDRIVE_CLIENT_SECRET || '').trim() });
  const autorizacion = () => aj.leer('gdrive', null); // { refresh, email, conectado }
  const estados = new Map(); // state de OAuth → caduca

  // ---------- OAuth ----------
  function urlConexion(redirectUri) {
    const c = cliente();
    if (!c.id || !c.secreto) throw new DriveError('Faltan GDRIVE_CLIENT_ID y GDRIVE_CLIENT_SECRET en el .env (npm run claves → Google Drive).');
    const state = randomBytes(16).toString('hex');
    estados.set(state, ahora() + 15 * 60_000);
    const u = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    for (const [k, v] of Object.entries({ client_id: c.id, redirect_uri: redirectUri, response_type: 'code', scope: ALCANCE, access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true', state })) u.searchParams.set(k, v);
    return u.toString();
  }
  const stateValido = (s) => { const ok = Boolean(s) && estados.get(s) > ahora(); estados.delete(s); return ok; };

  async function pedirToken(campos) {
    const c = cliente();
    const r = await fetchImpl(TOKEN_URL, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: c.id, client_secret: c.secreto, ...campos }), signal: AbortSignal.timeout(30_000) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) {
      if (d.error === 'invalid_grant') throw new DriveError('Google ha retirado la autorización de Drive (caducó o la quitaste). Vuelve a conectar Drive.');
      throw new DriveError(`Google no ha dado acceso a Drive: ${d.error_description || d.error || r.status}`);
    }
    return d;
  }
  async function canjearCodigo(code, redirectUri) {
    const t = await pedirToken({ code, redirect_uri: redirectUri, grant_type: 'authorization_code' });
    if (!t.refresh_token) throw new DriveError('Google no ha dado un permiso duradero. Quita el acceso de la app en myaccount.google.com/permissions y vuelve a conectar.');
    let email = null;
    try {
      const u = await fetchImpl(`${API}/about?fields=user(emailAddress)`, { headers: { authorization: `Bearer ${t.access_token}` } }).then((x) => x.json());
      email = u?.user?.emailAddress || null;
    } catch { /* sin email */ }
    aj.guardar('gdrive', { refresh: t.refresh_token, email, conectado: new Date(ahora()).toISOString() });
    acceso = { token: t.access_token, hasta: ahora() + (Number(t.expires_in) || 3600) * 1000 - 60_000 };
    return { ok: true, email };
  }
  let acceso = null;
  async function tokenDrive() {
    if (acceso && acceso.hasta > ahora()) return acceso.token;
    const a = autorizacion();
    if (!a?.refresh) throw new DriveError('Drive no está conectado: abre /api/drive/conectar en JARVIS y autoriza tu cuenta de Google.');
    const t = await pedirToken({ refresh_token: a.refresh, grant_type: 'refresh_token' });
    acceso = { token: t.access_token, hasta: ahora() + (Number(t.expires_in) || 3600) * 1000 - 60_000 };
    return acceso.token;
  }
  async function drive(url, { noEncontrado, ...opciones } = {}) {
    const token = await tokenDrive();
    const r = await fetchImpl(url, { ...opciones, headers: { authorization: `Bearer ${token}`, ...(opciones.headers || {}) }, signal: opciones.signal || AbortSignal.timeout(10 * 60_000) });
    if (!r.ok) {
      const d = await r.json().catch(() => ({}));
      const m = d?.error?.message || `respondió ${r.status}`;
      if (r.status === 404) throw new DriveError(`${noEncontrado || `Drive no encuentra la carpeta ${carpeta()}`} (o tu cuenta no tiene acceso): ${m}`);
      throw new DriveError(`Drive: ${m}`);
    }
    return r;
  }

  // ---------- Drive ----------
  const CARPETA_MIME = 'application/vnd.google-apps.folder';
  const comillas = (v) => String(v).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  // La subcarpeta de un día (AAAA-MM-DD) dentro de la carpeta principal; con crear, la hace si no está
  const subcarpetas = new Map(); // `${carpeta}/${dia}` → id
  async function subcarpeta(dia, { crear = false } = {}) {
    const clave = `${carpeta()}/${dia}`;
    if (subcarpetas.has(clave)) return subcarpetas.get(clave);
    const q = new URLSearchParams({ q: `'${carpeta()}' in parents and trashed = false and mimeType = '${CARPETA_MIME}' and name = '${comillas(dia)}'`, fields: 'files(id, name)', pageSize: '10', supportsAllDrives: 'true', includeItemsFromAllDrives: 'true' });
    let id = (await (await drive(`${API}/files?${q}`)).json()).files?.[0]?.id || null;
    if (!id && crear) {
      const r = await drive(`${API}/files?supportsAllDrives=true&fields=id`, { method: 'POST', headers: { 'content-type': 'application/json; charset=UTF-8' }, body: JSON.stringify({ name: dia, mimeType: CARPETA_MIME, parents: [carpeta()] }) });
      id = (await r.json()).id || null;
      if (!id) throw new DriveError(`Drive no ha creado la subcarpeta ${dia}`);
    }
    if (id) subcarpetas.set(clave, id);
    return id;
  }
  // Ids de las stories que ya están en una carpeta
  async function yaSubidas(padre = carpeta()) {
    const ids = new Set();
    let pageToken = '';
    do {
      const q = new URLSearchParams({ q: `'${padre}' in parents and trashed = false and name contains 'story-'`, fields: 'nextPageToken, files(name)', pageSize: '1000', supportsAllDrives: 'true', includeItemsFromAllDrives: 'true', ...(pageToken ? { pageToken } : {}) });
      const d = await (await drive(`${API}/files?${q}`)).json();
      for (const f of d.files || []) { const id = idDeNombre(f.name); if (id) ids.add(id); }
      pageToken = d.nextPageToken || '';
    } while (pageToken);
    return ids;
  }
  // Subida reanudable (vale para vídeos grandes): primero los datos del archivo, luego los bytes
  async function subir(nombre, mime, bytes, padre = carpeta()) {
    const ini = await drive(`${SUBIDA}/files?uploadType=resumable&supportsAllDrives=true&fields=id,name`, {
      method: 'POST',
      headers: { 'content-type': 'application/json; charset=UTF-8', 'x-upload-content-type': mime, 'x-upload-content-length': String(bytes.length) },
      body: JSON.stringify({ name: nombre, parents: [padre] }),
    });
    const destino = ini.headers.get('location');
    if (!destino) throw new DriveError('Drive no ha dado la dirección de subida');
    const r = await drive(destino, { method: 'PUT', headers: { 'content-type': mime }, body: bytes });
    return r.json();
  }

  // ---------- Archivos de Drive para JARVIS (vídeos grandes) ----------
  // Datos de un archivo por su id (o su enlace de Drive)
  const idArchivo = (v) => {
    const t = String(v || '').trim();
    const m = /\/file\/d\/([\w-]+)/.exec(t) || /[?&]id=([\w-]+)/.exec(t);
    const id = m ? m[1] : t;
    if (!/^[\w-]{10,}$/.test(id)) throw new DriveError('Ese no parece el id de un archivo de Drive (lo que va entre /d/ y /view en su enlace).');
    return id;
  };
  async function datosArchivo(v) {
    const id = idArchivo(v);
    const q = new URLSearchParams({ fields: 'id, name, mimeType, size', supportsAllDrives: 'true' });
    const d = await (await drive(`${API}/files/${id}?${q}`, { noEncontrado: `Drive no encuentra el archivo ${id}` })).json();
    if (d.mimeType === CARPETA_MIME || String(d.mimeType || '').startsWith('application/vnd.google-apps.')) throw new DriveError(`«${d.name}» no es un archivo que se pueda descargar (es una carpeta o un documento de Google).`);
    return { id: d.id || id, nombre: d.name || `${id}.mp4`, mime: d.mimeType || 'application/octet-stream', bytes: d.size ? Number(d.size) : null };
  }
  // El contenido, como flujo (no se carga entero en memoria)
  async function descargarArchivo(v) {
    const id = idArchivo(v);
    const r = await drive(`${API}/files/${id}?alt=media&supportsAllDrives=true`, { noEncontrado: `Drive no encuentra el archivo ${id}`, signal: AbortSignal.timeout(2 * 60 * 60_000) });
    return r.body;
  }

  // ---------- La copia ----------
  let trabajando = false;
  async function ejecutar({ origen = 'manual' } = {}) {
    if (trabajando) throw new DriveError('Ya se están subiendo las stories: espera a que termine.');
    trabajando = true;
    const fecha = new Date(ahora()).toISOString();
    const subidas = [];
    const fallos = [];
    let ya = 0;
    let error = null;
    try {
      if (!carpeta()) throw new DriveError('Falta la carpeta de Drive: conecta con /api/drive/conectar?carpeta=<id> o pon GDRIVE_STORIES_CARPETA en el .env.');
      const { cuenta, stories } = await instagram.stories();
      // Las que ya están: sueltas en la carpeta principal (copias de antes) o en la subcarpeta de su día
      const existentes = await yaSubidas();
      const dias = [...new Set(stories.map((s) => enMadrid(s.fecha || ahora()).dia))];
      for (const dia of dias) {
        const id = await subcarpeta(dia);
        if (id) for (const x of await yaSubidas(id)) existentes.add(x);
      }
      for (const s of stories) {
        if (existentes.has(String(s.id))) { ya++; continue; }
        if (!s.media_url) { fallos.push(`${s.id}: Instagram no da el enlace (puede estar bloqueada por derechos de autor)`); continue; }
        const nombre = nombreStory(s);
        const dia = enMadrid(s.fecha || ahora()).dia;
        try {
          const r = await fetchImpl(s.media_url, { signal: AbortSignal.timeout(10 * 60_000) });
          if (!r.ok) throw new Error(`Instagram respondió ${r.status} al descargarla`);
          const bytes = Buffer.from(await r.arrayBuffer());
          await subir(nombre, s.tipo === 'video' ? 'video/mp4' : 'image/jpeg', bytes, await subcarpeta(dia, { crear: true }));
          subidas.push(`${dia}/${nombre}`);
        } catch (e) { fallos.push(`${s.id}: ${e.message}`); }
      }
      log(`Stories → Drive (${origen}, @${cuenta || '?'}): ${subidas.length} subidas, ${ya} ya estaban${fallos.length ? `, ${fallos.length} con error` : ''}`);
    } catch (e) {
      error = e.message;
      log(`Stories → Drive (${origen}): ${error}`);
    } finally { trabajando = false; }
    if (!error && fallos.length) error = fallos.join(' · ');
    const detalle = { subidas, fallos };
    db.prepare('INSERT INTO drive_stories_registro (fecha, origen, subidas, ya_estaban, error, detalle) VALUES (?, ?, ?, ?, ?, ?)').run(fecha, origen, subidas.length, ya, error, JSON.stringify(detalle));
    return { fecha, origen, subidas: subidas.length, ya_estaban: ya, error, archivos: subidas, fallos };
  }

  const registro = (limite = 30) => rows(db.prepare('SELECT * FROM drive_stories_registro ORDER BY id DESC LIMIT ?'), Number(limite) || 30)
    .map((r) => ({ ...r, detalle: JSON.parse(r.detalle || '{}') }));

  function estado() {
    const a = autorizacion();
    const ult = registro(1)[0] || null;
    return { cliente: Boolean(cliente().id && cliente().secreto), conectado: Boolean(a?.refresh), cuenta: a?.email || null, carpeta: carpeta() || null, hora: '23:00 (Madrid)', ultima: ult };
  }
  function desconectar() { aj.borrar('gdrive'); acceso = null; return estado(); }

  // ---------- Cada noche a las 23:00 de Madrid ----------
  // Se mira cada minuto; se hace una vez por día a partir de las 23:00. Si JARVIS estaba apagado a esa hora, se hace
  // en cuanto se encienda (esa misma noche o al día siguiente, como «recuperado»).
  async function revisar() {
    const m = enMadrid(ahora());
    const hecho = aj.leer('gdrive_ultimo_dia', null);
    if (Number(m.hora) >= 23) {
      if (hecho === m.dia) return null;
      aj.guardar('gdrive_ultimo_dia', m.dia);
      // Aunque falte conectar Drive o la carpeta: así el motivo queda en el registro
      return ejecutar({ origen: 'automatico' }).catch(() => null);
    }
    // Antes de las 23:00: si anoche no se hizo (JARVIS apagado o actualizándose), se hace ahora. Las stories duran 24 h,
    // así que aún se recogen casi todas, y cada una va a la subcarpeta de su día.
    const ayer = enMadrid(ahora() - 24 * 3600_000).dia;
    if (!hecho || hecho >= ayer || !autorizacion()?.refresh || !carpeta()) return null;
    aj.guardar('gdrive_ultimo_dia', ayer);
    return ejecutar({ origen: 'recuperado' }).catch(() => null);
  }
  let reloj = null;
  const iniciar = () => { if (!reloj) { reloj = setInterval(() => { revisar(); }, 60_000); reloj.unref?.(); } };
  const parar = () => { clearInterval(reloj); reloj = null; };

  return { urlConexion, stateValido, canjearCodigo, ponerCarpeta, ejecutar, registro, estado, desconectar, revisar, iniciar, parar, datosArchivo, descargarArchivo, idArchivo };
}
