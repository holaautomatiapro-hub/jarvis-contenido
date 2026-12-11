import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { mkdtempSync, rmSync, createReadStream, writeFileSync } from 'node:fs';
import { openDb } from '../server/db.js';
import { createVault } from '../server/vault.js';
import { createJarvis } from '../server/jarvis.js';
import { createArchivos } from '../server/archivos.js';
import { createMotor } from '../server/motor-reels.js';
import { createPruebas } from '../server/pruebas.js';

test('reels de prueba: los que están en prueba con sus métricas, quitarlos, borrarlos de Instagram y mandar los que elijas', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'jarvis-pruebas-'));
  try {
    const db = openDb(':memory:');
    const jarvis = createJarvis({ db, vault: createVault(path.join(dir, 'V')) });
    const archivos = createArchivos({ dir: path.join(dir, 'contenido') });
    const vid = path.join(dir, 'v.mp4');
    writeFileSync(vid, 'x');
    const video = async (t, extra = {}) => jarvis.crearPieza({ titulo: t, estado: 'listo', archivos: [await archivos.guardar(createReadStream(vid), { nombre: `${t}.mp4`, mime: 'video/mp4' })], ...extra });
    const marcadas = [];
    const publicadorIg = { estado: () => ({ disponible: true }), marcar: (id, si) => marcadas.push([id, si]), publicarAhora: () => {} };
    const borradas = [];
    const instagram = { borrarMedia: async (id) => { borradas.push(id); } };
    const motor = createMotor({ db, jarvis, archivos, publicadorIg, ahora: () => new Date('2026-12-11T08:00:00').getTime() });
    const pruebas = createPruebas({ db, jarvis, instagram, publicadorIg, motor });

    // Uno publicado como prueba (con métricas), uno programado como prueba y dos vídeos libres (y una foto, que no vale)
    const pub = await video('Publicado');
    db.prepare("UPDATE piezas SET ig_prueba = 'manual', ig_estado = 'publicado', ig_media_id = 'm1', ig_permalink = 'https://ig/p/1', ig_publicado_en = ?, fecha = '2026-12-10', hora = '10:00' WHERE id = ?").run(new Date('2026-12-10T10:00:00').toISOString(), pub.id);
    db.prepare("INSERT INTO ig_media (id, views, alcance, likes) VALUES ('m1', 1200, 900, 40)").run();
    const prog = await video('Programado', { fecha: '2026-12-20', hora: '12:00' });
    jarvis.actualizarPieza(prog.id, { ig_prueba: 'automatica' });
    const libre1 = await video('Libre 1');
    const libre2 = await video('Libre 2');
    jarvis.crearPieza({ titulo: 'Foto', estado: 'listo', archivos: [await archivos.guardar(createReadStream(vid), { nombre: 'f.jpg', mime: 'image/jpeg' })] });

    let l = pruebas.listar();
    assert.deepEqual(l.enPrueba.map((x) => x.titulo).sort(), ['Programado', 'Publicado']);
    assert.deepEqual(l.enPrueba.find((x) => x.id === pub.id).metricas.views, 1200);
    assert.deepEqual(l.disponibles.map((x) => x.titulo).sort(), ['Libre 1', 'Libre 2'], 'solo vídeos sin fecha ni publicar');

    // Quitar el programado: vuelve a la biblioteca, sin fecha y sin publicarse solo
    pruebas.quitar(prog.id);
    const q = jarvis.leerPieza(prog.id);
    assert.deepEqual([q.fecha, q.ig_prueba], [null, null]);
    assert.deepEqual(marcadas.at(-1), [prog.id, false]);
    assert.throws(() => pruebas.quitar(pub.id), /bórralo de Instagram/);

    // Borrar el publicado de Instagram: vuelve a la biblioteca como vídeo libre
    await pruebas.eliminar(pub.id);
    assert.deepEqual(borradas, ['m1']);
    const b = jarvis.leerPieza(pub.id);
    assert.deepEqual([b.ig_estado, b.ig_media_id, b.fecha], [null, null, null]);

    // Mandar los elegidos, en el orden en que los eliges
    assert.throws(() => pruebas.programar({ piezas: [] }), /Elige al menos un vídeo/);
    const r = pruebas.programar({ piezas: [libre2.id, libre1.id], prueba: 'manual', porDia: 1, desde: '2026-12-12', horas: ['11:00'] });
    assert.deepEqual([r.n, r.desde, r.hasta], [2, '2026-12-12', '2026-12-13']);
    assert.deepEqual([jarvis.leerPieza(libre2.id).fecha, jarvis.leerPieza(libre1.id).fecha], ['2026-12-12', '2026-12-13']);
    assert.equal(jarvis.leerPieza(libre1.id).ig_prueba, 'manual');
    l = pruebas.listar();
    assert.equal(l.enPrueba.length, 2);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
