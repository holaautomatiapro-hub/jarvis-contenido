import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, createReadStream, readFileSync } from 'node:fs';
import { openDb, ajustes } from '../server/db.js';
import { createVault } from '../server/vault.js';
import { createJarvis } from '../server/jarvis.js';
import { createArchivos } from '../server/archivos.js';
import { rutaFfmpeg } from '../server/diseno/motor.js';
import { createFrases, leerFrases, promptFrases } from '../server/frases.js';
import { htmlFrase, parrafos } from '../web/src/lib/frase.js';

test('frases: los párrafos y lo que devuelve JARVIS', () => {
  assert.deepEqual(parrafos('Uno\ncon salto.\n\nDos.'), ['Uno con salto.', 'Dos.']);
  assert.deepEqual(leerFrases('bla {"frases":[["A.","B."],["C."]]} bla'), ['A.\n\nB.', 'C.']);
  assert.equal(leerFrases('nada'), null);
  assert.match(promptFrases({ transcripcion: 'hola', n: 3, evitar: ['Ya está'] }), /Saca 3 frases[\s\S]*Ya está/);
  const h = htmlFrase({ plantilla: { nombre: 'A <b>', usuario: '@a' }, texto: 'Uno.\n\nDos.' });
  assert.ok(h.includes('A &lt;b&gt;') && h.includes('<p>Uno.</p><p>Dos.</p>'), 'escapa el texto y separa los párrafos');
});

test('frases: plantilla, validar (hace la imagen), sacar de un vídeo, al Loop Engine y como reel de prueba', { timeout: 120_000 }, async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'jarvis-frases-'));
  try {
    const db = openDb(':memory:');
    const jarvis = createJarvis({ db, vault: createVault(path.join(dir, 'V')) });
    const archivos = createArchivos({ dir: path.join(dir, 'contenido') });
    const ff = await rutaFfmpeg();
    const jpg = path.join(dir, 'av.jpg');
    spawnSync(ff, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=red:s=200x200', '-frames:v', '1', jpg]);
    const avatar = await archivos.guardar(createReadStream(jpg), { nombre: 'av.jpg', mime: 'image/jpeg' });
    const programadas = [];
    const enEngine = [];
    const motor = { palabras: () => ({ palabras: [[0, 1, 'Las'], [1, 2, 'personas'], [2, 3, 'compran']] }), firma: () => ({ quien: 'Jose', cierre: 'Comenta YA' }), programarPruebas: (o) => { programadas.push(o); return { n: o.piezas.length }; } };
    const rotacion = { anadirDeBiblioteca: (o) => { enEngine.push(o); return { anadidas: o.piezas.length }; }, audios: () => [], config: () => ({ segundosFoto: 2 }) };
    let pedido = '';
    const redactar = async ({ prompt }) => { pedido = prompt; return '{"frases":[["Primera idea.","Remate."],["Segunda idea."]]}'; };
    const frases = createFrases({ db, jarvis, archivos, aj: ajustes(db), motor, rotacion, redactar });

    assert.throws(() => frases.ponerPlantilla({ nombre: '' }), /Escribe el nombre/);
    assert.throws(() => frases.ponerPlantilla({ avatar: { path: 'x/nada.jpg', mime: 'image/jpeg' } }), /imagen subida/);
    const pl = frases.ponerPlantilla({ nombre: 'Jose', usuario: '@jose', avatar });
    assert.deepEqual([pl.nombre, pl.usuario, pl.avatar.path], ['Jose', '@jose', avatar.path]);

    // Una escrita a mano y validarla: JARVIS hace la imagen 1080×1350 y la deja en la biblioteca con su caption
    assert.throws(() => frases.crear({ texto: '  ' }), /Escribe la frase/);
    const f = frases.crear({ texto: 'Lo que te diferencia es tu forma de ser.\n\nLas personas compran personas.' });
    await assert.rejects(() => frases.aPrueba({ ids: [f.id] }), /Primero valida/);
    const r = await frases.aprobar({ ids: [f.id] });
    assert.equal(r.hechas, 1);
    const hecha = frases.listar().frases.find((x) => x.id === f.id);
    assert.equal(hecha.estado, 'hecha');
    const png = readFileSync(archivos.ruta(hecha.imagen.archivo.path));
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1080, 1350], 'una imagen 1080×1350');
    const pz = jarvis.leerPieza(hecha.imagen.id);
    assert.equal(pz.caption, 'Lo que te diferencia es tu forma de ser.\n\nLas personas compran personas.\n\nComenta YA');

    // Al Loop Engine, y como reel de prueba: la imagen se convierte en un reel corto (vídeo) y ese es el que se programa
    frases.alEngine({ ids: [f.id] });
    assert.deepEqual(enEngine, [{ piezas: [hecha.imagen.id] }]);
    await frases.aPrueba({ ids: [f.id], prueba: 'manual', cuando: 'ahora' });
    const conReel = frases.listar().frases.find((x) => x.id === f.id);
    assert.equal(conReel.video.archivo.mime, 'video/mp4');
    assert.deepEqual(programadas.at(-1), { prueba: 'manual', cuando: 'ahora', piezas: [conReel.video.id] });
    const info = spawnSync(ff, ['-i', archivos.ruta(conReel.video.archivo.path)], { encoding: 'utf8' }).stderr;
    assert.match(info, /1080x1920/, 'el reel, vertical');

    // Editarla después: vuelve a borrador y la imagen que no ha salido se quita
    frases.editar(f.id, { texto: 'Otra cosa.' });
    assert.equal(frases.listar().frases.find((x) => x.id === f.id).estado, 'borrador');
    assert.throws(() => jarvis.leerPieza(hecha.imagen.id));

    // Sacarlas de un vídeo del Laboratorio (en segundo plano)
    frases.sacarDeVideo(7, { n: 2 });
    for (let i = 0; i < 50 && frases.listar().sacando.length; i++) await new Promise((ok) => setTimeout(ok, 20));
    assert.match(pedido, /Las personas compran/);
    assert.deepEqual(frases.listar({ proyecto: 7 }).frases.map((x) => x.texto).sort(), ['Primera idea.\n\nRemate.', 'Segunda idea.']);
    frases.borrar(f.id);
    assert.equal(frases.listar().frases.length, 2);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
