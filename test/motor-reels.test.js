import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, createReadStream } from 'node:fs';
import { openDb } from '../server/db.js';
import { createVault } from '../server/vault.js';
import { createJarvis } from '../server/jarvis.js';
import { createArchivos } from '../server/archivos.js';
import { rutaFfmpeg } from '../server/diseno/motor.js';
import { frases, montarCuerpos, tramos, planCola, argsRender, createMotor } from '../server/motor-reels.js';

// Un guion de 6 frases (la última, la llamada a la acción), con el tiempo de cada palabra
const PALABRAS = [
  [0.0, 0.4, 'Hoy'], [0.4, 0.8, 'te'], [0.8, 1.2, 'cuento'], [1.2, 1.6, 'algo.'],
  [2.0, 2.5, 'Primero'], [2.5, 3.0, 'esto.'],
  [3.3, 3.8, 'Segundo'], [3.8, 4.3, 'aquello.'],
  [4.6, 5.0, 'Tercero'], [5.0, 5.5, 'lo'], [5.5, 6.0, 'otro.'],
  [6.3, 6.8, 'Resultado:'], [6.8, 7.4, 'funciona.'],
  [8.6, 9.0, 'Comenta'], [9.0, 9.5, 'GUÍA'], // pausa larga antes: frase nueva
];

