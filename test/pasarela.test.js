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
import { WebSocketServer, WebSocket } from 'ws';
import { createPasarela, huella, nuevoToken, permitida, deTailnet } from '../server/pasarela.js';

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
  const env = { API_EXTERNA_HASH: token ? huella(token) : '' };
  let ahora = Date.now();
  let app = null;
  const pasarela = createPasarela({ handler: (req, res) => app(req, res), claveLocal: claveLocal(dataDir), hostInterno: `127.0.0.1:${puerto}`, env, db, ahora: () => ahora });
  const srv = pasarela.iniciar(0);
  await escuchar(srv);
  // Como en el VPS: el nombre por el que se entra (aquí, el puerto de la pasarela) está en JARVIS_HOSTS
  const antes = process.env.JARVIS_HOSTS;
  process.env.JARVIS_HOSTS = `127.0.0.1:${srv.address().port}`;
  try { app = createApp({ jarvis, archivos, acceso, storiesDrive, port: puerto, status: async () => [] }); } finally { if (antes === undefined) delete process.env.JARVIS_HOSTS; else process.env.JARVIS_HOSTS = antes; }
  servidor.on('request', app);
  const wss = new WebSocketServer({ server: servidor, path: '/ws' });
  wss.on('connection', (w) => w.send('hola'));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const pedir = (ruta, { metodo = 'GET', json, cuerpo, cabeceras = {}, con = token } = {}) => fetch(base + ruta, {
    method: metodo,
    headers: { ...(con ? { authorization: `Bearer ${con}` } : {}), ...(json ? { 'content-type': 'application/json' } : {}), ...cabeceras },
    body: json ? JSON.stringify(json) : cuerpo,
  });
  const cerrar = async () => { for (const c of wss.clients) c.terminate(); wss.close(); await pasarela.parar(); await new Promise((ok) => servidor.close(ok)); rmSync(dir, { recursive: true, force: true }); };
  return { pedir, pasarela, jarvis, env, db, base: `http://127.0.0.1:${puerto}`, externa: base, cerrar, avanzar: (ms) => { ahora += ms; } };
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
    assert.ok(permitida('GET', '/api/contenido/archivos/2026-11/123-abc_reel.mp4'));
    assert.ok(permitida('GET', '/api/instagram/stories'));
    assert.equal(permitida('DELETE', '/api/contenido/archivos/2026-11/123-abc_reel.mp4'), false);
    assert.equal(permitida('GET', '/api/contenido/archivos/2026-11/x/../../y'), false);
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

  test('en el 443 con Funnel: tu tailnet ve el panel (con su contraseña y su tiempo real); internet, solo /api con token', async () => {
    assert.equal(deTailnet({ headers: { 'tailscale-user-login': 'yo@ejemplo.com' } }), true);
    assert.equal(deTailnet({ headers: {} }), false);
    assert.equal(deTailnet({ headers: { 'tailscale-user-login': 'yo@ejemplo.com', 'tailscale-funnel-request': '?1' } }), false, 'por Funnel nunca es de la tailnet');
    const t = await montar();
    try {
      const tailnet = { 'tailscale-user-login': 'yo@ejemplo.com' };
      // Desde la tailnet: el panel de siempre (pide su contraseña), también el JS del conector y la API con sesión
      const panel = await t.pedir('/', { con: null, cabeceras: tailnet });
      assert.equal(panel.status, 401);
      assert.match(await panel.text(), /type="password"/);
      const login = await t.pedir('/api/login', { metodo: 'POST', con: null, cabeceras: tailnet, json: { clave: 'secreta123' } });
      assert.equal(login.status, 200);
      const cookie = login.headers.get('set-cookie').split(';')[0];
      assert.equal((await t.pedir('/api/tareas', { con: null, cabeceras: { ...tailnet, cookie } })).status, 200);
      // Desde internet: ni el panel ni rutas fuera de la lista, aunque intente hacerse pasar por la tailnet
      const fuera = await t.pedir('/', { con: null });
      assert.equal(fuera.status, 401);
      assert.doesNotMatch(await fuera.text(), /password/);
      assert.equal((await t.pedir('/api/tareas', { con: null, cabeceras: { ...tailnet, 'tailscale-funnel-request': '?1', cookie } })).status, 401);
      assert.equal((await t.pedir('/api/tareas', { cabeceras: { cookie } })).status, 404);
      assert.equal((await t.pedir('/api/contenido')).status, 200);
      // Tiempo real del panel: abre desde la tailnet, se corta desde fuera
      const ws = (cab) => new Promise((ok) => {
        const w = new WebSocket(`${t.externa.replace('http', 'ws')}/ws`, { headers: cab });
        w.on('message', (m) => { ok(String(m)); w.close(); });
        w.on('error', () => ok('cortado'));
      });
      assert.equal(await ws(tailnet), 'hola');
      assert.equal(await ws({}), 'cortado');
      assert.equal(await ws({ ...tailnet, 'tailscale-funnel-request': '?1' }), 'cortado');
      // Lo de la tailnet no ensucia el registro del acceso externo
      assert.ok(!t.pasarela.registro().some((r) => r.ruta === '/api/login'));
    } finally { await t.cerrar(); }
  });

  test('programar en IG (también de prueba), desprogramar, bajar el archivo y JSON sin content-type', async () => {
    const t = await montar();
    try {
      const sub = await (await t.pedir('/api/contenido/archivos?nombre=reel.mp4&mime=video/mp4', { metodo: 'POST', cuerpo: Buffer.from('VIDEO') })).json();
      // Sin content-type (algunos clientes no lo mandan): se lee igual como JSON
      const p = await (await t.pedir('/api/piezas', { metodo: 'POST', cuerpo: JSON.stringify({ titulo: 'Sin tipo', formato: 'reel', archivos: [sub] }) })).json();
      assert.equal(p.titulo, 'Sin tipo');
      const prueba = await (await t.pedir(`/api/piezas/${p.id}`, { metodo: 'PATCH', json: { fecha: '2026-12-01', hora: '18:00', ig_prueba: 'manual' } })).json();
      assert.equal(prueba.ig_prueba, 'manual');
      // Este JARVIS de prueba no tiene Instagram: marcarla responde el motivo y queda en el registro
      const ig = await t.pedir(`/api/piezas/${p.id}`, { metodo: 'PATCH', json: { publicar_ig: true } });
      assert.equal(ig.status, 400);
      assert.match(t.pasarela.registro()[0].motivo, /Instagram no está disponible/);
      assert.equal((await t.pedir(`/api/piezas/${p.id}`, { metodo: 'PATCH', json: { publicar_ig: false } })).status, 200, 'desprogramar');
      // Bajar el archivo
      const bajado = await t.pedir(sub.url);
      assert.equal(bajado.status, 200);
      assert.equal(await bajado.text(), 'VIDEO');
    } finally { await t.cerrar(); }
  });
});

