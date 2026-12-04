import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, createReadStream, existsSync, readFileSync } from 'node:fs';
import { openDb } from '../server/db.js';
import { createVault } from '../server/vault.js';
import { createJarvis } from '../server/jarvis.js';
import { createArchivos } from '../server/archivos.js';
import { rutaFfmpeg } from '../server/diseno/motor.js';
import { huecos, alternar, elegir, leerTipo, leerCaptions, promptTipo, promptCaptions, argsFoto, argsVideoAudio, createRotacion } from '../server/rotacion.js';

describe('Rotación', () => {
  test('30 publicaciones de 7:00 a 22:00, repartidas', () => {
    const h = huecos('07:00', '22:00', 30);
    assert.equal(h.length, 30);
    assert.equal(h[0], '07:00');
    assert.equal(h[29], '22:00');
    assert.equal(new Set(h).size, 30);
    assert.deepEqual(h.slice(0, 3), ['07:00', '07:31', '08:02']);
    assert.deepEqual(huecos('10:00', '20:00', 3), ['10:00', '15:00', '20:00']);
    assert.throws(() => huecos('22:00', '07:00', 30), /antes de acabar/);
  });

  test('alterna los tipos: nunca dos del mismo seguidos si se puede', () => {
    const items = [...Array(6)].map((_, i) => ({ id: i, tipo: 'exito' })).concat([...Array(5)].map((_, i) => ({ id: 10 + i, tipo: 'cta' })), [...Array(4)].map((_, i) => ({ id: 20 + i, tipo: 'personal' })));
    const o = alternar(items, '2026-12-05');
    assert.equal(o.length, 15);
    for (let i = 1; i < o.length; i++) assert.notEqual(o[i].tipo, o[i - 1].tipo, `posición ${i}`);
    assert.notDeepEqual(o.map((x) => x.id), alternar(items, '2026-12-06').map((x) => x.id), 'otro día, otro orden');
    assert.deepEqual(o.map((x) => x.id), alternar(items, '2026-12-05').map((x) => x.id), 'el mismo día, el mismo orden');
  });

  test('qué sale: lo nuevo, lo pendiente, TODO lo de ayer y, si falta, lo que lleva más sin salir', () => {
    const f = (id, o = {}) => ({ id, tipo: 'exito', veces: 1, ultima: '2026-12-01', pendiente: false, activa: true, ...o });
    const fondo = [f(1, { veces: 0 }), f(2, { veces: 0 }), f(3, { pendiente: true, ultima: '2026-12-02' }), f(4, { ultima: '2026-12-04' }), f(5, { ultima: '2026-12-04' }), f(6, { ultima: '2026-11-20' }), f(7, { ultima: '2026-12-03' }), f(8, { tipo: null }), f(9, { activa: false })];
    const a = elegir({ fondo, ayer: [4, 5], n: 7 });
    assert.deepEqual(a.elegidos.map((x) => x.id), [1, 2, 3, 4, 5, 6, 7], 'nuevos, pendiente, los de ayer y luego los más antiguos');
    assert.deepEqual(a.pendientes, []);
    const b = elegir({ fondo, ayer: [4, 5], n: 3 });
    assert.deepEqual(b.elegidos.map((x) => x.id), [1, 2, 3]);
    assert.deepEqual(b.pendientes, [4, 5], 'lo de ayer que no cabe sale el día siguiente');
  });

  test('lo que pide a JARVIS y cómo lo lee', () => {
    assert.match(promptTipo({ fotos: ['/x/a.jpg'] }), /grabado:.*hablando a cámara[\s\S]*testimonio[\s\S]*exito[\s\S]*reflexion[\s\S]*personal[\s\S]*cta/);
    assert.deepEqual(leerTipo('ok {"tipo":"exito","descripcion":"Un pago de 3.500 €"}'), { tipo: 'exito', descripcion: 'Un pago de 3.500 €' });
    assert.equal(leerTipo('{"tipo":"otro"}'), null);
    const pc = promptCaptions([{ tipo: 'cta', descripcion: 'Comenta TALLER' }]);
    assert.match(pc, /SIN llamada a la acción/);
    assert.match(pc, /nunca inventes cifras/);
    assert.deepEqual(leerCaptions('{"captions":["Uno (relleno)","Dos"]}', 2), ['Uno', 'Dos']);
    assert.equal(leerCaptions('{"captions":["Uno"]}', 2), null);
  });

  test('ffmpeg: foto a vídeo con audio y vídeo con el audio del banco sin recomprimir', () => {
    const a = argsFoto({ foto: 'f.jpg', audio: 'a.mp3', segundos: 7, salida: 'o.mp4' });
    assert.ok(a.includes('-loop') && a.includes('-stream_loop'));
    assert.match(a[a.indexOf('-filter_complex') + 1], /afade=t=out:st=6\.4/);
    const sin = argsFoto({ foto: 'f.jpg', audio: null, segundos: 7, salida: 'o.mp4' });
    assert.ok(sin.includes('anullsrc=r=48000:cl=stereo'), 'sin audio: silencio');
    const v = argsVideoAudio({ video: 'v.mp4', audio: 'a.mp3', duracion: 10, salida: 'o.mp4' });
    assert.equal(v[v.indexOf('-c:v') + 1], 'copy');
    assert.ok(v.includes('0:v:0') && v.includes('-shortest'));
  });

  test('de punta a punta: entra de la biblioteca y de las stories, se planifica con audio y cierre, y se republica todo', { timeout: 240_000 }, async () => {
    const ff = await rutaFfmpeg();
    const dir = mkdtempSync(path.join(os.tmpdir(), 'jarvis-rotacion-'));
    try {
      const db = openDb(':memory:');
      const jarvis = createJarvis({ db, vault: createVault(path.join(dir, 'V')) });
      const archivos = createArchivos({ dir: path.join(dir, 'contenido') });
      const hacer = (nombre, args) => { const r = path.join(dir, nombre); assert.equal(spawnSync(ff, ['-v', 'error', '-y', ...args, r]).status, 0, nombre); return r; };
      const foto = hacer('exito.jpg', ['-f', 'lavfi', '-i', 'testsrc=size=1080x1920', '-frames:v', '1']);
      const hablando = hacer('hablando.mp4', ['-f', 'lavfi', '-i', 'testsrc=size=720x1280:rate=30:duration=4', '-f', 'lavfi', '-i', 'sine=frequency=300:duration=4', '-shortest', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac']);
      const viaje = hacer('viaje.mp4', ['-f', 'lavfi', '-i', 'testsrc2=size=720x1280:rate=30:duration=5', '-c:v', 'libx264', '-preset', 'ultrafast']);
      const dirAudios = path.join(dir, 'audios');
      const guardar = (r, nombre, mime) => archivos.guardar(createReadStream(r), { nombre, mime });
      const p1 = jarvis.crearPieza({ titulo: 'Pago', estado: 'listo', archivos: [await guardar(foto, 'exito.jpg', 'image/jpeg')] });
      const p2 = jarvis.crearPieza({ titulo: 'Hablando', estado: 'listo', archivos: [await guardar(hablando, 'hablando.mp4', 'video/mp4')] });
      const p3 = jarvis.crearPieza({ titulo: 'Viaje', estado: 'listo', archivos: [await guardar(viaje, 'viaje.mp4', 'video/mp4')] });

      let ahora = new Date('2026-12-04T23:05:00');
      const marcadas = [];
      const pedidos = [];
      const redactar = async ({ prompt }) => {
        pedidos.push(prompt);
        if (/herramienta Read/.test(prompt)) {
          for (const f of prompt.match(/\S+\.(?:jpg|jpeg|png)/g)) assert.ok(existsSync(f), 'la imagen existe mientras JARVIS la mira');
          return '{"tipo":"reflexion","descripcion":"Una frase sobre constancia"}';
        }
        const n = Number(prompt.match(/para cada uno de estos (\d+) reels/)[1]);
        return JSON.stringify({ captions: [...Array(n)].map((_, i) => `Gancho ${i + 1}`) });
      };
      // Instagram, de mentira: una story de hoy (una foto)
      const storyBytes = readFileSync(foto);
      const instagram = { stories: async () => ({ cuenta: 'yo', stories: [{ id: 'S1', tipo: 'imagen', media_url: 'https://cdn.ejemplo/s1.jpg', fecha: '2026-12-04T19:30:00Z' }] }) };
      const fetchImpl = async (u) => { assert.equal(u, 'https://cdn.ejemplo/s1.jpg'); return new Response(storyBytes); };
      const rot = createRotacion({ db, jarvis, archivos, instagram, fetchImpl, dirAudios, dirRevision: path.join(dir, 'rev'), redactar, publicadorIg: { marcar: (id, si) => marcadas.push([id, si]), estado: () => ({ disponible: true }) }, ahora: () => ahora, esperaMs: 20 });
      const esperar = async (fn) => { for (let i = 0; i < 400 && !fn(); i++) await new Promise((ok) => setTimeout(ok, 50)); assert.ok(fn()); };

      // El banco de audios
      const audio = hacer('musica.m4a', ['-f', 'lavfi', '-i', 'sine=frequency=660:duration=3', '-c:a', 'aac']);
      await rot.subirAudio(createReadStream(audio), 'musica.m4a');
      await assert.rejects(rot.subirAudio(createReadStream(audio), 'nota.txt'), /Sube un audio/);
      assert.deepEqual(rot.audios().map((a) => a.nombre), ['musica.m4a']);
      rot.ponerAjustes({ porDia: 3, desde: '10:00', hasta: '20:00', cierre: 'Comenta «PALABRA» y te lo envío👇🏼' });
      assert.throws(() => rot.ponerAjustes({ porDia: 99 }), /Entre 1 y 50/);

      // Entra lo de la biblioteca con su tipo
      assert.equal(rot.candidatas().length, 3);
      rot.anadirDeBiblioteca({ piezas: [p1.id], tipo: 'exito' });
      rot.anadirDeBiblioteca({ piezas: [p2.id], tipo: 'grabado' });
      rot.anadirDeBiblioteca({ piezas: [p3.id], tipo: 'personal' });
      assert.equal(rot.candidatas().length, 0);

      // Plan de mañana: 3 publicaciones a 10:00, 15:00 y 20:00, alternando tipos, con caption nuevo + cierre
      const r = await rot.planificar('2026-12-05');
      assert.equal(r.programadas, 3, JSON.stringify(r));
      const plan = rot.verPlan('2026-12-05');
      assert.deepEqual(plan.map((x) => x.hora), ['10:00', '15:00', '20:00']);
      assert.equal(new Set(plan.map((x) => x.tipo)).size, 3);
      for (const x of plan) {
        assert.match(x.pieza.caption, /^Gancho \d\n\nComenta «PALABRA» y te lo envío👇🏼$/);
        assert.equal(jarvis.leerPieza(x.pieza.id).fecha, '2026-12-05');
      }
      assert.equal(marcadas.length, 3, 'JARVIS las publica solo');
      const de = (tipo) => plan.find((x) => x.tipo === tipo).pieza.archivo;
      const sonido = (a) => spawnSync(ff, ['-hide_banner', '-i', archivos.ruta(a.path)], { encoding: 'utf8' }).stderr;
      assert.match(sonido(de('exito')), /Duration: 00:00:07/, 'la foto sale como un vídeo de 7 s');
      assert.match(sonido(de('exito')), /Audio: aac/);
      assert.equal(de('grabado').path, jarvis.leerPieza(p2.id).archivos[0].path, 'donde hablas tú: tu vídeo tal cual, sin audio del banco');
      assert.notEqual(de('personal').path, jarvis.leerPieza(p3.id).archivos[0].path);
      assert.match(sonido(de('personal')), /Audio: aac/, 'el vídeo sin voz lleva el audio del banco');
      assert.equal((await rot.planificar('2026-12-05')).yaEstaba, true, 'no se duplica');

      // Por la noche: entra la story del día (a la biblioteca y al fondo), JARVIS la clasifica y se planifica el día siguiente
      rot.ponerAjustes({ activa: true, porDia: 4 });
      ahora = new Date('2026-12-05T23:05:00');
      assert.equal(await rot.revisar(), 'noche');
      const story = rot.fondo().find((f) => f.story_id === 'S1');
      assert.equal(story.tipo, 'reflexion');
      assert.equal(story.descripcion, 'Una frase sobre constancia');
      assert.equal(jarvis.leerPieza(story.pieza_id).carpeta, 'Stories/2026-12-04');
      const manana = rot.verPlan('2026-12-06');
      assert.equal(manana.length, 4);
      assert.deepEqual(new Set(manana.map((x) => x.fondo.id)), new Set(rot.fondo().map((f) => f.id)), 'la story nueva + TODO lo del día anterior');
      assert.equal(await rot.revisar(), null, 'una vez por noche');
      // Con menos piezas que huecos, repartidas por el día
      rot.ponerAjustes({ porDia: 30, desde: '07:00', hasta: '22:00' });
      const r7 = await rot.planificar('2026-12-07');
      assert.equal(r7.programadas, 4);
      assert.deepEqual(rot.verPlan('2026-12-07').map((x) => x.hora), ['07:00', '12:10', '16:50', '22:00']);
      const e = await rot.estado();
      assert.equal(e.fondo.porTipo.reflexion, 1);
      assert.ok(e.registro.some((r) => /2026-12-06: 4 programadas/.test(r.detalle)));
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});