describe('Motor de reels', () => {
  test('parte el guion en frases por puntos y pausas', () => {
    const f = frases(PALABRAS);
    assert.deepEqual(f.map((x) => x.texto), ['Hoy te cuento algo.', 'Primero esto.', 'Segundo aquello.', 'Tercero lo otro.', 'Resultado: funciona.', 'Comenta GUÍA']);
    assert.deepEqual([f[0].inicio, f[0].fin], [0, 1.6]);
  });

  test('los 5 cuerpos, siempre con la llamada a la acción al final', () => {
    const f = frases(PALABRAS);
    const c = Object.fromEntries(montarCuerpos(f, [5]).map((x) => [x.id, x.bloques]));
    assert.deepEqual(c.entero, [0, 1, 2, 3, 4, 5]);
    assert.deepEqual(c.grano, [1, 2, 3, 4, 5], 'sin la introducción');
    assert.deepEqual(c.resultado, [4, 0, 1, 2, 3, 5], 'la conclusión primero');
    assert.deepEqual(c.mitad, [0, 1, 2, 5]);
    assert.deepEqual(c.corto, [0, 1, 4, 5], 'el arranque y la conclusión');
    // Un guion muy corto: los montajes que salen iguales se marcan y no se usan
    const corto = montarCuerpos(frases([[0, 1, 'Hola.'], [1.2, 2, 'Comenta.']]), [1]);
    assert.equal(corto.filter((x) => !x.igualQue).length, 1);
  });

  test('los trozos de vídeo: las frases seguidas van juntas, con un poco de margen', () => {
    const f = frases(PALABRAS);
    assert.deepEqual(tramos(f, [0, 1, 2]), [[0, 1.75], [1.92, 3.15], [3.22, 4.45]], 'con pausa entre frases, se corta');
    const seguidas = frases([[0, 1, 'Uno.'], [1.1, 2, 'Dos.'], [2.1, 3, 'Tres.']]);
    assert.deepEqual(tramos(seguidas, [0, 1, 2]), [[0, 3.15]], 'sin pausa, un solo trozo');
    assert.deepEqual(tramos(f, [4, 0, 5]), [[6.22, 7.55], [0, 1.75], [8.52, 9.65]]);
  });

  test('la cola: tantas al día como digas, sin pisar horas ocupadas', () => {
    const plan = planCola({ pendientes: [1, 2, 3, 4, 5], ocupados: new Map([['2026-12-02', new Set(['10:00'])]]), desde: '2026-12-02', porDia: 2, horas: ['10:00', '20:00', '13:00'] });
    assert.deepEqual(plan, [
      { id: 1, fecha: '2026-12-02', hora: '13:00' },
      { id: 2, fecha: '2026-12-03', hora: '10:00' }, { id: 3, fecha: '2026-12-03', hora: '13:00' },
      { id: 4, fecha: '2026-12-04', hora: '10:00' }, { id: 5, fecha: '2026-12-04', hora: '13:00' },
    ]);
  });

  test('los argumentos de ffmpeg: hook sin sonido, cuerpo en varios trozos', () => {
    const a = argsRender({ hook: { ruta: 'h.mp4', audio: false, duracion: 2 }, cuerpo: { ruta: 'c.mp4', audio: true }, trozos: [[1, 2], [5, 6]], salida: 'o.mp4' });
    const f = a[a.indexOf('-filter_complex') + 1];
    assert.match(f, /anullsrc=r=48000:cl=stereo,atrim=0:2\.000\[ha\]/);
    assert.match(f, /split=2\[cv0\]\[cv1\]/);
    assert.match(f, /\[hv\]\[ha\]\[v0\]\[a0\]\[v1\]\[a1\]concat=n=3:v=1:a=1\[v\]\[a\]/);
  });

  test('de punta a punta: transcribe, monta hooks × cuerpos con ffmpeg, aprueba y programa como reels de prueba', { timeout: 180_000 }, async () => {
    const ff = await rutaFfmpeg();
    const dir = mkdtempSync(path.join(os.tmpdir(), 'jarvis-motor-'));
    try {
      const db = openDb(':memory:');
      const jarvis = createJarvis({ db, vault: createVault(path.join(dir, 'V')) });
      const archivos = createArchivos({ dir: path.join(dir, 'contenido') });
      // Vídeos de prueba: el cuerpo (10 s, horizontal) y dos hooks (1 s, vertical; uno sin sonido)
      const hacer = (nombre, args) => { const r = path.join(dir, nombre); assert.equal(spawnSync(ff, ['-v', 'error', '-y', ...args, r]).status, 0); return r; };
      const guardar = (ruta, nombre) => archivos.guardar(createReadStream(ruta), { nombre, mime: 'video/mp4' });
      const bruto = await guardar(hacer('c.mp4', ['-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=30:duration=10', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=10', '-shortest', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac']), 'cuerpo.mp4');
      const h1 = await guardar(hacer('h1.mp4', ['-f', 'lavfi', '-i', 'testsrc=size=180x320:rate=30:duration=1', '-f', 'lavfi', '-i', 'sine=frequency=880:duration=1', '-shortest', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac']), 'hook1.mp4');
      const h2 = await guardar(hacer('h2.mp4', ['-f', 'lavfi', '-i', 'testsrc=size=180x320:rate=30:duration=1', '-c:v', 'libx264', '-preset', 'ultrafast']), 'hook2.mp4');

      let cambios = 0;
      const marcadas = [];
      const publicadorIg = { marcar: (id, si) => { marcadas.push([id, si]); }, estado: () => ({ disponible: true }) };
      const motor = createMotor({ db, jarvis, archivos, publicadorIg, env: { ELEVENLABS_API_KEY: 'x' }, transcribirImpl: async (_b, { alPalabras }) => { alPalabras(PALABRAS); return ''; }, ahora: () => Date.parse('2026-12-01T10:00:00Z'), alCambiar: () => { cambios++; } });
      const esperar = async (fn) => { for (let i = 0; i < 600 && !fn(); i++) await new Promise((ok) => setTimeout(ok, 100)); assert.ok(fn(), 'se ha quedado a medias'); };

      const p = motor.crear({ nombre: 'Guion trials' });
      motor.actualizar(p.id, { bruto, hooks: [h1, h2], caption: 'Comenta GUÍA y te la paso', cuerpos: ['entero', 'grano', 'resultado'] });
      motor.transcribir(p.id);
      await esperar(() => motor.proyecto(p.id).estado === 'listo');
      const listo = motor.proyecto(p.id);
      assert.equal(listo.frases.length, 6);
      assert.deepEqual(listo.cta, [5]);
      assert.equal(listo.total, 6, '2 hooks × 3 cuerpos');
      assert.equal(listo.nuevas, 6);

      motor.crearVersiones(p.id);
      await esperar(() => !motor.proyecto(p.id).trabajando);
      const vs = motor.proyecto(p.id).versiones;
      assert.equal(vs.length, 6);
      assert.deepEqual(vs.map((v) => v.estado), Array(6).fill('lista'), vs.map((v) => v.error).join(' | '));
      const pz = jarvis.leerPieza(vs[0].pieza.id);
      assert.equal(pz.estado, 'editar');
      assert.equal(pz.carpeta, 'Motor/Guion trials');
      assert.equal(pz.caption, 'Comenta GUÍA y te la paso');
      assert.match(pz.titulo, /Guion trials · Hook 1 · Entero/);
      // El vídeo: 1080×1920 y dura el hook (1 s) + el cuerpo entero sin pausas (~8,6 s)
      const info = spawnSync(ff, ['-hide_banner', '-i', archivos.ruta(pz.archivos[0].path)], { encoding: 'utf8' }).stderr;
      assert.match(info, /1080x1920/);
      const [, m, s] = info.match(/Duration: 00:(\d+):(\d+\.\d+)/);
      assert.ok(Math.abs(Number(m) * 60 + Number(s) - 9.6) < 0.5, info.match(/Duration[^,]*/)[0]);
      assert.ok(cambios > 0);

      assert.equal(motor.proyecto(p.id).nuevas, 0);
      // No se repiten las que ya están
      assert.throws(() => motor.crearVersiones(p.id), /ya están creadas/);
      // Descartar una (se borra de Contenido) y aprobar el resto
      motor.descartar(vs[1].id);
      assert.throws(() => jarvis.leerPieza(vs[1].pieza.id), /no existe/);
      assert.equal(motor.aprobarTodas(p.id).aprobadas, 5);
      assert.equal(jarvis.leerPieza(vs[0].pieza.id).estado, 'listo');

      // La cola: 2 al día desde mañana, como reels de prueba que publica JARVIS solo
      motor.ponerCola({ porDia: 2, horas: ['11:00', '19:00'], prueba: 'manual', publicar: true });
      const r = motor.programar();
      assert.deepEqual([r.programadas, r.desde, r.hasta], [5, '2026-12-02', '2026-12-04']);
      const prog = jarvis.leerPieza(vs[0].pieza.id);
      assert.deepEqual([prog.fecha, prog.hora, prog.ig_prueba], ['2026-12-02', '11:00', 'manual']);
      assert.equal(marcadas.length, 5);
      const c = motor.resumenCola();
      assert.deepEqual([c.enCola, c.programadas, c.hasta, c.diasCubiertos], [0, 5, '2026-12-04', 3]);
      assert.equal(c.dias['2026-12-02'].programadas, 2);
      assert.throws(() => motor.programar(), /No hay versiones aprobadas sin fecha/);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});
