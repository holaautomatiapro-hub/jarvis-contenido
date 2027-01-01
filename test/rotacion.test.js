import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, createReadStream, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { openDb } from '../server/db.js';
import { createVault } from '../server/vault.js';
import { createJarvis } from '../server/jarvis.js';
import { createArchivos } from '../server/archivos.js';
import { rutaFfmpeg } from '../server/diseno/motor.js';
import { encajar, personaDelTitulo, porTipos, tipoDe, huecos, alternar, elegir, agrupar, mezclar, esCliente, leerClientes, promptClientes, ordenClientes, clavePersona, leerCaptions, promptCaptions, captionDeCliente, unirCaption, argsFoto, argsVideoAudio, createRotacion, resumenPanel, rendimiento, valorFranjas, colocar } from '../server/rotacion.js';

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

  test('el caption de un cliente: el mismo nombre sin mirar tildes; si no, el único cuyo nombre va dentro', () => {
    const l = [{ nombre: 'Rober', caption: 'De Rober' }, { nombre: 'Ana López', caption: 'De Ana' }, { nombre: 'Ana Ruiz', caption: 'De la otra Ana' }];
    assert.equal(captionDeCliente('rober garcía', l), 'De Rober');
    assert.equal(captionDeCliente('Ána López', l), 'De Ana');
    assert.equal(captionDeCliente('Ana', l), null, 'dos Anas: no se adivina');
    assert.equal(captionDeCliente('Roberto', l), null, 'tiene que ser la palabra entera');
    assert.equal(captionDeCliente(null, l), null);
    assert.equal(unirCaption('Hola', 'Comenta YA'), 'Hola\n\nComenta YA');
    assert.equal(unirCaption('Hola\n\nComenta ya', 'Comenta YA'), 'Hola\n\nComenta ya', 'si ya lleva el cierre, no se repite');
    assert.equal(unirCaption('', ''), null);
  });

  test('alterna los tipos: nunca dos del mismo seguidos si se puede', () => {
    const items = [...Array(6)].map((_, i) => ({ id: i, tipo: 'exito' })).concat([...Array(5)].map((_, i) => ({ id: 10 + i, tipo: 'cta' })), [...Array(4)].map((_, i) => ({ id: 20 + i, tipo: 'personal' })));
    const o = alternar(items, '2026-12-05');
    assert.equal(o.length, 15);
    for (let i = 1; i < o.length; i++) assert.notEqual(o[i].tipo, o[i - 1].tipo, `posición ${i}`);
    assert.notDeepEqual(o.map((x) => x.id), alternar(items, '2026-12-06').map((x) => x.id), 'otro día, otro orden');
    assert.deepEqual(o.map((x) => x.id), alternar(items, '2026-12-05').map((x) => x.id), 'el mismo día, el mismo orden');
  });

  test('qué sale: lo que aún no ha salido, las stories nuevas y, para llenar, lo publicado más antiguo (no lo de ayer)', () => {
    const f = (id, o = {}) => ({ id, tipo: 'exito', veces: 1, ultima: '2026-12-01', pendiente: false, activa: true, ...o });
    const fondo = [f(1, { veces: 0 }), f(2, { veces: 0, story_id: 'S2' }), f(3, { veces: 0, pendiente: true }), f(4, { ultima: '2026-12-04' }), f(5, { ultima: '2026-12-04' }), f(6, { ultima: '2026-11-20' }), f(7, { ultima: '2026-12-03' }), f(8, { tipo: null, ultima: '2026-12-02' }), f(9, { activa: false })];
    const a = elegir({ fondo, n: 6 });
    assert.deepEqual(a.elegidos.map((x) => x.id), [3, 1, 2, 8, 6, 7], 'lo que esperaba hueco, lo nuevo, la story y luego, alternando tipos, lo más antiguo (lo pausado no)');
    assert.deepEqual(a.pendientes, []);
    const b = elegir({ fondo, n: 2 });
    assert.deepEqual(b.elegidos.map((x) => x.id), [3, 1]);
    assert.deepEqual(b.pendientes, [2], 'la story que no cabe sale el siguiente día con hueco');
  });

  test('las versiones de un vídeo del Laboratorio salen de una en una, una por vuelta y en orden de títulos y ganchos', () => {
    const f = (id, o = {}) => ({ id, tipo: 'grabado', veces: 0, ultima: null, pendiente: false, activa: true, ...o });
    // 2 títulos × (sin gancho + 2 ganchos): orden = título × 100 + gancho; se crean desordenadas a propósito
    const versiones = [[0, 2], [1, 0], [0, 0], [1, 1], [0, 1], [1, 2]].map(([t, g], i) => f(10 + i, { familia: 'motor:1:5', orden: t * 100 + g }));
    let fondo = [f(1, { tipo: 'exito', veces: 1, ultima: '2026-11-01' }), f(2, { tipo: 'cta', veces: 1, ultima: '2026-11-02' }), ...versiones];
    const ag = agrupar(fondo);
    assert.equal(ag.length, 3, 'la familia cuenta como una sola pieza');
    assert.equal(ag.find((x) => x.familia).id, 12, 'primero, sin gancho · título 1');
    assert.equal(agrupar(fondo, new Set([15])).length, 2, 'si una versión ya está en el plan, la familia no vuelve a entrar');
    const salen = [];
    let dia = 1;
    for (let vuelta = 0; vuelta < 8; vuelta++) {
      for (const x of elegir({ fondo: agrupar(fondo), n: 3 }).elegidos) {
        if (x.familia) salen.push(x.orden);
        fondo = fondo.map((y) => (y.id === x.id ? { ...y, veces: y.veces + 1, ultima: `2026-12-${String(dia).padStart(2, '0')}` } : y));
      }
      dia++;
    }
    assert.deepEqual(salen, [0, 1, 2, 100, 101, 102, 0, 1], 'una versión por vuelta: sin gancho, gancho 1, gancho 2 con el título 1; luego el título 2; y vuelta a empezar');
    assert.equal(agrupar(fondo.map((y) => (y.id === 12 ? { ...y, activa: false } : y))).find((x) => x.familia).orden, 2, 'una versión quitada del Engine se salta');
  });

  test('lo que pide a JARVIS y cómo lo lee', () => {
    const pc = promptCaptions([{ descripcion: 'Comenta TALLER' }]);
    assert.doesNotMatch(pc, /herramienta Read/, 'sin imagen no le pide que mire nada');
    const conVista = promptCaptions([{ contexto: 'Mi primer pago', vista: '/x/a.jpg' }, { transcripcion: 'Hola a todos' }]);
    assert.match(conVista, /herramienta Read/);
    assert.match(conVista, /1\. Texto que lo acompañaba: «Mi primer pago» · Imagen: \/x\/a\.jpg/);
    assert.match(conVista, /2\. Dice: «Hola a todos»/);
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
        if (/herramienta Read/.test(prompt)) for (const f of prompt.match(/\S+\.(?:jpg|jpeg|png)/g) || []) assert.ok(existsSync(f), 'la imagen existe mientras JARVIS la mira');
        if (/CLIENTE hablando/.test(prompt)) return JSON.stringify({ clientes: prompt.split('\n').filter((l) => /^\d+\. /.test(l)).map((l) => /Hablando/.test(l)) });
        if (/Se quieren republicar como reels/.test(prompt)) return JSON.stringify({ stories: prompt.split('\n').filter((l) => /^\d+\. /.test(l)).map(() => ({ decision: 'sirve', nombre: 'Mi resultado del mes', motivo: 'se entiende sola' })) });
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

      // Entra lo de la biblioteca, sin clasificar
      assert.equal(rot.candidatas().length, 3);
      rot.anadirDeBiblioteca({ piezas: [p1.id, p2.id] });
      rot.anadirDeBiblioteca({ piezas: [p3.id] });
      assert.ok(rot.fondo().every((f) => f.activa), 'todo entra directo al Engine');
      assert.equal(rot.candidatas().length, 0);

      // Plan de mañana: 3 publicaciones a 10:00, 15:00 y 20:00, alternando fotos y vídeos, con caption nuevo + cierre
      const r = await rot.planificar('2026-12-05');
      assert.equal(r.programadas, 3, JSON.stringify(r));
      const plan = rot.verPlan('2026-12-05');
      assert.deepEqual(plan.map((x) => x.hora), ['10:00', '15:00', '20:00']);
      assert.deepEqual(plan.map((x) => x.clase), ['video', 'foto', 'video'], 'la foto entre los dos vídeos');
      assert.ok(pedidos.some((q) => /herramienta Read/.test(q)), 'JARVIS mira la foto y un fotograma de cada vídeo para el caption');
      for (const x of plan) {
        assert.match(x.pieza.caption, /^Gancho \d\n\nComenta «PALABRA» y te lo envío👇🏼$/);
        assert.equal(jarvis.leerPieza(x.pieza.id).fecha, '2026-12-05');
      }
      assert.equal(marcadas.length, 3, 'JARVIS las publica solo');
      const pieza = (id) => rot.fondo().find((f) => f.id === id)?.pieza_id;
      const de = (p) => plan.find((x) => pieza(x.fondo.id) === p.id).pieza.archivo;
      const sonido = (a) => spawnSync(ff, ['-hide_banner', '-i', archivos.ruta(a.path)], { encoding: 'utf8' }).stderr;
      assert.match(sonido(de(p1)), /Duration: 00:00:07/, 'la foto sale como un vídeo de 7 s');
      assert.match(sonido(de(p1)), /Audio: aac/);
      assert.equal(de(p2).path, jarvis.leerPieza(p2.id).archivos[0].path, 'donde hablas tú: tu vídeo tal cual, sin audio del banco');
      assert.notEqual(de(p3).path, jarvis.leerPieza(p3.id).archivos[0].path);
      assert.match(sonido(de(p3)), /Audio: aac/, 'el vídeo sin voz lleva el audio del banco');
      assert.equal((await rot.planificar('2026-12-05')).yaEstaba, true, 'no se duplica');

      // Lo del día 5 ya ha salido: vuelve a la cola
      const salir = (fecha) => { for (const x of rot.verPlan(fecha)) db.prepare("UPDATE piezas SET ig_estado = 'publicado' WHERE id = ?").run(x.pieza.id); };
      salir('2026-12-05');
      // Por la noche: entra la story del día (a la biblioteca y al fondo, sin clasificar) y se planifica el día siguiente
      rot.ponerAjustes({ activa: true, porDia: 4 });
      ahora = new Date('2026-12-05T23:05:00');
      assert.equal(await rot.revisar(), 'noche');
      const story = rot.fondo().find((f) => f.story_id === 'S1');
      assert.equal(story.activa, true, 'la story entra directa al Engine');
      const porPieza = (p) => rot.fondo().find((f) => f.pieza_id === p.id);
      assert.deepEqual([porPieza(p1).cliente, porPieza(p2).cliente, porPieza(p3).cliente, story.cliente], [false, true, false, false], 'JARVIS ve que en «Hablando» sale un cliente; las fotos nunca lo son');
      assert.equal(jarvis.leerPieza(story.pieza_id).carpeta, 'Stories/2026-12-04');
      assert.equal(jarvis.leerPieza(story.pieza_id).titulo, 'Mi resultado del mes', 'JARVIS la mira en la entrada y le pone nombre');
      const manana = rot.verPlan('2026-12-06');
      assert.equal(manana.length, 4);
      assert.deepEqual(new Set(manana.map((x) => x.fondo.id)), new Set(rot.fondo().map((f) => f.id)), 'la story nueva + lo ya publicado, que vuelve a la cola');
      assert.equal(await rot.revisar(), null, 'una vez por noche');
      // Con menos piezas que huecos, repartidas por el día
      salir('2026-12-06');
      rot.ponerAjustes({ porDia: 30, desde: '07:00', hasta: '22:00' });
      const r7 = await rot.planificar('2026-12-07');
      assert.equal(r7.programadas, 4);
      assert.deepEqual(rot.verPlan('2026-12-07').map((x) => x.hora), ['07:00', '12:10', '16:50', '22:00']);
      // Si el día ya estaba preparado y entra algo nuevo después, se añade sin tocar lo que había
      const antes = rot.verPlan('2026-12-07').map((x) => x.pieza.id);
      const p4 = jarvis.crearPieza({ titulo: 'Otra', estado: 'listo', archivos: [await guardar(foto, 'otra.jpg', 'image/jpeg')] });
      rot.anadirDeBiblioteca({ piezas: [p4.id] });
      const r7b = await rot.planificar('2026-12-07', { completar: true });
      assert.equal(r7b.programadas, 1, JSON.stringify(r7b));
      const despues = rot.verPlan('2026-12-07');
      assert.equal(despues.length, 5);
      for (const id of antes) assert.ok(despues.some((x) => x.pieza.id === id), 'lo ya programado sigue igual');
      assert.equal((await rot.planificar('2026-12-07', { completar: true })).nadaNuevo, true, 'sin nada nuevo no se duplica');
      // Si ese día ya está completo, lo nuevo va al siguiente día con hueco (y en ese día, solo lo nuevo)
      rot.ponerAjustes({ porDia: 5 });
      const p5 = jarvis.crearPieza({ titulo: 'Story de hoy', estado: 'listo', archivos: [await guardar(foto, 'hoy.jpg', 'image/jpeg')] });
      const nueva = rot.anadirDeBiblioteca({ piezas: [p5.id] });
      const rep = await rot.completarYRepartir('2026-12-07');
      assert.equal(rep.programadas, 0, 'el 7 ya tenía sus 5');
      assert.deepEqual(rep.otrosDias, [{ fecha: '2026-12-08', programadas: 1 }]);
      assert.equal(rot.verPlan('2026-12-07').length, 5);
      assert.deepEqual(rot.verPlan('2026-12-08').map((x) => x.pieza.titulo), ['Story de hoy'], 'la pieza lleva el nombre del reel');
      // Lo programado por otro lado (Grok, tú) también llena el día
      for (let i = 0; i < 5; i++) { const g = jarvis.crearPieza({ titulo: `De Grok ${i}`, estado: 'listo', formato: 'reel', fecha: '2026-12-09', hora: `1${i}:00` }); db.prepare('UPDATE piezas SET publicar_ig = 1 WHERE id = ?').run(g.id); }
      assert.equal((await rot.planificar('2026-12-09')).lleno, true, 'el 9 ya está completo con lo de Grok');
      assert.ok(nueva);
      const e = await rot.estado();
      assert.deepEqual([e.fondo.total, e.fondo.fotos, e.fondo.videos, e.fondo.revisar], [6, 4, 2, 0]);
      assert.ok(e.registro.some((r) => /2026-12-06: 4 programadas/.test(r.detalle)));

      // Captions de clientes (Ajustes): el testimonio de Rober lleva su caption tal cual, no uno de JARVIS
      const fRober = porPieza(p2);
      rot.cambiarFondo(fRober.id, { persona: 'Rober García' });
      assert.ok(rot.verCaptionsClientes().personas.includes('Rober García'), 'Ajustes propone los clientes que conoce el Engine');
      assert.throws(() => rot.ponerCaptionsClientes({ lista: [{ nombre: 'Rober', caption: '' }] }), /Falta el caption de Rober/);
      assert.throws(() => rot.ponerCaptionsClientes({ lista: [{ nombre: 'rober', caption: 'a' }, { nombre: 'Róber', caption: 'b' }] }), /dos veces/);
      const delDia7 = rot.verPlan('2026-12-07').find((x) => x.fondo.id === fRober.id);
      assert.ok(delDia7, 'Rober sale el día 7');
      const g = rot.ponerCaptionsClientes({ lista: [{ nombre: 'rober', caption: 'Rober consiguió 3 clientes en un mes.' }] });
      assert.ok(g.cambiadas >= 1, 'lo ya programado de Rober que no ha salido se cambia');
      assert.equal(jarvis.leerPieza(delDia7.pieza.id).caption, 'Rober consiguió 3 clientes en un mes.\n\nComenta «PALABRA» y te lo envío👇🏼');
      const delDia5 = rot.verPlan('2026-12-05').find((x) => x.fondo.id === fRober.id);
      assert.match(jarvis.leerPieza(delDia5.pieza.id).caption, /^Gancho/, 'lo que ya salió no se toca');
      // Y lo que se programa a partir de ahora: Rober con su caption; lo demás, escrito por JARVIS (sin pedirle el de Rober)
      const antesPedidos = pedidos.length;
      salir('2026-12-07'); salir('2026-12-08');
      rot.ponerAjustes({ porDia: 6 });
      await rot.planificar('2026-12-15');
      const d15 = rot.verPlan('2026-12-15');
      const rober15 = d15.find((x) => x.fondo.id === fRober.id);
      assert.ok(rober15, 'Rober sale el 15');
      assert.equal(rober15.pieza.caption, 'Rober consiguió 3 clientes en un mes.\n\nComenta «PALABRA» y te lo envío👇🏼');
      for (const x of d15.filter((y) => y !== rober15)) assert.match(x.pieza.caption, /^Gancho \d/);
      const pedidoCaptions = pedidos.slice(antesPedidos).find((q) => /para cada uno de estos/.test(q));
      assert.equal(Number(pedidoCaptions.match(/estos (\d+) reels/)[1]), d15.length - 1, 'a JARVIS solo se le piden los que no tienen caption fijo');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});

