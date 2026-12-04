import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { openDb } from '../server/db.js';
import { createVault, ensureVault } from '../server/vault.js';
import { createJarvis } from '../server/jarvis.js';
import { getConfig } from '../server/config.js';
import { buildServer } from '../mcp/jarvis-mcp.js';
import { SKILLS } from '../skills/catalogo.js';

// Un solo chat: el MCP le pasa al Laboratorio del dashboard los testimonios, reels, clips y lead magnets
let dir, jarvis, c, llamadas;
const eventos = [];
before(async () => {
  dir = mkdtempSync(path.join(os.tmpdir(), 'jarvis-chat-'));
  const cfg = getConfig({});
  ensureVault(path.join(dir, 'V'), cfg.templateDir, cfg.mcpScript);
  jarvis = createJarvis({ db: openDb(':memory:'), vault: createVault(path.join(dir, 'V')) });
  llamadas = [];
  // El dashboard, de mentira
  const servidor = async (metodo, ruta, body) => {
    llamadas.push({ metodo, ruta, body });
    if (ruta === '/api/laboratorio') return { carpeta: '/lab', python: true, trabajando: true };
    if (ruta === '/api/laboratorio/leadmagnets') return { leadmagnets: [{ slug: 'guia', titulo: 'Guía', tipo: 'guia', listo: true }] };
    if (ruta === '/api/laboratorio/imagenes') return { trabajos: [] };
    if (ruta.startsWith('/api/jarvis/estado')) return { ocupadoAqui: true, eventos };
    return { ok: true };
  };
  const subir = async (ruta, o) => { llamadas.push({ subir: ruta, ...o }); return { ruta: 'imagenes/_referencias/x.jpg' }; };
  const [a, b] = InMemoryTransport.createLinkedPair();
  await buildServer(jarvis, { laboratorio: { servidor, subir } }).connect(a);
  c = new Client({ name: 't', version: '1' });
  await c.connect(b);
});
after(() => rmSync(dir, { recursive: true, force: true }));
const llamar = async (name, args = {}) => JSON.parse((await c.callTool({ name, arguments: args })).content[0].text);

describe('chat único', () => {
  test('el estado del Laboratorio: lead magnets, imágenes y si está trabajando', async () => {
    const e = await llamar('laboratorio_estado');
    assert.equal(e.trabajando, true);
    assert.equal(e.leadmagnets[0].slug, 'guia');
    assert.deepEqual(e.imagenes, []);
    assert.equal(e.testimonios, undefined, 'los testimonios se han quitado');
  });

  test('encargar, subir una referencia, unir el lead magnet y exportar un diseño van al dashboard', async () => {
    await llamar('laboratorio_encargar', { tipo: 'leadmagnet', datos: { titulo: 'Guía', tipo: 'guia' } });
    assert.deepEqual(llamadas.at(-1), { metodo: 'POST', ruta: '/api/laboratorio/empezar', body: { tipo: 'leadmagnet', datos: { titulo: 'Guía', tipo: 'guia' } } });
    assert.ok((await c.callTool({ name: 'laboratorio_encargar', arguments: { tipo: 'reel', datos: {} } })).isError, 'el editor de reels se ha quitado');
    assert.equal((await llamar('laboratorio_subir', { ruta_local: '/tmp/x.jpg' })).ruta, 'imagenes/_referencias/x.jpg');
    assert.deepEqual(llamadas.at(-1), { subir: '/tmp/x.jpg', tipo: 'referencia' });
    const nombres = (await c.listTools()).tools.map((t) => t.name);
    assert.ok(!nombres.includes('laboratorio_a_biblioteca'));
    await llamar('asignar_leadmagnet', { slug: 'guia', pieza: 3 });
    assert.deepEqual(llamadas.at(-1), { metodo: 'PUT', ruta: '/api/laboratorio/leadmagnets/guia/pieza', body: { pieza: 3 } });
    await llamar('exportar_diseno', { id: 5 });
    assert.deepEqual(llamadas.at(-1), { metodo: 'POST', ruta: '/api/disenos/5/exportar', body: { tipo: 'jpg' } });
  });

  test('lo que enseña el Laboratorio se lee por turnos y la respuesta de la persona se le pasa tal cual', async () => {
    eventos.push(
      { id: 1, tipo: 'pregunta', texto: 'Haz el checklist' },
      { id: 1, tipo: 'texto', texto: 'Índice: 1) Antes… ' },
      { id: 1, tipo: 'texto', texto: '¿Te vale?' },
      { id: 1, tipo: 'fin', texto: 'Índice: 1) Antes… ¿Te vale?' },
    );
    const r = await llamar('laboratorio_chat');
    assert.equal(r.trabajando, true);
    assert.deepEqual(r.turnos, [{ pedido: 'Haz el checklist', respuesta: 'Índice: 1) Antes… ¿Te vale?', estado: 'terminado' }]);
    await llamar('laboratorio_responder', { texto: 'Sí, adelante' });
    assert.deepEqual(llamadas.at(-1), { metodo: 'POST', ruta: '/api/jarvis/preguntar', body: { conversacion: 'laboratorio', texto: 'Sí, adelante' } });
  });

  test('hay una skill de flujo completo para cada trabajo y usan las herramientas reales', () => {
    const flujos = SKILLS.filter((s) => s.c === 'flujos').map((s) => s.n).sort();
    assert.deepEqual(flujos, ['flujo-carrusel-stories', 'flujo-lead-magnet', 'flujo-replicar']);
    const texto = (n) => SKILLS.find((s) => s.n === n).p.join(' ');
    assert.match(texto('flujo-carrusel-stories'), /exportar_diseno/);
    assert.match(texto('flujo-lead-magnet'), /laboratorio_responder/);
    assert.match(texto('flujo-lead-magnet'), /asignar_leadmagnet/);
    assert.doesNotMatch(SKILLS.map((s) => s.p.join(' ')).join(' '), /laboratorio_a_biblioteca|flujo-testimonio|flujo-reel|flujo-clips/);
  });
});
