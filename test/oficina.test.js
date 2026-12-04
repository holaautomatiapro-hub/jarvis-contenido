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

test('LA OFICINA: cada parte de JARVIS es un personaje con lo que está haciendo de verdad', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'jarvis-oficina-'));
  const server = http.createServer();
  try {
    const jarvis = createJarvis({ db: openDb(':memory:'), vault: createVault(path.join(dir, 'V')) });
    const hoy = new Date().toLocaleDateString('sv-SE');
    const p = jarvis.crearPieza({ titulo: 'Reel de la bienvenida', estado: 'listo', fecha: hoy, hora: '23:59' });
    jarvis.actualizarPieza(p.id, {});
    const asistente = {
      enMarcha: () => [{ id: 1, conversacion: 'principal', texto: 'Escríbeme el guion de mañana', desde: Date.now() }, { id: 2, conversacion: 'ads', texto: '[Ads] Mira la campaña', desde: Date.now() }],
      estado: () => ({ ocupado: true, eventos: [] }), preguntar() {}, cancelar() {}, nuevaSesion() {},
    };
    const rotacion = { actividad: () => ({ activa: true, trabajando: false, clasificando: 2, publicadas: 5, total: 30, proxima: '15:30' }) };
    const motorReels = { actividad: () => [{ que: 'montando vídeos', proyecto: 'Bienvenida' }] };
    const accesoExterno = { registro: () => [{ fecha: new Date().toISOString(), metodo: 'GET', ruta: '/api/contenido', estado: 200 }] };
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    server.on('request', createApp({ jarvis, asistente, rotacion, motorReels, accesoExterno, port: server.address().port, status: async () => [] }));
    const d = await (await fetch(`http://127.0.0.1:${server.address().port}/api/oficina`)).json();
    const de = (id) => d.personajes.find((x) => x.id === id);
    assert.deepEqual(d.personajes.map((x) => x.id), ['jarvis', 'publicadora', 'rotacion', 'motor', 'creativa', 'analista', 'archivista']);
    assert.deepEqual([de('jarvis').estado, de('jarvis').detalle], ['trabajando', 'Contigo en el chat: Escríbeme el guion de mañana']);
    assert.deepEqual([de('rotacion').estado, de('rotacion').detalle], ['trabajando', 'Clasificando 2 stories']);
    assert.equal(de('motor').detalle, 'Montando vídeos · Bienvenida');
    assert.deepEqual([de('analista').estado, de('analista').detalle, de('analista').ir.tab], ['trabajando', 'Meta Ads: Mira la campaña', 'ads']);
    assert.equal(de('creativa').estado, 'descanso');
    assert.equal(de('publicadora').estado, 'descanso');
    assert.deepEqual(d.visita, { id: 'grok', nombre: 'Grok', detalle: 'GET /api/contenido', desde: d.visita.desde }, 'Grok está de visita: ha usado la API hace poco');
  } finally {
    await new Promise((ok) => server.close(ok));
    rmSync(dir, { recursive: true, force: true });
  }
});
