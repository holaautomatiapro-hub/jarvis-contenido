import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../server/db.js';
import { createStoriesDrive, nombreStory, idDeNombre, enMadrid } from '../server/stories-drive.js';

const CARPETA = 'carpetaDePrueba_1234567890';

// Google (token y Drive) e Instagram (los archivos de las stories), de mentira
// yaEnDrive: archivos sueltos en la carpeta principal; enSubcarpetas: { 'AAAA-MM-DD': [nombres] }
function falso({ yaEnDrive = [], enSubcarpetas = {} } = {}) {
  const subidos = [];
  const llamadas = [];
  const carpetas = new Map(Object.keys(enSubcarpetas).map((dia, i) => [dia, `sub${i}`])); // nombre → id
  const dentro = new Map(Object.entries(enSubcarpetas).map(([dia, n], i) => [`sub${i}`, n]));
  const creadas = [];
  const fetchImpl = async (url, o = {}) => {
    const u = String(url);
    llamadas.push([o.method || 'GET', u]);
    const json = (j, status = 200, headers = {}) => new Response(JSON.stringify(j), { status, headers: { 'content-type': 'application/json', ...headers } });
    if (u === 'https://oauth2.googleapis.com/token') {
      const b = new URLSearchParams(o.body.toString());
      if (b.get('grant_type') === 'authorization_code') return json({ access_token: 'acc1', refresh_token: 'ref1', expires_in: 3600 });
      if (b.get('refresh_token') === 'caducado') return json({ error: 'invalid_grant' }, 400);
      return json({ access_token: 'acc2', expires_in: 3600 });
    }
    if (u.startsWith('https://www.googleapis.com/drive/v3/about')) return json({ user: { emailAddress: 'yo@ejemplo.com' } });
    if (u.startsWith('https://www.googleapis.com/drive/v3/files?') && o.method === 'POST') {
      const meta = JSON.parse(o.body);
      assert.equal(meta.mimeType, 'application/vnd.google-apps.folder');
      assert.deepEqual(meta.parents, [CARPETA]);
      const id = `sub${carpetas.size}`;
      carpetas.set(meta.name, id); dentro.set(id, []); creadas.push(meta.name);
      return json({ id });
    }
    if (u.startsWith('https://www.googleapis.com/drive/v3/files?')) {
      const q = new URL(u).searchParams.get('q');
      const padre = /^'([^']+)' in parents/.exec(q)[1];
      if (q.includes("mimeType = 'application/vnd.google-apps.folder'")) {
        const nombre = /name = '([^']+)'/.exec(q)[1];
        return json({ files: padre === CARPETA && carpetas.has(nombre) ? [{ id: carpetas.get(nombre), name: nombre }] : [] });
      }
      return json({ files: (padre === CARPETA ? yaEnDrive : dentro.get(padre) || []).map((name) => ({ name })) });
    }
    if (u.startsWith('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable')) {
      const meta = JSON.parse(o.body);
      const [padre] = meta.parents;
      const dia = [...carpetas].find(([, id]) => id === padre)?.[0];
      assert.ok(dia, 'se sube dentro de una subcarpeta del día');
      return json({}, 200, { location: `https://subida.ejemplo/${encodeURIComponent(`${dia}/${meta.name}`)}` });
    }
    if (u.startsWith('https://subida.ejemplo/')) {
      subidos.push({ nombre: decodeURIComponent(u.slice('https://subida.ejemplo/'.length)), bytes: Buffer.from(o.body).toString(), mime: o.headers['content-type'] });
      const [dia, nombre] = decodeURIComponent(u.slice('https://subida.ejemplo/'.length)).split('/');
      dentro.get(carpetas.get(dia)).push(nombre);
      return json({ id: 'f1' });
    }
    if (u.startsWith('https://cdn.ejemplo/')) return new Response(u.endsWith('.mp4') ? 'VIDEO' : 'FOTO');
    return json({ error: { message: `no esperaba ${u}` } }, 500);
  };
  return { fetchImpl, subidos, llamadas, creadas };
}

const instagramCon = (stories) => ({ stories: async () => ({ cuenta: 'automatiapro', stories }) });
const STORIES = [
  { id: '111', tipo: 'imagen', media_url: 'https://cdn.ejemplo/a.jpg', fecha: '2026-11-28T13:30:00+0000' }, // 14:30 en Madrid
  { id: '222', tipo: 'video', media_url: 'https://cdn.ejemplo/b.mp4', fecha: '2026-11-28T19:05:00+0000' }, // 20:05 en Madrid
];

