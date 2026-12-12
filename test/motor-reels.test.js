import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, createReadStream, existsSync, writeFileSync } from 'node:fs';
import { openDb } from '../server/db.js';
import { createVault } from '../server/vault.js';
import { createJarvis } from '../server/jarvis.js';
import { createArchivos } from '../server/archivos.js';
import { rutaFfmpeg } from '../server/diseno/motor.js';
import { horasPruebas } from '../web/src/lib/estiloReel.js';
import { frases, montarCuerpos, tramos, planCola, argsRender, createMotor, limpiarTramo, validarClips, lineasTitulo, leerCaptions, createTitulador, TITULO, validarApertura, promptVariantes, promptGanchos, validarGanchos, promptTitulosGanchos, leerTitulosGanchos, validarTramos, validarInicio, riesgoMeta, trozosSubtitulos, listaSubtitulos, variacion, etiquetaVariacion } from '../server/motor-reels.js';
import { ALTO_TITULO, restarTramos, huecosLimpieza, sugerirQuitar, cuadrosSubtitulos, estiloSubs, estiloTitulo, marcadoSubtitulo } from '../web/src/lib/estiloReel.js';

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

  test('los argumentos de ffmpeg: hook sin sonido, cuerpo en trozos con fundido, doble pantalla y título', () => {
    const a = argsRender({ partes: [{ ruta: 'h.mp4', audio: false, duracion: 2, trozos: null }, { ruta: 'c.mp4', audio: true, trozos: [[1, 2], [5, 6]] }], salida: 'o.mp4', encuadre: 'doble', arriba: { ruta: 'arriba.mp4' }, titulo: 't.png' });
    const f = a[a.indexOf('-filter_complex') + 1];
    assert.match(f, /anullsrc=r=48000:cl=stereo,atrim=0:2\.000\[a0_0\]/);
    assert.match(f, /split=2\[p1v0\]\[p1v1\]/);
    assert.match(f, /atrim=start=1:end=2,asetpts=PTS-STARTPTS,afade=t=in:st=0:d=0\.012,afade=t=out:st=0\.988:d=0\.012\[a1_0\]/, 'fundido muy corto en cada empalme');
    assert.match(f, /\[v0_0\]\[a0_0\]\[v1_0\]\[a1_0\]\[v1_1\]\[a1_1\]concat=n=3:v=1:a=1\[vc\]\[a\]/);
    assert.match(f, /crop=1080:960/, 'doble pantalla: cada mitad 1080×960');
    assert.match(f, /vstack=inputs=2:shortest=1\[vd\];\[vd\]\[3:v\]overlay=0:0/);
    assert.ok(a.includes('-stream_loop'), 'el vídeo de arriba se repite si es más corto');
    assert.equal(a[a.indexOf('-crf') + 1], '18');
    assert.throws(() => argsRender({ partes: [], salida: 'o.mp4', encuadre: 'doble' }), /vídeo de arriba/);
    assert.throws(() => argsRender({ partes: [{ ruta: 'c.mp4', audio: true, trozos: [] }], salida: 'o.mp4' }), /trozo de vídeo vacío/, 'una lista vacía nunca es «el vídeo entero»');
    // Horizontal: entero sobre negro (de serie), sobre el color que elijas o sobre el propio vídeo difuminado
    const h = (o) => { const x = argsRender({ partes: [{ ruta: 'c.mp4', audio: true, trozos: null, duracion: 5 }], salida: 'o.mp4', encuadre: 'ajustar', ...o }); return x[x.indexOf('-filter_complex') + 1]; };
    assert.match(h({}), /force_original_aspect_ratio=decrease,pad=1080:1920:\(ow-iw\)\/2:\(oh-ih\)\/2:color=0x000000/);
    assert.match(h({ fondo: '#FF8800' }), /color=0xff8800/);
    assert.match(h({ fondo: 'difuminado' }), /boxblur/);
  });

  test('cortes: limpia muletillas, repeticiones y silencios por dentro del tramo', () => {
    const w = [[0, 0.4, 'Mira,'], [0.5, 0.7, 'eh,'], [0.8, 1.1, 'el'], [1.15, 1.4, 'el'], [1.45, 1.9, 'problema'], [2.0, 2.3, 'es'], [3.5, 3.9, 'este.']];
    assert.deepEqual(limpiarTramo(w, 0, 6), [[0, 0.45], [1.125, 2.42], [3.44, 4.02]], 'sin «eh», sin el primer «el» y cortado en el silencio');
  });

  test('cortes: valida lo que propone JARVIS (tramos por palabra, cita literal, datos que no están)', () => {
    const w = [[0, 0.5, 'Tengo'], [0.5, 0.9, '30'], [0.9, 1.5, 'clientes.'], [1.8, 2.2, 'Antes'], [2.2, 2.6, 'tenía'], [2.6, 2.9, 'cero.'], [3.2, 3.6, 'Comenta'], [3.6, 4, 'SETTER.']];
    const r = 'Aquí van: {"clips":[{"tipo":"combo","idea":"De 0 a 30","tramos":[[3,5],[0,2]],"titulos":["De cero\\na 30 clientes","¿30 clientes sin anuncios?","El error (sin relleno) que me frenaba"],"gancho":"Pasé de cero a 30 clientes en 90 días","cita":[0,2]},{"tramos":[[0,99]],"titulos":["a","b","c"]}]}';
    const [c, ...resto] = validarClips(r, w);
    assert.equal(resto.length, 0, 'el clip con tramos fuera del vídeo se descarta');
    assert.equal(c.tipo, 'combo');
    assert.deepEqual(c.tramos, [[3, 5], [0, 2]]);
    assert.equal(c.cita, 'Tengo 30 clientes.');
    assert.equal(c.titulos[0], 'De cero\na 30 clientes');
    assert.equal(c.titulos[2], 'El error que me frenaba', 'sin textos entre paréntesis');
    assert.match(c.aviso, /no está en el vídeo \(90\)/);
    assert.throws(() => validarClips('no sé', w), /formato esperado/);
  });

  test('títulos: una o dos líneas equilibradas', () => {
    assert.deepEqual(lineasTitulo('Deja de hacer esto'), ['Deja de hacer esto']);
    assert.deepEqual(lineasTitulo('El error que comete el 90 % de entrenadores'), ['El error que comete', 'el 90 % de entrenadores']);
    assert.deepEqual(lineasTitulo('Uno\\nDos\ntres'), ['Uno', 'Dos tres']);
    assert.equal(leerCaptions('{"captions":["a","b (relleno)"]}', 2)[1], 'b');
    assert.equal(leerCaptions('{"captions":["a"]}', 2), null);
  });

  test('títulos con el navegador: como los de Instagram, una caja blanca por línea a 64 px, por encima de los ojos', { timeout: 120_000 }, async (t) => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'jarvis-titulo-'));
    const tit = createTitulador();
    try {
      let m;
      try { m = await tit.dibujar({ texto: 'Deja de compararte con la gente que a la que le va igual de mal que a ti', salida: path.join(dir, 't.png') }); } catch (e) { t.skip(`sin navegador: ${e.message.slice(0, 80)}`); return; }
      assert.equal(m.fs, TITULO.fs);
      assert.equal(m.lineas, 2, 'lo largo se parte en dos líneas');
      assert.ok(Math.abs(m.y - TITULO.y) <= 15, `empieza a la altura pedida (${m.y})`);
      assert.ok(m.texto <= 1080 * TITULO.ancho + 1, `no pasa del ${TITULO.ancho * 100} % del ancho (${m.texto}px)`);
      assert.ok(m.y + m.h <= 1920 * TITULO.limite + 1);
      const corto = await tit.dibujar({ texto: 'Deja de hacer esto', salida: path.join(dir, 't1.png') });
      assert.equal(corto.lineas, 1);
      assert.equal(corto.fs, TITULO.fs, 'el tamaño no crece con los títulos cortos');
      const largo = await tit.dibujar({ texto: 'Esto es un título larguísimo\ncon dos líneas muy muy muy largas de verdad que no caben ni de broma en el hueco que tiene el título encima del vídeo, ni aunque se parta en cuatro', y: 500, salida: path.join(dir, 't2.png') });
      assert.ok(largo.y + largo.h <= 500 + ALTO_TITULO + 1, 'si no cabe en su alto, se encoge');
      assert.ok(largo.fs < TITULO.fs);
      // Los subtítulos: una imagen por frase y una vacía
      const { vacia, imagenes } = await tit.subtitulos({ trozos: [{ ini: 0, fin: 1, texto: 'Hoy te cuento' }, { ini: 1, fin: 2, texto: 'algo que funciona' }], dir });
      assert.ok(existsSync(vacia) && imagenes.length === 2 && imagenes.every((f) => existsSync(f)));
      // Con tu estilo: otra letra, sin caja, abajo y más grande
      const abajo = await tit.dibujar({ texto: 'Deja de hacer esto', estilo: { fuente: 'anton', caja: false, color: '#ffffff', y: 1300, tamano: 90 }, salida: path.join(dir, 't3.png') });
      assert.ok(Math.abs(abajo.y - 1300) <= 40 && abajo.fs === 90, `donde lo pones y al tamaño que eliges (${abajo.y}, ${abajo.fs})`);
      const k = await tit.subtitulos({ cuadros: cuadrosSubtitulos([{ ini: 0, fin: 1, texto: 'Hoy te cuento', pals: [{ t: 'Hoy', ini: 0, fin: 0.3 }, { t: 'te', ini: 0.3, fin: 0.5 }, { t: 'cuento', ini: 0.5, fin: 0.9 }] }], 'karaoke'), estilo: { fuente: 'montserrat', resalte: '#ff0000' }, dir });
      assert.equal(k.imagenes.length, 3, 'karaoke: una imagen por palabra');
    } finally { await tit.cerrar(); rmSync(dir, { recursive: true, force: true }); }
  });

  test('estilos del título y los subtítulos: se validan y los subtítulos se animan', () => {
    const e = estiloTitulo({ fuente: 'nada', color: 'rojo', x: 5000, y: -3, tamano: 70, caja: false });
    assert.deepEqual(e, { fuente: 'instrument', color: '#000000', fondo: '#ffffff', caja: false, x: 920, y: 40, tamano: 70 });
    assert.equal(estiloSubs({ animacion: 'karaoke', y: 100 }).y, 200);
    const tr = [{ ini: 1, fin: 2, texto: 'Hoy te cuento', pals: [{ t: 'Hoy', ini: 1, fin: 1.3 }, { t: 'te', ini: 1.3, fin: 1.5 }, { t: 'cuento', ini: 1.5, fin: 1.9 }] }];
    assert.equal(cuadrosSubtitulos(tr, 'fija').length, 1);
    const kar = cuadrosSubtitulos(tr, 'karaoke');
    assert.deepEqual(kar.map((x) => [x.activa, x.ini, x.fin]), [[0, 1, 1.3], [1, 1.3, 1.5], [2, 1.5, 2]]);
    assert.deepEqual(cuadrosSubtitulos(tr, 'palabra').map((x) => x.visibles), [1, 2, 3]);
    const pop = cuadrosSubtitulos(tr, 'pop');
    assert.ok(pop.length === 5 && pop[0].escala < 1 && pop[4].escala === 1 && pop[4].fin === 2);
    assert.match(marcadoSubtitulo(kar[1]), /<span class="">Hoy<\/span> <span class="on">te<\/span>/);
    assert.match(marcadoSubtitulo(cuadrosSubtitulos(tr, 'palabra')[0]), /class="no">te/);
    assert.ok(trozosSubtitulos([[0, 0.4, 'Hola,'], [0.4, 0.8, 'qué'], [0.8, 1, 'tal,']], [{ trozos: null, duracion: 2 }]).at(-1).pals.at(-1).t === 'tal', 'sin la coma del final');
  });

  test('subtítulos: frases cortas al tiempo del vídeo montado, y ffmpeg los pone encima', { timeout: 120_000 }, async () => {
    const w = [[0, 0.4, 'Hoy'], [0.4, 0.6, 'te'], [0.6, 1.0, 'cuento'], [1.0, 1.3, 'algo.'], [2.5, 2.9, 'Primero'], [2.9, 3.2, 'esto,'], [3.2, 3.6, 'luego'], [3.6, 4.4, 'aquello'], [5.0, 5.4, 'Fin.']];
    // El vídeo entero
    const todo = trozosSubtitulos(w, [{ trozos: null, duracion: 6 }]);
    assert.deepEqual(todo.map((x) => x.texto), ['Hoy te cuento algo.', 'Primero esto', 'luego aquello', 'Fin.']);
    assert.deepEqual([todo[0].ini, todo[0].fin], [0, 1.55], 'tras el punto, se queda un poco y desaparece en la pausa');
    assert.equal(todo[1].fin, 3.2, 'la frase dura hasta que empieza la siguiente');
    // Montado: primero el trozo 2.5–4.4 y luego 0–1.3 (como un gancho delante)
    const mont = trozosSubtitulos(w, [{ trozos: [[2.5, 4.4]] }, { trozos: [[0, 1.3]] }]);
    assert.deepEqual(mont.map((x) => [x.texto, x.ini]), [['Primero esto', 0], ['luego aquello', 0.7], ['Hoy te cuento algo.', 1.9]]);
    assert.ok(mont[1].fin <= 1.9, 'no se sale de su trozo');
    const lista = listaSubtitulos(todo, { vacia: '/t/v.png', imagenes: ['/t/a.png', '/t/b.png', '/t/c.png', '/t/d.png'], total: 6 });
    assert.match(lista, /^ffconcat version 1\.0\nfile '\/t\/a\.png'\nduration 1\.550\nfile '\/t\/v\.png'\nduration 0\.950\nfile '\/t\/b\.png'/);
    assert.match(lista, /file '\/t\/v\.png'\n$/, 'acaba con la vacía repetida (lo pide el concat)');
    // Con ffmpeg de verdad: un vídeo de 3 s con dos frases encima
    const ff = await rutaFfmpeg();
    const dir = mkdtempSync(path.join(os.tmpdir(), 'jarvis-subs-'));
    try {
      const hacer = (nombre, args) => { const r = path.join(dir, nombre); assert.equal(spawnSync(ff, ['-v', 'error', '-y', ...args, r]).status, 0, nombre); return r; };
      const video = hacer('v.mp4', ['-f', 'lavfi', '-i', 'color=c=black:s=540x960:rate=30:duration=3', '-f', 'lavfi', '-i', 'sine=duration=3', '-shortest', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac']);
      const png = (n, color) => hacer(n, ['-f', 'lavfi', '-i', `color=c=${color}:s=400x100`, '-vf', 'format=rgba,pad=1080:1920:340:1200:color=black@0', '-frames:v', '1']);
      const vacia = hacer('vacia.png', ['-f', 'lavfi', '-i', 'color=c=black@0:s=1080x1920', '-vf', 'format=rgba', '-frames:v', '1']);
      const trozos = [{ ini: 0.5, fin: 1.5, texto: 'a' }, { ini: 1.5, fin: 2.2, texto: 'b' }];
      const txt = path.join(dir, 'subs.txt');
      writeFileSync(txt, listaSubtitulos(trozos, { vacia, imagenes: [png('a.png', 'red'), png('b.png', 'blue')], total: 3 }));
      const salida = path.join(dir, 'o.mp4');
      const r = spawnSync(ff, argsRender({ partes: [{ ruta: video, audio: true, duracion: 3, trozos: null }], salida, subtitulos: txt }), { encoding: 'utf8' });
      assert.equal(r.status, 0, r.stderr);
      const color = (t) => { const o = spawnSync(ff, ['-v', 'error', '-ss', String(t), '-i', salida, '-frames:v', '1', '-vf', 'crop=10:10:535:1245,scale=1:1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1e6 }); return [...o.stdout]; };
      const [rojo, azul, nada, inicio] = [color(1.0), color(1.9), color(2.6), color(0.2)];
      assert.ok(rojo[0] > 150 && rojo[2] < 80, `a 1.0 s la primera frase (${rojo})`);
      assert.ok(azul[2] > 150 && azul[0] < 80, `a 1.9 s la segunda (${azul})`);
      assert.ok(Math.max(...nada) < 40 && Math.max(...inicio) < 40, 'antes y después, nada');
      const dur = spawnSync(ff, ['-hide_banner', '-i', salida], { encoding: 'utf8' }).stderr.match(/Duration: 00:00:(\d+\.\d+)/)[1];
      assert.ok(Math.abs(Number(dur) - 3) < 0.15, `no cambia la duración (${dur})`);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  test('variar cada versión (en pruebas): la 1.ª tal cual, las demás con su zoom, color, ritmo y música', { timeout: 60_000 }, async () => {
    assert.equal(variacion(0), null, 'la primera sale tal cual');
    const pistas = [{ ruta: 'a.mp3', nombre: 'a.mp3' }, { ruta: 'b.mp3', nombre: 'b.mp3' }];
    const vs = Array.from({ length: 12 }, (_, i) => variacion(i + 1, { pistas }));
    const firmas = vs.map((x) => JSON.stringify({ ...x, musica: null }));
    assert.equal(new Set(firmas).size, 12, 'doce versiones, doce variaciones distintas');
    assert.ok(vs.every((x) => x.zoom >= 1.04 && x.zoom <= 1.12 && x.ritmo > 1 && x.ritmo <= 1.06), 'cambios pequeños');
    assert.deepEqual(vs.slice(0, 3).map((x) => x.musica.nombre), ['a.mp3', 'b.mp3', 'a.mp3'], 'la música va por turnos');
    assert.equal(variacion(1).musica, null, 'sin pistas, sin música');
    assert.match(etiquetaVariacion(vs[0]), /^Zoom 106 % · ritmo 1,03× · color 1 · música: a\.mp3$/);
    // Con ffmpeg de verdad: el vídeo sale a 1080×1920, más corto por el ritmo y con la música mezclada
    const ff = await rutaFfmpeg();
    const dir = mkdtempSync(path.join(os.tmpdir(), 'jarvis-variar-'));
    try {
      const hacer = (nombre, args) => { const r = path.join(dir, nombre); assert.equal(spawnSync(ff, ['-v', 'error', '-y', ...args, r]).status, 0, nombre); return r; };
      const video = hacer('v.mp4', ['-f', 'lavfi', '-i', 'testsrc=size=540x960:rate=30:duration=3', '-f', 'lavfi', '-i', 'sine=frequency=300:duration=3', '-shortest', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac']);
      const musica = hacer('m.m4a', ['-f', 'lavfi', '-i', 'sine=frequency=1200:duration=1', '-c:a', 'aac']);
      const titulo = hacer('t.png', ['-f', 'lavfi', '-i', 'color=c=black@0:s=1080x1920', '-vf', 'format=rgba', '-frames:v', '1']);
      const x = variacion(2, { pistas: [{ ruta: musica, nombre: 'm.m4a' }] });
      const salida = path.join(dir, 'o.mp4');
      const r = spawnSync(ff, argsRender({ partes: [{ ruta: video, audio: true, duracion: 3, trozos: null }], salida, titulo, variar: x }), { encoding: 'utf8' });
      assert.equal(r.status, 0, r.stderr);
      const meta = spawnSync(ff, ['-hide_banner', '-i', salida], { encoding: 'utf8' }).stderr;
      assert.match(meta, /1080x1920/);
      assert.match(meta, /Audio: aac/);
      const dur = Number(meta.match(/Duration: 00:00:(\d+\.\d+)/)[1]);
      assert.ok(Math.abs(dur - 3 / x.ritmo) < 0.15, `dura ${dur} s y debería durar ${(3 / x.ritmo).toFixed(2)} s`);
      // La música (1200 Hz, en bucle aunque dure 1 s) suena al final por debajo de la voz (300 Hz)
      const pcm = spawnSync(ff, ['-v', 'error', '-ss', '2', '-t', '0.5', '-i', salida, '-ac', '1', '-ar', '8000', '-f', 's16le', '-'], { maxBuffer: 1e7 }).stdout;
      const muestras = Array.from({ length: pcm.length / 2 }, (_, i) => pcm.readInt16LE(i * 2));
      const potencia = (f) => { // Goertzel: cuánto suena la frecuencia f
        const w = (2 * Math.PI * f) / 8000;
        let [s1, s2] = [0, 0];
        for (const m of muestras) [s1, s2] = [m + 2 * Math.cos(w) * s1 - s2, s1];
        return s1 * s1 + s2 * s2 - 2 * Math.cos(w) * s1 * s2;
      };
      const ratio = potencia(1200) / potencia(300);
      assert.ok(ratio > 0.004 && ratio < 0.1, `la música se oye, pero por debajo de la voz (${ratio.toFixed(4)})`);
    } finally { rmSync(dir, { recursive: true, force: true }); }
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

  test('cortes de un mismo vídeo, de punta a punta: clips × 3 títulos, nombres V01-C01-T1, caption y revisión', { timeout: 240_000 }, async () => {
    const ff = await rutaFfmpeg();
    const dir = mkdtempSync(path.join(os.tmpdir(), 'jarvis-cortes-'));
    try {
      const db = openDb(':memory:');
      const jarvis = createJarvis({ db, vault: createVault(path.join(dir, 'V')) });
      const archivos = createArchivos({ dir: path.join(dir, 'contenido') });
      const hacer = (nombre, args) => { const r = path.join(dir, nombre); assert.equal(spawnSync(ff, ['-v', 'error', '-y', ...args, r]).status, 0); return r; };
      const bruto = await archivos.guardar(createReadStream(hacer('largo.mp4', ['-f', 'lavfi', '-i', 'testsrc=size=1280x720:rate=30:duration=10', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=10', '-shortest', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac'])), { nombre: 'largo.mp4', mime: 'video/mp4' });
      const arriba = await archivos.guardar(createReadStream(hacer('pantalla.mp4', ['-f', 'lavfi', '-i', 'smptebars=size=1280x720:rate=30:duration=2', '-c:v', 'libx264', '-preset', 'ultrafast'])), { nombre: 'pantalla.mp4', mime: 'video/mp4' });
      // El título, sin navegador: una imagen transparente con un bloque blanco
      const dibujados = [];
      const titulador = { dibujar: async ({ texto, estilo, salida }) => { const y = estilo.y; dibujados.push([texto, y]); assert.equal(spawnSync(ff, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=white:s=900x200', '-vf', 'format=rgba,pad=1080:1920:90:270:color=black@0', '-frames:v', '1', salida]).status, 0); return { fs: 100, x: 90, y, w: 900, h: 200, texto: 821 }; }, cerrar: async () => {} };
      const pedidos = [];
      const redactar = async ({ prompt }) => {
        pedidos.push(prompt);
        if (/Abre con la herramienta Read/.test(prompt)) {
          const fotos = prompt.match(/\S+fotograma-\d\.jpg/g);
          assert.equal(fotos.length, 3);
          for (const f of fotos) assert.ok(existsSync(f), 'los fotogramas existen mientras JARVIS los mira');
          return /-c1-/.test(prompt) ? '{"tapa": false, "motivo": "El bloque queda en la frente"}' : '{"tapa": true, "motivo": "Tapa los ojos"}';
        }
        return JSON.stringify({ clips: [
          { tipo: 'corte', idea: 'El sistema', tramos: [[0, 3]], titulos: ['T uno', 'T dos', 'T tres'], gancho: 'Así monto mi sistema', cita: [0, 3] },
          { tipo: 'combo', idea: 'Resultado y pasos', tramos: [[11, 12], [4, 7]], titulos: ['A', 'B', 'C'], gancho: 'Funciona', cita: [11, 12] },
        ] });
      };
      const motor = createMotor({ db, jarvis, archivos, redactar, titulador, dirRevision: path.join(dir, 'revision'), env: { ELEVENLABS_API_KEY: 'x' }, transcribirImpl: async (_b, { alPalabras }) => { alPalabras(PALABRAS); return ''; } });
      const esperar = async (fn) => { for (let i = 0; i < 1200 && !fn(); i++) await new Promise((ok) => setTimeout(ok, 100)); assert.ok(fn(), 'se ha quedado a medias'); };
      motor.ponerFirma({ quien: 'Jose', cierre: 'Soy Jose.\nComenta PALABRA 👇' });
      const p = motor.crear({ nombre: 'Vídeo largo', modo: 'cortes' });
      motor.actualizar(p.id, { bruto, encuadre: 'doble', arriba, titulo_y: 300, entero: false });
      motor.transcribir(p.id);
      await esperar(() => motor.proyecto(p.id).estado === 'listo');
      assert.equal(motor.proyecto(p.id).palabras, PALABRAS.length, 'guarda el tiempo de cada palabra (solo viaja cuántas)');
      motor.sacarClips(p.id);
      await esperar(() => !motor.proyecto(p.id).trabajando);
      const conClips = motor.proyecto(p.id);
      assert.match(pedidos[0], /vídeo largo de Jose hablando a cámara/);
      assert.match(pedidos[0], /⟨0⟩Hoy ⟨1⟩te/);
      assert.equal(conClips.numero, 1);
      assert.equal(conClips.clips.length, 2);
      assert.equal(conClips.clips[0].caption, 'Así monto mi sistema\n\n«Hoy te cuento algo.»\n\nSoy Jose.\nComenta PALABRA 👇');
      assert.equal(conClips.total, 6);
      // Cambiar un título antes de montar
      motor.actualizar(p.id, { clips: [{ ...conClips.clips[0], titulos: ['El sistema\nque uso', 'T dos', 'T tres'] }, conClips.clips[1]] });

      motor.crearVersiones(p.id);
      await esperar(() => !motor.proyecto(p.id).trabajando);
      const vs = motor.proyecto(p.id).versiones;
      assert.deepEqual(vs.map((v) => [v.nombre, v.estado]), [['V01-C01-T1', 'lista'], ['V01-C01-T2', 'lista'], ['V01-C01-T3', 'lista'], ['V01-C02-T1', 'lista'], ['V01-C02-T2', 'lista'], ['V01-C02-T3', 'lista']], vs.map((v) => v.error).join(' | '));
      assert.deepEqual(dibujados[0], ['El sistema\nque uso', 300]);
      const pz = jarvis.leerPieza(vs[0].pieza.id);
      assert.equal(pz.archivos[0].nombre, 'V01-C01-T1.mp4');
      assert.match(pz.titulo, /^V01-C01-T1 · El sistema que uso/);
      assert.equal(pz.caption, conClips.clips[0].caption, 'la misma caption para las 3 versiones de un clip');
      assert.equal(jarvis.leerPieza(vs[2].pieza.id).caption, pz.caption);
      const rev = vs[3].revision;
      assert.equal(rev.abre, true);
      assert.equal(rev.tamano, '1080x1920');
      assert.ok(Math.abs(rev.duracion - rev.esperado) < 0.4, JSON.stringify(rev));
      assert.ok(rev.esperado < 4, 'el combo solo lleva sus dos tramos');
      assert.equal(rev.tituloHasta, 500);
      assert.deepEqual([vs[0].revision.cara, vs[0].revision.caraMotivo], ['ok', 'El bloque queda en la frente']);
      assert.deepEqual([vs[3].revision.cara, vs[5].revision.cara], ['tapa', 'tapa'], 'lo que ve JARVIS vale para las 3 versiones del clip');
      assert.equal(pedidos.filter((x) => /herramienta Read/.test(x)).length, 2, 'una mirada por clip');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  test('caption distinto para cada versión (hooks + cuerpos)', { timeout: 180_000 }, async () => {
    const ff = await rutaFfmpeg();
    const dir = mkdtempSync(path.join(os.tmpdir(), 'jarvis-captions-'));
    try {
      const db = openDb(':memory:');
      const jarvis = createJarvis({ db, vault: createVault(path.join(dir, 'V')) });
      const archivos = createArchivos({ dir: path.join(dir, 'contenido') });
      const r = path.join(dir, 'c.mp4');
      spawnSync(ff, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=180x320:rate=30:duration=10', '-f', 'lavfi', '-i', 'sine=duration=10', '-shortest', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', r]);
      const bruto = await archivos.guardar(createReadStream(r), { nombre: 'c.mp4', mime: 'video/mp4' });
      let pedido = '';
      const redactar = async ({ prompt }) => { pedido = prompt; return '{"captions":["Primero: comenta GUÍA","Segundo: comenta GUÍA"]}'; };
      const motor = createMotor({ db, jarvis, archivos, redactar, env: { ELEVENLABS_API_KEY: 'x' }, transcribirImpl: async (_b, { alPalabras }) => { alPalabras(PALABRAS); return ''; } });
      const esperar = async (fn) => { for (let i = 0; i < 900 && !fn(); i++) await new Promise((ok) => setTimeout(ok, 100)); assert.ok(fn()); };
      const p = motor.crear({ nombre: 'Variado' });
      motor.actualizar(p.id, { bruto, caption: 'Comenta GUÍA', caption_variado: true, cuerpos: ['entero', 'grano'] });
      motor.transcribir(p.id);
      await esperar(() => motor.proyecto(p.id).estado === 'listo');
      motor.crearVersiones(p.id);
      await esperar(() => !motor.proyecto(p.id).trabajando);
      assert.match(pedido, /Escribe 2 captions distintos/);
      const vs = motor.proyecto(p.id).versiones;
      assert.deepEqual(vs.map((v) => jarvis.leerPieza(v.pieza.id).caption), ['Primero: comenta GUÍA', 'Segundo: comenta GUÍA']);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  test('el vídeo entero: eliges cuántos títulos, cada título es un vídeo, cada vídeo se edita y al validarlo eliges a dónde va', { timeout: 240_000 }, async () => {
    const ff = await rutaFfmpeg();
    const dir = mkdtempSync(path.join(os.tmpdir(), 'jarvis-entero-'));
    try {
      const db = openDb(':memory:');
      const jarvis = createJarvis({ db, vault: createVault(path.join(dir, 'V')) });
      const archivos = createArchivos({ dir: path.join(dir, 'contenido') });
      const r = path.join(dir, 'v.mp4');
      spawnSync(ff, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=360x640:rate=30:duration=10', '-f', 'lavfi', '-i', 'sine=duration=10', '-shortest', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', r]);
      const bruto = await archivos.guardar(createReadStream(r), { nombre: 'v.mp4', mime: 'video/mp4' });
      const subtitulados = [];
      const dibujados = [];
      const titulador = {
        dibujar: async ({ texto, estilo, salida }) => { dibujados.push(texto); const y = estilo.y; spawnSync(ff, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=white:s=900x200', '-vf', 'format=rgba,pad=1080:1920:90:270:color=black@0', '-frames:v', '1', salida]); return { fs: 100, x: 90, y, w: 900, h: 200, texto: 821 }; },
        subtitulos: async ({ cuadros: trozos, estilo, dir: d }) => {
          subtitulados.push(trozos);
          assert.equal(estilo.animacion, 'karaoke');
          const png = (f, c) => { spawnSync(ff, ['-v', 'error', '-y', '-f', 'lavfi', '-i', `color=c=${c}:s=1080x1920`, '-vf', 'format=rgba', '-frames:v', '1', f]); return f; };
          return { vacia: png(path.join(d, 'vacia.png'), 'black@0'), imagenes: trozos.map((_, i) => png(path.join(d, `s${i}.png`), 'white@0.5')) };
        },
        cerrar: async () => {},
      };
      let pedido = '';
      let pedidoCaption = '';
      const redactar = async ({ prompt }) => {
        if (/herramienta Read/.test(prompt)) return '{"tapa": false, "motivo": "ok"}';
        if (/Escribe el caption de Instagram/.test(prompt)) { pedidoCaption = prompt; return '{"captions":["¿Lo haces en este orden?\\n\\nPrimero esto, luego aquello."]}'; }
        pedido = prompt;
        return JSON.stringify({ idea: 'Cómo cuento algo', cita: [11, 12], variantes: [
          { titulo: 'Primero esto (y luego)', gancho: 'Te cuento algo en 3 pasos' },
          { titulo: '¿Funciona de verdad?', gancho: 'Resultado: funciona.' },
          { titulo: 'El orden importa', gancho: 'Primero esto, segundo aquello.' },
        ] });
      };
      const enEngine = [];
      const marcadas = [];
      db.exec('CREATE TABLE IF NOT EXISTS rotacion_fondo (id INTEGER PRIMARY KEY, pieza_id INTEGER)');
      const rotacion = {
        anadirDeBiblioteca: (o) => { enEngine.push(o); for (const id of o.piezas) db.prepare('INSERT INTO rotacion_fondo (pieza_id) VALUES (?)').run(id); return { anadidas: o.piezas.length }; },
        eliminarFondo: (id) => { db.prepare('DELETE FROM rotacion_fondo WHERE id = ?').run(id); return { ok: true }; },
      };
      const publicadorIg = { estado: () => ({ disponible: true }), marcar: (id, si) => marcadas.push([id, si]), publicarAhora: (id) => ahoras.push(id) };
      const ahoras = [];
      const motor = createMotor({ db, jarvis, archivos, redactar, titulador, rotacion, publicadorIg, dirRevision: path.join(dir, 'rev'), env: { ELEVENLABS_API_KEY: 'x' }, transcribirImpl: async (_b, { alPalabras }) => { alPalabras(PALABRAS); return ''; } });
      const esperar = async (fn) => { for (let i = 0; i < 900 && !fn(); i++) await new Promise((ok) => setTimeout(ok, 100)); assert.ok(fn(), 'se ha quedado a medias'); };
      motor.ponerFirma({ quien: 'Jose', cierre: 'Comenta PALABRA 👇' });
      const p = motor.crear({ nombre: 'Entero', modo: 'cortes' });
      assert.deepEqual([p.n_titulos, p.titulos_mismos], [3, true], 'por defecto: 3 títulos, los mismos en cada gancho');
      motor.actualizar(p.id, { bruto, entero: true, nTitulos: 3, subtitulos: true, subEstilo: { animacion: 'karaoke', color: '#ffff00' } });
      assert.throws(() => motor.actualizar(p.id, { nTitulos: 11 }), /De 1 a 10/);
      assert.equal(p.fondo, '#000000', 'el horizontal, de serie sobre negro');
      assert.equal(motor.actualizar(p.id, { fondo: '#112233' }).fondo, '#112233');
      assert.equal(motor.actualizar(p.id, { fondo: 'difuminado' }).fondo, 'difuminado');
      assert.throws(() => motor.actualizar(p.id, { fondo: 'rojo' }), /color de fondo/);
      assert.equal(motor.proyecto(p.id).sub_estilo.color, '#ffff00');
      assert.equal(motor.crear({ nombre: 'Otra', modo: 'cortes' }).sub_estilo.animacion, 'karaoke', 'las grabaciones nuevas empiezan con el último estilo');
      motor.transcribir(p.id);
      await esperar(() => motor.proyecto(p.id).palabras > 0 && !motor.proyecto(p.id).trabajando);
      assert.equal(motor.proyecto(p.id).clips.length, 0, 'los títulos no salen solos: primero eliges cuántos');
      motor.sacarClips(p.id);
      await esperar(() => motor.proyecto(p.id).clips.length && !motor.proyecto(p.id).trabajando);
      const x = motor.proyecto(p.id);
      assert.match(pedido, /se va a publicar en 3 versiones.*ENTERO y sin cortar/s);
      const c = x.clips[0];
      assert.equal(c.tipo, 'entero');
      assert.deepEqual(c.listas[0].map((it) => it.t), ['Primero esto', '¿Funciona de verdad?', 'El orden importa']);
      assert.match(c.aviso, /\(3\)/, 'el «3» del gancho no se dice en el vídeo');
      assert.equal(c.listas[0][1].base, 'Resultado: funciona.', 'el caption de partida: solo su frase (el cierre va al montar)');
      assert.equal(x.total, 3, 'cada título es un vídeo');
      // Añadir uno a mano, cambiarlo y quitarlo
      let y = motor.actualizar(p.id, { anadirTitulo: 'Mi título\\npropio' });
      assert.deepEqual([y.clips[0].listas[0][3].t, y.total], ['Mi título\npropio', 4]);
      y = motor.actualizar(p.id, { titulo: { g: 0, k: 4, texto: 'Otro mío' } });
      assert.equal(y.clips[0].listas[0][3].t, 'Otro mío');
      assert.throws(() => motor.actualizar(p.id, { titulo: { g: 0, k: 4, texto: ' ' } }), /no puede quedar vacío/);
      assert.equal(motor.actualizar(p.id, { quitarTitulo: { g: 0, k: 4 } }).total, 3);
      assert.throws(() => motor.actualizar(p.id, { quitarTitulo: 40 }), /ya no existe/);
      // El caption del 1 a mano y el del 3 escrito por JARVIS
      motor.actualizar(p.id, { captionTitulo: { g: 0, k: 1, texto: 'Mi caption' } });
      await esperar(() => !motor.proyecto(p.id).escribiendo); // el título añadido a mano se lleva su propio caption
      motor.escribirCaptions(p.id, { items: [{ g: 0, k: 3 }] });
      assert.throws(() => motor.escribirCaptions(p.id), /ya está escribiendo/);
      await esperar(() => !motor.proyecto(p.id).escribiendo);
      assert.match(pedidoCaption, /Título 1: El orden importa/);
      assert.match(pedidoCaption, /UNA SOLA FRASE/);
      assert.match(pedidoCaption, /ya están en otras versiones[^\n]*\n- Mi caption\n- Resultado: funciona\./, 'no repite los de los otros vídeos');
      const cc = motor.proyecto(p.id).clips[0];
      assert.equal(cc.listas[0][2].cap, '¿Lo haces en este orden?\n\nPrimero esto, luego aquello.');
      assert.equal(cc.listas[0][0].base, 'Mi caption');

      motor.crearVersiones(p.id);
      await esperar(() => !motor.proyecto(p.id).trabajando);
      let vs = motor.proyecto(p.id).versiones;
      assert.deepEqual(vs.map((v) => [v.nombre, v.estado]), [['V01-T1', 'lista'], ['V01-T2', 'lista'], ['V01-T3', 'lista']], vs.map((v) => v.error).join(' | '));
      for (const v of vs) assert.ok(Math.abs(v.revision.duracion - 10) < 0.2, `el vídeo entero, sin cortar (${v.revision.duracion} s)`);
      assert.ok(subtitulados.length === 3 && subtitulados[0].some((s) => s.palabras?.length && s.activa >= 0), 'con subtítulos (karaoke: una imagen por palabra)');
      assert.deepEqual([vs[0].receta.titulo, vs[0].receta.caption, vs[0].receta.gancho], ['Primero esto', 'Mi caption\n\nComenta PALABRA 👇', null], 'cada vídeo guarda su receta');
      assert.equal(jarvis.leerPieza(vs[0].pieza.id).caption, 'Mi caption\n\nComenta PALABRA 👇');
      assert.equal(jarvis.leerPieza(vs[2].pieza.id).caption.split('\n')[0], '¿Lo haces en este orden?');
      assert.equal(motor.proyecto(p.id).nuevas, 0);
      // Quitar un título: se va con su vídeo (sin validar) y los de detrás suben un número sin volver a montarse
      const sin2 = motor.actualizar(p.id, { quitarTitulo: 2 });
      assert.deepEqual(sin2.versiones.map((v) => [v.titulo, v.nombre, v.receta.titulo]), [[1, 'V01-T1', 'Primero esto'], [2, 'V01-T2', 'El orden importa']]);
      assert.equal(sin2.nuevas, 0);

      // Editar un vídeo: solo el caption no lo vuelve a montar; el título y los subtítulos sí (y solo ese)
      const [v1, v2] = sin2.versiones;
      motor.editarVersion(v1.id, { caption: 'Caption nuevo' });
      assert.equal(motor.proyecto(p.id).versiones[0].estado, 'lista');
      assert.equal(jarvis.leerPieza(v1.pieza.id).caption, 'Caption nuevo');
      const n = dibujados.length;
      motor.editarVersion(v1.id, { titulo: 'Un título\\nnuevo', subtitulos: false, gancho: { tramos: [[11, 12], [4, 5]], quitar: true } });
      assert.equal(motor.proyecto(p.id).versiones[0].estado, 'pendiente');
      assert.throws(() => motor.editarVersion(v2.id, { titulo: 'x' }), /Espera/);
      await esperar(() => !motor.proyecto(p.id).trabajando);
      vs = motor.proyecto(p.id).versiones;
      assert.equal(vs[0].estado, 'lista', vs[0].error);
      assert.deepEqual([vs[0].receta.titulo, vs[0].receta.subtitulos, vs[0].receta.gancho.texto, vs[0].receta.caption], ['Un título\nnuevo', false, 'Resultado: funciona. … Primero esto.', 'Caption nuevo']);
      assert.deepEqual(vs[0].receta.gancho.tramos, [[11, 12], [4, 5]], 'un gancho de dos trozos, en el orden elegido');
      assert.equal(dibujados.length, n + 1, 'solo se vuelve a montar ese vídeo');
      assert.equal(subtitulados.length, 3, 'sin subtítulos');
      assert.ok(Math.abs(vs[0].revision.duracion - 10) < 0.5, `los dos trozos salen de su sitio: dura lo mismo (${vs[0].revision.duracion} s)`);
      assert.throws(() => motor.editarVersion(v2.id, { encuadre: 'doble' }), /vídeo de arriba/);

      // Validar: a la biblioteca, al Reel AI Engine o programado por ti (feed o reel de prueba)
      assert.throws(() => motor.aprobar(v1.id, { destino: 'programar', fecha: '2027-01-10', hora: '25:00' }), /la hora/);
      assert.throws(() => motor.aprobar(v1.id, { destino: 'otro' }), /qué hacer/);
      motor.aprobar(v1.id, { destino: 'engine' });
      assert.deepEqual(enEngine, [{ piezas: [vs[0].pieza.id] }], 'el vídeo vuelto a montar');
      motor.aprobar(v2.id, { destino: 'programar', fecha: '2027-01-10', hora: '10:00', prueba: 'manual' });
      const pz = jarvis.leerPieza(v2.pieza.id);
      assert.deepEqual([pz.fecha, pz.hora, pz.ig_prueba, pz.estado], ['2027-01-10', '10:00', 'manual', 'listo']);
      assert.deepEqual(marcadas, [[v2.pieza.id, true]]);
      vs = motor.proyecto(p.id).versiones;
      assert.deepEqual(vs.map((v) => [v.estado, v.destino.tipo]), [['aprobada', 'engine'], ['aprobada', 'programar']]);
      assert.throws(() => motor.aprobarTodas(p.id, { destino: 'ahora' }), /vídeo a vídeo/);
      // Cambiar de idea: de vuelta a la biblioteca
      motor.aprobar(v1.id, { destino: 'biblioteca' });
      assert.equal(motor.proyecto(p.id).versiones[0].destino.tipo, 'biblioteca');
      // Sacarlo del Engine y volver a meterlo (una sola vez aunque se pulse dos)
      motor.alEngine(v1.id, { si: false });
      assert.equal(motor.proyecto(p.id).versiones[0].enEngine, false);
      motor.alEngine(v1.id);
      motor.alEngine(v1.id);
      assert.equal(enEngine.length, 2);
      assert.deepEqual([motor.proyecto(p.id).versiones[0].enEngine, motor.proyecto(p.id).versiones[0].destino.tipo], [true, 'biblioteca'], 'en el Engine, sin cambiar su destino');
      motor.aprobar(v1.id, { destino: 'engine' });
      // Compartir como reels de prueba: entra también el que está en el Engine (el ya programado, no)
      assert.throws(() => motor.aprobarTodas(p.id, { destino: 'pruebas', prueba: 'feed' }), /Elige cómo/);
      assert.throws(() => motor.aprobarTodas(p.id, { destino: 'pruebas', porDia: 3, horas: ['10:00', '10:00', '12:00'] }), /hacen falta 3 horas distintas \(has puesto 2\)/);
      assert.throws(() => motor.aprobarTodas(p.id, { destino: 'pruebas', porDia: 1, horas: ['9h'] }), /Escribe las horas así/);
      // Más al día que horas en la cola: se reparten entre las 8:00 y las 23:00 (antes daba error)
      assert.deepEqual(horasPruebas(12, ['10:00', '13:00', '17:00', '20:00', '22:00']).slice(0, 3), ['08:00', '09:20', '10:45']);
      assert.equal(horasPruebas(12, []).length, 12);
      assert.equal(horasPruebas(12, []).at(-1), '23:00');
      assert.deepEqual(horasPruebas(2, ['17:00', '10:00', '13:00']), ['10:00', '13:00'], 'si llegan, las de la cola');
      const compartidas = motor.aprobarTodas(p.id, { destino: 'pruebas', prueba: 'automatica', porDia: 1, desde: '2027-01-10' });
      assert.equal(compartidas.aprobadas, 1);
      const pz1 = jarvis.leerPieza(vs[0].pieza.id);
      assert.equal(pz1.ig_prueba, 'automatica');
      assert.ok(pz1.fecha >= '2027-01-10' && `${pz1.fecha} ${pz1.hora}` !== '2027-01-10 10:00', 'en un hueco libre');
      assert.deepEqual(marcadas.at(-1), [vs[0].pieza.id, true], 'JARVIS lo publica solo');
      assert.equal(motor.proyecto(p.id).versiones[0].destino.prueba, 'automatica');
      assert.throws(() => motor.aprobarTodas(p.id, { destino: 'pruebas' }), /No hay vídeos/);
      assert.equal(motor.proyecto(p.id).versiones[0].enEngine, true, 'compartido como reel de prueba, sigue en el Engine');
      // Y al revés: el que está programado como reel de prueba también puede entrar en el Engine, sin perder su fecha
      motor.alEngine(v2.id);
      assert.deepEqual(enEngine.at(-1), { piezas: [v2.pieza.id] });
      const v2b = motor.proyecto(p.id).versiones[1];
      assert.deepEqual([v2b.enEngine, v2b.destino.tipo, v2b.pieza.fecha, v2b.pieza.ig_prueba], [true, 'programar', '2027-01-10', 'manual']);

      // Generar de nuevo: los títulos se sustituyen y los vídeos validados se quedan (fuera de la lista)
      motor.sacarClips(p.id);
      await esperar(() => !motor.proyecto(p.id).trabajando);
      const otra = motor.proyecto(p.id);
      assert.equal(otra.clips[0].listas[0].length, 3);
      assert.deepEqual(otra.versiones.map((v) => [v.clip, v.estado]), [[0, 'aprobada'], [0, 'aprobada']]);
      assert.equal(otra.nuevas, 3);
      // Limpiar desde la transcripción: corregir una palabra (sale así en los subtítulos) y quitar «Hoy» y los silencios largos
      let t = motor.actualizar(p.id, { textos: { 13: 'Comenta ya' } });
      assert.equal(motor.palabras(p.id).palabras[13][2], 'Comenta ya');
      assert.equal(motor.palabras(p.id).palabras[13][3], 'Comenta', 'se guarda la original para restaurarla');
      assert.notEqual(t.palabrasClave, otra.palabrasClave, 'la página sabe que tiene que volver a pedirlas');
      assert.equal(motor.actualizar(p.id, { restaurarTextos: true }).palabrasClave, otra.palabrasClave);
      motor.actualizar(p.id, { textos: { 13: 'Comenta ya' } });
      t = motor.actualizar(p.id, { limpieza: { quitadas: [0, 0, 99, -1], silencios: true, pausa: 0.6 } });
      assert.deepEqual(t.limpieza, { quitadas: [0], silencios: true, pausa: 0.6 });
      const antes = subtitulados.length;
      motor.actualizar(p.id, { subEstilo: { animacion: 'karaoke' } });
      motor.crearVersiones(p.id);
      await esperar(() => !motor.proyecto(p.id).trabajando);
      const limpias = motor.proyecto(p.id).versiones.filter((v) => v.clip === 1);
      assert.equal(limpias.length, 3);
      for (const v of limpias) assert.ok(Math.abs(v.revision.duracion - 8.64) < 0.25, `sin «Hoy» ni el silencio de 1,2 s (${v.revision.duracion} s)`);
      const pals = subtitulados.slice(antes)[0].flatMap((x) => x.palabras);
      assert.ok(pals.includes('Comenta ya') && !pals.includes('Hoy'), 'los subtítulos: con la corrección y sin lo quitado');
      // Versionar: una copia del vídeo con otro zoom, color y ritmo (sin música); el original no cambia
      const antesV = subtitulados.length;
      motor.versionar(limpias[0].id);
      await esperar(() => !motor.proyecto(p.id).trabajando);
      const nv = motor.proyecto(p.id).versiones.find((v) => v.variar === 1);
      assert.equal(nv.estado, 'lista', nv.error);
      assert.match(nv.etiqueta, /variante 1$/);
      const x1 = variacion(1);
      assert.equal(nv.revision.variacion, etiquetaVariacion(x1));
      assert.ok(!/música/.test(nv.revision.variacion), 'sin música');
      assert.ok(Math.abs(nv.revision.duracion - 8.64 / x1.ritmo) < 0.25, `más corto por el ritmo (${nv.revision.duracion} s)`);
      assert.ok(subtitulados[antesV].at(-1).fin <= 8.64 / x1.ritmo + 0.05, 'los subtítulos, al ritmo nuevo');
      assert.ok(motor.proyecto(p.id).versiones.find((v) => v.id === limpias[0].id).pieza.id === limpias[0].pieza.id, 'el original se queda como estaba');
      // Compartir como reels de prueba solo los que eliges…
      const uno = motor.aprobarTodas(p.id, { destino: 'pruebas', prueba: 'manual', cuando: 'ahora', ids: [nv.id] });
      assert.deepEqual([uno.aprobadas, ahoras.length], [1, 1]);
      assert.throws(() => motor.aprobarTodas(p.id, { destino: 'pruebas', ids: [] }), /Elige al menos un vídeo/);
      // …o todos de golpe: se publican ya, en el orden de las versiones
      const ya = motor.aprobarTodas(p.id, { destino: 'pruebas', prueba: 'manual', cuando: 'ahora' });
      assert.deepEqual([ya.aprobadas, ya.ahora], [3, true]);
      assert.equal(ahoras.length, 4);
      assert.equal(jarvis.leerPieza(ahoras[0]).ig_prueba, 'manual');
      assert.equal(motor.proyecto(p.id).versiones.filter((v) => v.destino?.tipo === 'ahora').length, 4);
      // Volver a los cortes vacía los títulos (son otra cosa)
      assert.equal(motor.actualizar(p.id, { entero: false }).clips.length, 0);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  test('limpiar el vídeo desde la transcripción: muletillas, palabras quitadas y silencios', () => {
    const w = [[0, 0.3, 'Eh,'], [0.5, 0.9, 'hoy'], [0.9, 1.2, 'el'], [1.2, 1.5, 'el'], [1.5, 2.0, 'reto.'], [3.5, 4.0, 'Mmm'], [4.2, 4.6, 'vale.']];
    assert.deepEqual(sugerirQuitar(w), [0, 2, 5], 'muletillas y la primera de una palabra repetida');
    assert.deepEqual(huecosLimpieza(w, null), [], 'sin limpieza no se corta nada');
    assert.deepEqual(huecosLimpieza(w, { quitadas: [0, 2, 5] }), [[0, 0.44], [0.9, 1.2], [2.12, 4.14]]);
    assert.deepEqual(huecosLimpieza(w, { quitadas: [], silencios: true, pausa: 1 }), [[2.12, 3.44]], 'solo los silencios de más de 1 s');
    assert.deepEqual(huecosLimpieza(w, { quitadas: [6] }, 10), [[4.1, 10]], 'lo último quitado se lleva hasta el final');
    assert.deepEqual(huecosLimpieza(w, { quitadas: [0, 1, 2, 3, 4, 5, 6] }, 10), [[0, 10]]);
  });

  test('los captions del vídeo entero nunca se repiten: los repetidos (o vacíos) los reescribe JARVIS, los tuyos no se tocan', async () => {
    const db = openDb(':memory:');
    const dir = mkdtempSync(path.join(os.tmpdir(), 'jarvis-unicos-'));
    try {
      const jarvis = createJarvis({ db, vault: createVault(path.join(dir, 'V')) });
      const pedidos = [];
      let vuelta = 0;
      const redactar = async ({ prompt }) => {
        pedidos.push(prompt);
        const n = (prompt.match(/^Título \d+:/gm) || []).length;
        vuelta++;
        return JSON.stringify({ captions: Array.from({ length: n }, (_, i) => (vuelta === 1 && i === 1 ? 'Frase X.' : `Frase nueva ${vuelta}-${i}.`)) });
      };
      const motor = createMotor({ db, jarvis, archivos: createArchivos({ dir: path.join(dir, 'c') }), redactar });
      const p = motor.crear({ nombre: 'Únicos', modo: 'cortes' });
      const c = { id: 1, tipo: 'entero', tramos: [[0, 14]], duracion: 9.5, tiempos: [[0, 9.5]], titulos: [], ganchos: [], gancho: '', inicio: null, cita: 'Una cita', ganchosVid: [{ tramo: [4, 5], texto: 'Primero esto.' }],
        listas: [[{ t: 'A', linea: 'Frase X.', cap: '' }, { t: 'B', linea: 'frase x', cap: '' }], [{ t: 'C', linea: '', cap: '' }, { t: 'D', linea: 'Otra', cap: 'Frase X.' }]] };
      db.prepare('UPDATE motor_proyectos SET entero = 1, n_ganchos = 2, clips = ?, palabras = ? WHERE id = ?').run(JSON.stringify([c]), JSON.stringify(PALABRAS), p.id);
      motor.actualizar(p.id, { titulo: { g: 0, k: 1, texto: 'A' } });
      return (async () => {
        for (let i = 0; i < 100 && motor.proyecto(p.id).escribiendo; i++) await new Promise((ok) => setTimeout(ok, 20));
        const x = motor.proyecto(p.id).clips[0].listas.flat();
        assert.deepEqual(x.map((it) => it.base), ['Frase nueva 1-0.', 'Frase nueva 2-0.', 'Frase nueva 1-2.', 'Frase X.'], 'tu caption gana; el resto, todos distintos y de una frase (sin la cita)');
        assert.equal(pedidos.length, 2, 'en la segunda vuelta se arregla el que volvió a salir repetido');
        assert.match(pedidos[0], /- Frase X\./, 'le dice cuáles no puede repetir');
      })();
    } finally { setTimeout(() => rmSync(dir, { recursive: true, force: true }), 3000); }
  });

  test('las grabaciones de antes (títulos marcados) pasan solas a una lista por entrada', () => {
    const db = openDb(':memory:');
    const dir = mkdtempSync(path.join(os.tmpdir(), 'jarvis-migrar-'));
    try {
      const jarvis = createJarvis({ db, vault: createVault(path.join(dir, 'V')) });
      const motor = createMotor({ db, jarvis, archivos: createArchivos({ dir: path.join(dir, 'c') }) });
      const p = motor.crear({ nombre: 'Antigua', modo: 'cortes' });
      const viejo = { id: 1, tipo: 'entero', tramos: [[0, 14]], duracion: 9.5, tiempos: [[0, 9.5]], titulos: ['Uno', 'Dos', 'Tres'], ganchos: ['L1', 'L2', 'L3'], gancho: 'L1', textos: ['', 'Cap 2', ''], elegidos: [3, 1], ganchosVid: [{ tramo: [4, 5], texto: 'Primero esto.' }], elegidosG: [[2]], inicio: null, cita: null };
      db.prepare('UPDATE motor_proyectos SET entero = 1, numero = 4, clips = ?, palabras = ? WHERE id = ?').run(JSON.stringify([viejo]), JSON.stringify(PALABRAS), p.id);
      db.prepare("INSERT INTO motor_versiones (proyecto_id, hook, cuerpo, clip, titulo, nombre, estado) VALUES (?, -1, 'clip', 1, 1, 'V04-T1', 'lista')").run(p.id);
      db.prepare("INSERT INTO motor_versiones (proyecto_id, hook, cuerpo, clip, titulo, nombre, estado) VALUES (?, 1, 'clip', 1, 2, 'V04-G1-T2', 'lista')").run(p.id);
      const x = motor.proyecto(p.id);
      assert.deepEqual(x.clips[0].listas.map((l) => l.map((it) => it.t)), [['Tres', 'Uno'], ['Dos']]);
      assert.equal(x.clips[0].listas[0][0].linea, 'L3');
      assert.equal(x.clips[0].elegidos, undefined);
      assert.deepEqual(x.versiones.map((v) => v.nombre).sort(), ['V04-G1-T1', 'V04-T2'], 'los vídeos ya montados siguen con su título');
      assert.equal(motor.proyecto(p.id).clips[0].listas.length, 2, 'se guarda una vez');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  // Un vídeo con presentación, un problema, una historia con cifra y su desenlace
  const HISTORIA = [
    [0.0, 0.4, 'Hola,'], [0.4, 0.7, 'soy'], [0.7, 1.2, 'Jose.'],
    [1.6, 1.8, 'El'], [1.8, 2.3, 'problema'], [2.3, 2.5, 'no'], [2.5, 2.7, 'es'], [2.7, 2.9, 'tu'], [2.9, 3.6, 'contenido.'],
    [4.0, 4.2, 'Es'], [4.2, 4.4, 'la'], [4.4, 5.2, 'bienvenida.'],
    [5.6, 5.8, 'Un'], [5.8, 6.3, 'cliente'], [6.3, 6.8, 'tardaba'], [6.8, 7.1, 'tres'], [7.1, 7.6, 'días.'],
    [8.0, 8.4, '¿Sabes'], [8.4, 8.8, 'cuánto'], [8.8, 9.2, 'tarda'], [9.2, 9.8, 'ahora?'],
    [10.2, 10.6, 'Diez'], [10.6, 11.4, 'minutos.'],
    [11.8, 12.0, 'Y'], [12.0, 12.3, 'eso'], [12.3, 12.8, 'cambió'], [12.8, 13.4, 'todo.'],
    [13.8, 14.3, 'Comenta'], [14.3, 15.0, 'SETTER.'],
  ];

  test('ganchos: se entienden solos, 2-6 s, arrancan fuerte, verdad fuera de contexto y aptos para Meta', () => {
    const pr = promptVariantes({ palabras: HISTORIA, n: 3, apertura: true });
    for (const r of [/Se entiende solo/, /Dura de 2 a 6 segundos/, /Deja algo abierto/, /Es concreto/, /Arranca fuerte/, /Sigue siendo verdad fuera de contexto/, /tú \+ condición personal/, /el desenlace de una historia/, /"avance"/, /"desenlace"/, /"pregunta"/, /"quitar"/, /"empieza_en"/, /Hola, soy/]) assert.match(pr, r);
    const v = (par, o = {}) => validarApertura(par, HISTORIA, { desde: 6.5, inicio: 3, ...o });
    assert.equal(v([17, 22]).texto, '¿Sabes cuánto tarda ahora? Diez minutos.');
    assert.match(v([23, 26]).error, /empieza por «Y» y no se entiende solo/);
    assert.match(v([12, 16]).error, /de lo primero que se oye/);
    assert.match(v([21, 22]).error, /menos de 2 segundos/);
    assert.match(v([3, 26], { desde: 0 }).error, /un gancho dura de 2 a 6/);
    assert.equal(v([3, 8], { desde: 0, inicio: 0 }).texto, 'El problema no es tu contenido.', '«El» artículo sí abre un gancho');
    assert.match(v([0, 8], { desde: 0 }).error, /arranque que se quita/);
    // Las palabras sin peso del principio se quitan solas
    const conBueno = [[0, 1, 'Mira.'], [8, 8.4, 'Bueno,'], [8.5, 8.9, 'pues'], [9, 9.6, 'diez'], [9.6, 10.4, 'clientes'], [10.4, 11.2, 'nuevos.']];
    assert.equal(validarApertura([1, 5], conBueno, { desde: 5 }).texto, 'diez clientes nuevos.');
    // A mitad de frase: avisado (puede dejar de ser verdad)
    const medio = [[0, 1, 'Solo'], [1, 1.2, 'a'], [1.2, 1.6, 'algunos'], [1.65, 2.2, 'clientes'], [2.2, 2.6, 'les'], [2.6, 3.2, 'funciona'], [3.2, 4.4, 'siempre.']];
    assert.match(validarApertura([3, 6], medio, { desde: 0 }).aviso, /mitad de frase/);
    assert.match(riesgoMeta('¿Tienes sobrepeso y no adelgazas?'), /Meta no acepta/);
    assert.equal(riesgoMeta('El problema no es tu contenido'), null);
    // Dónde empieza el vídeo sin la presentación
    assert.deepEqual(validarInicio(3, HISTORIA, 16), { palabra: 3, tiempo: 1.54, quitado: 'Hola, soy Jose.', empieza: 'El problema no es tu contenido. Es la bienvenida. Un cliente tardaba tres' });
    assert.equal(validarInicio(27, HISTORIA, 16), null, 'no puede quitar más de un tercio del vídeo');
  });

  test('ganchos × títulos: los ganchos salen del vídeo (con IA o elegidos en la transcripción) y cada uno lleva sus títulos', { timeout: 240_000 }, async () => {
    // El prompt y la validación: frases completas de 3 a 12,5 s, sin pisarse
    const pr = promptGanchos({ palabras: HISTORIA, n: 2, ya: ['Diez minutos.'] });
    for (const r of [/de 4 a 12 segundos/, /se entienda sola/, /«Diez minutos\.»/, /"empieza_en"/, /"desenlace"/, /tú \+ condición personal/]) assert.match(pr, r);
    const resp = JSON.stringify({ empieza_en: 3, ganchos: [
      { apertura: [12, 20], montaje: 'pregunta', quitar: false, encaje: 'Abre la pregunta' },
      { apertura: [17, 22], montaje: 'desenlace' }, // se pisa con el anterior
      { apertura: [23, 26] }, // empieza por «Y»
      { apertura: [21, 26], montaje: 'desenlace', quitar: true },
    ] });
    const vg = validarGanchos(resp, HISTORIA, 16);
    assert.equal(vg.inicio.quitado, 'Hola, soy Jose.');
    assert.deepEqual(vg.ganchos.map((g) => g.texto), ['Un cliente tardaba tres días. ¿Sabes cuánto tarda ahora?', 'Diez minutos. Y eso cambió todo.']);
    assert.equal(vg.fallos.length, 1);
    assert.match(vg.fallos[0], /empieza por «Y»/);
    assert.throws(() => validarGanchos('nada', HISTORIA, 16), /formato esperado/);
    // Los títulos pensados para cada gancho
    const pt = promptTitulosGanchos({ palabras: HISTORIA, n: 2, ganchos: ['Diez minutos.', 'Es la bienvenida.'] });
    for (const r of [/Escribe 2 títulos/, /Gancho 1: «Diez minutos\.»/, /Gancho 2: «Es la bienvenida\.»/, /2 grupos/]) assert.match(pt, r);
    assert.deepEqual(leerTitulosGanchos('{"ganchos":[{"titulos":[{"titulo":"A (x)","gancho":"a"}]},{"titulos":[{"titulo":"B\\\\nC","gancho":"b"}]}]}', 2), [[{ t: 'A', linea: 'a' }], [{ t: 'B\nC', linea: 'b' }]]);
    assert.equal(leerTitulosGanchos('{"ganchos":[{"titulos":[]}]}', 1), null);
    // Un gancho con varios trozos: se montan seguidos, en el orden elegido, y cada uno deja su hueco
    const vt = validarTramos([[21, 22], [12, 16]], HISTORIA);
    assert.deepEqual([vt.texto, vt.tramo, vt.tramos], ['Diez minutos. … Un cliente tardaba tres días.', [12, 22], [[21, 22], [12, 16]]]);
    assert.equal(vt.huecos.length, 2);
    assert.ok(vt.huecos[0][0] > vt.huecos[1][0], 'primero el trozo que elegiste primero');
    assert.match(validarTramos([[12, 16], [14, 18]], HISTORIA).error, /se pisan/);
    assert.match(validarTramos([[12, 16], [3, 99]], HISTORIA).error, /un trozo que no está/);
    assert.deepEqual(restarTramos([[0, 16]], [[10, 11.5], [5.5, 7.7]]), [[0, 5.5], [7.7, 10], [11.5, 16]]);

    const ff = await rutaFfmpeg();
    const dir = mkdtempSync(path.join(os.tmpdir(), 'jarvis-ganchos-'));
    try {
      const db = openDb(':memory:');
      const jarvis = createJarvis({ db, vault: createVault(path.join(dir, 'V')) });
      const archivos = createArchivos({ dir: path.join(dir, 'contenido') });
      const r = path.join(dir, 'v.mp4');
      spawnSync(ff, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=360x640:rate=30:duration=16', '-f', 'lavfi', '-i', 'sine=duration=16', '-shortest', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', r]);
      const bruto = await archivos.guardar(createReadStream(r), { nombre: 'v.mp4', mime: 'video/mp4' });
      const titulador = { dibujar: async ({ estilo, salida }) => { const y = estilo.y; spawnSync(ff, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=white:s=900x200', '-vf', 'format=rgba,pad=1080:1920:90:270:color=black@0', '-frames:v', '1', salida]); return { fs: 100, x: 90, y, w: 900, h: 200, texto: 821 }; }, cerrar: async () => {} };
      let pedidos = 0;
      let porGancho = 0;
      const redactar = async ({ prompt }) => {
        if (/herramienta Read/.test(prompt)) return '{"tapa": false, "motivo": "ok"}';
        if (/Responde SOLO con este JSON \(\d+ grupos?/.test(prompt)) {
          porGancho++;
          const n = (prompt.match(/^Gancho \d+:/gm) || []).length;
          return JSON.stringify({ ganchos: Array.from({ length: n }, (_, i) => ({ titulos: [{ titulo: `Para el gancho ${porGancho}.${i + 1}`, gancho: 'Diez minutos.' }, { titulo: 'Sobra', gancho: 'x' }] })) });
        }
        if (/empieza con un GANCHO/.test(prompt)) { pedidos++; return resp; }
        return JSON.stringify({ idea: 'x', cita: [3, 8], variantes: [
          { titulo: 'De tres días a diez minutos', gancho: 'Un cliente tardaba tres días.' },
          { titulo: 'Lo que lo cambió todo', gancho: 'Diez minutos.' },
        ] });
      };
      const motor = createMotor({ db, jarvis, archivos, redactar, titulador, dirRevision: path.join(dir, 'rev'), env: { ELEVENLABS_API_KEY: 'x' }, transcribirImpl: async (_b, { alPalabras }) => { alPalabras(HISTORIA); return ''; } });
      const esperar = async (fn) => { for (let i = 0; i < 900 && !fn(); i++) await new Promise((ok) => setTimeout(ok, 100)); assert.ok(fn(), 'se ha quedado a medias'); };
      const p = motor.crear({ nombre: 'Ganchos', modo: 'cortes' });
      motor.actualizar(p.id, { bruto, nTitulos: 1, nGanchos: 3, titulosMismos: false });
      assert.throws(() => motor.actualizar(p.id, { nGanchos: 7 }), /De 1 a 6/);
      motor.transcribir(p.id);
      await esperar(() => motor.proyecto(p.id).palabras > 0 && !motor.proyecto(p.id).trabajando);
      motor.sacarClips(p.id);
      await esperar(() => motor.proyecto(p.id).clips[0]?.ganchosVid && !motor.proyecto(p.id).trabajando);
      let pr2 = motor.proyecto(p.id);
      let c = pr2.clips[0];
      assert.equal(pedidos, 1);
      assert.equal(porGancho, 1, 'los títulos de los dos ganchos en una sola llamada');
      assert.equal(c.ganchosVid.length, 2);
      assert.deepEqual([c.ganchosVid[0].antes, c.ganchosVid[0].despues], ['bienvenida.', 'Diez']);
      assert.equal(c.inicio.quitado, 'Hola, soy Jose.');
      assert.deepEqual(c.listas.map((l) => l.map((it) => it.t)), [['De tres días a diez minutos'], ['Para el gancho 1.1'], ['Para el gancho 1.2']], 'distintos en cada gancho, tantos como pediste');
      assert.equal(pr2.total, 3);

      // Títulos dentro de un gancho: añadir y quitar (los de detrás suben)
      motor.actualizar(p.id, { anadirTitulo: { g: 2, texto: 'Otro del 2' } });
      motor.actualizar(p.id, { anadirTitulo: { g: 2, texto: 'Y otro más' } });
      pr2 = motor.actualizar(p.id, { quitarTitulo: { g: 2, k: 2 } });
      assert.deepEqual(pr2.clips[0].listas[2].map((it) => it.t), ['Para el gancho 1.2', 'Y otro más']);
      assert.equal(pr2.total, 4);
      assert.throws(() => motor.actualizar(p.id, { anadirTitulo: { g: 3, texto: 'x' } }), /ya no existe/);

      // Cambiar el gancho 1 en la transcripción (más corto, hasta «días.») y dejar el 2 también en su sitio
      pr2 = motor.actualizar(p.id, { cambiarGancho: { g: 1, tramo: [12, 16] } });
      assert.equal(pr2.clips[0].ganchosVid[0].texto, 'Un cliente tardaba tres días.');
      assert.equal(pr2.clips[0].ganchosVid[0].despues, '¿Sabes');
      motor.actualizar(p.id, { cambiarGancho: { g: 2, quitar: false } });
      assert.throws(() => motor.actualizar(p.id, { cambiarGancho: { g: 1, tramo: [12, 99] } }), /El gancho/);
      assert.throws(() => motor.actualizar(p.id, { cambiarGancho: { g: 3 } }), /Elige el trozo/);

      motor.crearVersiones(p.id);
      await esperar(() => !motor.proyecto(p.id).trabajando);
      const vs = motor.proyecto(p.id).versiones;
      assert.deepEqual(vs.map((v) => v.etiqueta).sort(), ['V01-G1-T1', 'V01-G2-T1', 'V01-G2-T2', 'V01-T1']);
      for (const v of vs) assert.equal(v.estado, 'lista', v.error);
      const dur = (e) => vs.find((v) => v.etiqueta === e).revision.duracion;
      const sinPresentacion = 16 - 1.54;
      assert.ok(Math.abs(dur('V01-T1') - 16) < 0.3, `sin gancho: el vídeo tal cual (${dur('V01-T1')} s)`);
      assert.ok(Math.abs(dur('V01-G1-T1') - (sinPresentacion + 2)) < 0.4, `gancho 1 delante, sin la presentación (${dur('V01-G1-T1')} s)`);
      assert.ok(Math.abs(dur('V01-G2-T2') - (sinPresentacion + 3.2)) < 0.4, `gancho 2 delante y también en su sitio (${dur('V01-G2-T2')} s)`);
      assert.equal(vs.find((v) => v.etiqueta === 'V01-G2-T2').receta.titulo, 'Y otro más');

      // Quitar el gancho 1: se van sus vídeos y el 2 pasa a ser el 1 (con sus títulos)
      pr2 = motor.actualizar(p.id, { quitarGancho: 1 });
      assert.equal(pr2.clips[0].ganchosVid.length, 1);
      assert.deepEqual(pr2.clips[0].listas.map((l) => l.length), [1, 2]);
      assert.deepEqual(pr2.versiones.map((v) => v.etiqueta).sort(), ['V01-G1-T1', 'V01-G1-T2', 'V01-T1']);
      assert.equal(pr2.nuevas, 0);
      assert.equal(pr2.n_ganchos, 2);

      // Buscar con IA el gancho que falta: nunca uno que ya está, y con sus títulos
      motor.actualizar(p.id, { nGanchos: 3 });
      motor.sacarGanchos(p.id);
      await esperar(() => !motor.proyecto(p.id).buscandoGanchos);
      pr2 = motor.proyecto(p.id);
      assert.deepEqual(pr2.clips[0].ganchosVid.map((g) => g.texto), ['Diez minutos. Y eso cambió todo.', 'Un cliente tardaba tres días. ¿Sabes cuánto tarda ahora?'], 'nunca repite uno que ya está');
      assert.deepEqual(pr2.clips[0].listas[2].map((it) => it.t), ['Para el gancho 2.1']);
      assert.equal(pedidos, 2);
      // Uno elegido a mano en la transcripción, por encima de los que pediste: cuenta, con los títulos de sin gancho si son los mismos
      motor.actualizar(p.id, { titulosMismos: true });
      pr2 = motor.actualizar(p.id, { cambiarGancho: { g: 3, tramo: [3, 8] } });
      assert.equal(pr2.clips[0].ganchosVid[2].texto, 'El problema no es tu contenido.');
      assert.deepEqual(pr2.clips[0].listas[3].map((it) => it.t), ['De tres días a diez minutos']);
      assert.equal(pr2.n_ganchos, 4);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});

test('el vídeo de una grabación se puede coger de la biblioteca (la pieza se queda donde está)', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'jarvis-motor-bib-'));
  try {
    const db = openDb(':memory:');
    const jarvis = createJarvis({ db, vault: createVault(path.join(dir, 'V')) });
    const archivos = createArchivos({ dir: path.join(dir, 'contenido') });
    const vid = path.join(dir, 'v.mp4');
    writeFileSync(vid, 'x');
    const pieza = jarvis.crearPieza({ titulo: 'Grabación larga', estado: 'idea', archivos: [await archivos.guardar(createReadStream(vid), { nombre: 'larga.mp4', mime: 'video/mp4' })] });
    const foto = jarvis.crearPieza({ titulo: 'Foto', estado: 'idea', archivos: [await archivos.guardar(createReadStream(vid), { nombre: 'f.jpg', mime: 'image/jpeg' })] });
    const motor = createMotor({ db, jarvis, archivos, env: {} });
    const p = motor.crear({ nombre: 'De la biblioteca' });
    const r = motor.actualizar(p.id, { bruto: jarvis.leerPieza(pieza.id).archivos[0] });
    assert.equal(r.bruto.path, pieza.archivos[0].path);
    assert.ok(jarvis.leerPieza(pieza.id), 'la pieza sigue en la biblioteca');
    assert.throws(() => motor.actualizar(p.id, { bruto: foto.archivos[0] }), /tiene que ser un vídeo/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('un vídeo que ya se transcribió (en otra grabación o subido otra vez) llega transcrito', { timeout: 60_000 }, async () => {
  const ff = await rutaFfmpeg();
  const dir = mkdtempSync(path.join(os.tmpdir(), 'jarvis-motor-ya-'));
  try {
    const db = openDb(':memory:');
    const jarvis = createJarvis({ db, vault: createVault(path.join(dir, 'V')) });
    const archivos = createArchivos({ dir: path.join(dir, 'contenido') });
    const ruta = path.join(dir, 'c.mp4');
    assert.equal(spawnSync(ff, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=30:duration=3', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3', '-shortest', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', ruta]).status, 0);
    let transcripciones = 0;
    const motor = createMotor({ db, jarvis, archivos, env: { ELEVENLABS_API_KEY: 'x' }, transcribirImpl: async (_b, { alPalabras }) => { transcripciones++; alPalabras(PALABRAS); return ''; } });
    const esperar = async (fn) => { for (let i = 0; i < 300 && !fn(); i++) await new Promise((ok) => setTimeout(ok, 100)); assert.ok(fn()); };
    const a = motor.crear({ nombre: 'Primera' });
    motor.actualizar(a.id, { bruto: await archivos.guardar(createReadStream(ruta), { nombre: 'cuerpo.mp4', mime: 'video/mp4' }) });
    motor.transcribir(a.id);
    await esperar(() => motor.proyecto(a.id).estado === 'listo');
    const hechas = motor.proyecto(a.id).frases.length;
    assert.ok(hechas > 0);
    // El mismo vídeo, subido otra vez a la biblioteca con otro nombre
    const otra = await archivos.guardar(createReadStream(ruta), { nombre: '1000127234.mp4', mime: 'video/mp4' });
    assert.notEqual(otra.path, motor.proyecto(a.id).bruto.path);
    const b = motor.crear({ nombre: 'Segunda' });
    const r = motor.actualizar(b.id, { bruto: otra });
    assert.equal(r.estado, 'listo');
    assert.equal(r.frases.length, hechas, 'llega transcrito');
    assert.deepEqual(r.palabras, motor.proyecto(a.id).palabras, 'con el tiempo de cada palabra');
    assert.equal(transcripciones, 1, 'sin volver a transcribir');
    // Un vídeo distinto, sin transcribir
    const ruta2 = path.join(dir, 'd.mp4');
    assert.equal(spawnSync(ff, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=30:duration=2', '-c:v', 'libx264', '-preset', 'ultrafast', ruta2]).status, 0);
    assert.equal(motor.actualizar(b.id, { bruto: await archivos.guardar(createReadStream(ruta2), { nombre: 'd.mp4', mime: 'video/mp4' }) }).frases.length, 0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('al reiniciar JARVIS a mitad de trabajo: los vídeos a medias se retoman y lo demás se deja para volver a pulsar', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'jarvis-reanudar-'));
  try {
    const db = openDb(':memory:');
    const jarvis = createJarvis({ db, vault: createVault(path.join(dir, 'V')) });
    const archivos = createArchivos({ dir: path.join(dir, 'contenido') });
    const motor = createMotor({ db, jarvis, archivos });
    const a = motor.crear({ nombre: 'Montando', modo: 'cortes' });
    const t = motor.crear({ nombre: 'Transcribiendo', modo: 'cortes' });
    db.prepare("UPDATE motor_proyectos SET estado = 'creando' WHERE id = ?").run(a.id);
    db.prepare("UPDATE motor_proyectos SET estado = 'transcribiendo' WHERE id = ?").run(t.id);
    const v1 = db.prepare("INSERT INTO motor_versiones (proyecto_id, hook, cuerpo, estado) VALUES (?, -1, 'clip', 'montando')").run(a.id).lastInsertRowid;
    const v2 = db.prepare("INSERT INTO motor_versiones (proyecto_id, hook, cuerpo, estado) VALUES (?, -1, 'clip', 'pendiente')").run(a.id).lastInsertRowid;
    // Los que fallaron solo por la duración (revisión demasiado estricta) se vuelven a montar; otro error, no
    const v3 = db.prepare("INSERT INTO motor_versiones (proyecto_id, hook, cuerpo, estado, error) VALUES (?, -1, 'clip', 'error', 'Revisión: dura 168.37 s y debería durar 167.84 s')").run(a.id).lastInsertRowid;
    const v4 = db.prepare("INSERT INTO motor_versiones (proyecto_id, hook, cuerpo, estado, error) VALUES (?, -1, 'clip', 'error', 'Revisión: sale a 720x1280')").run(a.id).lastInsertRowid;
    const r = motor.reanudar();
    assert.deepEqual([r.montajes, r.cortados], [3, 1]);
    assert.equal(db.prepare('SELECT error FROM motor_versiones WHERE id = ?').get(v4).error, 'Revisión: sale a 720x1280');
    assert.equal(motor.reanudar().montajes, 0, 'solo una vez');
    assert.match(motor.proyecto(t.id).error, /Transcribir/);
    // Sin vídeo que montar, el montaje falla: los vídeos acaban en error (no «en espera» para siempre)
    for (let i = 0; i < 50 && db.prepare("SELECT COUNT(*) n FROM motor_versiones WHERE estado IN ('pendiente', 'montando')").get().n; i++) await new Promise((ok) => setTimeout(ok, 50));
    assert.deepEqual([v1, v2, v3].map((id) => db.prepare('SELECT estado FROM motor_versiones WHERE id = ?').get(id).estado), ['error', 'error', 'error']);
    assert.notEqual(motor.proyecto(a.id).estado, 'creando');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
