import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { Readable } from 'node:stream';
import os from 'node:os';
import path from 'node:path';
import { openDb } from '../server/db.js';
import { createVault } from '../server/vault.js';
import { createJarvis } from '../server/jarvis.js';
import { createLaboratorio } from '../server/laboratorio.js';
import { createAsistente } from '../server/asistente.js';
import { argumentos } from '../server/claude-runner.js';

// Lo que queda del Laboratorio (aparte del Motor): la carpeta de los lead magnets y de las imágenes, las fotos de tu
// cara para Fotos IA y el carril de Claude para esos encargos. Los testimonios y el editor de reels se han quitado.
let dir, lab, jarvis;
const flujo = (txt) => Readable.from([Buffer.from(txt)]);

before(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), 'jarvis-lab-'));
  jarvis = createJarvis({ db: openDb(':memory:'), vault: createVault(path.join(dir, 'V')) });
  lab = createLaboratorio({ dir: path.join(dir, 'Lab'), jarvis, env: { PATH: '/usr/bin' } });
  lab.iniciar();
});
after(() => rmSync(dir, { recursive: true, force: true }));

describe('Laboratorio (lo que queda)', () => {
  test('crea solo sus carpetas y dice si hay Python', () => {
    for (const c of ['leadmagnets', 'imagenes/_referencias', 'imagenes/_mi-cara']) assert.ok(existsSync(path.join(lab.dir, c)), c);
    for (const c of ['crudo', 'testimonios', 'reels', 'clips']) assert.ok(!existsSync(path.join(lab.dir, c)), `ya no crea ${c}/`);
    assert.deepEqual(lab.estado(), { carpeta: lab.dir, python: false });
  });

  test('sube las fotos de tu cara y las referencias, sin pisar; lo demás no', async () => {
    const a = await lab.subir(flujo('jpg'), { tipo: 'cara', nombre: 'frente.jpg' });
    const b = await lab.subir(flujo('jpg'), { tipo: 'cara', nombre: 'frente.jpg' });
    assert.deepEqual([a.ruta, b.ruta], ['imagenes/_mi-cara/frente.jpg', 'imagenes/_mi-cara/frente-2.jpg']);
    assert.equal((await lab.subir(flujo('mp4'), { tipo: 'referencia', nombre: 'ref.mp4' })).ruta, 'imagenes/_referencias/ref.mp4');
    await assert.rejects(lab.subir(flujo('x'), { tipo: 'cara', nombre: 'a.mp4' }), /Sube fotos/);
    for (const tipo of ['entrevista', 'video', 'foto', 'logo']) await assert.rejects(lab.subir(flujo('x'), { tipo, nombre: 'a.mp4' }), /Tipo de archivo no válido/);
    await assert.rejects(lab.subir(flujo(''), { tipo: 'cara', nombre: 'vacia.jpg' }), /vacío/);
  });

  test('solo se sirven y se borran archivos de sus carpetas', () => {
    mkdirSync(path.join(lab.dir, 'leadmagnets', 'guia'), { recursive: true });
    writeFileSync(path.join(lab.dir, 'leadmagnets', 'guia', 'index.html'), '<h1>Guía</h1>');
    assert.equal(lab.archivo('leadmagnets/guia/index.html').mime, 'text/html; charset=utf-8');
    assert.equal(lab.archivo('imagenes/_mi-cara/frente.jpg').mime, 'image/jpeg');
    assert.throws(() => lab.archivo('../V/secreto.md'), /fuera/);
    assert.throws(() => lab.archivo('.venv/bin/python'), /no permitida/);
    assert.throws(() => lab.archivo('reels/x.mp4'), /no permitida/);
    assert.throws(() => lab.borrar('leadmagnets/guia/index.html'), /no se puede borrar/);
    assert.deepEqual(lab.borrar('imagenes/_mi-cara/frente-2.jpg'), { ok: true });
    assert.ok(!existsSync(path.join(lab.dir, 'imagenes', '_mi-cara', 'frente-2.jpg')));
  });

  test('entorno de Claude: su carpeta, sin plugin y Bash solo para lo necesario', () => {
    const e = lab.entorno();
    assert.equal(e.cwd, lab.dir);
    assert.deepEqual(e.pluginDirs, []);
    assert.ok(e.herramientasExtra.includes('Bash(node:*)') && e.herramientasExtra.includes('mcp__higgsfield'));
    assert.ok(!e.herramientasExtra.some((h) => /rm|curl|pip|sudo/.test(h)));
    assert.doesNotMatch(e.sistema, /testimonios|reel\.py/);
    assert.match(e.sistema, /Contenido → Lead magnets/);
    const args = argumentos({ herramientasExtra: e.herramientasExtra, pluginDirs: e.pluginDirs });
    assert.ok(!args.includes('--disallowedTools'), 'con permisos de Bash no se prohíbe Bash entero');
    assert.ok(!args.includes('--plugin-dir'));
    assert.ok(argumentos({}).includes('--disallowedTools'), 'el resto de JARVIS sigue sin Bash');
    const conEsfuerzo = argumentos({ esfuerzo: 'high' });
    assert.equal(conEsfuerzo[conEsfuerzo.indexOf('--effort') + 1], 'high');
    assert.ok(!argumentos({}).includes('--effort'), 'sin esfuerzo, no se pasa la opción');
  });

  test('el Laboratorio va en su propio carril: no bloquea al resto de JARVIS', () => {
    const corriendo = [];
    const asistente = createAsistente({
      db: openDb(':memory:'), jarvis, vaultPath: path.join(dir, 'V'),
      entornos: { laboratorio: () => ({ cwd: lab.dir, env: { X: '1' }, pluginDirs: [], herramientasExtra: ['Bash(node:*)'], sistema: 'extra' }) },
      ejecutarImpl: (o) => { corriendo.push(o); return { cancelar: () => {}, terminado: new Promise(() => {}) }; },
    });
    asistente.preguntar({ conversacion: 'laboratorio', texto: 'haz el lead magnet' });
    assert.equal(corriendo[0].cwd, lab.dir);
    assert.match(corriendo[0].sistema, /LABORATORIO[\s\S]*extra/);
    assert.equal(asistente.estado({ conversacion: 'laboratorio' }).ocupadoAqui, true);
    assert.equal(asistente.estado().ocupado, false, 'el carril principal sigue libre');
    asistente.preguntar({ conversacion: 'principal', texto: 'hola' });
    assert.equal(corriendo[1].cwd, path.join(dir, 'V'));
    assert.throws(() => asistente.preguntar({ conversacion: 'laboratorio', texto: 'otra' }), /Laboratorio está terminando/);
  });
});