test('las stories entran directas al Engine, sin clasificar; las eliminadas no se vuelven a traer y lo que estaba «Por decidir» entra', { timeout: 60_000 }, async () => {
  const ff = await rutaFfmpeg();
  const dir = mkdtempSync(path.join(os.tmpdir(), 'jarvis-rotacion-'));
  try {
    const db = openDb(':memory:');
    const jarvis = createJarvis({ db, vault: createVault(path.join(dir, 'V')) });
    const archivos = createArchivos({ dir: path.join(dir, 'contenido') });
    const foto = path.join(dir, 'f.jpg');
    assert.equal(spawnSync(ff, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=540x960', '-frames:v', '1', foto]).status, 0);
    const bytes = readFileSync(foto);
    const stories = [{ id: 'S1', tipo: 'imagen', media_url: 'https://cdn.ejemplo/S1.jpg' }, { id: 'S2', tipo: 'imagen', media_url: 'https://cdn.ejemplo/S2.jpg' }];
    let bajadas = 0;
    let pedidos = 0;
    const fetchImpl = async () => { bajadas++; return new Response(bytes); };
    const rot = createRotacion({ db, jarvis, archivos, instagram: { stories: async () => ({ stories }) }, fetchImpl, dirAudios: path.join(dir, 'a'), dirRevision: path.join(dir, 'rev'), redactar: async () => { pedidos++; return '{}'; }, esperaMs: 20 });
    assert.equal(rot.config().deStories, undefined, 'ya no hay tipos que elegir');
    const r = await rot.ingerir();
    assert.equal(r.nuevas, 2);
    await new Promise((ok) => setTimeout(ok, 100));
    assert.equal(pedidos, 0, 'JARVIS no clasifica nada');
    assert.deepEqual(rot.fondo().map((f) => [f.story_id, f.activa, f.revisar]).sort(), [['S1', true, false], ['S2', true, false]]);
    assert.equal(rot.fondo({ tipo: 'revisar' }).length, 0);
    assert.equal(rot.fondo({ tipo: 'foto' }).length, 2);
    assert.equal(rot.fondo({ tipo: 'video' }).length, 0);
    const antes = bajadas;
    const r2 = await rot.ingerir();
    assert.equal(r2.nuevas, 0);
    assert.equal(r2.yaEstaban, 2, 'no se vuelven a bajar');
    assert.equal(bajadas, antes);
    // Eliminarla: fuera de la biblioteca y no se vuelve a traer
    const s1 = rot.fondo().find((f) => f.story_id === 'S1');
    rot.eliminarFondo(s1.id);
    assert.ok(!jarvis.listarPiezas().some((p) => p.origen_ref === 'story:S1'));
    const r3 = await rot.ingerir();
    assert.equal(r3.nuevas, 0, 'la eliminada no se vuelve a bajar');
    assert.equal(r3.eliminadas, 1, 'y se cuenta aparte, para decírtelo');
    // Al actualizar: lo que se quedó «Por decidir» por su tipo entra en el Engine (una vez)
    const s2 = rot.fondo().find((f) => f.story_id === 'S2');
    db.prepare('UPDATE rotacion_fondo SET activa = 0, revisar = 1 WHERE id = ?').run(s2.id);
    db.prepare("DELETE FROM ajustes WHERE clave = 'rotacion_sin_tipos'").run();
    createRotacion({ db, jarvis, archivos, dirAudios: path.join(dir, 'a') });
    assert.deepEqual(rot.fondo().map((f) => [f.story_id, f.activa, f.revisar]), [['S2', true, false]]);
    // …y lo que pausas tú se queda pausado
    rot.cambiarFondo(s2.id, { activa: false });
    createRotacion({ db, jarvis, archivos, dirAudios: path.join(dir, 'a') });
    assert.equal(rot.fondo()[0].activa, false);
    // Al actualizar: las que antes se borraban solas en las últimas horas se pueden volver a traer (una vez)
    db.prepare("INSERT INTO rotacion_descartadas (story_id, tipo, creado) VALUES ('VIEJA', 'grabado', datetime('now','localtime','-3 days'))").run();
    db.prepare("DELETE FROM ajustes WHERE clave = 'rotacion_rescate_descartadas'").run();
    createRotacion({ db, jarvis, archivos, dirAudios: path.join(dir, 'a') });
    assert.deepEqual(db.prepare('SELECT story_id FROM rotacion_descartadas').all().map((r) => r.story_id), ['VIEJA'], 'S1 (de hoy) se olvida; la de hace 3 días ya no está en Instagram');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('panel de control: hoy, el mes frente al objetivo, reproducciones (sin las de menos de 24 h), horas y fallos', () => {
  const ahora = new Date(2026, 11, 5, 15, 0); // 5 de diciembre, 15:00 (hora local)
  const en = (d, h, m = 0) => new Date(2026, 11, d, h, m).toISOString();
  const media = [
    // Días 1 a 4: 30 al día no; 2 al día, con reproducciones
    ...[1, 2, 3, 4].flatMap((d) => [{ id: `a${d}`, fecha: en(d, 8), views: 1000 * d, alcance: 500 }, { id: `b${d}`, fecha: en(d, 19), views: 3000, alcance: 900 }]),
    { id: 'hoy1', fecha: en(5, 9), views: 50, alcance: 40 }, // de hoy: aún no cuenta en las medias
    { id: 'nov', fecha: new Date(2026, 10, 20, 10).toISOString(), views: 1000 }, // del mes pasado
  ];
  const piezas = [
    { id: 1, titulo: 'Publicada por JARVIS, sin sincronizar', fecha: '2026-12-05', hora: '10:00', publicar_ig: 1, ig_estado: 'publicado', ig_publicado_en: en(5, 10), ig_media_id: 'nuevo' },
    { id: 2, titulo: 'Ya sincronizada', fecha: '2026-12-05', hora: '09:00', publicar_ig: 1, ig_estado: 'publicado', ig_publicado_en: en(5, 9), ig_media_id: 'hoy1' },
    { id: 3, titulo: 'Falló', fecha: '2026-12-05', hora: '11:00', publicar_ig: 1, ig_estado: 'error', ig_error: 'Vídeo demasiado largo' },
    { id: 4, titulo: 'Por salir', fecha: '2026-12-05', hora: '18:00', publicar_ig: 1, ig_estado: null },
    { id: 5, titulo: 'Mañana', fecha: '2026-12-06', hora: '08:00', publicar_ig: 1, ig_estado: null },
  ];
  const r = resumenPanel({ media, piezas, historias: [{ fecha: en(5, 8) }, { fecha: en(2, 8) }], serie: [{ fecha: '2026-12-02', metrica: 'nuevos', valor: 12 }, { fecha: '2026-12-04', metrica: 'nuevos', valor: 8 }, { fecha: '2026-12-04', metrica: 'seguidores', valor: 5400 }], porDia: 30, ahora });
  assert.equal(r.hoy.publicadas, 2); // la sincronizada y la de JARVIS, sin contar dos veces
  assert.equal(r.hoy.pendientes, 1);
  assert.equal(r.hoy.proxima, '18:00');
  assert.deepEqual(r.hoy.fallidas.map((f) => [f.id, f.error]), [[3, 'Vídeo demasiado largo']]);
  assert.equal(r.manana.programadas, 1);
  assert.equal(r.mes.objetivo, 930);
  assert.equal(r.mes.publicadas, 10);
  assert.equal(r.mes.esperado, 120 + 3); // 4 días completos a 30 + las 3 de hoy cuya hora ya pasó
  assert.equal(r.mes.diferencia, 10 - 123);
  assert.equal(r.mes.mediaDiaria, 2);
  assert.equal(r.mes.proyeccion, 10 + 1 + 2 * 26);
  // Media de diciembre sin las de menos de 24 h (la del 4 a las 19:00 y las de hoy): (1000+2000+3000+4000 + 3×3000) / 7
  assert.equal(r.vistas.media, 2714);
  assert.equal(r.vistas.mediaAntes, 1000);
  assert.equal(r.vistas.cambio, 171);
  assert.equal(r.vistas.total, 22050);
  assert.equal(r.vistas.sinMadurar, 3);
  assert.equal(r.seguidores.nuevosMes, 20);
  assert.equal(r.seguidores.total, 5400);
  assert.deepEqual([r.historias.mes, r.historias.hoy], [2, 1]);
  assert.equal(r.pulso.length, 14);
  assert.deepEqual(r.pulso.at(-1), { fecha: '2026-12-05', publicadas: 2, vistas: 50, media: 50 });
  const f = Object.fromEntries(r.franjas.map((x) => [x.desde, x.media]));
  assert.equal(f[6], 2500); // las de las 8:00
  assert.equal(f[18], 3000); // las de las 19:00
  assert.equal(r.mejores[0].views, 4000);
  assert.equal(r.peores[0].views, 1000);
  // Objetivo puesto a mano
  assert.equal(resumenPanel({ media, piezas, porDia: 30, objetivoMes: 600, ahora }).mes.objetivo, 600);
  // Días completos por delante: desde mañana, los que ya tienen todo lo del objetivo programado
  const dia = (f, n) => Array.from({ length: n }, (_, i) => ({ id: `${f}-${i}`, titulo: 'x', fecha: f, hora: '10:00', publicar_ig: 1 }));
  const ad = resumenPanel({ media, piezas: [...dia('2026-12-06', 3), ...dia('2026-12-07', 3), ...dia('2026-12-08', 1)], porDia: 3, ahora }).adelante;
  assert.deepEqual(ad, { dias: 2, hasta: '2026-12-07', siguiente: { fecha: '2026-12-08', programadas: 1 } });
  assert.equal(resumenPanel({ media, piezas: [], porDia: 3, ahora }).adelante.dias, 0);
});

test('aprende: lo que va bien sale siempre y delante, lo flojo descansa y lo mejor va a las mejores horas', () => {
  const ahora = new Date(2026, 11, 10, 23, 0);
  const hace = (dias, h = 12) => new Date(2026, 11, 10 - dias, h).toISOString();
  const m = (fondo_id, views, dias) => ({ fondo_id, views, fecha: hace(dias) });
  const medidas = [m(1, 5000, 2), m(1, 6000, 3), m(2, 1000, 2), m(2, 800, 3), m(3, 3000, 2), m(3, 3100, 3), m(3, 2900, 4), m(4, 2800, 2), m(4, 3000, 3), m(5, 3200, 5), m(6, 400, 4),
    { fondo_id: 2, views: 1, fecha: new Date(2026, 11, 10, 12).toISOString() }]; // de hoy: aún no cuenta
  const r = rendimiento({ medidas, ahora });
  assert.equal(r.activo, true);
  assert.equal(r.medidas, 11);
  assert.equal(r.base, 2950);
  assert.equal(r.porFondo.get(1).nivel, 'top');
  assert.equal(r.porFondo.get(2).nivel, 'floja');
  assert.equal(r.porFondo.get(2).media, 900, 'la de hoy no entra');
  assert.equal(r.porFondo.get(6).nivel, 'normal', 'con una sola medida no se la castiga');
  assert.equal(rendimiento({ medidas: medidas.slice(0, 5), ahora }).activo, false, 'con pocas medidas no cambia nada');

  const f = (id, o = {}) => { const x = r.porFondo.get(id); return { id, tipo: 'exito', veces: 2, ultima: '2026-12-01', pendiente: false, activa: true, nivel: x?.nivel || null, ratio: x?.ratio ?? null, ...o }; };
  const fondo = [f(1, { ultima: '2026-12-08' }), f(2, { ultima: '2026-12-09' }), f(3, { ultima: '2026-12-09' }), f(4, { ultima: '2026-12-09' }), f(5), f(6), f(7, { veces: 0, ultima: null })];
  const a = elegir({ fondo, n: 4, aprender: true, fecha: '2026-12-10' });
  assert.deepEqual(a.elegidos.map((x) => x.id), [7, 1, 5, 6], 'lo nuevo, la que mejor va y luego lo más antiguo');
  assert.deepEqual(a.descansan, [2], 'la floja que salió ayer descansa');
  const c = elegir({ fondo, n: 8, aprender: true, fecha: '2026-12-10' });
  assert.deepEqual(c.elegidos.map((x) => x.id), [7, 1, 5, 6, 3, 4, 2], 'si no hay con qué llenar el día, sale también la que descansa');
  assert.ok(elegir({ fondo, n: 7 }).elegidos.some((x) => x.id === 2), 'sin aprender, nada descansa');

  // Las franjas: las de 18 a 21 h van el doble que el resto
  const media = [];
  for (let d = 2; d < 12; d++) for (const h of [8, 10, 13, 16, 19, 22]) media.push({ fecha: hace(d, h), views: h === 19 ? 4000 : 2000 });
  const valores = valorFranjas({ media, ahora });
  assert.equal(valores[4], 1.71);
  assert.ok(valores[4] > valores[0]);
  const items = [{ id: 'top', tipo: 'exito', ratio: 2 }, { id: 'a', tipo: 'cta', ratio: 1 }, { id: 'b', tipo: 'exito', ratio: 0.9 }, { id: 'c', tipo: 'reflexion', ratio: 1.1 }, { id: 'd', tipo: 'cta', ratio: 0.8 }, { id: 'e', tipo: 'personal', ratio: null }];
  const horas = ['08:00', '10:00', '13:00', '16:00', '19:00', '22:00'];
  const pares = colocar({ items, horas, semilla: '2026-12-11', valores });
  assert.equal(pares.find((x) => x.item.id === 'top').hora, '19:00', 'la que mejor va, a la mejor hora');
  assert.deepEqual(pares.map((x) => x.hora), horas);
  assert.equal(new Set(pares.map((x) => x.item.id)).size, 6);
  for (let i = 1; i < pares.length; i++) assert.notEqual(pares[i].item.tipo, pares[i - 1].item.tipo, 'los tipos siguen alternándose');
  // Sin datos: el orden de siempre (tipos alternados)
  assert.deepEqual(colocar({ items, horas, semilla: 's' }).map((x) => x.item.id), alternar(items, 's').map((x) => x.id));
});

test('autopublicación: programa ya los huecos libres, lo publicado vuelve al final de la cola y lo nuevo se pone delante', { timeout: 60_000 }, async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'jarvis-cola-'));
  try {
    const db = openDb(':memory:');
    const jarvis = createJarvis({ db, vault: createVault(path.join(dir, 'V')) });
    const archivos = createArchivos({ dir: path.join(dir, 'contenido') });
    const vid = path.join(dir, 'v.mp4');
    writeFileSync(vid, 'x');
    let ahora = new Date('2026-12-10T08:00:00');
    const rot = createRotacion({ db, jarvis, archivos, dirAudios: path.join(dir, 'a'), ahora: () => ahora, esperaMs: 5 });
    rot.ponerAjustes({ porDia: 3, desde: '10:00', hasta: '20:00', porDelante: 3 });
    // Vídeos donde hablas tú: salen tal cual (sin audio del banco)
    const nueva = async (t) => { const p = jarvis.crearPieza({ titulo: t, estado: 'listo', archivos: [await archivos.guardar(createReadStream(vid), { nombre: `${t}.mp4`, mime: 'video/mp4' })] }); rot.anadirDeBiblioteca({ piezas: [p.id] }); return rot.fondo().find((f) => f.pieza_id === p.id).id; };
    const [A, B, C, D, E] = [await nueva('A'), await nueva('B'), await nueva('C'), await nueva('D'), await nueva('E')];
    const ids = (fecha) => rot.verPlan(fecha).map((x) => x.fondo.id);

    const r = await rot.ciclo();
    assert.equal(r.programadas, 5, JSON.stringify(r));
    assert.deepEqual(new Set(ids('2026-12-10')), new Set([A, B, C]), 'sin esperar a la noche: hoy ya está lleno');
    assert.deepEqual(new Set(ids('2026-12-11')), new Set([D, E]));
    assert.equal((await rot.ciclo()).programadas, 0, 'lo que ya está en la cola no se repite');
    assert.equal((await rot.estado()).cola.total, 5);

    // Sale la de las 10:00: vuelve a la cola, al primer hueco libre (el que queda mañana)
    const primera = rot.verPlan('2026-12-10')[0];
    const X = primera.fondo.id;
    db.prepare("UPDATE piezas SET ig_estado = 'publicado' WHERE id = ?").run(primera.pieza.id);
    ahora = new Date('2026-12-10T10:30:00');
    assert.equal((await rot.ciclo()).programadas, 1);
    assert.equal(ids('2026-12-11').length, 3);
    assert.ok(ids('2026-12-11').includes(X), 'vuelve a programarse sola');

    // Entra algo nuevo: se pone delante de esa republicación, que se retrasa al día siguiente
    const F = await nueva('F');
    const c = await rot.ciclo();
    assert.equal(c.adelantadas, 1, JSON.stringify(c));
    assert.ok(ids('2026-12-11').includes(F) && !ids('2026-12-11').includes(X), 'lo nuevo ocupa el hueco de la republicación');
    assert.deepEqual(ids('2026-12-12'), [X], 'la republicación se pospone');
    assert.equal(rot.verPlan('2026-12-10').length, 3, 'lo que sale hoy no se toca');
    assert.ok([A, B, C, D, E].filter((x) => x !== X).every((x) => [...ids('2026-12-10'), ...ids('2026-12-11')].includes(x)), 'lo nuevo de antes tampoco');

    // Con el Engine en marcha lo hace solo cada 15 minutos
    rot.ponerAjustes({ activa: true });
    ahora = new Date('2026-12-10T11:00:00');
    assert.equal(await rot.revisar(), 'cola');
    assert.equal(await rot.revisar(), null);
    ahora = new Date('2026-12-10T11:20:00');
    assert.equal(await rot.revisar(), 'cola');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('lo programado cuando aún no se podía publicar (p. ej. faltaba Supabase) se marca solo en cuanto se puede; lo que ya pasó de hora, no', { timeout: 60_000 }, async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'jarvis-marcar-'));
  try {
    const db = openDb(':memory:');
    const jarvis = createJarvis({ db, vault: createVault(path.join(dir, 'V')) });
    const archivos = createArchivos({ dir: path.join(dir, 'contenido') });
    const vid = path.join(dir, 'v.mp4');
    writeFileSync(vid, 'x');
    let ahora = new Date('2026-12-10T08:00:00');
    let motivo = 'Falta dónde subir los archivos para Instagram';
    const marcadas = [];
    const publicadorIg = { estado: () => ({ disponible: true, motivo }), marcar: (id) => { if (motivo) throw new Error(motivo); marcadas.push(id); db.prepare('UPDATE piezas SET publicar_ig = 1 WHERE id = ?').run(id); } };
    const rot = createRotacion({ db, jarvis, archivos, publicadorIg, dirAudios: path.join(dir, 'a'), ahora: () => ahora, esperaMs: 5 });
    rot.ponerAjustes({ porDia: 2, desde: '10:00', hasta: '20:00', porDelante: 2 });
    for (const t of ['A', 'B', 'C', 'D']) { const p = jarvis.crearPieza({ titulo: t, estado: 'listo', archivos: [await archivos.guardar(createReadStream(vid), { nombre: `${t}.mp4`, mime: 'video/mp4' })] }); rot.anadirDeBiblioteca({ piezas: [p.id] }); }
    assert.equal((await rot.ciclo()).programadas, 4);
    assert.equal(marcadas.length, 0);
    const e = await rot.estado();
    assert.equal(e.sinMarcar, 4, 'se quedan esperando la casilla de Instagram');
    assert.match(e.instagram.motivo, /Falta dónde subir/);
    // Se arregla a las 12:00: la de las 10:00 de hoy ya pasó (no sale tarde); las demás se marcan en la siguiente vuelta
    motivo = null;
    ahora = new Date('2026-12-10T12:00:00');
    const r = await rot.ciclo();
    assert.equal(r.marcadas, 3, JSON.stringify(r));
    const porHora = Object.fromEntries(rot.verPlan('2026-12-10').map((x) => [x.hora, marcadas.includes(x.pieza.id)]));
    assert.deepEqual(porHora, { '10:00': false, '20:00': true });
    assert.equal((await rot.estado()).sinMarcar, 0);
    assert.equal((await rot.ciclo()).marcadas, 0, 'no se repite');
    // Al actualizar: lo que ya estaba programado por delante sin la casilla también entra a reintentarse
    const sinCasilla = jarvis.crearPieza({ titulo: 'De antes', estado: 'listo', fecha: '2099-01-01', hora: '10:00' });
    db.prepare("INSERT INTO rotacion_plan (fecha, hora, fondo_id, pieza_id) VALUES ('2099-01-01', '10:00', 1, ?)").run(sinCasilla.id);
    db.exec('ALTER TABLE rotacion_plan DROP COLUMN sin_marcar');
    createRotacion({ db, jarvis, archivos, publicadorIg, dirAudios: path.join(dir, 'a'), ahora: () => ahora });
    const esperan = db.prepare('SELECT pieza_id FROM rotacion_plan WHERE sin_marcar = 1').all().map((x) => x.pieza_id);
    assert.ok(esperan.includes(sinCasilla.id), 'la de antes sin casilla');
    assert.ok(!marcadas.some((id) => esperan.includes(id)), 'las ya marcadas no');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

describe('Clientes hablando: cada día con su mezcla', () => {
  const f = (id, cliente, o = {}) => ({ id, cliente, veces: 0, activa: true, ...o });
  test('como mucho lo demás + 1 y, si falta, se reutiliza lo publicado hace más tiempo; si tampoco hay, el día sale más corto', () => {
    const clientes = [...Array(10)].map((_, i) => f(i + 1, true));
    const otros = [f(20, false), f(21, false)];
    const reserva = [f(30, false, { ultima: '2026-11-01' }), f(31, false, { ultima: '2026-11-02' }), f(32, true, { ultima: '2026-10-01' })];
    const a = mezclar({ elegidos: [...clientes, ...otros], n: 8, reserva });
    assert.equal(a.elegidos.length, 8);
    assert.equal(a.elegidos.filter(esCliente).length, 4);
    assert.deepEqual(a.elegidos.filter((x) => !esCliente(x)).map((x) => x.id).sort(), [20, 21, 30, 31], 'la reserva sin clientes');
    assert.equal(a.reutilizadas, 2);
    assert.equal(a.fuera.length, 6, 'los clientes que no caben esperan');
    const b = mezclar({ elegidos: clientes, n: 30 });
    assert.equal(b.elegidos.length, 1, 'sin nada más: un cliente, no 30 seguidos');
    const c = mezclar({ elegidos: clientes, n: 5, yaClientes: 3, yaOtros: 1, reserva });
    assert.deepEqual(c.elegidos.map((x) => x.id), [30, 31, 1], 'cuenta lo que el día ya tenía: primero lo que separa');
    const d = mezclar({ elegidos: [...otros, f(40, null)], n: 3 });
    assert.equal(d.elegidos.length, 3, 'lo que JARVIS aún no ha mirado cuenta como lo demás');
    // Colocadas: nunca dos clientes seguidos
    const pares = colocar({ items: a.elegidos.map((x) => ({ ...x, clase: 'video' })), horas: huecos('10:00', '20:00', 8), semilla: 's' });
    for (let i = 1; i < pares.length; i++) assert.ok(!(esCliente(pares[i].item) && esCliente(pares[i - 1].item)), `posición ${i}`);
  });

  test('lo que se pide a JARVIS y cómo se lee', () => {
    const pc = promptClientes([{ titulo: 'Miguel - Resultados', vista: '/x/1.jpg' }, { contexto: 'Mi rutina' }]);
    assert.match(pc, /CLIENTE hablando/);
    assert.match(pc, /herramienta Read/);
    assert.match(pc, /1\. Título: «Miguel - Resultados» · Imagen: \/x\/1\.jpg/);
    assert.deepEqual(leerClientes('ok {"clientes":[true,false,"true"]}', 3).map((x) => x.cliente), [true, false, true], 'también el formato de antes');
    assert.deepEqual(leerClientes('{"clientes":[{"cliente":true,"nombre":" Andrea Oliver "},{"cliente":false,"nombre":"Yo"},{"cliente":true,"nombre":null}]}', 3), [{ cliente: true, nombre: 'Andrea Oliver', tipo: 'testimonio' }, { cliente: false, nombre: null, tipo: null }, { cliente: true, nombre: null, tipo: 'testimonio' }]);
    assert.deepEqual(leerClientes('{"clientes":[{"tipo":"Reflexión","cliente":false},{"tipo":"exito"},{"tipo":"testimonio"},{"tipo":"testimonio","cliente":false},{"tipo":"raro"}]}', 5).map((x) => [x.tipo, x.cliente]),
      [['reflexion', false], ['exito', false], ['testimonio', true], ['otro', false], [null, false]], 'el tipo (sin tildes); un testimonio es un cliente');
    assert.match(pc, /"reflexion".*"exito".*"yo"/s, 'pide el tipo');
    assert.match(promptClientes([{ titulo: 'x' }], ['Andrea Oliver', 'Jordi Pons']), /EXACTAMENTE igual\): Andrea Oliver, Jordi Pons/);
    assert.equal(leerClientes('{"clientes":[true]}', 2), null);
  });

  test('JARVIS los detecta, cada día alterna clientes con lo demás (reutilizándolo) y los días de antes se rehacen', { timeout: 60_000 }, async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'jarvis-clientes-'));
    try {
      const db = openDb(':memory:');
      const jarvis = createJarvis({ db, vault: createVault(path.join(dir, 'V')) });
      const archivos = createArchivos({ dir: path.join(dir, 'contenido') });
      const vid = path.join(dir, 'v.mp4');
      writeFileSync(vid, 'x');
      const ahora = new Date('2026-12-10T08:00:00');
      let detecciones = 0;
      let captions = 0;
      let conJarvis = false;
      const redactar = async ({ prompt }) => {
        if (/CLIENTE hablando/.test(prompt)) { detecciones++; return JSON.stringify({ clientes: prompt.split('\n').filter((l) => /^\d+\. /.test(l)).map((l) => /Cliente/.test(l)) }); }
        captions++;
        const n = Number(prompt.match(/para cada uno de estos (\d+) reels/)[1]);
        return JSON.stringify({ captions: [...Array(n)].map((_, i) => `C${i}`) });
      };
      const rot = createRotacion({ db, jarvis, archivos, dirAudios: path.join(dir, 'a'), redactar: (o) => (conJarvis ? redactar(o) : Promise.reject(new Error('sin JARVIS'))), ahora: () => ahora, esperaMs: 5 });
      rot.ponerAjustes({ porDia: 6, desde: '10:00', hasta: '20:00', porDelante: 2 });
      const nueva = async (t) => { const p = jarvis.crearPieza({ titulo: t, estado: 'listo', archivos: [await archivos.guardar(createReadStream(vid), { nombre: `${t}.mp4`, mime: 'video/mp4' })] }); rot.anadirDeBiblioteca({ piezas: [p.id] }); return rot.fondo().find((x) => x.pieza_id === p.id).id; };
      const clientes = [];
      for (let i = 0; i < 12; i++) clientes.push(await nueva(`Cliente ${i}`));
      const mios = [await nueva('Mío A'), await nueva('Mío B'), await nueva('Mío C')];
      // Sin JARVIS no se sabe: se programa como siempre (todo cuenta como lo demás)
      await rot.ciclo();
      assert.equal(rot.verPlan('2026-12-10').length, 6);
      const deClientes = (fecha) => rot.verPlan(fecha).filter((x) => clientes.includes(x.fondo.id)).length;
      assert.ok(deClientes('2026-12-10') > 3, 'sin saberlo, el día sale con demasiados clientes');
      // Vuelve JARVIS (pasada la hora de espera): los mira y el día se rehace con la mezcla
      conJarvis = true;
      ahora.setHours(9, 30);
      const r = await rot.ciclo();
      assert.equal(r.clientesVistos, 15, JSON.stringify(r));
      assert.equal(detecciones, 2, 'de 8 en 8');
      assert.ok(r.rehechas > 0);
      assert.deepEqual(rot.fondo({ tipo: 'cliente' }).map((x) => x.id).sort((a, b) => a - b), clientes);
      for (const fecha of ['2026-12-10', '2026-12-11', '2026-12-12']) {
        const plan = rot.verPlan(fecha);
        const c = plan.filter((x) => x.cliente).length;
        assert.ok(c <= plan.length - c + 1, `${fecha}: ${c} de ${plan.length}`);
        for (let i = 1; i < plan.length; i++) assert.ok(!(plan[i].cliente && plan[i - 1].cliente), `${fecha}: dos clientes seguidos a las ${plan[i].hora}`);
        assert.equal(new Set(plan.map((x) => x.fondo.id)).size, plan.length, `${fecha}: nada sale dos veces el mismo día`);
      }
      assert.equal(rot.verPlan('2026-12-10').length, 6, 'los míos se reutilizan para llenar el día');
      assert.equal(rot.verPlan('2026-12-11').length, 6);
      assert.ok(mios.every((m) => rot.verPlan('2026-12-11').some((x) => x.fondo.id === m)), 'lo mismo de ayer vuelve a salir para separar a los clientes');
      assert.equal(rot.verPlan('2026-12-12').length, 5, 'el 12 ya tenía los 3 míos: un hueco se queda libre antes que juntar dos clientes');
      const pedidosAntes = detecciones + captions * 1000;
      const ids = (fecha) => rot.verPlan(fecha).map((x) => x.pieza.id).join();
      const antes = ['2026-12-10', '2026-12-11', '2026-12-12'].map(ids).join('|');
      for (let i = 0; i < 2; i++) {
        const otra = await rot.ciclo();
        assert.deepEqual([otra.rehechas, otra.programadas, otra.adelantadas], [0, 0, 0], 'ya está bien: los 3 clientes que no caben esperan sin mover nada');
      }
      assert.equal(['2026-12-10', '2026-12-11', '2026-12-12'].map(ids).join('|'), antes);
      assert.equal(detecciones + captions * 1000, pedidosAntes, 'sin nada que hacer no se le pide nada a JARVIS');
      // Entra algo que JARVIS aún no ha mirado: mientras tanto cuenta como posible cliente (no se junta)
      for (const t of ['Nuevo 1', 'Nuevo 2', 'Nuevo 3', 'Nuevo 4']) await nueva(t);
      await rot.planificar('2026-12-20');
      const dia20 = rot.verPlan('2026-12-20');
      const deMios = dia20.filter((x) => mios.includes(x.fondo.id)).length;
      assert.ok(dia20.length - deMios <= deMios + 1, `el 20: ${dia20.length - deMios} posibles clientes y ${deMios} míos`);
      assert.equal(detecciones, 2, 'no se vuelven a mirar');
      // Si JARVIS se equivoca, lo cambias tú y no lo vuelve a tocar
      rot.cambiarFondo(mios[0], { cliente: true });
      const m = rot.fondo().find((x) => x.id === mios[0]);
      assert.deepEqual([m.cliente, m.cliente_fijo], [true, true]);
      const e = await rot.estado();
      assert.deepEqual([e.fondo.clientes, e.fondo.otros, e.fondo.sinMirar], [13, 6, 4]);
      // Al actualizar: lo que ya tenía tipo de antes (testimonio = cliente)
      db.exec('ALTER TABLE rotacion_fondo DROP COLUMN cliente');
      db.exec('ALTER TABLE rotacion_fondo DROP COLUMN cliente_fijo');
      db.prepare("UPDATE rotacion_fondo SET tipo = CASE WHEN id = ? THEN 'testimonio' ELSE 'exito' END").run(mios[1]);
      const rot2 = createRotacion({ db, jarvis, archivos, dirAudios: path.join(dir, 'a'), ahora: () => ahora });
      assert.deepEqual(rot2.fondo({ tipo: 'cliente' }).map((x) => x.id), [mios[1]]);
      assert.equal(rot2.fondo().find((x) => x.id === clientes[0]).cliente, null, 'con otro tipo de antes: lo mira JARVIS, no se da por «no es cliente»');
      // Quien ya tenía la primera versión: los vídeos dados por «no es cliente» se vuelven a mirar (lo tuyo se queda)
      db.prepare('UPDATE rotacion_fondo SET cliente = 0, cliente_fijo = 0').run();
      rot2.cambiarFondo(mios[2], { cliente: false });
      db.prepare("DELETE FROM ajustes WHERE clave = 'rotacion_clientes_v2'").run();
      const rot3 = createRotacion({ db, jarvis, archivos, dirAudios: path.join(dir, 'a'), ahora: () => ahora });
      const f3 = (id) => rot3.fondo().find((x) => x.id === id);
      assert.deepEqual([f3(clientes[0]).cliente, f3(mios[0]).cliente, f3(mios[2]).cliente], [null, null, false]);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});

describe('Testimonios por turnos de cliente', () => {
  test('primero quien hace más tiempo que no sale; nunca el mismo dos veces hasta pasar por todos', () => {
    const f = (id, persona, o = {}) => ({ id, persona, cliente: true, veces: 0, ...o });
    const lista = [f(1, 'Ana López'), f(2, 'ana lopez', { veces: 1, ultima: '2026-12-01' }), f(3, 'ANA LÓPEZ'), f(4, 'Bea'), f(5, 'Carla'), f(6, 'Carla'), f(7, ''), f(8, null)];
    assert.equal(clavePersona(lista[0]), clavePersona(lista[2]), 'mayúsculas y tildes dan igual');
    assert.notEqual(clavePersona(lista[6]), clavePersona(lista[7]), 'sin nombre, cada vídeo es distinto');
    const ultima = new Map([[clavePersona(lista[0]), '2026-12-09'], [clavePersona(lista[4]), '2026-12-05']]);
    const orden = ordenClientes(lista, ultima).map((x) => x.id);
    assert.deepEqual(orden.slice(0, 5), [4, 7, 8, 5, 1], 'los que nunca han salido, luego Carla (día 5) y Ana (día 9)');
    assert.deepEqual(orden.slice(5), [6, 3, 2], 'segunda vuelta; de Ana, antes lo que aún no ha salido');
  });

  test('cada día con clientes distintos, por turnos, y los días con un cliente repetido se rehacen', { timeout: 60_000 }, async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'jarvis-turnos-'));
    try {
      const db = openDb(':memory:');
      const jarvis = createJarvis({ db, vault: createVault(path.join(dir, 'V')) });
      const archivos = createArchivos({ dir: path.join(dir, 'contenido') });
      const vid = path.join(dir, 'v.mp4');
      writeFileSync(vid, 'x');
      const ahora = new Date('2026-12-10T08:00:00');
      let conJarvis = false;
      const redactar = async ({ prompt }) => {
        if (!conJarvis) throw new Error('sin JARVIS');
        if (/CLIENTE hablando/.test(prompt)) return JSON.stringify({ clientes: prompt.split('\n').filter((l) => /^\d+\. /.test(l)).map((l) => { const m = l.match(/Testimonio (\w+)/); return { cliente: Boolean(m), nombre: m ? m[1] : null }; }) });
        const n = Number(prompt.match(/para cada uno de estos (\d+) reels/)[1]);
        return JSON.stringify({ captions: [...Array(n)].map((_, i) => `C${i}`) });
      };
      const rot = createRotacion({ db, jarvis, archivos, dirAudios: path.join(dir, 'a'), redactar, ahora: () => ahora, esperaMs: 5 });
      rot.ponerAjustes({ porDia: 6, desde: '10:00', hasta: '20:00', porDelante: 2 });
      const nueva = async (t) => { const p = jarvis.crearPieza({ titulo: t, estado: 'listo', archivos: [await archivos.guardar(createReadStream(vid), { nombre: `${t}.mp4`, mime: 'video/mp4' })] }); rot.anadirDeBiblioteca({ piezas: [p.id] }); return rot.fondo().find((x) => x.pieza_id === p.id).id; };
      for (const t of ['Testimonio Ana 1', 'Testimonio Ana 2', 'Testimonio Ana 3', 'Testimonio Ana 4', 'Testimonio Bea 1', 'Testimonio Carla 1', 'Testimonio Carla 2', 'Testimonio Dani 1']) await nueva(t);
      for (const t of ['Mío 1', 'Mío 2', 'Mío 3', 'Mío 4', 'Mío 5', 'Mío 6']) await nueva(t);
      // Sin JARVIS: se programa sin saber quién es quién
      await rot.ciclo();
      // Vuelve JARVIS: sabe quién es cada cliente y rehace lo que haga falta
      conJarvis = true;
      ahora.setHours(9, 30);
      await rot.ciclo();
      assert.deepEqual(rot.fondo({ tipo: 'cliente' }).map((x) => x.persona).sort(), ['Ana', 'Ana', 'Ana', 'Ana', 'Bea', 'Carla', 'Carla', 'Dani']);
      const personas = (fecha) => rot.verPlan(fecha).filter((x) => x.cliente).map((x) => x.persona);
      for (const fecha of ['2026-12-10', '2026-12-11', '2026-12-12']) {
        const l = personas(fecha);
        assert.equal(new Set(l).size, l.length, `${fecha}: el mismo cliente dos veces (${l})`);
        const plan = rot.verPlan(fecha);
        for (let i = 1; i < plan.length; i++) assert.ok(!(plan[i].cliente && plan[i - 1].cliente), `${fecha}: dos clientes seguidos`);
      }
      assert.equal(personas('2026-12-10').length, 3);
      const falta = ['Ana', 'Bea', 'Carla', 'Dani'].filter((p) => !personas('2026-12-10').includes(p));
      assert.equal(falta.length, 1);
      assert.ok(personas('2026-12-11').includes(falta[0]), 'al día siguiente, primero el cliente que faltaba');
      assert.equal((await rot.ciclo()).rehechas, 0, 'estable');
      // Corriges el nombre: cuenta como esa persona
      const dani = rot.fondo({ tipo: 'cliente' }).find((x) => x.persona === 'Dani');
      rot.cambiarFondo(dani.id, { persona: 'Bea' });
      assert.equal(rot.fondo().find((x) => x.id === dani.id).persona, 'Bea');
      assert.equal((await rot.estado()).fondo.personas, 3);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  test('si cambias el título en la biblioteca, el Engine lo enseña y JARVIS lo vuelve a mirar (sin tocar lo que dijiste tú)', { timeout: 60_000 }, async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'jarvis-titulos-'));
    try {
      const db = openDb(':memory:');
      const jarvis = createJarvis({ db, vault: createVault(path.join(dir, 'V')) });
      const archivos = createArchivos({ dir: path.join(dir, 'contenido') });
      const vid = path.join(dir, 'v.mp4');
      writeFileSync(vid, 'x');
      const ahora = new Date('2026-12-10T08:00:00');
      let miradas = 0;
      const redactar = async ({ prompt }) => {
        if (/CLIENTE hablando/.test(prompt)) {
          const l = prompt.split('\n').filter((x) => /^\d+\. /.test(x));
          miradas += l.length;
          return JSON.stringify({ clientes: l.map((x) => { const m = x.match(/Testimonio (\w+)/); return { cliente: Boolean(m), nombre: m ? m[1] : null }; }) });
        }
        const n = Number(prompt.match(/para cada uno de estos (\d+) reels/)[1]);
        return JSON.stringify({ captions: [...Array(n)].map((_, i) => `C${i}`) });
      };
      const rot = createRotacion({ db, jarvis, archivos, dirAudios: path.join(dir, 'a'), redactar, ahora: () => ahora, esperaMs: 5 });
      rot.ponerAjustes({ porDia: 4, desde: '10:00', hasta: '20:00', porDelante: 1 });
      const nueva = async (t) => { const p = jarvis.crearPieza({ titulo: t, estado: 'listo', archivos: [await archivos.guardar(createReadStream(vid), { nombre: `archivo-${t}.mp4`, mime: 'video/mp4' })] }); rot.anadirDeBiblioteca({ piezas: [p.id] }); return p.id; };
      const ids = {};
      for (const t of ['Testimonio Ana 1', 'Vídeo sin nombre', 'Testimonio Bea 1', 'Mío 1', 'Mío 2', 'Mío 3']) ids[t] = await nueva(t);
      await rot.ciclo();
      assert.equal(miradas, 6);
      const de = (pid) => rot.fondo().find((x) => x.pieza_id === pid);
      assert.equal(de(ids['Vídeo sin nombre']).cliente, false);
      assert.equal(de(ids['Vídeo sin nombre']).titulo, 'Vídeo sin nombre', 'enseña el título de la biblioteca, no el nombre del archivo');
      assert.equal((await rot.ciclo()).rehechas, 0);
      assert.equal(miradas, 6, 'sin cambios, no vuelve a mirar nada');
      // Le pones el nombre del cliente en la biblioteca: el Engine lo ve y JARVIS lo vuelve a mirar
      jarvis.actualizarPieza(ids['Vídeo sin nombre'], { titulo: 'Testimonio Carla 1' });
      assert.equal(de(ids['Vídeo sin nombre']).titulo, 'Testimonio Carla 1');
      await rot.ciclo();
      assert.equal(miradas, 7, 'solo el que ha cambiado');
      assert.equal(de(ids['Vídeo sin nombre']).cliente, true);
      assert.equal(de(ids['Vídeo sin nombre']).persona, 'Carla');
      assert.ok(rot.verPlan('2026-12-10').some((x) => x.fondo?.titulo), 'el plan también lleva el título');
      // Lo que dijiste tú se respeta aunque cambie el título
      const bea = de(ids['Testimonio Bea 1']);
      rot.cambiarFondo(bea.id, { persona: 'Beatriz Ruiz' });
      jarvis.actualizarPieza(ids['Testimonio Bea 1'], { titulo: 'Testimonio Bea 1 (corto)' });
      await rot.ciclo();
      assert.equal(miradas, 8, 'lo vuelve a mirar por si ya no es cliente…');
      assert.equal(de(ids['Testimonio Bea 1']).persona, 'Beatriz Ruiz', '…pero el nombre que le pusiste tú no lo toca');
      assert.equal((await rot.ciclo()).rehechas, 0);
      assert.equal(miradas, 8);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  test('en el calendario cada pieza lleva el nombre de su reel; un cliente sin nombre con el de otro en el título es esa persona', { timeout: 60_000 }, async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'jarvis-nombres-'));
    try {
      const db = openDb(':memory:');
      const jarvis = createJarvis({ db, vault: createVault(path.join(dir, 'V')) });
      const archivos = createArchivos({ dir: path.join(dir, 'contenido') });
      const vid = path.join(dir, 'v.mp4');
      writeFileSync(vid, 'x');
      const ahora = new Date('2026-12-10T08:00:00');
      const redactar = async ({ prompt }) => {
        if (/CLIENTE hablando/.test(prompt)) return JSON.stringify({ clientes: prompt.split('\n').filter((x) => /^\d+\. /.test(x)).map((x) => { const m = x.match(/Testimonio (\w+)/); return { cliente: Boolean(m) || /Charla/.test(x), nombre: m ? m[1] : null }; }) });
        const n = Number(prompt.match(/para cada uno de estos (\d+) reels/)[1]);
        return JSON.stringify({ captions: [...Array(n)].map((_, i) => `C${i}`) });
      };
      const rot = createRotacion({ db, jarvis, archivos, dirAudios: path.join(dir, 'a'), redactar, ahora: () => ahora, esperaMs: 5 });
      rot.ponerAjustes({ porDia: 4, desde: '10:00', hasta: '20:00', porDelante: 2 });
      const ids = {};
      for (const t of ['Testimonio Ana 1', 'Charla con Ana sobre su negocio', 'Mío 1', 'Mío 2', 'Mío 3', 'Mío 4']) {
        const p = jarvis.crearPieza({ titulo: t, estado: 'listo', archivos: [await archivos.guardar(createReadStream(vid), { nombre: 'clip.mp4', mime: 'video/mp4' })] });
        rot.anadirDeBiblioteca({ piezas: [p.id] });
        ids[t] = p.id;
      }
      await rot.ciclo();
      const plan = () => ['2026-12-10', '2026-12-11', '2026-12-12'].flatMap((f) => rot.verPlan(f));
      assert.ok(plan().length >= 4);
      for (const x of plan()) assert.equal(x.pieza.titulo, x.fondo.titulo, 'la pieza se llama como el reel');
      // Lo de antes («Engine · fecha hora») se pone al día; si cambias el título en la biblioteca, también; lo que
      // cambias tú en el calendario se queda
      const [a, b, c] = plan();
      db.prepare("UPDATE piezas SET titulo = 'Engine · 2026-12-10 10:00' WHERE id = ?").run(a.pieza.id);
      jarvis.actualizarPieza(c.pieza.id, { titulo: 'Lo he cambiado yo' });
      const fondoB = rot.fondo().find((x) => x.id === b.fondo.id);
      jarvis.actualizarPieza(fondoB.pieza_id, { titulo: `${fondoB.titulo} (nuevo)` });
      await rot.ciclo();
      const pz = (id) => jarvis.leerPieza(id).titulo;
      assert.equal(pz(a.pieza.id), a.fondo.titulo);
      assert.equal(pz(b.pieza.id), `${fondoB.titulo} (nuevo)`);
      assert.equal(pz(c.pieza.id), 'Lo he cambiado yo');
      // «Charla con Ana…»: JARVIS dice que es cliente pero no quién; el título lleva a Ana, que ya se conoce
      const charla = rot.fondo().find((x) => x.pieza_id === ids['Charla con Ana sobre su negocio']);
      assert.equal(charla.cliente, true);
      assert.equal(charla.persona, 'Ana');
      assert.equal(rot.marcas().porFondo[charla.id].persona, 'Ana');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  test('una vez: lo ya mirado cuyo título se cambió después de entrar en el Engine se vuelve a mirar', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'jarvis-titulos-mig-'));
    try {
      const db = openDb(':memory:');
      const jarvis = createJarvis({ db, vault: createVault(path.join(dir, 'V')) });
      const archivos = createArchivos({ dir: path.join(dir, 'c') });
      const vid = path.join(dir, 'v.mp4');
      writeFileSync(vid, 'x');
      const a = async () => [await archivos.guardar(createReadStream(vid), { nombre: 'v.mp4', mime: 'video/mp4' })];
      const p1 = jarvis.crearPieza({ titulo: 'Testimonio Ana', estado: 'listo', archivos: await a() });
      const p2 = jarvis.crearPieza({ titulo: 'Sin tocar', estado: 'listo', archivos: await a() });
      const rot = createRotacion({ db, jarvis, archivos, dirAudios: path.join(dir, 'a') });
      rot.anadirDeBiblioteca({ piezas: [p1.id, p2.id] });
      // Como estaba antes de actualizar: mirado por JARVIS, sin título apuntado; la primera se renombró después
      db.prepare("UPDATE rotacion_fondo SET cliente = 1, persona = ?, titulo_visto = NULL, creado = '2026-01-01 10:00:00' WHERE pieza_id = ?").run('', p1.id);
      db.prepare("UPDATE rotacion_fondo SET cliente = 1, persona = 'Bea', titulo_visto = NULL, creado = '2026-01-01 10:00:00' WHERE pieza_id = ?").run(p2.id);
      db.prepare("UPDATE piezas SET actualizado = '2026-01-02 09:00:00' WHERE id = ?").run(p1.id);
      db.prepare("UPDATE piezas SET actualizado = '2026-01-01 09:00:00' WHERE id = ?").run(p2.id);
      db.prepare("DELETE FROM ajustes WHERE clave = 'rotacion_titulos_v1'").run();
      createRotacion({ db, jarvis, archivos, dirAudios: path.join(dir, 'a') });
      const f = rot.fondo();
      assert.equal(f.find((x) => x.pieza_id === p1.id).cliente, null, 'renombrado después: se vuelve a mirar');
      assert.equal(f.find((x) => x.pieza_id === p2.id).persona, 'Bea', 'sin tocar: se queda como estaba');
      assert.equal(db.prepare('SELECT titulo_visto FROM rotacion_fondo WHERE pieza_id = ?').get(p2.id).titulo_visto, 'Sin tocar');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});

describe('Contenedores del día', () => {
  test('durante el día se juntan stories, lo nuevo y lo publicado; a la hora de programar sale todo, con tu orden y tus horas', { timeout: 90_000 }, async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'jarvis-cajas-'));
    try {
      const db = openDb(':memory:');
      const jarvis = createJarvis({ db, vault: createVault(path.join(dir, 'V')) });
      const archivos = createArchivos({ dir: path.join(dir, 'contenido') });
      const vid = path.join(dir, 'v.mp4');
      writeFileSync(vid, 'x');
      const ahora = new Date('2026-12-10T09:00:00');
      const redactar = async ({ prompt }) => {
        if (/CLIENTE hablando/.test(prompt)) return JSON.stringify({ clientes: prompt.split('\n').filter((x) => /^\d+\. /.test(x)).map(() => ({ cliente: false, nombre: null })) });
        if (/Se quieren republicar como reels/.test(prompt)) return JSON.stringify({ stories: prompt.split('\n').filter((x) => /^\d+\. /.test(x)).map((x) => (/cuenta atrás/.test(x) ? { decision: 'no', motivo: 'solo vale ese día' } : /quizá/.test(x) ? { decision: 'duda', motivo: 'depende de otra story' } : { decision: 'sirve', nombre: 'Consejo del día' })) });
        const n = Number(prompt.match(/para cada uno de estos (\d+) reels/)[1]);
        return JSON.stringify({ captions: [...Array(n)].map((_, i) => `C${i}`) });
      };
      const rot = createRotacion({ db, jarvis, archivos, dirAudios: path.join(dir, 'a'), redactar, ahora: () => ahora, esperaMs: 5 });
      rot.ponerAjustes({ porDia: 3, desde: '10:00', hasta: '20:00', porDelante: 2, ingesta: '23:00' });
      const nueva = async (t) => { const p = jarvis.crearPieza({ titulo: t, estado: 'listo', archivos: [await archivos.guardar(createReadStream(vid), { nombre: `${t}.mp4`, mime: 'video/mp4' })] }); rot.anadirDeBiblioteca({ piezas: [p.id] }); return rot.fondo().find((x) => x.pieza_id === p.id).id; };
      for (let i = 1; i <= 8; i++) await nueva(`Viejo ${i}`);
      await rot.ciclo(); // los 3 días por delante programados con lo que había (queda un hueco)
      const enPlan = () => db.prepare('SELECT COUNT(*) AS n FROM rotacion_plan WHERE pieza_id IS NOT NULL').get().n;
      const antes = enPlan();
      assert.equal(antes, 8);
      // Pasa el día: entra contenido nuevo y una story; nada se programa hasta la hora
      const n1 = await nueva('Nuevo 1');
      const n2 = await nueva('Nuevo 2');
      const n3 = await nueva('Nuevo 3');
      const st = await nueva('Story de hoy');
      db.prepare("UPDATE rotacion_fondo SET story_id = 'S1' WHERE id = ?").run(st);
      const deHoy = (id, d = '2026-12-10') => db.prepare('UPDATE piezas SET carpeta = ? WHERE id = (SELECT pieza_id FROM rotacion_fondo WHERE id = ?)').run(`Stories/${d}`, id);
      deHoy(st);
      // Una story de ayer: no va en «Stories de hoy»
      const ayer = await nueva('Story de ayer');
      db.prepare("UPDATE rotacion_fondo SET story_id = 'S0' WHERE id = ?").run(ayer);
      deHoy(ayer, '2026-12-09');
      // Tres stories en la entrada: JARVIS las mira y las clasifica
      const entrada = {};
      for (const [k, desc] of [['sirve', 'un consejo'], ['no', 'cuenta atrás para el directo'], ['duda', 'quizá siga en otra']]) {
        entrada[k] = await nueva(`Story ${k}`);
        db.prepare('UPDATE rotacion_fondo SET story_id = ?, util = NULL, descripcion = ? WHERE id = ?').run(`E-${k}`, desc, entrada[k]);
        deHoy(entrada[k]);
      }
      assert.equal(rot.verCajas().entrada.length, 3, 'en el contenedor general, sin mirar');
      // Hasta la revisión de las 12:00 no entra nada nuevo en los contenedores
      await rot.vuelta();
      assert.deepEqual(rot.verCajas().nuevo, []);
      ahora.setHours(12, 0);
      await rot.revision();
      assert.equal(enPlan(), antes);
      const cj = rot.verCajas();
      assert.deepEqual(cj.entrada, []);
      assert.ok(cj.stories.some((x) => x.id === entrada.sirve));
      assert.deepEqual(cj.pendiente.map((x) => [x.id, x.motivo]), [[entrada.duda, 'depende de otra story']], 'la dudosa espera a que decidas');
      assert.deepEqual(cj.residuos.map((x) => [x.id, x.motivo]), [[entrada.no, 'JARVIS: solo vale ese día']]);
      rot.quitarDeCaja([entrada.duda]); // decides que no
      rot.vaciarResiduos([entrada.no]);
      assert.equal(rot.fondo().some((x) => x.id === entrada.no), false, 'vaciar residuos la borra del todo');
      rot.quitarDeCaja([entrada.sirve]);
      assert.equal(enPlan(), antes, 'durante el día no se programa nada nuevo');
      let c = rot.verCajas();
      assert.deepEqual(c.stories.map((x) => x.titulo), ['Story de hoy'], 'solo las stories de hoy');
      assert.deepEqual(c.nuevo.map((x) => x.titulo), ['Nuevo 1', 'Nuevo 2', 'Nuevo 3']);
      assert.deepEqual(c.residuos.map((x) => x.titulo).sort(), ['Story duda', 'Story sirve']);
      assert.equal(c.repe.length, 0, 'el hueco que queda es para lo nuevo: no hace falta republicar nada');
      // Quitas uno, cambias el orden y a otro le das tu hora
      rot.quitarDeCaja([n2]);
      rot.ordenarCaja([n3, n1]);
      rot.horaEnCaja(n1, { fecha: '2026-12-12', hora: '21:37' });
      assert.throws(() => rot.horaEnCaja(n3, { fecha: '2026-12-09', hora: '10:00' }), /ya ha pasado/);
      await rot.vuelta();
      c = rot.verCajas();
      assert.deepEqual(c.nuevo.map((x) => x.titulo), ['Nuevo 3', 'Nuevo 1']);
      assert.deepEqual(c.residuos.map((x) => [x.titulo, x.motivo]).filter((x) => x[0] === 'Nuevo 2'), [['Nuevo 2', 'lo has quitado tú']], 'lo quitado va a residuos y no vuelve a entrar solo');
      // Al día siguiente: en «Ya publicadas» solo va lo que sale ese día (aún nada); los huecos libres se llenan
      // igual al programar, con lo publicado hace más tiempo
      ahora.setDate(11); ahora.setHours(9, 0);
      await rot.vuelta();
      c = rot.verCajas();
      assert.deepEqual(c.repe, []);
      // A la hora de programar
      ahora.setHours(23, 0);
      const r = await rot.ciclo();
      assert.equal(r.manuales, 1);
      const pl = (id) => db.prepare('SELECT fecha, hora FROM rotacion_plan WHERE fondo_id = ? AND pieza_id IS NOT NULL').all(id);
      assert.deepEqual(pl(n1).map((x) => [x.fecha, x.hora]), [['2026-12-12', '21:37']], 'a tu hora');
      assert.equal(pl(n3).length, 1);
      assert.equal(pl(st).length, 1);
      assert.equal(pl(n2).length, 0, 'lo quitado no se programa');
      c = rot.verCajas();
      assert.ok(c.residuos.some((x) => x.titulo === 'Nuevo 2'), 'sigue en residuos hasta que lo recuperes');
      assert.deepEqual(c.publicacion.map((x) => x.titulo), [], 'todo ha cabido');
      assert.ok(c.reparto.total >= 4 && c.reparto.items.some((x) => x.titulo === 'Nuevo 1' && x.hora === '21:37'), 'el contenedor de publicación dice qué ha repartido y dónde');
      rot.devolverACaja([n2]);
      assert.deepEqual(rot.verCajas().nuevo.map((x) => x.titulo), ['Nuevo 2']);
      assert.equal(rot.verCajas().residuos.length, 2);
      // Lo que metes tú a mano
      const viejo = rot.fondo().find((x) => x.veces && !pl(x.id).some((y) => y.fecha >= '2026-12-11') && !rot.verCajas().repe.some((z) => z.id === x.id));
      if (viejo) { rot.meterEnCaja([viejo.id]); assert.ok(rot.verCajas().repe.some((x) => x.id === viejo.id && x.fijo)); }
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  test('en cada revisión, lo que ha salido hoy entra en «Ya publicadas» (al abrir el Engine no se añade nada)', { timeout: 60_000 }, async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'jarvis-cajas2-'));
    try {
      const db = openDb(':memory:');
      const jarvis = createJarvis({ db, vault: createVault(path.join(dir, 'V')) });
      const archivos = createArchivos({ dir: path.join(dir, 'contenido') });
      const vid = path.join(dir, 'v.mp4');
      writeFileSync(vid, 'x');
      const ahora = new Date('2026-12-10T08:00:00');
      const rot = createRotacion({ db, jarvis, archivos, dirAudios: path.join(dir, 'a'), ahora: () => ahora, esperaMs: 5 });
      rot.ponerAjustes({ porDia: 3, desde: '10:00', hasta: '20:00', porDelante: 1 });
      for (let i = 1; i <= 9; i++) { const p = jarvis.crearPieza({ titulo: `Reel ${i}`, estado: 'listo', archivos: [await archivos.guardar(createReadStream(vid), { nombre: 'r.mp4', mime: 'video/mp4' })] }); rot.anadirDeBiblioteca({ piezas: [p.id] }); }
      await rot.ciclo(); // hoy y mañana: 3 + 3
      for (const x of rot.verPlan('2026-12-10')) db.prepare("UPDATE piezas SET ig_estado = 'publicado' WHERE id = ?").run(x.pieza.id);
      rot.ponerAjustes({ porDelante: 3 });
      ahora.setHours(21, 0);
      assert.deepEqual((await rot.estado()).cajas.repe, [], 'hasta la revisión no entra');
      await rot.revision();
      const c = (await rot.estado()).cajas;
      assert.deepEqual(c.publicacion.map((x) => x.titulo), ['Reel 7', 'Reel 8', 'Reel 9'], 'lo que aún no ha salido y no cupo espera delante, en publicación');
      assert.equal(c.repe.length, 3, 'lo que ha salido hoy vuelve para los huecos que quedan (6 libres en los días 12 y 13 − 3 nuevas)');
      assert.ok(c.repe.every((x) => x.veces === 1));
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});

test('«Aún no han salido» es solo lo nuevo sin programar: las versiones de un vídeo del Laboratorio cuentan como uno', { timeout: 60_000 }, async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'jarvis-cajas-fam-'));
  try {
    const db = openDb(':memory:');
    const jarvis = createJarvis({ db, vault: createVault(path.join(dir, 'V')) });
    const archivos = createArchivos({ dir: path.join(dir, 'contenido') });
    const vid = path.join(dir, 'v.mp4');
    writeFileSync(vid, 'x');
    const ahora = new Date('2026-12-10T08:00:00');
    const rot = createRotacion({ db, jarvis, archivos, dirAudios: path.join(dir, 'a'), ahora: () => ahora, esperaMs: 5 });
    rot.ponerAjustes({ porDia: 1, desde: '10:00', hasta: '20:00', porDelante: 1 });
    const nueva = async (t) => { const p = jarvis.crearPieza({ titulo: t, estado: 'listo', archivos: [await archivos.guardar(createReadStream(vid), { nombre: `${t}.mp4`, mime: 'video/mp4' })] }); rot.anadirDeBiblioteca({ piezas: [p.id] }); return rot.fondo().find((x) => x.pieza_id === p.id).id; };
    const v1 = await nueva('V01-T1');
    const v2 = await nueva('V01-T2');
    const v3 = await nueva('V01-T3');
    for (const [k, id] of [v1, v2, v3].entries()) db.prepare("UPDATE rotacion_fondo SET familia = 'motor:1:1', orden = ? WHERE id = ?").run(k * 100, id);
    await nueva('Otro 1');
    await nueva('Otro 2');
    await nueva('Otro 3');
    await rot.ciclo();
    const programadas = new Set([...rot.verPlan('2026-12-10'), ...rot.verPlan('2026-12-11')].map((x) => x.fondo?.id));
    assert.equal(programadas.size, 2);
    // El fallo de antes: una versión en «Aún no han salido» con otra del mismo vídeo ya programada
    const fam = [v1, v2, v3];
    const famProgramada = fam.some((id) => programadas.has(id));
    const libre = fam.find((id) => !programadas.has(id));
    assert.ok(famProgramada, 'una versión del vídeo del Laboratorio está programada');
    db.prepare("INSERT OR REPLACE INTO rotacion_caja (fondo_id, caja, orden) VALUES (?, 'nuevo', 0)").run(libre);
    rot.llenarCajas();
    const c = rot.verCajas();
    const enCajas = [...c.nuevo, ...c.stories, ...c.publicacion, ...c.repe].map((x) => x.id);
    for (const id of enCajas) assert.ok(!programadas.has(id), 'lo programado no está en los contenedores');
    assert.ok(!fam.some((id) => enCajas.includes(id)), 'ni otra versión del mismo vídeo');
    assert.equal(new Set(enCajas).size, enCajas.length);
    assert.throws(() => rot.meterEnCaja([libre]), /Otra versión/);
    const nuevo = [...c.nuevo, ...c.publicacion];
    assert.ok(nuevo.length >= 1 && nuevo.every((x) => x.titulo.startsWith('Otro')), 'lo nuevo sin programar sí está (lo que no cupo, delante, en publicación)');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('de un vídeo del Laboratorio, en el contenedor va la versión que toca: sin gancho · título 1, gancho 1 · título 1, sin gancho · título 2…', { timeout: 60_000 }, async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'jarvis-cajas-orden-'));
  try {
    const db = openDb(':memory:');
    const jarvis = createJarvis({ db, vault: createVault(path.join(dir, 'V')) });
    const archivos = createArchivos({ dir: path.join(dir, 'contenido') });
    const vid = path.join(dir, 'v.mp4');
    writeFileSync(vid, 'x');
    const ahora = new Date('2026-12-10T08:00:00');
    const rot = createRotacion({ db, jarvis, archivos, dirAudios: path.join(dir, 'a'), ahora: () => ahora, esperaMs: 5 });
    rot.ponerAjustes({ porDia: 4, desde: '10:00', hasta: '20:00', porDelante: 1 });
    const nueva = async (t) => { const p = jarvis.crearPieza({ titulo: t, estado: 'listo', archivos: [await archivos.guardar(createReadStream(vid), { nombre: `${t}.mp4`, mime: 'video/mp4' })] }); rot.anadirDeBiblioteca({ piezas: [p.id] }); return rot.fondo().find((x) => x.pieza_id === p.id).id; };
    // Se añaden desordenadas: gancho 1 · título 2, sin gancho · título 2, gancho 1 · título 1, sin gancho · título 1
    const ids = {};
    for (const [nombre, orden] of [['G1-T2', 101], ['G0-T2', 100], ['G1-T1', 1], ['G0-T1', 0]]) ids[orden] = await nueva(nombre);
    for (const [orden, id] of Object.entries(ids)) db.prepare("UPDATE rotacion_fondo SET familia = 'motor:1:1', orden = ? WHERE id = ?").run(Number(orden), id);
    const enCaja = () => { rot.llenarCajas({ anadir: true }); const c = rot.verCajas(); return [...c.nuevo, ...c.repe, ...c.publicacion].filter((x) => x.version); };
    // Sale hoy: vuelve a «Ya publicadas» con la siguiente versión
    const salir = (id) => {
      const p = jarvis.crearPieza({ titulo: `Salida ${id}`, estado: 'listo', formato: 'reel', fecha: '2026-12-10', hora: '09:00' });
      db.prepare("UPDATE piezas SET ig_estado = 'publicado' WHERE id = ?").run(p.id);
      db.prepare("INSERT INTO rotacion_plan (fecha, hora, fondo_id, pieza_id) VALUES ('2026-12-10', '09:00', ?, ?)").run(id, p.id);
      db.prepare("UPDATE rotacion_fondo SET veces = veces + 1, ultima = '2026-12-10' WHERE id = ?").run(id);
    };
    let l = enCaja();
    assert.equal(l.length, 1, 'el vídeo, una sola vez');
    assert.deepEqual([l[0].id, l[0].version], [ids[0], { texto: 'Sin gancho · título 1', puesto: 1, de: 4 }]);
    salir(ids[0]);
    l = enCaja();
    assert.deepEqual([l.length, l[0].id, l[0].version.texto, l[0].version.puesto], [1, ids[1], 'Gancho 1 · título 1', 2], 'la siguiente vez, la siguiente versión');
    salir(ids[1]);
    l = enCaja();
    assert.deepEqual([l[0].id, l[0].version.texto], [ids[100], 'Sin gancho · título 2'], 'acabados los ganchos del título 1, sin gancho con el título 2');
    salir(ids[100]);
    salir(ids[101]);
    l = enCaja();
    assert.deepEqual([l[0].id, l[0].version.texto], [ids[0], 'Sin gancho · título 1'], 'al acabar, vuelta a empezar');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('«Ya publicadas» es lo que sale hoy, según se publica (de un vídeo del Laboratorio, su siguiente versión)', { timeout: 60_000 }, async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'jarvis-cajas-repe-'));
  try {
    const db = openDb(':memory:');
    const jarvis = createJarvis({ db, vault: createVault(path.join(dir, 'V')) });
    const archivos = createArchivos({ dir: path.join(dir, 'contenido') });
    const vid = path.join(dir, 'v.mp4');
    writeFileSync(vid, 'x');
    const ahora = new Date('2026-12-10T15:00:00');
    // Con JARVIS (aún no ha mirado ningún vídeo): no cambia nada
    const rot = createRotacion({ db, jarvis, archivos, dirAudios: path.join(dir, 'a'), redactar: async () => '{}', ahora: () => ahora, esperaMs: 5 });
    rot.ponerAjustes({ porDia: 2, desde: '10:00', hasta: '20:00', porDelante: 5 });
    const ids = [];
    for (let i = 1; i <= 6; i++) {
      const p = jarvis.crearPieza({ titulo: `Pieza ${i}`, estado: 'listo', archivos: [await archivos.guardar(createReadStream(vid), { nombre: `p${i}.mp4`, mime: 'video/mp4' })] });
      rot.anadirDeBiblioteca({ piezas: [p.id] });
      ids.push(rot.fondo().find((x) => x.pieza_id === p.id).id);
    }
    // 5 y 6: dos versiones de un vídeo del Laboratorio (sin gancho · título 1 y gancho 1 · título 1)
    db.prepare("UPDATE rotacion_fondo SET familia = 'motor:1:1', orden = 0 WHERE id = ?").run(ids[4]);
    db.prepare("UPDATE rotacion_fondo SET familia = 'motor:1:1', orden = 1 WHERE id = ?").run(ids[5]);
    db.prepare("UPDATE rotacion_fondo SET util = 1").run();
    // Salieron hace días 1 y 2; hoy, la 3 (a las 12:00), la versión sin gancho (11:00); la 4 sale hoy a las 18:00 (aún no)
    const salida = (id, fecha, hora, estado) => {
      const p = jarvis.crearPieza({ titulo: `Salida ${id}`, estado: 'listo', formato: 'reel', fecha, hora });
      if (estado) db.prepare('UPDATE piezas SET ig_estado = ? WHERE id = ?').run(estado, p.id);
      db.prepare('INSERT INTO rotacion_plan (fecha, hora, fondo_id, pieza_id) VALUES (?, ?, ?, ?)').run(fecha, hora, id, p.id);
      db.prepare('UPDATE rotacion_fondo SET veces = veces + 1, ultima = ? WHERE id = ?').run(fecha, id);
    };
    salida(ids[0], '2026-12-01', '10:00', 'publicado');
    salida(ids[1], '2026-12-02', '10:00', 'publicado');
    salida(ids[2], '2026-12-10', '12:00', 'publicado');
    salida(ids[4], '2026-12-10', '11:00', 'publicado');
    salida(ids[3], '2026-12-10', '18:00', null);
    rot.llenarCajas({ anadir: true });
    let c = rot.verCajas();
    assert.deepEqual(c.repe.map((x) => x.titulo), ['Pieza 6', 'Pieza 3'], 'lo de hoy, en el orden en que salió; del vídeo del Laboratorio, la siguiente versión');
    assert.equal(c.repe[0].version.texto, 'Gancho 1 · título 1');
    assert.equal(c.publicadasHoy, 2);
    // A las 18:00 sale la 4: entra al momento
    db.prepare("UPDATE piezas SET ig_estado = 'publicado' WHERE titulo = ?").run(`Salida ${ids[3]}`);
    rot.llenarCajas({ anadir: true });
    c = rot.verCajas();
    assert.deepEqual(c.repe.map((x) => x.titulo), ['Pieza 6', 'Pieza 3', 'Pieza 4']);
    // Al día siguiente, lo de ayer ya no está (lo que no se programó vuelve con lo publicado hace más tiempo)
    ahora.setDate(11);
    rot.llenarCajas({ anadir: true });
    assert.deepEqual(rot.verCajas().repe, []);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

describe('Tipos de contenido: cada día alterna testimonio, reflexión, éxito, tú hablando…', () => {
  test('el nombre delante del guion es el cliente; los tipos se reparten y se alternan', () => {
    assert.equal(personaDelTitulo('Rober - Beneficio personal'), 'Rober');
    assert.equal(personaDelTitulo('MireyaYJulia - Resultados'), 'MireyaYJulia');
    assert.equal(personaDelTitulo('Ana López – mi experiencia'), 'Ana López');
    for (const t of ['Semana · 2 dic 14:00 · Hoy', 'RC 2026-12-05 · VID', 'Reflexión - el miedo', 'Tips - 3 errores', 'hola - qué tal', 'Sin guion']) assert.equal(personaDelTitulo(t), null, t);
    const f = (id, categoria, o = {}) => ({ id, categoria, cliente: 0, ...o });
    assert.equal(tipoDe(f(1, 'testimonio')), null, 'si no es cliente no es testimonio');
    assert.equal(tipoDe(f(1, 'reflexion', { cliente: 1 })), 'testimonio');
    const lista = [f(1, 'reflexion'), f(2, 'reflexion'), f(3, 'reflexion'), f(4, 'exito'), f(5, 'yo'), f(6, 'exito')];
    assert.deepEqual(porTipos(lista, 4).map((x) => x.id), [1, 4, 5, 2], 'uno de cada tipo antes de repetir');
    assert.deepEqual(porTipos(lista, 2, [f(9, 'reflexion')]).map((x) => x.id), [4, 5], 'cuenta lo que ya había');
    const orden = alternar(lista, 'x');
    for (let i = 1; i < orden.length; i++) assert.notEqual(orden[i].categoria, orden[i - 1].categoria, 'nunca dos del mismo tipo seguidos');
    assert.deepEqual(mezclar({ elegidos: [f(1, null, { cliente: 1 }), f(2, null, { cliente: 1 }), f(3, 'yo'), f(4, 'exito'), f(5, 'reflexion')], n: 4, tope: 1 }).elegidos.map((x) => x.id), [1, 3, 4, 5], 'los testimonios, como mucho lo que les toca');
  });

  test('de punta a punta: JARVIS pone el tipo, «Nombre - …» es un cliente y cada día sale uno de cada', { timeout: 90_000 }, async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'jarvis-tipos-'));
    try {
      const db = openDb(':memory:');
      const jarvis = createJarvis({ db, vault: createVault(path.join(dir, 'V')) });
      const archivos = createArchivos({ dir: path.join(dir, 'contenido') });
      const vid = path.join(dir, 'v.mp4');
      writeFileSync(vid, 'x');
      const ahora = new Date('2026-12-10T08:00:00');
      const redactar = async ({ prompt }) => {
        if (/CLIENTE hablando/.test(prompt)) {
          // JARVIS no ve los clientes (el nombre del título manda) y pone el tipo por el título
          return JSON.stringify({ clientes: prompt.split('\n').filter((l) => /^\d+\. /.test(l)).map((l) => ({ cliente: false, nombre: null, tipo: /Reflexión/.test(l) ? 'reflexion' : /Éxito/.test(l) ? 'exito' : /Hablo/.test(l) ? 'yo' : 'otro' })) });
        }
        const n = Number(prompt.match(/para cada uno de estos (\d+) reels/)[1]);
        return JSON.stringify({ captions: [...Array(n)].map((_, i) => `C${i}`) });
      };
      const rot = createRotacion({ db, jarvis, archivos, dirAudios: path.join(dir, 'a'), redactar, ahora: () => ahora, esperaMs: 5 });
      rot.ponerAjustes({ porDia: 4, desde: '10:00', hasta: '20:00', porDelante: 2 });
      const nueva = async (t) => { const p = jarvis.crearPieza({ titulo: t, estado: 'listo', archivos: [await archivos.guardar(createReadStream(vid), { nombre: `${t}.mp4`, mime: 'video/mp4' })] }); rot.anadirDeBiblioteca({ piezas: [p.id] }); return rot.fondo().find((x) => x.pieza_id === p.id).id; };
      for (const t of ['Rober - Beneficio personal', 'Rober - Antes y después', 'Gori - Tres partes', 'Gori - El cambio', 'Frodo - Mi historia', 'Frodo - Lo que aprendí']) await nueva(t);
      for (const t of ['Reflexión 1', 'Reflexión 2', 'Reflexión 3', 'Éxito 1', 'Éxito 2', 'Éxito 3', 'Hablo 1', 'Hablo 2', 'Hablo 3']) await nueva(t);
      await rot.ciclo();
      assert.deepEqual(rot.fondo({ tipo: 'cliente' }).map((x) => x.persona).sort(), ['Frodo', 'Frodo', 'Gori', 'Gori', 'Rober', 'Rober'], 'el nombre delante del guion');
      const e = await rot.estado();
      assert.deepEqual(e.fondo.tipos, { testimonio: 6, reflexion: 3, exito: 3, yo: 3, otro: 0, sintipo: 0 });
      const personas = [];
      for (const fecha of ['2026-12-10', '2026-12-11', '2026-12-12']) {
        const plan = rot.verPlan(fecha);
        assert.deepEqual(plan.map((x) => x.contenido).sort(), ['exito', 'reflexion', 'testimonio', 'yo'], `${fecha}: uno de cada tipo`);
        personas.push(...plan.filter((x) => x.cliente).map((x) => x.persona));
      }
      assert.deepEqual([...personas].sort(), ['Frodo', 'Gori', 'Rober'], 'un testimonio al día y cada día una persona distinta');
      assert.equal((await rot.ciclo()).rehechas, 0, 'estable');
      // Cambias el tipo: un «Hablo» que en realidad es una reflexión; y otro que es un testimonio (pasa a ser cliente)
      const hablo = rot.fondo({ tipo: 'yo' });
      rot.cambiarFondo(hablo[0].id, { tipo: 'reflexion' });
      rot.cambiarFondo(hablo[1].id, { tipo: 'testimonio' });
      assert.equal(rot.fondo().find((x) => x.id === hablo[0].id).contenido, 'reflexion');
      assert.ok(esCliente(rot.fondo().find((x) => x.id === hablo[1].id)));
      assert.equal(rot.marcas().porFondo[hablo[1].id].contenido, 'testimonio');
      assert.throws(() => rot.cambiarFondo(hablo[2].id, { tipo: 'raro' }), /Tipo no válido/);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  test('en cuanto JARVIS sabe el tipo, los días con dos del mismo tipo seguidos se rehacen', { timeout: 90_000 }, async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'jarvis-tipos2-'));
    try {
      const db = openDb(':memory:');
      const jarvis = createJarvis({ db, vault: createVault(path.join(dir, 'V')) });
      const archivos = createArchivos({ dir: path.join(dir, 'contenido') });
      const vid = path.join(dir, 'v.mp4');
      writeFileSync(vid, 'x');
      const ahora = new Date('2026-12-10T08:00:00');
      let conJarvis = false;
      const redactar = async ({ prompt }) => {
        if (/CLIENTE hablando/.test(prompt)) {
          if (!conJarvis) throw new Error('sin JARVIS');
          return JSON.stringify({ clientes: prompt.split('\n').filter((l) => /^\d+\. /.test(l)).map((l) => ({ cliente: false, nombre: null, tipo: /Reflexión/.test(l) ? 'reflexion' : 'exito' })) });
        }
        const n = Number(prompt.match(/para cada uno de estos (\d+) reels/)[1]);
        return JSON.stringify({ captions: [...Array(n)].map((_, i) => `C${i}`) });
      };
      const rot = createRotacion({ db, jarvis, archivos, dirAudios: path.join(dir, 'a'), redactar, ahora: () => ahora, esperaMs: 5 });
      rot.ponerAjustes({ porDia: 4, desde: '10:00', hasta: '20:00', porDelante: 1 });
      const nueva = async (t) => { const p = jarvis.crearPieza({ titulo: t, estado: 'listo', archivos: [await archivos.guardar(createReadStream(vid), { nombre: `${t}.mp4`, mime: 'video/mp4' })] }); rot.anadirDeBiblioteca({ piezas: [p.id] }); };
      for (const t of ['Reflexión 1', 'Reflexión 2', 'Reflexión 3', 'Reflexión 4', 'Éxito 1', 'Éxito 2', 'Éxito 3', 'Éxito 4']) await nueva(t);
      // Sin JARVIS no se sabe el tipo: los días salen como salen
      await rot.ciclo();
      conJarvis = true;
      ahora.setHours(9, 0);
      await rot.ciclo();
      for (const fecha of ['2026-12-10', '2026-12-11']) {
        const plan = rot.verPlan(fecha);
        assert.equal(plan.length, 4);
        for (let i = 1; i < plan.length; i++) assert.notEqual(plan[i].contenido, plan[i - 1].contenido, `${fecha}: dos del mismo tipo seguidos (${plan.map((x) => x.contenido)})`);
      }
      assert.equal((await rot.ciclo()).rehechas, 0, 'estable');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});

test('las revisiones del día (12:00, 17:00 y 23:00) llenan los contenedores; «Aún no han salido» es solo lo nuevo sin programar', { timeout: 60_000 }, async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'jarvis-revisiones-'));
  try {
    const db = openDb(':memory:');
    const jarvis = createJarvis({ db, vault: createVault(path.join(dir, 'V')) });
    const archivos = createArchivos({ dir: path.join(dir, 'contenido') });
    const vid = path.join(dir, 'v.mp4');
    writeFileSync(vid, 'x');
    const ahora = new Date('2026-12-10T09:00:00');
    const rot = createRotacion({ db, jarvis, archivos, dirAudios: path.join(dir, 'a'), ahora: () => ahora, esperaMs: 5 });
    assert.equal(rot.config().revisiones, '12:00, 17:00, 23:00');
    assert.throws(() => rot.ponerAjustes({ revisiones: '12h' }), /Las revisiones/);
    rot.ponerAjustes({ activa: true, porDia: 2, desde: '10:00', hasta: '20:00', porDelante: 1, revisiones: '17:00,12:00, 23:00' });
    assert.equal(rot.config().revisiones, '12:00, 17:00, 23:00');
    const nueva = async (t, o = {}) => { const p = jarvis.crearPieza({ titulo: t, estado: 'listo', ...o, archivos: [await archivos.guardar(createReadStream(vid), { nombre: `${t}.mp4`, mime: 'video/mp4' })] }); rot.anadirDeBiblioteca({ piezas: [p.id] }); return p; };
    await nueva('Subido hoy');
    const yaSalio = await nueva('Ya salió en Instagram');
    db.prepare("UPDATE piezas SET ig_estado = 'publicado' WHERE id = ?").run(yaSalio.id);
    await nueva('Programado a mano', { fecha: '2026-12-15', hora: '10:00', publicar_ig: true });
    db.prepare("UPDATE piezas SET publicar_ig = 1, fecha = '2026-12-15' WHERE titulo = 'Programado a mano'").run();
    const nuevo = () => rot.verCajas().nuevo.map((x) => x.titulo);
    assert.equal(await rot.revisar(), 'cola', 'antes de las 12:00 no hay revisión');
    assert.deepEqual(nuevo(), []);
    ahora.setHours(12, 5);
    assert.equal(await rot.revisar(), 'revision');
    assert.deepEqual(nuevo(), ['Subido hoy'], 'ni lo que ya salió en Instagram ni lo programado a mano en el calendario');
    ahora.setHours(12, 30);
    assert.notEqual(await rot.revisar(), 'revision', 'una sola vez');
    ahora.setHours(17, 1);
    assert.equal(await rot.revisar(), 'revision');
    assert.equal((await rot.estado()).proximaRevision, '23:00');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('«Ya publicadas» cuenta todo lo que ha salido hoy en Instagram, aunque el plan diga otro día o se publicara desde el calendario', { timeout: 60_000 }, async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'jarvis-pubhoy-'));
  try {
    const db = openDb(':memory:');
    const jarvis = createJarvis({ db, vault: createVault(path.join(dir, 'V')) });
    const archivos = createArchivos({ dir: path.join(dir, 'contenido') });
    const vid = path.join(dir, 'v.mp4');
    writeFileSync(vid, 'x');
    const ahora = new Date('2026-12-10T19:00:00');
    const rot = createRotacion({ db, jarvis, archivos, dirAudios: path.join(dir, 'a'), ahora: () => ahora, esperaMs: 5 });
    rot.ponerAjustes({ porDia: 2, desde: '10:00', hasta: '20:00', porDelante: 1 });
    const ids = [];
    for (let i = 1; i <= 4; i++) {
      const p = jarvis.crearPieza({ titulo: `Pieza ${i}`, estado: 'listo', archivos: [await archivos.guardar(createReadStream(vid), { nombre: `p${i}.mp4`, mime: 'video/mp4' })] });
      rot.anadirDeBiblioteca({ piezas: [p.id] });
      ids.push(rot.fondo().find((x) => x.pieza_id === p.id).id);
    }
    db.prepare('UPDATE rotacion_fondo SET util = 1').run();
    const salio = (pieza, cuando) => db.prepare("UPDATE piezas SET ig_estado = 'publicado', estado = 'publicado', ig_publicado_en = ? WHERE id = ?").run(new Date(cuando).toISOString(), pieza);
    // 1: su publicación estaba en el plan de ayer, pero salió hoy a las 09:00
    const p1 = jarvis.crearPieza({ titulo: 'Pub 1', estado: 'listo', formato: 'reel', fecha: '2026-12-09', hora: '23:30', origen_ref: `rotacion:${ids[0]}` });
    db.prepare("INSERT INTO rotacion_plan (fecha, hora, fondo_id, pieza_id) VALUES ('2026-12-09', '23:30', ?, ?)").run(ids[0], p1.id);
    db.prepare("UPDATE rotacion_fondo SET veces = 1, ultima = '2026-12-09' WHERE id = ?").run(ids[0]);
    salio(p1.id, '2026-12-10T09:00:00');
    // 2: la propia pieza del fondo, publicada desde el calendario hoy a las 11:00 (nunca pasó por el Engine)
    salio(rot.fondo().find((x) => x.id === ids[1]).pieza_id, '2026-12-10T11:00:00');
    // 3: salió ayer: no cuenta
    const p3 = jarvis.crearPieza({ titulo: 'Pub 3', estado: 'listo', formato: 'reel', fecha: '2026-12-09', hora: '12:00', origen_ref: `rotacion:${ids[2]}` });
    db.prepare("UPDATE rotacion_fondo SET veces = 1, ultima = '2026-12-09' WHERE id = ?").run(ids[2]);
    salio(p3.id, '2026-12-09T12:00:00');
    rot.llenarCajas({ anadir: true });
    const c = rot.verCajas();
    assert.equal(c.publicadasHoy, 2);
    assert.deepEqual(c.repe.map((x) => x.titulo), ['Pieza 1', 'Pieza 2'], 'en el orden en que salieron');
    assert.ok(!c.nuevo.some((x) => x.titulo === 'Pieza 2'), 'lo publicado desde el calendario ya no es nuevo');
    assert.equal(rot.fondo().find((x) => x.id === ids[1]).veces, 1);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ---------- Revisión a fondo: el calendario no se vacía solo, los huecos se cuentan bien y las cifras cuadran ----------
const rows = (db, sql, ...a) => db.prepare(sql).all(...a);
const montar = (dir, ahora, extra = {}) => {
  const db = openDb(':memory:');
  const jarvis = createJarvis({ db, vault: createVault(path.join(dir, 'V')) });
  const archivos = createArchivos({ dir: path.join(dir, 'contenido') });
  const vid = path.join(dir, 'v.mp4');
  writeFileSync(vid, 'x');
  const rot = createRotacion({ db, jarvis, archivos, dirAudios: path.join(dir, 'a'), ahora, esperaMs: 5, ...extra });
  const nueva = async (t) => { const p = jarvis.crearPieza({ titulo: t, estado: 'listo', archivos: [await archivos.guardar(createReadStream(vid), { nombre: `${t}.mp4`, mime: 'video/mp4' })] }); rot.anadirDeBiblioteca({ piezas: [p.id] }); return rot.fondo().find((f) => f.pieza_id === p.id).id; };
  return { db, jarvis, archivos, rot, nueva };
};

test('lo programado por delante no se vacía entre una programación y otra, aunque el fondo no dé para alternar bien los tipos', { timeout: 90_000 }, async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'jarvis-estable-'));
  try {
    let ahora = new Date('2026-12-10T08:00:00');
    const { db, rot, nueva } = montar(dir, () => ahora);
    rot.ponerAjustes({ porDia: 4, desde: '10:00', hasta: '20:00', porDelante: 3, aprender: false });
    // Casi todo del mismo tipo: los días salen con más «tú hablando» de lo que tocaría con dos tipos
    for (let i = 1; i <= 14; i++) rot.cambiarFondo(await nueva(`Yo ${i}`), { tipo: 'yo' });
    for (let i = 1; i <= 2; i++) rot.cambiarFondo(await nueva(`Reflexión ${i}`), { tipo: 'reflexion' });
    const porDia = () => Object.fromEntries(rows(db, "SELECT fecha, COUNT(*) AS n FROM rotacion_plan WHERE pieza_id IS NOT NULL GROUP BY fecha ORDER BY fecha").map((r) => [r.fecha, r.n]));
    const r = await rot.ciclo();
    assert.equal(r.programadas, 16, JSON.stringify(r));
    const lleno = { '2026-12-10': 4, '2026-12-11': 4, '2026-12-12': 4, '2026-12-13': 4 };
    assert.deepEqual(porDia(), lleno);
    const piezas = rows(db, 'SELECT pieza_id FROM rotacion_plan ORDER BY id').map((x) => x.pieza_id);
    // Las pasadas de cada 15 minutos durante el día: no tocan lo de más adelante ni rehacen lo que acaba de repartir
    rot.ponerAjustes({ activa: true });
    for (const h of ['08:20', '08:40', '09:00', '15:00']) {
      ahora = new Date(`2026-12-10T${h}:00`);
      await rot.revisar();
      assert.deepEqual(porDia(), lleno, `a las ${h}`);
    }
    assert.deepEqual(rows(db, 'SELECT pieza_id FROM rotacion_plan ORDER BY id').map((x) => x.pieza_id), piezas, 'las mismas publicaciones: nada se ha rehecho');
    // La siguiente programación tampoco las rehace (y vale también tras reiniciar: se guarda)
    ahora = new Date('2026-12-10T15:20:00');
    assert.equal((await rot.ciclo()).rehechas, 0);
    assert.ok(Object.keys(JSON.parse(db.prepare("SELECT valor FROM ajustes WHERE clave = 'rotacion_dias_vistos'").get().valor)).length >= 3);
    assert.ok(!rows(db, 'SELECT detalle FROM rotacion_registro').some((x) => /se rehacen/.test(x.detalle || '')), 'ni un día rehecho');
    // Para cuántos días da el fondo
    assert.deepEqual((await rot.estado()).capacidad, { piezas: 16, dias: 4 });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('el cupo del día cuenta lo que ya ha salido por otro lado, y un hueco cuya publicación borraste o moviste queda libre', { timeout: 60_000 }, async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'jarvis-cupo-'));
  try {
    let ahora = new Date('2026-12-10T12:00:00');
    const { db, jarvis, rot, nueva } = montar(dir, () => ahora);
    rot.ponerAjustes({ porDia: 3, desde: '10:00', hasta: '20:00', porDelante: 1 });
    for (const t of ['A', 'B', 'C', 'D', 'E', 'F', 'G']) await nueva(t);
    // Dos publicaciones de fuera del Engine que ya han salido hoy: al publicarse se les quita la casilla
    for (const h of ['10:00', '11:00']) {
      const p = jarvis.crearPieza({ titulo: `Fuera ${h}`, estado: 'listo', formato: 'reel', fecha: '2026-12-10', hora: h });
      db.prepare("UPDATE piezas SET publicar_ig = 0, ig_estado = 'publicado', estado = 'publicado', ig_publicado_en = ? WHERE id = ?").run(new Date(`2026-12-10T${h}:00`).toISOString(), p.id);
    }
    const r = await rot.ciclo();
    assert.equal(rot.verPlan('2026-12-10').length, 1, 'hoy solo cabe una más: 3 al día y ya han salido 2');
    assert.equal(rot.verPlan('2026-12-11').length, 3);
    assert.equal(r.programadas, 4);
    assert.equal((await rot.estado()).libres, 0);
    // Borras una de mañana en el calendario y llevas otra a pasado mañana: quedan dos huecos libres mañana
    const [x, y] = rot.verPlan('2026-12-11');
    jarvis.borrarPieza(x.pieza.id);
    jarvis.actualizarPieza(y.pieza.id, { fecha: '2026-12-12' });
    assert.equal((await rot.estado()).libres, 2);
    assert.equal((await rot.ciclo()).programadas, 2, 'y se vuelven a llenar');
    assert.equal(rows(db, "SELECT COUNT(*) AS n FROM piezas WHERE fecha = '2026-12-11' AND origen_ref LIKE 'rotacion:%'")[0].n, 3);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('si a la hora de programar JARVIS estaba apagado, programa en cuanto vuelve; recién puesto en marcha, espera a su hora', { timeout: 60_000 }, async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'jarvis-noche-'));
  try {
    let ahora = new Date('2026-12-10T10:00:00');
    const { rot, nueva } = montar(dir, () => ahora);
    rot.ponerAjustes({ porDia: 2, desde: '10:00', hasta: '20:00', porDelante: 1, ingesta: '23:30', revisiones: '' });
    for (const t of ['A', 'B', 'C', 'D']) await nueva(t);
    rot.ponerAjustes({ activa: true });
    assert.notEqual(await rot.revisar(), 'noche', 'recién puesto en marcha no programa: espera a las 23:30');
    assert.equal(rot.verPlan('2026-12-11').length, 0);
    ahora = new Date('2026-12-10T23:31:00');
    assert.equal(await rot.revisar(), 'noche');
    assert.equal(rot.verPlan('2026-12-11').length, 2);
    // El día 11 el ordenador se apaga antes de las 23:30 y se enciende el 12 por la mañana
    ahora = new Date('2026-12-12T08:00:00');
    assert.equal(await rot.revisar(), 'noche', 'la programación que no se hizo anoche se hace al volver');
    assert.equal(rot.verPlan('2026-12-12').length, 2);
    ahora = new Date('2026-12-12T08:01:00');
    assert.notEqual(await rot.revisar(), 'noche', 'una sola vez');
    ahora = new Date('2026-12-12T23:30:00');
    assert.equal(await rot.revisar(), 'noche', 'y esa noche, a su hora');
    // En pausa varios días: al volver a ponerlo en marcha no recupera lo de los días en pausa
    rot.ponerAjustes({ activa: false });
    ahora = new Date('2026-12-16T09:00:00');
    rot.ponerAjustes({ activa: true });
    assert.notEqual(await rot.revisar(), 'noche');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('«Ya publicadas» desglosa todo lo que ha salido hoy en Instagram: lo del fondo, lo que no está en el Engine y lo de fuera de JARVIS', { timeout: 60_000 }, async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'jarvis-salidas-'));
  try {
    const ahora = new Date('2026-12-10T19:00:00');
    const { db, jarvis, archivos, rot, nueva } = montar(dir, () => ahora);
    rot.ponerAjustes({ porDia: 2, desde: '10:00', hasta: '20:00', porDelante: 1 });
    const A = await nueva('A');
    const salio = (pieza, h, media = null) => db.prepare("UPDATE piezas SET publicar_ig = 0, ig_estado = 'publicado', estado = 'publicado', ig_publicado_en = ?, ig_media_id = ? WHERE id = ?").run(new Date(`2026-12-10T${h}:00`).toISOString(), media, pieza);
    // A ha salido dos veces hoy (dos publicaciones del Engine)
    db.prepare("UPDATE rotacion_fondo SET veces = 2, ultima = '2026-12-10' WHERE id = ?").run(A);
    for (const h of ['09:00', '13:00']) salio(jarvis.crearPieza({ titulo: `A ${h}`, estado: 'listo', formato: 'reel', fecha: '2026-12-10', hora: h, origen_ref: `rotacion:${A}` }).id, h, `m${h}`);
    // Un reel de la biblioteca que no está en el Engine y un carrusel sin archivo (no se puede añadir)
    const suelto = jarvis.crearPieza({ titulo: 'Reel suelto', estado: 'listo', formato: 'reel', fecha: '2026-12-10', hora: '11:00', archivos: [await archivos.guardar(createReadStream(path.join(dir, 'v.mp4')), { nombre: 's.mp4', mime: 'video/mp4' })] });
    salio(suelto.id, '11:00', 'm-suelto');
    salio(jarvis.crearPieza({ titulo: 'Sin archivo', estado: 'listo', formato: 'post', fecha: '2026-12-10', hora: '12:00' }).id, '12:00');
    // Y dos que Instagram tiene de hoy: una es la de arriba; la otra se publicó desde el móvil
    db.prepare('INSERT INTO ig_media (id, fecha) VALUES (?, ?), (?, ?), (?, ?)').run('m-suelto', new Date('2026-12-10T11:00:00').toISOString(), 'movil', new Date('2026-12-10T16:00:00').toISOString(), 'ayer', new Date('2026-12-09T16:00:00').toISOString());
    // Antes de la revisión: una pieza del fondo (que ha salido dos veces) y dos de la biblioteca sin Engine
    const c = rot.verCajas();
    assert.equal(c.publicadasHoy, 1, 'una pieza del fondo');
    assert.deepEqual({ total: c.salidasHoy.total, delFondo: c.salidasHoy.delFondo, sinFondo: c.salidasHoy.sinFondo.map((x) => [x.titulo, x.anadible]), fueraDeJarvis: c.salidasHoy.fueraDeJarvis }, { total: 5, delFondo: 2, sinFondo: [['Reel suelto', true], ['Sin archivo', false]], fueraDeJarvis: 1 });
    // En la revisión, el reel suelto entra solo en el Engine y en «Ya publicadas»; lo que no se puede reprogramar se ve debajo
    rot.llenarCajas({ anadir: true });
    const d = rot.verCajas();
    assert.deepEqual([d.salidasHoy.total, d.salidasHoy.delFondo, d.salidasHoy.sinFondo.length], [5, 3, 1]);
    assert.deepEqual(d.repe.map((x) => x.titulo), ['A', 'Reel suelto']);
    assert.deepEqual(d.repeYa.map((x) => [x.salio, x.soloVer]), [['12:00', true], ['16:00', true]], 'el carrusel sin archivo y lo publicado desde el móvil');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('al encajar en un día que ya tenía cosas, no deja dos del mismo tipo seguidos si hay otra cosa que poner', () => {
  const yo = (id) => ({ id, categoria: 'yo', clase: 'video' });
  const exito = (id) => ({ id, categoria: 'exito', clase: 'video' });
  const r = encajar({ items: [yo(1), yo(2), exito(3)], horas: ['11:00', '12:00', '13:00'], existentes: [{ hora: '10:00', cliente: false, tipo: 'yo' }] });
  assert.deepEqual(r.map((x) => [x.hora, x.item.id]), [['11:00', 3], ['12:00', 1], ['13:00', 2]], 'junto al «tú hablando» de las 10:00 va el éxito');
  // Los clientes siguen sin ir juntos
  const cli = (id) => ({ id, cliente: true, categoria: 'testimonio', clase: 'video' });
  assert.deepEqual(encajar({ items: [cli(1), yo(2)], horas: ['11:00', '12:00'], existentes: [{ hora: '10:00', cliente: true, tipo: 'testimonio' }] }).map((x) => x.item.id), [2, 1]);
});

test('panel: lo que ya ha salido hoy sigue contando como programado de hoy (al publicarse pierde la casilla)', () => {
  const ahora = new Date(2026, 11, 5, 23, 0);
  const en = (h) => new Date(2026, 11, 5, h).toISOString();
  const piezas = [10, 14, 18].map((h, i) => ({ id: i + 1, titulo: `P${i}`, fecha: '2026-12-05', hora: `${h}:00`, publicar_ig: 0, ig_estado: 'publicado', ig_publicado_en: en(h), ig_media_id: `m${i}` }));
  const r = resumenPanel({ media: [], piezas, porDia: 3, ahora });
  assert.deepEqual([r.hoy.publicadas, r.hoy.programadas, r.hoy.pendientes], [3, 3, 0]);
  assert.equal(r.mes.esperado, 12 + 3, '4 días a 3 + las 3 de hoy');
});

test('«Ya publicadas» enseña todo lo publicado hoy: lo que ya vuelve a estar programado (con su día), lo de la biblioteca (entra en el Engine) y lo de fuera de JARVIS', { timeout: 60_000 }, async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'jarvis-todohoy-'));
  try {
    const db = openDb(':memory:');
    const jarvis = createJarvis({ db, vault: createVault(path.join(dir, 'V')) });
    const archivos = createArchivos({ dir: path.join(dir, 'contenido') });
    const vid = path.join(dir, 'v.mp4');
    writeFileSync(vid, 'x');
    const ahora = new Date('2026-12-10T19:00:00');
    const rot = createRotacion({ db, jarvis, archivos, dirAudios: path.join(dir, 'a'), ahora: () => ahora, esperaMs: 5 });
    rot.ponerAjustes({ porDia: 2, desde: '10:00', hasta: '20:00', porDelante: 3 });
    const pieza = async (t) => jarvis.crearPieza({ titulo: t, estado: 'listo', archivos: [await archivos.guardar(createReadStream(vid), { nombre: `${t}.mp4`, mime: 'video/mp4' })] });
    const ids = [];
    for (const t of ['Suelta', 'V1-G0', 'V1-G1']) { const p = await pieza(t); rot.anadirDeBiblioteca({ piezas: [p.id] }); ids.push(rot.fondo().find((x) => x.pieza_id === p.id).id); }
    db.prepare("UPDATE rotacion_fondo SET familia = 'motor:9:1', orden = 0 WHERE id = ?").run(ids[1]);
    db.prepare("UPDATE rotacion_fondo SET familia = 'motor:9:1', orden = 1 WHERE id = ?").run(ids[2]);
    db.prepare('UPDATE rotacion_fondo SET util = 1').run();
    const salio = (id, cuando) => db.prepare("UPDATE piezas SET ig_estado = 'publicado', estado = 'publicado', ig_publicado_en = ?, publicar_ig = 0 WHERE id = ?").run(new Date(cuando).toISOString(), id);
    const pub = (fondo, fecha, hora, cuando) => {
      const p = jarvis.crearPieza({ titulo: `Pub ${fondo}`, estado: 'listo', formato: 'reel', fecha, hora, origen_ref: `rotacion:${fondo}` });
      db.prepare('INSERT INTO rotacion_plan (fecha, hora, fondo_id, pieza_id) VALUES (?, ?, ?, ?)').run(fecha, hora, fondo, p.id);
      db.prepare('UPDATE rotacion_fondo SET veces = veces + 1, ultima = ? WHERE id = ?').run(fecha, fondo);
      if (cuando) salio(p.id, cuando); else db.prepare('UPDATE piezas SET publicar_ig = 1 WHERE id = ?').run(p.id);
    };
    pub(ids[0], '2026-12-10', '10:00', '2026-12-10T10:00:00'); // suelta: salió hoy, vuelve a su contenedor
    pub(ids[1], '2026-12-10', '11:00', '2026-12-10T11:00:00'); // versión sin gancho: salió hoy…
    pub(ids[2], '2026-12-12', '09:00', null); // …y la siguiente versión ya está programada el 12
    // De la biblioteca, sin Engine: salió hoy a las 12:00
    const lib = await pieza('De la biblioteca');
    salio(lib.id, '2026-12-10T12:00:00');
    // Fuera de JARVIS: solo en Instagram
    db.prepare("INSERT INTO ig_media (id, caption, permalink, fecha) VALUES ('IG1', 'Directo de hoy\nmás texto', 'https://instagram.com/p/x', ?)").run(new Date('2026-12-10T13:00:00').toISOString());
    let c = rot.verCajas();
    assert.deepEqual(c.repeYa.map((x) => [x.titulo.split(' ')[0], x.salio]), [['Suelta', '10:00'], ['V1-G0', '11:00'], ['De', '12:00'], ['Directo', '13:00']], 'antes de la revisión, todo se ve abajo');
    rot.llenarCajas({ anadir: true });
    c = rot.verCajas();
    assert.deepEqual(c.repe.map((x) => x.titulo), ['Suelta', 'De la biblioteca'], 'lo que puede volver a programarse, en su contenedor (lo de la biblioteca ha entrado en el Engine)');
    assert.deepEqual(c.repeYa.map((x) => x.titulo.split(' ')[0]), ['V1-G0', 'Directo']);
    assert.deepEqual(c.repeYa[0].vuelve, { fecha: '2026-12-12', hora: '09:00', version: 'Gancho 1 · título 1' });
    assert.match(c.repeYa[1].motivo, /fuera de JARVIS/);
    assert.equal(c.repe.length + c.repeYa.length, c.salidasHoy.total, 'cuadra con lo que ha salido hoy en Instagram');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('cuando se rehace mañana durante el día, se vuelve a llenar también con las versiones de los vídeos del Laboratorio', { timeout: 90_000 }, async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'jarvis-rehacer-fam-'));
  try {
    let ahora = new Date('2026-12-10T08:00:00');
    const { db, rot, nueva } = montar(dir, () => ahora);
    rot.ponerAjustes({ porDia: 4, desde: '10:00', hasta: '20:00', porDelante: 1, aprender: false });
    // 14 vídeos del Laboratorio con 3 versiones cada uno (tú hablando; cada vídeo, como mucho una vez cada 3 días) y 4
    // testimonios de clientes distintos
    for (let v = 0; v < 14; v++) for (let k = 0; k < 3; k++) {
      const id = await nueva(`V${v} versión ${k}`);
      db.prepare('UPDATE rotacion_fondo SET familia = ?, orden = ?, categoria = ?, cliente = 0, persona = ? WHERE id = ?').run(`motor:${v}:0`, k, 'yo', '', id);
    }
    for (let c = 0; c < 4; c++) rot.cambiarFondo(await nueva(`Cliente${c} - testimonio`), { cliente: true, persona: `Cliente${c}` });
    db.prepare("UPDATE rotacion_fondo SET categoria = 'testimonio' WHERE cliente = 1").run();
    await rot.ciclo();
    const manana = () => rot.verPlan('2026-12-11').filter((x) => x.pieza);
    assert.equal(manana().length, 4);
    // Algo deja mañana con dos clientes seguidos (p. ej. la detección de clientes cambia de opinión)
    const l = manana();
    const noCliente = l.find((x) => !x.cliente);
    db.prepare('UPDATE rotacion_fondo SET cliente = 1, categoria = ?, persona = ? WHERE id = ?').run('testimonio', 'Cliente0', noCliente.fondo.id);
    rot.ponerAjustes({ activa: true });
    ahora = new Date('2026-12-10T08:20:00');
    await rot.revisar();
    assert.ok(rows(db, 'SELECT detalle FROM rotacion_registro').some((x) => /se rehacen/.test(x.detalle || '')), 'mañana se ha rehecho');
    // Ahora las versiones que aún no están en la cola también sirven para llenarlo; en todo caso, en cuanto sale lo de hoy, la siguiente pasada lo vuelve a llenar (sin esperar a la programación de la noche)
    db.prepare("UPDATE piezas SET ig_estado = 'publicado', estado = 'publicado', publicar_ig = 0, ig_publicado_en = ? WHERE fecha = '2026-12-10' AND origen_ref LIKE 'rotacion:%'").run(new Date('2026-12-10T10:00:00').toISOString());
    ahora = new Date('2026-12-10T10:40:00');
    await rot.revisar();
    // Lo publicado hoy ayuda a llenarlo, pero nunca con otra versión de un vídeo que ha salido hoy (una cada 3 días)
    const famDe = (t) => String(t).match(/^V\d+/)?.[0];
    const hoyFam = new Set(rot.verPlan('2026-12-10').filter((x) => x.pieza).map((x) => famDe(x.pieza.titulo)).filter(Boolean));
    assert.ok(manana().length >= 3, manana().map((x) => x.pieza.titulo).join(', '));
    assert.ok(manana().every((x) => !hoyFam.has(famDe(x.pieza.titulo))), `mañana sin versiones de vídeos de hoy: ${manana().map((x) => x.pieza.titulo)}`);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('un reel de prueba publicado no entra solo en el Engine; si lo metes tú, cuenta como nuevo (no ha salido en el feed)', { timeout: 60_000 }, async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'jarvis-prueba-'));
  try {
    const ahora = new Date('2026-12-10T12:00:00');
    const { db, jarvis, archivos, rot } = montar(dir, () => ahora);
    const vid = path.join(dir, 'v.mp4');
    const pieza = async (t, extra) => {
      const p = jarvis.crearPieza({ titulo: t, estado: 'listo', archivos: [await archivos.guardar(createReadStream(vid), { nombre: `${t}.mp4`, mime: 'video/mp4' })] });
      db.prepare("UPDATE piezas SET ig_estado = 'publicado', estado = 'publicado', ig_publicado_en = ?, fecha = '2026-12-10', hora = '11:00', ig_prueba = ? WHERE id = ?").run(new Date('2026-12-10T11:00:00').toISOString(), extra, p.id);
      return p.id;
    };
    const prueba = await pieza('Reel de prueba', 'manual');
    const feed = await pieza('En el feed', null);
    rot.llenarCajas({ anadir: true });
    const enFondo = () => rot.fondo().map((f) => f.pieza_id);
    assert.ok(enFondo().includes(feed), 'lo publicado hoy en el feed entra solo');
    assert.ok(!enFondo().includes(prueba), 'el reel de prueba, no');
    rot.anadirDeBiblioteca({ piezas: [prueba] });
    rot.llenarCajas();
    const f = rot.fondo().find((x) => x.pieza_id === prueba);
    assert.equal(f.veces, 0, 'nuevo: en el feed aún no ha salido');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('una vez: los vídeos de fotos ya programados se rehacen con los huecos en negro; lo publicado y lo cambiado a mano no se tocan', { timeout: 120_000 }, async () => {
  const ff = await rutaFfmpeg();
  const dir = mkdtempSync(path.join(os.tmpdir(), 'jarvis-negro-'));
  try {
    let ahora = new Date('2026-12-10T08:00:00');
    const { db, jarvis, archivos, rot } = montar(dir, () => ahora);
    rot.ponerAjustes({ porDia: 3, desde: '10:00', hasta: '20:00', porDelante: 1, aprender: false, segundosFoto: 3 });
    const foto = path.join(dir, 'captura.png');
    assert.equal(spawnSync(ff, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=white:size=1080x1350', '-frames:v', '1', foto]).status, 0);
    for (const t of ['Captura 1', 'Captura 2', 'Captura 3']) {
      const p = jarvis.crearPieza({ titulo: t, estado: 'listo', archivos: [await archivos.guardar(createReadStream(foto), { nombre: `${t}.png`, mime: 'image/png' })] });
      rot.anadirDeBiblioteca({ piezas: [p.id] });
    }
    await rot.ciclo();
    const plan = rows(db, 'SELECT * FROM rotacion_plan WHERE pieza_id IS NOT NULL ORDER BY hora');
    assert.equal(plan.length, 3);
    const [sale, aMano, normal] = plan;
    db.prepare("UPDATE piezas SET ig_estado = 'publicado', estado = 'publicado' WHERE id = ?").run(sale.pieza_id);
    const otro = await archivos.guardar(createReadStream(foto), { nombre: 'mia.png', mime: 'image/png' });
    jarvis.actualizarPieza(aMano.pieza_id, { archivos: [otro] });
    const r = await rot.rehacerFotosEnNegro();
    assert.equal(r.rehechas, 1, JSON.stringify(r));
    const nueva = jarvis.leerPieza(normal.pieza_id).archivos[0];
    assert.notEqual(nueva.path, normal.render);
    assert.equal(db.prepare('SELECT render FROM rotacion_plan WHERE id = ?').get(normal.id).render, nueva.path);
    assert.ok(!existsSync(archivos.ruta(normal.render)), 'el vídeo viejo se borra');
    assert.equal(jarvis.leerPieza(sale.pieza_id).archivos[0].path, sale.render, 'lo publicado no cambia');
    assert.equal(jarvis.leerPieza(aMano.pieza_id).archivos[0].path, otro.path, 'lo que cambiaste a mano no cambia');
    // Arriba del todo, encima de la captura, es negro (no la captura difuminada)
    const px = spawnSync(ff, ['-v', 'error', '-i', archivos.ruta(nueva.path), '-frames:v', '1', '-vf', 'crop=8:8:536:20', '-f', 'rawvideo', '-pix_fmt', 'gray', '-']).stdout;
    assert.ok(px.length && Math.max(...px) < 30, `negro arriba (${Math.max(...px)})`);
    // La revisión de cada 15 minutos lo hace solo una vez
    rot.ponerAjustes({ activa: true });
    await rot.revisar();
    assert.equal(JSON.parse(db.prepare("SELECT valor FROM ajustes WHERE clave = 'rotacion_fotos_negro_v1'").get().valor), true);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('«Revisar ahora» dice qué pasó con las stories, también si Instagram falla', { timeout: 60_000 }, async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'jarvis-rotacion-'));
  try {
    const db = openDb(':memory:');
    const jarvis = createJarvis({ db, vault: createVault(path.join(dir, 'V')) });
    const archivos = createArchivos({ dir: path.join(dir, 'contenido') });
    const falla = createRotacion({ db, jarvis, archivos, instagram: { stories: async () => { throw new Error('token caducado'); } }, dirAudios: path.join(dir, 'a') });
    const r = await falla.revision();
    assert.equal(r.stories.error, 'token caducado');
    const vacia = createRotacion({ db, jarvis, archivos, instagram: { stories: async () => ({ stories: [] }) }, dirAudios: path.join(dir, 'a') });
    assert.deepEqual((await vacia.revision()).stories, { nuevas: 0, yaEstaban: 0, eliminadas: 0, sinArchivo: 0 });
    const sinVideo = createRotacion({ db, jarvis, archivos, instagram: { stories: async () => ({ stories: [{ id: 'X1', tipo: 'video', media_url: null }] }) }, dirAudios: path.join(dir, 'a') });
    assert.equal((await sinVideo.revision()).stories.sinArchivo, 1, 'la story sin archivo se cuenta, no desaparece sin más');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('las imágenes de Frases salen del Engine como post 4:5 (no como reel); lo ya programado como reel pasa a post una vez', { timeout: 120_000 }, async () => {
  const ff = await rutaFfmpeg();
  const dir = mkdtempSync(path.join(os.tmpdir(), 'jarvis-frase-post-'));
  try {
    const ahora = new Date('2026-12-10T08:00:00');
    const { db, jarvis, archivos, rot } = montar(dir, () => ahora);
    rot.ponerAjustes({ porDia: 2, desde: '10:00', hasta: '20:00', porDelante: 1, aprender: false, segundosFoto: 3 });
    const foto = path.join(dir, 'frase.jpg');
    assert.equal(spawnSync(ff, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=white:size=1080x1350', '-frames:v', '1', foto]).status, 0);
    const frase = jarvis.crearPieza({ titulo: 'Frase', estado: 'listo', formato: 'post', carpeta: 'Frases', origen_ref: 'frase:1', archivos: [await archivos.guardar(createReadStream(foto), { nombre: 'frase-1.jpg', mime: 'image/jpeg' })] });
    const captura = jarvis.crearPieza({ titulo: 'Captura', estado: 'listo', archivos: [await archivos.guardar(createReadStream(foto), { nombre: 'captura.jpg', mime: 'image/jpeg' })] });
    rot.anadirDeBiblioteca({ piezas: [frase.id, captura.id] });
    await rot.ciclo();
    const plan = rows(db, 'SELECT * FROM rotacion_plan WHERE pieza_id IS NOT NULL');
    const deFondo = (pid) => plan.find((pl) => rot.fondo().find((f) => f.id === pl.fondo_id)?.pieza_id === pid);
    const pF = jarvis.leerPieza(deFondo(frase.id).pieza_id);
    assert.equal(pF.formato, 'post');
    assert.equal(pF.archivos[0].path, frase.archivos[0].path, 'la imagen tal cual');
    assert.equal(deFondo(frase.id).render, null);
    const pC = jarvis.leerPieza(deFondo(captura.id).pieza_id);
    assert.equal(pC.formato, 'reel', 'una captura normal sigue siendo reel');
    assert.match(pC.archivos[0].mime, /^video\//);
    // Una frase que se programó antes como reel: pasa a post y su vídeo se borra
    const pl = deFondo(frase.id);
    const video = await archivos.guardar(createReadStream(foto), { nombre: 'viejo.mp4', mime: 'video/mp4' });
    jarvis.actualizarPieza(pl.pieza_id, { archivos: [video], formato: 'reel' });
    db.prepare('UPDATE rotacion_plan SET render = ? WHERE id = ?').run(video.path, pl.id);
    assert.equal(rot.frasesAPost(), 1);
    assert.equal(jarvis.leerPieza(pl.pieza_id).formato, 'post');
    assert.ok(!existsSync(archivos.ruta(video.path)), 'el reel viejo se borra');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('si hoy se ha quedado corto y ya no quedan horas fijas, lo que falta se reparte entre ahora y el final de la franja', { timeout: 90_000 }, async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'jarvis-corto-'));
  try {
    const ahora = new Date('2026-12-10T17:00:00');
    const { db, rot, nueva } = montar(dir, () => ahora);
    // 10 al día de 08:00 a 20:00 (una cada 80 min): a las 17:00 solo quedan 2 horas fijas (18:40 y 20:00)
    rot.ponerAjustes({ porDia: 10, desde: '08:00', hasta: '20:00', porDelante: 1, aprender: false });
    for (let i = 1; i <= 12; i++) rot.cambiarFondo(await nueva(`Pieza ${i}`), { tipo: 'reflexion' });
    const r = await rot.planificar('2026-12-10', { completar: true });
    const horas = rows(db, "SELECT hora FROM rotacion_plan WHERE fecha = '2026-12-10' AND pieza_id IS NOT NULL ORDER BY hora").map((x) => x.hora);
    assert.equal(r.programadas, 10, JSON.stringify(r));
    assert.ok(horas.every((h) => h > '17:00' && h <= '20:00'), horas.join(' '));
    const mins = horas.map((h) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3)));
    assert.ok(mins.slice(1).every((m, i) => m - mins[i] >= 10), `al menos 10 min entre una y otra: ${horas.join(' ')}`);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('si hoy se queda corto y todo el fondo ya está en la cola, se traen piezas del final de la cola', { timeout: 90_000 }, async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'jarvis-adelantar-'));
  try {
    const ahora = new Date('2026-12-10T08:00:00');
    const { db, jarvis, rot, nueva } = montar(dir, () => ahora);
    rot.ponerAjustes({ porDia: 4, desde: '10:00', hasta: '20:00', porDelante: 3, aprender: false });
    for (let i = 1; i <= 16; i++) rot.cambiarFondo(await nueva(`Pieza ${i}`), { tipo: i % 2 ? 'reflexion' : 'yo' });
    await rot.ciclo();
    const porDia = () => Object.fromEntries(rows(db, 'SELECT fecha, COUNT(*) AS n FROM rotacion_plan WHERE pieza_id IS NOT NULL GROUP BY fecha ORDER BY fecha').map((r) => [r.fecha, r.n]));
    assert.deepEqual(porDia(), { '2026-12-10': 4, '2026-12-11': 4, '2026-12-12': 4, '2026-12-13': 4 });
    // Se quitan 2 de hoy (borradas a mano): no queda nada libre en el fondo con que llenarlas
    for (const pl of rows(db, "SELECT * FROM rotacion_plan WHERE fecha = '2026-12-10' ORDER BY hora LIMIT 2")) {
      jarvis.borrarPieza(pl.pieza_id);
      db.prepare('DELETE FROM rotacion_plan WHERE id = ?').run(pl.id);
      db.prepare('UPDATE rotacion_fondo SET activa = 0 WHERE id = ?').run(pl.fondo_id); // y esas no vuelven
    }
    // La revisión de cada 15 minutos lo arregla sola
    await rot.vuelta();
    const d = porDia();
    assert.equal(d['2026-12-10'], 4, JSON.stringify(d));
    assert.equal(d['2026-12-13'], 2, 'salen del último día');
    assert.equal(await rot.adelantarDelFinal('2026-12-10'), 0, 'lleno: no hace nada');

  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('los posts de Frases salen como mucho uno al día y uno cada 3 días; los que quedaron juntos se separan', { timeout: 180_000 }, async () => {
  const ff = await rutaFfmpeg();
  const dir = mkdtempSync(path.join(os.tmpdir(), 'jarvis-posts-'));
  try {
    const ahora = new Date('2026-12-10T08:00:00');
    const { db, jarvis, archivos, rot, nueva } = montar(dir, () => ahora);
    rot.ponerAjustes({ porDia: 3, desde: '10:00', hasta: '20:00', porDelante: 7, aprender: false });
    const foto = path.join(dir, 'frase.jpg');
    assert.equal(spawnSync(ff, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=white:size=1080x1350', '-frames:v', '1', foto]).status, 0);
    const frases = [];
    for (let i = 1; i <= 5; i++) frases.push(jarvis.crearPieza({ titulo: `Frase ${i}`, estado: 'listo', formato: 'post', carpeta: 'Frases', origen_ref: `frase:${i}`, archivos: [await archivos.guardar(createReadStream(foto), { nombre: `frase-${i}.jpg`, mime: 'image/jpeg' })] }));
    rot.anadirDeBiblioteca({ piezas: frases.map((f) => f.id) });
    for (let i = 1; i <= 25; i++) rot.cambiarFondo(await nueva(`Pieza ${i}`), { tipo: 'reflexion' });
    const fechasPost = () => rows(db, 'SELECT fecha, pieza_id FROM rotacion_plan WHERE pieza_id IS NOT NULL ORDER BY fecha, hora')
      .filter((pl) => ['post', 'carrusel'].includes(jarvis.leerPieza(pl.pieza_id)?.formato)).map((pl) => pl.fecha);
    const separados = (l) => l.every((d, i) => i === 0 || (new Date(d) - new Date(l[i - 1])) / 864e5 >= 3);
    await rot.ciclo();
    let l = fechasPost();
    assert.ok(l.length >= 2, l.join(' '));
    assert.ok(separados(l), `posts muy juntos: ${l.join(' ')}`);
    // Varios posts metidos el mismo día (como pasaba antes): se deja uno y los otros vuelven a la cola
    const dia = l[0];
    const otros = rows(db, 'SELECT * FROM rotacion_plan WHERE pieza_id IS NOT NULL AND fecha = ?', dia).filter((pl) => !['post', 'carrusel'].includes(jarvis.leerPieza(pl.pieza_id)?.formato)).slice(0, 2);
    const resto = rows(db, 'SELECT * FROM rotacion_plan WHERE pieza_id IS NOT NULL AND fecha > ?', dia).filter((pl) => ['post', 'carrusel'].includes(jarvis.leerPieza(pl.pieza_id)?.formato));
    for (let i = 0; i < Math.min(otros.length, resto.length); i++) {
      db.prepare('UPDATE rotacion_plan SET fecha = ?, hora = ? WHERE id = ?').run(dia, otros[i].hora, resto[i].id);
      jarvis.actualizarPieza(resto[i].pieza_id, { fecha: dia, hora: otros[i].hora });
      db.prepare('UPDATE rotacion_plan SET fecha = ?, hora = ? WHERE id = ?').run(resto[i].fecha, resto[i].hora, otros[i].id);
      jarvis.actualizarPieza(otros[i].pieza_id, { fecha: resto[i].fecha, hora: resto[i].hora });
    }
    assert.ok(fechasPost().filter((d) => d === dia).length >= 2, 'el día quedó con varios posts');
    assert.ok(await rot.espaciarPosts() >= 1);
    l = fechasPost();
    assert.equal(l.filter((d) => d === dia).length, 1, l.join(' '));
    assert.ok(separados(l), `posts muy juntos tras separar: ${l.join(' ')}`);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('los pantallazos de éxito llevan solo tu caption predeterminado, sin nada delante; lo ya programado se corrige una vez', { timeout: 90_000 }, async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'jarvis-exito-'));
  try {
    const ahora = new Date('2026-12-10T08:00:00');
    let pedidos = 0;
    const redactar = async ({ prompt }) => { pedidos++; const n = (prompt.match(/^\d+\./gm) || []).length || 4; return JSON.stringify({ captions: Array.from({ length: 4 }, () => 'Texto escrito por JARVIS') }); };
    const { db, jarvis, rot, nueva } = montar(dir, () => ahora, { redactar });
    const cierre = 'Si no me conoces, soy Javi · Comenta «SETTER» 👇';
    rot.ponerAjustes({ porDia: 2, desde: '10:00', hasta: '20:00', porDelante: 1, aprender: false, cierre });
    const exito = await nueva('Pantallazo pago'); rot.cambiarFondo(exito, { tipo: 'exito' });
    const otra = await nueva('Reflexión'); rot.cambiarFondo(otra, { tipo: 'reflexion' });
    await rot.ciclo();
    const cap = (fid) => { const pl = rows(db, 'SELECT * FROM rotacion_plan WHERE fondo_id = ? AND pieza_id IS NOT NULL', fid)[0]; return jarvis.leerPieza(pl.pieza_id); };
    assert.equal(cap(exito).caption, cierre, 'el éxito, solo el caption predeterminado');
    assert.equal(cap(otra).caption, `Texto escrito por JARVIS\n\n${cierre}`);
    assert.ok(pedidos >= 1);
    // Un éxito ya programado con texto delante (antes de este cambio): se deja solo el predeterminado, una vez
    jarvis.actualizarPieza(cap(exito).id, { caption: `Algo delante\n\n${cierre}` });
    assert.equal(rot.exitosSoloCierre(), 1);
    assert.equal(cap(exito).caption, cierre);
    assert.equal(cap(otra).caption, `Texto escrito por JARVIS\n\n${cierre}`, 'lo demás no se toca');
    assert.equal(rot.exitosSoloCierre(), 0, 'solo una vez');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('las versiones de un vídeo del Laboratorio salen todas, en orden y como mucho una cada 3 días', { timeout: 120_000 }, async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'jarvis-versiones-'));
  try {
    const ahora = new Date('2026-12-10T08:00:00');
    const { db, rot, nueva } = montar(dir, () => ahora);
    rot.ponerAjustes({ porDia: 3, desde: '10:00', hasta: '20:00', porDelante: 10, aprender: false });
    // Un vídeo con 4 versiones (sin gancho · título 1, gancho 1 · título 1, sin gancho · título 2, gancho 1 · título 2)
    const vs = [];
    for (const [k, orden] of [0, 1, 100, 101].entries()) { const id = await nueva(`Versión ${k + 1}`); vs.push(id); db.prepare("UPDATE rotacion_fondo SET familia = 'motor:7:1', orden = ? WHERE id = ?").run(orden, id); }
    // El resto del fondo ya ha salido alguna vez (da para llenar los días)
    for (let i = 1; i <= 30; i++) db.prepare("UPDATE rotacion_fondo SET veces = 1, ultima = '2026-11-20' WHERE id = ?").run(await nueva(`Pieza ${i}`));
    // Una versión ya salió antes (como pasa en tu Engine): las demás siguen contando como nuevas
    db.prepare("UPDATE rotacion_fondo SET veces = 1, ultima = '2026-12-01' WHERE id = ?").run(vs[0]);
    await rot.ciclo();
    const plan = rows(db, 'SELECT fecha, fondo_id FROM rotacion_plan WHERE pieza_id IS NOT NULL ORDER BY fecha, hora');
    const deVersiones = plan.filter((pl) => vs.includes(pl.fondo_id));
    const fechas = ['2026-12-01', ...deVersiones.map((pl) => pl.fecha)];
    assert.ok(fechas.every((d, i) => i === 0 || (new Date(d) - new Date(fechas[i - 1])) / 864e5 >= 3), `como mucho una cada 3 días: ${fechas.join(' ')}`);
    const salen = deVersiones.map((pl) => vs.indexOf(pl.fondo_id));
    assert.deepEqual(salen.slice(0, 3), [1, 2, 3], `las que no han salido, en orden: ${salen.join(' ')}`);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('orden de las versiones: original, gancho 1, 2 y 3 con el título 1; luego lo mismo con el título 2 y el 3', () => {
  // Como las guarda el Laboratorio: el original es hook -1; orden = título × 100 + hook
  const fondo = [];
  let id = 1;
  for (const t of [3, 1, 2]) for (const h of [3, -1, 2, 1]) fondo.push({ id: id++, familia: 'motor:1:5', orden: t * 100 + h, activa: true, veces: 0, t, h });
  const salen = [];
  for (let i = 0; i < 12; i++) {
    const r = agrupar(fondo, new Set(), new Set())[0];
    salen.push(`${r.h === -1 ? 'O' : `G${r.h}`}·T${r.t}`);
    fondo.find((f) => f.id === r.id).veces = 1;
  }
  assert.deepEqual(salen, ['O·T1', 'G1·T1', 'G2·T1', 'G3·T1', 'O·T2', 'G1·T2', 'G2·T2', 'G3·T2', 'O·T3', 'G1·T3', 'G2·T3', 'G3·T3']);
});

test('si bajas las publicaciones al día o pausas piezas, lo ya programado se ajusta', { timeout: 120_000 }, async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'jarvis-ajustar-'));
  try {
    const ahora = new Date('2026-12-10T08:00:00');
    const { db, rot, nueva } = montar(dir, () => ahora);
    rot.ponerAjustes({ porDia: 4, desde: '10:00', hasta: '20:00', porDelante: 3, aprender: false });
    const ids = [];
    for (let i = 1; i <= 16; i++) ids.push(await nueva(`Pieza ${i}`));
    const clientes = ids.slice(0, 3);
    for (const [k, id] of clientes.entries()) rot.cambiarFondo(id, { cliente: true, persona: `Cliente${k}` });
    await rot.ciclo();
    const porDia = () => Object.fromEntries(rows(db, 'SELECT fecha, COUNT(*) AS n FROM rotacion_plan WHERE pieza_id IS NOT NULL GROUP BY fecha ORDER BY fecha').map((r) => [r.fecha, r.n]));
    assert.ok(Object.values(porDia()).some((n) => n === 4), JSON.stringify(porDia()));
    assert.ok(rows(db, 'SELECT fondo_id FROM rotacion_plan WHERE pieza_id IS NOT NULL').some((r) => clientes.includes(r.fondo_id)), 'había clientes programados');
    // 2 al día y sin los testimonios (pausados)
    rot.ponerAjustes({ porDia: 2 });
    for (const id of clientes) rot.cambiarFondo(id, { activa: false });
    await rot.ciclo();
    assert.ok(Object.values(porDia()).every((n) => n <= 2), JSON.stringify(porDia()));
    assert.ok(!rows(db, 'SELECT fondo_id FROM rotacion_plan WHERE pieza_id IS NOT NULL').some((r) => clientes.includes(r.fondo_id)), 'los pausados ya no están programados');
    assert.ok(rows(db, 'SELECT detalle FROM rotacion_registro').some((x) => /vuelven a la cola|salen de lo programado/.test(x.detalle || '')));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('«Vaciar lo programado»: el Engine se pone en pausa y se borra lo programado que no ha salido; lo demás no se toca', { timeout: 120_000 }, async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'jarvis-vaciar-'));
  try {
    const ahora = new Date('2026-12-10T08:00:00');
    const { db, jarvis, rot, nueva } = montar(dir, () => ahora);
    rot.ponerAjustes({ activa: true, porDia: 3, desde: '10:00', hasta: '20:00', porDelante: 3, aprender: false });
    for (let i = 1; i <= 12; i++) await nueva(`Pieza ${i}`);
    await rot.ciclo();
    const plan = rows(db, 'SELECT * FROM rotacion_plan WHERE pieza_id IS NOT NULL ORDER BY fecha, hora');
    assert.ok(plan.length >= 9);
    // Una ya publicada y una pieza tuya fuera del Engine
    db.prepare("UPDATE piezas SET ig_estado = 'publicado', estado = 'publicado' WHERE id = ?").run(plan[0].pieza_id);
    const mia = jarvis.crearPieza({ titulo: 'Mía', estado: 'listo', fecha: '2026-12-11', hora: '12:00' });
    const r = rot.vaciarProgramado();
    assert.equal(r.borradas, plan.length - 1);
    assert.equal(rot.config().activa, false, 'el Engine queda en pausa');
    assert.deepEqual(rows(db, 'SELECT pieza_id FROM rotacion_plan WHERE pieza_id IS NOT NULL').map((x) => x.pieza_id), [plan[0].pieza_id], 'solo queda lo publicado');
    assert.ok(jarvis.leerPieza(plan[0].pieza_id), 'lo publicado sigue');
    assert.throws(() => jarvis.leerPieza(plan[1].pieza_id), /no existe/, 'lo programado se borra del calendario');
    assert.ok(jarvis.leerPieza(mia.id), 'lo tuyo fuera del Engine no se toca');
    assert.equal(rot.fondo().length, 12, 'el fondo se queda como está');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