function montar({ yaEnDrive, enSubcarpetas, stories = STORIES, conectado = true, t = Date.parse('2026-11-28T21:00:00Z') } = {}) {
  const f = falso({ yaEnDrive, enSubcarpetas });
  const db = openDb(':memory:');
  let ahora = t;
  const env = { GDRIVE_CLIENT_ID: 'cliente.apps.googleusercontent.com', GDRIVE_CLIENT_SECRET: 'secreto-de-prueba-123456' };
  const sd = createStoriesDrive({ db, instagram: instagramCon(stories), env, fetchImpl: f.fetchImpl, ahora: () => ahora });
  if (conectado) { sd.ponerCarpeta(CARPETA); db.prepare("INSERT INTO ajustes (clave, valor) VALUES ('gdrive', ?)").run(JSON.stringify({ refresh: 'ref1', email: 'yo@ejemplo.com' })); }
  return { ...f, db, sd, avanzar: (ms) => { ahora += ms; } };
}

describe('Stories de Instagram a Google Drive', () => {
  test('nombres en hora de Madrid: story-AAAA-MM-DD_HHMM-<id>', () => {
    assert.equal(nombreStory(STORIES[0]), 'story-2026-11-28_1430-111.jpg');
    assert.equal(nombreStory(STORIES[1]), 'story-2026-11-28_2005-222.mp4');
    assert.equal(nombreStory({ id: '9', tipo: 'imagen', fecha: '2026-07-01T21:30:00Z' }), 'story-2026-07-01_2330-9.jpg', 'en verano Madrid va 2 h por delante');
    assert.equal(idDeNombre('story-2026-11-28_1430-111.jpg'), '111');
    assert.equal(idDeNombre('story-2026-11-28_1430-111'), '111');
    assert.equal(idDeNombre('otra-cosa.jpg'), null);
    assert.deepEqual(enMadrid('2026-11-28T22:00:00Z'), { dia: '2026-11-28', hora: '23', minuto: '00' });
  });

  test('sube las que faltan, no repite las que ya están y lo apunta en el registro', async () => {
    const { sd, subidos } = montar({ yaEnDrive: ['story-2026-11-28_1430-111.jpg'] });
    const r = await sd.ejecutar({ origen: 'manual' });
    assert.equal(r.error, null);
    assert.equal(r.subidas, 1);
    assert.equal(r.ya_estaban, 1);
    assert.deepEqual(subidos.map((s) => [s.nombre, s.bytes, s.mime]), [['2026-11-28/story-2026-11-28_2005-222.mp4', 'VIDEO', 'video/mp4']]);
    const [reg] = sd.registro();
    assert.equal(reg.origen, 'manual');
    assert.equal(reg.subidas, 1);
    assert.deepEqual(reg.detalle.subidas, ['2026-11-28/story-2026-11-28_2005-222.mp4']);
  });

  test('cada story va a la subcarpeta de su día (AAAA-MM-DD, hora de Madrid), creándola solo si falta', async () => {
    const stories = [
      { id: '333', tipo: 'imagen', media_url: 'https://cdn.ejemplo/c.jpg', fecha: '2026-11-27T22:30:00Z' }, // 23:30 del 27 en Madrid
      { id: '444', tipo: 'imagen', media_url: 'https://cdn.ejemplo/d.jpg', fecha: '2026-11-27T23:10:00Z' }, // 00:10 del 28 en Madrid
      { id: '555', tipo: 'imagen', media_url: 'https://cdn.ejemplo/e.jpg', fecha: '2026-11-28T10:00:00Z' },
    ];
    const { sd, subidos, creadas } = montar({ stories, enSubcarpetas: { '2026-11-27': ['story-2026-11-27_2330-333.jpg'] } });
    const r = await sd.ejecutar();
    assert.equal(r.error, null);
    assert.equal(r.ya_estaban, 1, 'la del 27 ya estaba en su subcarpeta');
    assert.deepEqual(subidos.map((s) => s.nombre), ['2026-11-28/story-2026-11-28_0010-444.jpg', '2026-11-28/story-2026-11-28_1100-555.jpg']);
    assert.deepEqual(creadas, ['2026-11-28'], 'la del 28 se crea una sola vez; la del 27 ya existía');
    // Segunda vez: nada nuevo
    const otra = await sd.ejecutar();
    assert.equal(otra.subidas, 0);
  });

  test('cada noche a las 23:00 de Madrid, una sola vez por día', async () => {
    const { sd, subidos, avanzar } = montar({ t: Date.parse('2026-11-28T21:59:00Z') }); // 22:59 en Madrid
    assert.equal(await sd.revisar(), null, 'aún no son las 23:00');
    assert.equal(subidos.length, 0);
    avanzar(60_000); // 23:00 en Madrid
    const r = await sd.revisar();
    assert.equal(r.origen, 'automatico');
    assert.equal(subidos.length, 2);
    avanzar(30 * 60_000);
    assert.equal(await sd.revisar(), null, 'ese día ya está hecho');
    assert.equal(sd.registro().length, 1);
  });

  test('los errores quedan apuntados con su mensaje exacto', async () => {
    const sin = montar({ conectado: false });
    const r = await sin.sd.ejecutar();
    assert.match(r.error, /carpeta de Drive/);
    sin.sd.ponerCarpeta(CARPETA);
    assert.match((await sin.sd.ejecutar()).error, /Drive no está conectado/);
    assert.match(sin.sd.registro()[0].error, /Drive no está conectado/);
    assert.throws(() => sin.sd.ponerCarpeta('x'), /id de una carpeta/);
    assert.equal(sin.sd.ponerCarpeta(`https://drive.google.com/drive/folders/${CARPETA}?usp=sharing`).carpeta, CARPETA);
    // Autorización retirada en Google
    const cad = montar();
    cad.db.prepare("UPDATE ajustes SET valor = ? WHERE clave = 'gdrive'").run(JSON.stringify({ refresh: 'caducado' }));
    assert.match((await cad.sd.ejecutar()).error, /retirado la autorización/);
  });

  test('conectar: enlace de Google con permiso duradero y canje del código', async () => {
    const { sd } = montar({ conectado: false });
    const url = new URL(sd.urlConexion('https://jarvis.ejemplo.ts.net/api/drive/callback'));
    assert.equal(url.searchParams.get('access_type'), 'offline');
    assert.equal(url.searchParams.get('scope'), 'https://www.googleapis.com/auth/drive');
    assert.equal(sd.stateValido(url.searchParams.get('state')), true);
    assert.equal(sd.stateValido(url.searchParams.get('state')), false, 'un solo uso');
    const r = await sd.canjearCodigo('codigo', 'https://jarvis.ejemplo.ts.net/api/drive/callback');
    assert.deepEqual(r, { ok: true, email: 'yo@ejemplo.com' });
    assert.equal(sd.estado().conectado, true);
    assert.equal(sd.estado().cuenta, 'yo@ejemplo.com');
  });

  test('archivos de Drive: id o enlace, datos y descarga', async () => {
    const { sd } = montar();
    assert.equal(sd.idArchivo('https://drive.google.com/file/d/ABC_def-1234/view?usp=sharing'), 'ABC_def-1234');
    assert.equal(sd.idArchivo('https://drive.google.com/open?id=ABC_def-1234'), 'ABC_def-1234');
    assert.equal(sd.idArchivo('ABC_def-1234'), 'ABC_def-1234');
    assert.throws(() => sd.idArchivo('../x'), /id de un archivo/);
  });

  test('a las 23:00 sin Drive conectado deja el motivo en el registro; si JARVIS estuvo apagado, lo recupera', async () => {
    const sin = montar({ conectado: false, t: Date.parse('2026-11-28T22:05:00Z') }); // 23:05 en Madrid
    await sin.sd.revisar();
    assert.equal(sin.sd.registro()[0].origen, 'automatico');
    assert.match(sin.sd.registro()[0].error, /carpeta de Drive/);
    await sin.sd.revisar();
    assert.equal(sin.sd.registro().length, 1, 'una vez por día');

    const t = montar({ t: Date.parse('2026-11-28T09:00:00Z') }); // 10:00 en Madrid
    t.db.prepare("INSERT INTO ajustes (clave, valor) VALUES ('gdrive_ultimo_dia', ?)").run(JSON.stringify('2026-11-26'));
    const r = await t.sd.revisar(); // la del 27 no se hizo
    assert.equal(r.origen, 'recuperado');
    assert.equal(t.subidos.length, 2);
    assert.equal(await t.sd.revisar(), null, 'ya recuperado');
    t.avanzar(13 * 3600_000); // 23:00 del 28
    assert.equal((await t.sd.revisar()).origen, 'automatico');
  });
});

