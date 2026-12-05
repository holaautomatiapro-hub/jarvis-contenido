import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
import { openDb } from '../server/db.js';
import { createVault } from '../server/vault.js';
import { createJarvis } from '../server/jarvis.js';
import { createApp } from '../server/index.js';

test('PANEL DE INICIO: lo imprescindible en una llamada (próximas, Instagram, Engine, Grok)', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'jarvis-inicio-'));
  const server = http.createServer();
  try {
    const db = openDb(':memory:');
    const jarvis = createJarvis({ db, vault: createVault(path.join(dir, 'V')) });
    const manana = new Date(Date.now() + 86400000).toLocaleDateString('sv-SE');
    const ayer = new Date(Date.now() - 86400000).toLocaleDateString('sv-SE');
    const crear = (titulo, fecha, hora) => { const p = jarvis.crearPieza({ titulo, estado: 'listo', fecha, hora }); db.prepare('UPDATE piezas SET publicar_ig = 1 WHERE id = ?').run(p.id); return p; };
    crear('La de las 18', manana, '18:00');
    crear('La de las 9', manana, '09:00');
    crear('Ya pasó', ayer, '10:00');
    const asistente = { enMarcha: () => [{ id: 1, conversacion: 'principal', texto: 'Hola', desde: Date.now() }], estado: () => ({ ocupado: true, eventos: [] }), preguntar() {}, cancelar() {}, nuevaSesion() {} };
    const rotacion = {
      actividad: () => ({ activa: false, trabajando: false, clasificando: 0, publicadas: 0, total: 0, proxima: null }),
      panel: async () => ({ porDia: 30, hoy: { publicadas: 4, fallidas: [] }, mes: { publicadas: 100, objetivo: 900 } }),
    };
    const accesoExterno = { registro: () => [{ fecha: new Date().toISOString(), metodo: 'GET', ruta: '/api/contenido', estado: 200 }] };
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    server.on('request', createApp({ jarvis, asistente, rotacion, accesoExterno, port: server.address().port, status: async () => [] }));
    const base = `http://127.0.0.1:${server.address().port}`;
    const d = await (await fetch(`${base}/api/inicio/panel`)).json();
    assert.deepEqual(d.proximas.map((p) => p.titulo), ['La de las 9', 'La de las 18'], 'solo lo que aún no ha salido, por orden');
    assert.equal(d.programadas, 2);
    assert.equal(d.resumen.hoy.publicadas, 4);
    assert.equal(d.engine.activa, false);
    assert.deepEqual([d.grok.ruta, d.grok.reciente], ['/api/contenido', true]);
    assert.equal(d.trabajos, 1);
    assert.equal((await fetch(`${base}/api/oficina`)).status === 200 && (await (await fetch(`${base}/api/oficina`)).text()).includes('personajes'), false, 'La Oficina ya no existe');
  } finally {
    await new Promise((ok) => server.close(ok));
    rmSync(dir, { recursive: true, force: true });
  }
});
