import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { openDb } from '../server/db.js';
import { createVault } from '../server/vault.js';
import { createJarvis } from '../server/jarvis.js';
import { createArchivos } from '../server/archivos.js';
import { createApp } from '../server/index.js';
import { createAcceso, hashClave, claveLocal } from '../server/acceso.js';
import { createPasarela, huella, nuevoToken, permitida } from '../server/pasarela.js';

const escuchar = (srv) => new Promise((ok) => (srv.listening ? ok() : srv.once('listening', ok)));

// JARVIS con contraseña (como en el VPS) y la pasarela delante, en otro puerto
async function montar({ token = nuevoToken(), storiesDrive = null } = {}) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'jarvis-pasarela-'));
  const dataDir = path.join(dir, 'data');
  const db = openDb(':memory:');
  const jarvis = createJarvis({ db, vault: createVault(path.join(dir, 'V')) });
  const archivos = createArchivos({ dir: path.join(dir, 'contenido') });
  const acceso = createAcceso({ dataDir, env: { JARVIS_CLAVE: hashClave('secreta123') } });
  const servidor = http.createServer();
  await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok));
  const puerto = servidor.address().port;
  const app = createApp({ jarvis, archivos, acceso, storiesDrive, port: puerto, status: async () => [] });
  servidor.on('request', app);
  const env = { API_EXTERNA_HASH: token ? huella(token) : '' };
  let ahora = Date.now();
  const pasarela = createPasarela({ handler: app, claveLocal: claveLocal(dataDir), hostInterno: `127.0.0.1:${puerto}`, env, db, ahora: () => ahora });
  const srv = pasarela.iniciar(0);
  await escuchar(srv);
  const base = `http://127.0.0.1:${srv.address().port}`;
  const pedir = (ruta, { metodo = 'GET', json, cuerpo, cabeceras = {}, con = token } = {}) => fetch(base + ruta, {
    method: metodo,
    headers: { ...(con ? { authorization: `Bearer ${con}` } : {}), ...(json ? { 'content-type': 'application/json' } : {}), ...cabeceras },
    body: json ? JSON.stringify(json) : cuerpo,
  });
  const cerrar = async () => { await pasarela.parar(); await new Promise((ok) => servidor.close(ok)); rmSync(dir, { recursive: true, force: true }); };
  return { pedir, pasarela, jarvis, env, db, base: `http://127.0.0.1:${puerto}`, cerrar, avanzar: (ms) => { ahora += ms; } };
}

describe('Acceso externo (Grok) por la pasarela', () => {
  test('solo las rutas de la lista', () => {
    assert.ok(permitida('GET', '/api/contenido'));
    assert.ok(permitida('POST', '/api/piezas'));
    assert.ok(permitida('POST', '/api/contenido/archivos'));
    assert.ok(permitida('PATCH', '/api/piezas/12'));
    assert.ok(permitida('DELETE', '/api/piezas/12'));
    assert.ok(permitida('GET', '/api/piezas/12/resultados'));
    assert.ok(permitida('POST', '/api/piezas/desde-drive'));
    assert.ok(permitida('GET', '/api/piezas/desde-drive/a1b2c3'));
    for (const [m, r] of [['GET', '/api/tareas'], ['DELETE', '/api/contenido'], ['GET', '/api/piezas'], ['POST', '/api/piezas/12/duplicar'], ['POST', '/api/piezas/12/instagram/ahora'], ['GET', '/api/drive/estado'], ['GET', '/'], ['PATCH', '/api/piezas/12/../../tareas/1'], ['GET', '/api/contenido/']]) {
      assert.equal(permitida(m, r), false, `${m} ${r}`);
    }
    assert.match(nuevoToken(), /^jvs_[\w-]{43}$/);
  });

  test('con su token: lista el calendario, crea, programa, edita, ve resultados y borra', async () => {
    const t = await montar();
    try {
      const vacio = await t.pedir('/api/contenido');
      assert.equal(vacio.status, 200);
      assert.deepEqual((await vacio.json()).piezas, []);
      const creada = await t.pedir('/api/piezas', { metodo: 'POST', json: { titulo: 'Reel de Grok', formato: 'reel', estado: 'listo', fecha: '2026-12-01', hora: '18:00' } });
      assert.equal(creada.status, 200, await creada.clone().text());
      const p = await creada.json();
      assert.equal(p.titulo, 'Reel de Grok');
      const editada = await t.pedir(`/api/piezas/${p.id}`, { metodo: 'PATCH', json: { hora: '19:30' } });
      assert.equal((await editada.json()).hora, '19:30');
      assert.equal((await t.pedir(`/api/piezas/${p.id}/resultados`)).status !== 401, true);
      const lista = await (await t.pedir('/api/contenido')).json();
      assert.deepEqual(lista.piezas.map((x) => [x.titulo, x.fecha, x.hora]), [['Reel de Grok', '2026-12-01', '19:30']]);
      assert.equal((await t.pedir(`/api/piezas/${p.id}`, { metodo: 'DELETE' })).status, 200);
      assert.equal(t.jarvis.listarPiezas().length, 0);
      // Subir un archivo (el cuerpo tal cual) y crear la pieza con él
      const sub = await t.pedir('/api/contenido/archivos?nombre=foto.jpg&mime=image/jpeg', { metodo: 'POST', cabeceras: { 'content-type': 'image/jpeg' }, cuerpo: Buffer.from('JPEG') });
      assert.equal(sub.status, 200);
      const archivo = await sub.json();
      assert.match(archivo.path, /^\d{4}-\d{2}\/.+_foto\.jpg$/);
      const conFoto = await (await t.pedir('/api/piezas', { metodo: 'POST', json: { titulo: 'Con foto', archivos: [archivo] } })).json();
      assert.equal(conFoto.archivos[0].path, archivo.path);
      const reg = t.pasarela.registro();
      assert.ok(reg.some((r) => r.metodo === 'POST' && r.ruta === '/api/piezas' && r.estado === 200), 'queda en el registro');
    } finally { await t.cerrar(); }
  });

  test('sin token, con uno malo o revocado: 401; rutas fuera de la lista: 404; desactivado: 503', async () => {
    const t = await montar();
    try {
      assert.equal((await t.pedir('/api/contenido', { con: null })).status, 401);
      assert.equal((await t.pedir('/api/contenido', { con: nuevoToken() })).status, 401);
      assert.equal((await t.pedir('/api/tareas')).status, 404);
      assert.equal((await t.pedir('/api/acceso-externo')).status, 404, 'su propio registro solo se ve desde el JARVIS de siempre');
      assert.equal((await t.pedir('/api/piezas/1/instagram/ahora', { metodo: 'POST' })).status, 404);
      // Una cookie o la clave local de fuera no sirven para saltarse el token
      assert.equal((await t.pedir('/api/contenido', { con: null, cabeceras: { 'x-jarvis-local': 'x'.repeat(64), cookie: 'jarvis_sesion=1.abc' } })).status, 401);
      // Revocado (npm run token-api -- --revocar deja la huella vacía)
      t.env.API_EXTERNA_HASH = '';
      assert.equal((await t.pedir('/api/contenido')).status, 503);
      t.env.API_EXTERNA_HASH = huella('otro');
      assert.equal((await t.pedir('/api/contenido')).status, 401, 'el token anterior ya no vale');
      assert.equal((await t.pedir('/api/contenido', { con: 'otro' })).status, 200);
    } finally { await t.cerrar(); }
  });

  test('tras 20 tokens malos en 10 minutos se cierra un rato (también para el bueno)', async () => {
    const token = nuevoToken();
    const t = await montar({ token });
    try {
      for (let i = 0; i < 20; i++) await t.pedir('/api/contenido', { con: `malo${i}` });
      assert.equal((await t.pedir('/api/contenido')).status, 429);
      t.avanzar(11 * 60_000);
      assert.equal((await t.pedir('/api/contenido')).status, 200);
    } finally { await t.cerrar(); }
  });

  test('el puerto de JARVIS sigue pidiendo su contraseña: el token de Grok no vale ahí', async () => {
    const token = nuevoToken();
    const t = await montar({ token });
    try {
      assert.equal((await fetch(`${t.base}/api/contenido`, { headers: { authorization: `Bearer ${token}` } })).status, 401);
    } finally { await t.cerrar(); }
  });

  test('vídeo grande desde Drive: JARVIS lo descarga y crea la pieza; se consulta cómo va', async () => {
    const pedidos = [];
    const storiesDrive = {
      datosArchivo: async (id) => {
        pedidos.push(id);
        if (id === 'noexiste_123456') throw Object.assign(new Error('Drive no encuentra el archivo noexiste_123456'), { publico: true });
        return { id, nombre: 'reel-largo.mp4', mime: 'video/mp4', bytes: 5 };
      },
      descargarArchivo: async () => new Blob(['VIDEO']).stream(),
    };
    const t = await montar({ storiesDrive });
    try {
      const mal = await t.pedir('/api/piezas/desde-drive', { metodo: 'POST', json: { drive_id: 'noexiste_123456', titulo: 'X' } });
      assert.equal(mal.status, 400);
      assert.match((await mal.json()).error, /no encuentra el archivo/);
      assert.equal((await t.pedir('/api/piezas/desde-drive', { metodo: 'POST', json: { titulo: 'Sin id' } })).status, 400);

      const r = await t.pedir('/api/piezas/desde-drive', { metodo: 'POST', json: { drive_id: 'abcDEF_123456', titulo: 'Reel largo', formato: 'reel', estado: 'listo', fecha: '2026-12-02', hora: '20:00', caption: 'Hola' } });
      assert.equal(r.status, 200);
      const trabajo = await r.json();
      assert.equal(trabajo.estado, 'descargando');
      assert.equal(trabajo.archivo.nombre, 'reel-largo.mp4');
      let fin = trabajo;
      for (let i = 0; i < 50 && fin.estado === 'descargando'; i++) {
        await new Promise((ok) => setTimeout(ok, 20));
        fin = await (await t.pedir(`/api/piezas/desde-drive/${trabajo.id}`)).json();
      }
      assert.equal(fin.estado, 'lista', fin.error);
      const [p] = t.jarvis.listarPiezas();
      assert.equal(p.id, fin.pieza.id);
      assert.deepEqual([p.titulo, p.fecha, p.hora, p.caption, p.archivos[0].mime, p.archivos[0].tamano], ['Reel largo', '2026-12-02', '20:00', 'Hola', 'video/mp4', 5]);
      assert.equal((await t.pedir('/api/piezas/desde-drive/nohay')).status, 400);
    } finally { await t.cerrar(); }
  });
});
