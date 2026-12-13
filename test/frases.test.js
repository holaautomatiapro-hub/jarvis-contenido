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
import { htmlChat, emojis, inicial, duracionAudio } from '../web/src/lib/chat.js';
import { htmlNota, lineasNota } from '../web/src/lib/nota.js';
import { htmlComentarios } from '../web/src/lib/comentarios.js';
import { htmlRecordatorios, tareasRecordatorios } from '../web/src/lib/recordatorios.js';
import { htmlNotion, lineasNotion } from '../web/src/lib/notion.js';

test('frases: comentarios, recordatorios y Notion (las plantillas)', () => {
  const co = htmlComentarios({ datos: { comentarios: [{ usuario: '@ana', texto: 'Hola <b>' }, { tuyo: true, texto: 'Respuesta' }, { usuario: 'x', texto: ' ' }] }, plantilla: { usuario: '@yo', verificado: true } });
  assert.ok(co.includes('<b>ana</b>') && co.includes('Hola &lt;b&gt;'), 'el comentario, escapado y sin @');
  assert.ok(co.includes('<div class="c r">') && co.includes('<b>yo</b><svg class="ver"'), 'tu respuesta, con sangría y verificado');
  assert.equal((co.match(/<div class="c[ "]/g) || []).length, 2, 'el vacío no sale');
  assert.deepEqual(tareasRecordatorios('[x] Uno\n— nota\n[ ] Dos\nTres\n[ ] '), [{ hecha: true, texto: 'Uno', nota: 'nota' }, { hecha: false, texto: 'Dos', nota: '' }, { hecha: false, texto: 'Tres', nota: '' }]);
  const re = htmlRecordatorios({ datos: { titulo: 'Hoy', cuerpo: '[x] Uno\n[ ] Dos', color: '#0a84ff' } });
  assert.ok(re.includes('1 de 2 completados') && re.includes('fill="#0a84ff"'));
  assert.deepEqual(lineasNotion('## T\n[x] A\n> C\n1. N\n- V\n\nP').map((l) => l.tipo), ['h', 'casilla', 'cita', 'item', 'item', 'blanco', 'texto']);
  const nt = htmlNotion({ datos: { titulo: 'P <i>', propiedad: 'Estado', valor: 'Hecho', cuerpo: '[x] A' } });
  assert.ok(nt.includes('<h1>P &lt;i&gt;</h1>') && nt.includes('<b>Hecho</b>') && nt.includes('class="cb on"'));
});

test('frases: los párrafos y lo que devuelve JARVIS', () => {
  assert.deepEqual(parrafos('Uno\ncon salto.\n\nDos.'), ['Uno con salto.', 'Dos.']);
  assert.deepEqual(leerFrases('bla {"frases":[["A.","B."],["C."]]} bla'), ['A.\n\nB.', 'C.']);
  assert.equal(leerFrases('nada'), null);
  assert.match(promptFrases({ transcripcion: 'hola', n: 3, evitar: ['Ya está'] }), /Saca 3 frases[\s\S]*Ya está/);
  const h = htmlFrase({ plantilla: { nombre: 'A <b>', usuario: '@a' }, texto: 'Uno.\n\nDos.' });
  assert.ok(h.includes('A &lt;b&gt;') && h.includes('<p>Uno.</p><p>Dos.</p>'), 'escapa el texto y separa los párrafos');
  assert.deepEqual(emojis('❤️ ⚡'), ['❤️', '⚡']);
  assert.equal(inicial(' agustin'), 'A');
  const c = htmlChat({ datos: { persona: { nombre: 'Ana <x>' }, burbujas: [{ de: 'ellos', texto: 'Uno' }, { de: 'ellos', texto: 'Dos' }, { de: 'yo', texto: 'Tres' }, { de: 'yo', texto: '  ' }] } });
  // Notas de voz (con o sin transcripción) y fotos (difuminadas si quieres)
  assert.deepEqual(['42', '1:5', '0:38', 'nada', '125'].map(duracionAudio), ['0:42', '1:05', '0:38', '0:15', '2:05']);
  const av = htmlChat({ datos: { persona: { nombre: 'Laura' }, burbujas: [{ de: 'ellos', tipo: 'audio', duracion: '38', texto: 'Tres llamadas <ya>', hora: '21:14' }, { de: 'ellos', tipo: 'audio', hora: '21:15' }, { de: 'yo', tipo: 'foto', foto: { url: '/f.jpg' }, difuminar: true, hora: '21:16' }, { de: 'yo', tipo: 'foto', foto: null, hora: '21:17' }] } });
  assert.equal((av.match(/class="b ellos audio/g) || []).length, 2, 'una nota de voz sale aunque no tenga transcripción');
  assert.ok(av.includes('0:38') && av.includes('Tres llamadas &lt;ya&gt;'), 'la duración y la transcripción, escapada');
  assert.equal((av.match(/class="au-tr"/g) || []).length, 1);
  assert.ok(av.includes('class="ft borrosa"><img src="/f.jpg"'), 'la foto, difuminada');
  assert.equal((av.match(/class="b yo foto/g) || []).length, 1, 'la foto sin subir no sale');
  assert.equal(av, htmlChat({ datos: { persona: { nombre: 'Laura' }, burbujas: [{ de: 'ellos', tipo: 'audio', duracion: '38', texto: 'Tres llamadas <ya>', hora: '21:14' }, { de: 'ellos', tipo: 'audio', hora: '21:15' }, { de: 'yo', tipo: 'foto', foto: { url: '/f.jpg' }, difuminar: true, hora: '21:16' }, { de: 'yo', tipo: 'foto', foto: null, hora: '21:17' }] } }), 'la misma onda en la vista previa y en la imagen');
  // Tu foto en tus notas de voz: la del chat, si no la que llega (tu cabecera); su difuminado no te difumina a ti
  const voz = (d, x = {}) => htmlChat({ datos: { persona: { nombre: 'Laura', foto: { url: '/ella.jpg' }, difuminar: true }, burbujas: [{ de: 'yo', tipo: 'audio', duracion: '12', hora: '9:00' }], ...d }, ...x });
  assert.ok(voz({}, { miFoto: '/cabecera.jpg' }).includes('<img src="/cabecera.jpg"'), 'sin foto en el chat, la de tu cabecera');
  assert.ok(voz({ yo: { foto: { url: '/yo.jpg' } } }).includes('<img src="/yo.jpg"'), 'la foto que pones en el chat');
  assert.ok(!/\.b\.yo \.au-av img\{filter:blur/.test(voz({ yo: { foto: { url: '/yo.jpg' } } })), 'difuminar su foto no difumina la tuya');
  assert.ok(c.includes('<svg class="fondo"') && !c.includes('<img class="fondo"'), 'sin fondo propio, los garabatos');
  const conFondo = htmlChat({ fondo: 'data:image/png;base64,AAA', datos: { persona: { nombre: 'A' }, burbujas: [{ de: 'ellos', texto: 'x' }] } });
  assert.ok(conFondo.includes('<img class="fondo" src="data:image/png;base64,AAA"') && !conFondo.includes('<svg class="fondo"'), 'con fondo propio, tu imagen');
  assert.ok(htmlChat({ fondo: 'data:x', contraste: 2, datos: { persona: { nombre: 'A' }, burbujas: [] } }).includes('contrast(2)'), 'dibujos más marcados');
  assert.ok(!htmlChat({ fondo: 'data:x', datos: { persona: { nombre: 'A' }, burbujas: [] } }).includes('contrast('), 'sin tocar, tal cual');
  const osc = htmlChat({ datos: { tema: 'oscuro', persona: { nombre: 'A' }, burbujas: [{ de: 'ellos', texto: 'x' }] } });
  assert.ok(osc.includes('background:rgb(11,20,26)') && osc.includes('.b.ellos{background:#202c33;color:rgb(233,237,239)}'), 'modo oscuro: fondo y burbujas oscuras, texto claro');
  assert.equal((c.match(/class="nom"/g) || []).length, 1, 'el nombre, solo en el primer mensaje seguido de la persona');
  assert.equal((c.match(/class="b /g) || []).length, 3, 'los mensajes vacíos no salen');
  assert.ok(c.includes('Ana &lt;x&gt;') && c.includes('<span>A</span>'), 'sin foto, la inicial');
  const oscura = htmlChat({ datos: { persona: { nombre: 'A' }, burbujas: [{ de: 'ellos', texto: 'x' }], colores: { persona: '#2f74c0', suyas: '#202c33', tuyas: 'nada' } } });
  assert.ok(oscura.includes('.b.ellos{background:#202c33;color:rgb(233,237,239)}') && oscura.includes('.b.yo{background:#d9fdd3;'), 'burbuja oscura con texto claro; un color mal escrito vuelve al de WhatsApp');
  assert.ok(oscura.includes('color-mix(in srgb, #2f74c0 72%, white), #2f74c0'), 'el círculo, del color de la persona');
  assert.deepEqual(lineasNota('1. Uno\n\n- Dos\nTres'), [{ tipo: 'item', marca: '1.', texto: 'Uno' }, { tipo: 'blanco' }, { tipo: 'item', marca: '•', texto: 'Dos' }, { tipo: 'texto', texto: 'Tres' }]);
  assert.deepEqual(lineasNota('[ ] Uno\n[x] Dos\n[] Tres'), [{ tipo: 'casilla', marcada: false, texto: 'Uno' }, { tipo: 'casilla', marcada: true, texto: 'Dos' }, { tipo: 'casilla', marcada: false, texto: 'Tres' }]);
  assert.ok(htmlNota({ datos: { cuerpo: '[x] Hecho' } }).includes('<div class="ca si">'), 'la casilla marcada');
  assert.ok(htmlNota({ datos: { titulo: 'T <i>', cuerpo: '1. A' } }).includes('<h1>T &lt;i&gt;</h1><div class="it"><span class="m">1.</span>A</div>'));
});

// El ancho y el alto de un JPG (las imágenes salen en JPG: la API de Instagram no acepta PNG)
function medidas(b) {
  assert.equal(b.readUInt16BE(0), 0xffd8, 'es un JPG');
  for (let i = 2; i < b.length;) {
    const m = b.readUInt16BE(i);
    if (m >= 0xffc0 && m <= 0xffc2) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
    i += 2 + b.readUInt16BE(i + 2);
  }
  return null;
}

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
    let respuesta = '{"frases":[["Primera idea.","Remate."],["Segunda idea."]]}';
    const redactar = async ({ prompt }) => { pedido = prompt; return respuesta; };
    const marcadas = [];
    const yaPublicadas = [];
    const publicadorIg = { estado: () => ({ disponible: true }), marcar: (id) => marcadas.push(id), publicarAhora: (id) => yaPublicadas.push(id) };
    const enviadas = [];
    let evolutionLista = false;
    const evolution = { configurado: () => evolutionLista, enviarImagen: async (o) => { enviadas.push(o); return { id: 'X' }; } };
    const frases = createFrases({ db, jarvis, archivos, aj: ajustes(db), motor, rotacion, redactar, publicadorIg, evolution });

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
    assert.deepEqual(medidas(readFileSync(archivos.ruta(hecha.imagen.archivo.path))), [1080, 1350], 'una imagen 1080×1350, en JPG');
    assert.equal(hecha.imagen.archivo.mime, 'image/jpeg');
    const pz = jarvis.leerPieza(hecha.imagen.id);
    assert.equal(pz.caption, 'Lo que te diferencia es tu forma de ser.\n\nLas personas compran personas.\n\nComenta YA');

    // Al Loop Engine, y como reel de prueba: la imagen se convierte en un reel corto (vídeo) y ese es el que se programa
    await frases.alEngine({ ids: [f.id] });
    assert.deepEqual(enEngine, [{ piezas: [hecha.imagen.id] }]);
    await frases.aPrueba({ ids: [f.id], prueba: 'manual', cuando: 'ahora' });
    const conReel = frases.listar().frases.find((x) => x.id === f.id);
    assert.equal(conReel.video.archivo.mime, 'video/mp4');
    assert.deepEqual(programadas.at(-1), { prueba: 'manual', cuando: 'ahora', piezas: [conReel.video.id] });
    const info = spawnSync(ff, ['-i', archivos.ruta(conReel.video.archivo.path)], { encoding: 'utf8' }).stderr;
    assert.match(info, /1080x1920/, 'el reel, vertical');

    // A Instagram: programada en el feed (la imagen, no el reel) o publicada ya
    await assert.rejects(frases.aInstagram({ ids: [f.id], fecha: '2026-12-20', hora: '25:00' }), /hora/);
    const ig = await frases.aInstagram({ ids: [f.id], fecha: '2026-12-20', hora: '10:30' });
    assert.equal(ig.n, 1);
    const pzIg = jarvis.leerPieza(hecha.imagen.id);
    assert.deepEqual([pzIg.fecha, pzIg.hora, marcadas], ['2026-12-20', '10:30', [hecha.imagen.id]]);
    assert.equal(frases.listar().frases.find((x) => x.id === f.id).imagen.caption, pzIg.caption, 'la ventana enseña el caption que tiene');
    await assert.rejects(frases.aInstagram({ ids: [f.id], cuando: 'ahora', captions: { [f.id]: 'x'.repeat(2201) } }), /2.200/);
    assert.deepEqual(yaPublicadas, [], 'con un caption demasiado largo no se publica');
    await frases.aInstagram({ ids: [f.id], cuando: 'ahora', captions: { [f.id]: '  Mi caption para hoy  ' } });
    assert.deepEqual(yaPublicadas, [hecha.imagen.id]);
    assert.equal(jarvis.leerPieza(hecha.imagen.id).caption, 'Mi caption para hoy', 'sale con el caption que escribiste');
    assert.equal(frases.listar().instagram, true);
    // El número de WhatsApp: solo cifras
    assert.equal(frases.ponerWhatsapp({ numero: '+34 600 11 22 33' }).whatsapp, '34600112233');
    assert.equal(frases.listar().whatsapp, '34600112233');
    assert.throws(() => frases.ponerWhatsapp({ numero: '123' }), /prefijo/);
    // Mandártela directamente: solo con WhatsApp conectado en Ajustes (Evolution API); va la imagen, en base64
    assert.equal(frases.listar().whatsappDirecto, false);
    await assert.rejects(frases.enviarWhatsapp({ ids: [f.id] }), /Conecta tu WhatsApp en Ajustes/);
    evolutionLista = true;
    assert.equal(frases.listar().whatsappDirecto, true);
    const env = await frases.enviarWhatsapp({ ids: [f.id] });
    assert.equal(env.enviadas, 1);
    assert.equal(enviadas[0].numero, '34600112233');
    assert.equal(Buffer.from(enviadas[0].base64, 'base64').readUInt16BE(0), 0xffd8, 'manda el JPG de la imagen');

    // Editarla después: vuelve a borrador; la imagen programada en Instagram se queda (la que no ha salido se quita: ver el chat)
    frases.editar(f.id, { texto: 'Otra cosa.' });
    assert.equal(frases.listar().frases.find((x) => x.id === f.id).estado, 'borrador');
    assert.equal(jarvis.leerPieza(hecha.imagen.id).fecha, '2026-12-20');

    // Sacarlas de un vídeo del Laboratorio (en segundo plano)
    frases.sacarDeVideo(7, { n: 2 });
    for (let i = 0; i < 50 && frases.listar().sacando.length; i++) await new Promise((ok) => setTimeout(ok, 20));
    assert.match(pedido, /Las personas compran/);
    assert.deepEqual(frases.listar({ proyecto: 7 }).frases.map((x) => x.texto).sort(), ['Primera idea.\n\nRemate.', 'Segunda idea.']);
    frases.borrar(f.id);
    assert.equal(frases.listar().frases.length, 2);

    // De un vídeo, varias piezas a la vez: posts, un carrusel resumen, una nota con lista y un checklist
    const esperar = async () => { for (let i = 0; i < 50 && frases.listar().sacando.length; i++) await new Promise((ok) => setTimeout(ok, 20)); };
    assert.throws(() => frases.sacarDeVideo(8, { formatos: [] }), /al menos un formato/);
    respuesta = JSON.stringify({ frases: [['Idea A.']], carrusel: [['Gancho.'], ['Idea 1.'], ['Cierre.']], nota: { titulo: 'Lo práctico', cuerpo: '1. Uno\n2. Dos' }, checklist: { titulo: 'Esta semana', tareas: ['Grabar', 'Publicar'] } });
    frases.sacarDeVideo(8, { n: 1, formatos: ['frase', 'carrusel', 'nota', 'recordatorios'] });
    await esperar();
    assert.match(pedido, /"carrusel"[\s\S]*"nota"[\s\S]*"checklist"/);
    const de8 = frases.listar({ proyecto: 8 }).frases;
    assert.deepEqual(de8.map((x) => x.tipo).sort(), ['carrusel', 'frase', 'nota', 'recordatorios']);
    assert.deepEqual(de8.find((x) => x.tipo === 'carrusel').datos.laminas, ['Gancho.', 'Idea 1.', 'Cierre.']);
    assert.equal(de8.find((x) => x.tipo === 'recordatorios').datos.cuerpo, '[ ] Grabar\n[ ] Publicar');
    assert.ok(de8.every((x) => x.estado === 'borrador'), 'todo por validar');
    for (const x of de8) frases.borrar(x.id);

    // Un chat estilo WhatsApp: la persona con su foto, sus mensajes y los tuyos → imagen 1080×1080
    assert.throws(() => frases.crear({ tipo: 'chat', datos: { persona: { nombre: '' }, burbujas: [{ texto: 'a' }] } }), /nombre de la persona/);
    assert.throws(() => frases.crear({ tipo: 'chat', datos: { persona: { nombre: 'Ana' }, burbujas: [{ texto: ' ' }] } }), /al menos un mensaje/);
    const ch = frases.crear({ tipo: 'chat', datos: { persona: { nombre: 'Agustin coach', foto: avatar }, burbujas: [{ de: 'ellos', texto: 'Me agendó 2 llamadas!!', hora: '18:42', reacciones: '❤️⚡' }, { de: 'yo', texto: 'vamos!!', hora: '18:52' }, { de: 'yo', texto: '' }] } });
    assert.equal(ch.tipo, 'chat');
    assert.equal(ch.datos.burbujas.length, 2);
    assert.deepEqual(ch.datos.colores, { persona: '#e86a24', suyas: '#ffffff', tuyas: '#d9fdd3' }, 'sin colores, los de WhatsApp');
    // Un chat con nota de voz y foto difuminada: se valida y sale la imagen
    assert.throws(() => frases.crear({ tipo: 'chat', datos: { persona: { nombre: 'Ana' }, burbujas: [{ tipo: 'foto', foto: { path: 'no.jpg', mime: 'image/jpeg' } }] } }), /imagen subida/);
    const voz = frases.crear({ tipo: 'chat', datos: { persona: { nombre: 'Laura' }, burbujas: [{ de: 'ellos', tipo: 'audio', duracion: '38', texto: 'Me ha cerrado tres llamadas', hora: '21:14' }, { de: 'ellos', tipo: 'foto', foto: avatar, difuminar: true, hora: '21:15' }, { de: 'yo', tipo: 'foto', hora: '21:16' }, { de: 'yo', texto: 'Brutal', hora: '21:17' }] } });
    const dv = frases.listar().frases.find((x) => x.id === voz.id).datos;
    assert.deepEqual(dv.burbujas.map((b) => [b.tipo || 'texto', b.duracion || null, Boolean(b.difuminar)]), [['audio', '0:38', false], ['foto', null, true], ['texto', null, false]], 'la foto sin subir no se guarda');
    assert.equal(await frases.aprobar({ ids: [voz.id] }).then((r) => r.hechas), 1);
    const imgVoz = frases.listar().frases.find((x) => x.id === voz.id).imagen;
    assert.match(jarvis.leerPieza(imgVoz.id).caption, /«Me ha cerrado tres llamadas»\n\n— Laura/, 'la transcripción va al caption');

    // El fondo del chat: una imagen tuya en vez de los garabatos
    assert.throws(() => frases.ponerFondoChat({ fondo: { path: 'no/esta.png', mime: 'image/png' } }), /imagen subida/);
    assert.equal(frases.ponerFondoChat({ fondo: avatar }).fondoChat.path, avatar.path);
    assert.equal(frases.listar().fondoChat.path, avatar.path);
    await frases.aprobar({ ids: [ch.id] });
    const chHecho = frases.listar().frases.find((x) => x.id === ch.id);
    assert.deepEqual(medidas(readFileSync(archivos.ruta(chHecho.imagen.archivo.path))), [1080, 1080], 'un chat, cuadrado');
    assert.equal(jarvis.leerPieza(chHecho.imagen.id).caption, '«Me agendó 2 llamadas!!»\n\n— Agustin coach\n\nComenta YA');
    frases.editar(ch.id, { datos: { persona: { nombre: 'Agustin' }, burbujas: [{ de: 'ellos', texto: 'Otra' }] } });
    const chEd = frases.listar().frases.find((x) => x.id === ch.id);
    assert.throws(() => jarvis.leerPieza(chHecho.imagen.id), 'la imagen que no ha salido se quita');
    assert.deepEqual([chEd.estado, chEd.datos.persona.foto, chEd.texto], ['borrador', null, 'Agustin: Otra']);

    // Una nota de iPhone → imagen 1080×1350; el caption lleva el título y la lista
    assert.throws(() => frases.crear({ tipo: 'nota', datos: { titulo: ' ', cuerpo: '' } }), /título o el texto/);
    const no = frases.crear({ tipo: 'nota', datos: { titulo: 'Si empezara hoy:', cuerpo: '1. Daría 100 bienvenidas\n2) Respondería rápido\n[x] Hecho\n[ ] Pendiente\n\n\n\nNo te falta tiempo.', fecha: '11 de diciembre de 2026, 14:00', hora: '9:41' } });
    await frases.aprobar({ ids: [no.id] });
    const noHecha = frases.listar().frases.find((x) => x.id === no.id);
    assert.deepEqual(medidas(readFileSync(archivos.ruta(noHecha.imagen.archivo.path))), [1080, 1350], 'una nota, 4:5');
    assert.equal(jarvis.leerPieza(noHecha.imagen.id).caption, 'Si empezara hoy:\n\n1. Daría 100 bienvenidas\n2. Respondería rápido\n✅ Hecho\n◻️ Pendiente\n\nNo te falta tiempo.\n\nComenta YA');
    assert.match(jarvis.leerPieza(noHecha.imagen.id).titulo, /^Nota · Si empezara hoy:/);

    // Modo oscuro: las burbujas toman los colores oscuros de WhatsApp, y el fondo es el del modo oscuro
    const osc = frases.crear({ tipo: 'chat', datos: { tema: 'oscuro', persona: { nombre: 'Ana' }, burbujas: [{ texto: 'Hola' }] } });
    assert.deepEqual([osc.datos.tema, osc.datos.colores.suyas, osc.datos.colores.tuyas], ['oscuro', '#202c33', '#005c4b']);
    assert.equal(frases.crear({ tipo: 'chat', datos: { tema: 'raro', persona: { nombre: 'Ana' }, burbujas: [{ texto: 'Hola' }] } }).datos.tema, 'claro');
    assert.equal(frases.ponerFondoChat({ fondo: avatar, tema: 'oscuro' }).fondoChatOscuro.path, avatar.path);
    frases.ponerFondoChat({ fondo: null });
    assert.deepEqual([frases.listar().fondoChat, frases.listar().fondoChatOscuro?.path], [null, avatar.path], 'cada modo, su fondo');
    // Marcar más los dibujos del fondo (sin cambiar la imagen); sin imagen no se puede
    assert.equal(frases.ponerFondoChat({ tema: 'oscuro', contraste: 2.5 }).fondoChatOscuro.contraste, 2.5);
    assert.equal(frases.ponerFondoChat({ tema: 'oscuro', contraste: 9 }).fondoChatOscuro.contraste, 4, 'como mucho ×4');
    assert.throws(() => frases.ponerFondoChat({ tema: 'claro', contraste: 2 }), /Primero sube/);
    await frases.aprobar({ ids: [osc.id] });
    assert.equal(frases.listar().frases.find((x) => x.id === osc.id).estado, 'hecha');

    // La foto de perfil del chat, difuminada (solo si hay foto)
    const dif = frases.crear({ tipo: 'chat', datos: { persona: { nombre: 'Rober', foto: avatar, difuminar: true }, burbujas: [{ texto: 'Hola' }] } });
    assert.equal(dif.datos.persona.difuminar, true);
    assert.equal(frases.crear({ tipo: 'chat', datos: { persona: { nombre: 'Rober', difuminar: true }, burbujas: [{ texto: 'Hola' }] } }).datos.persona.difuminar, false);

    // Un carrusel: una lámina por texto, con tu cabecera → varias imágenes en una pieza «carrusel»
    assert.throws(() => frases.crear({ tipo: 'carrusel', datos: { laminas: ['Solo una', ' '] } }), /al menos 2 láminas/);
    const ca = frases.crear({ tipo: 'carrusel', datos: { laminas: ['Gancho.', '', 'Desarrollo.\n\nCon dos párrafos.', 'Comenta SETTER'] } });
    assert.deepEqual(ca.datos.laminas, ['Gancho.', 'Desarrollo.\n\nCon dos párrafos.', 'Comenta SETTER']);
    await frases.aprobar({ ids: [ca.id] });
    const caHecho = frases.listar().frases.find((x) => x.id === ca.id);
    const pzCa = jarvis.leerPieza(caHecho.imagen.id);
    assert.equal(pzCa.formato, 'carrusel');
    assert.equal(pzCa.archivos.length, 3);
    for (const a of pzCa.archivos) assert.deepEqual(medidas(readFileSync(archivos.ruta(a.path))), [1080, 1350]);
    assert.equal(pzCa.caption, 'Gancho.\n\nDesarrollo.\n\nCon dos párrafos.\n\nComenta SETTER\n\nComenta YA');
    assert.equal(caHecho.imagen.archivos.length, 3);
    // Al Loop Engine entra el carrusel tal cual (sale como carrusel, no como reel), y a WhatsApp van todas
    await frases.alEngine({ ids: [ca.id] });
    assert.deepEqual(enEngine.at(-1), { piezas: [pzCa.id] });
    enviadas.length = 0;
    await frases.enviarWhatsapp({ ids: [ca.id] });
    assert.equal(enviadas.length, 3);

    // Comentarios de Instagram, Recordatorios y Notion → su imagen, con su caption
    assert.throws(() => frases.crear({ tipo: 'comentarios', datos: { comentarios: [{ usuario: 'a', texto: ' ' }] } }), /al menos un comentario/);
    const co = frases.crear({ tipo: 'comentarios', datos: { comentarios: [{ usuario: '@laura.fit', texto: '¿Cómo lo hago?', hace: '2 h', rojo: true }, { tuyo: true, texto: 'Te lo explico por DM' }] } });
    assert.equal(co.datos.comentarios[0].usuario, 'laura.fit');
    assert.throws(() => frases.crear({ tipo: 'recordatorios', datos: { titulo: 'Hoy', cuerpo: '[ ] ' } }), /al menos un recordatorio/);
    const re = frases.crear({ tipo: 'recordatorios', datos: { titulo: 'Hoy', cuerpo: '[x] 100 bienvenidas\n— antes de las 12\n[ ] Seguimientos', color: 'rojo' } });
    assert.equal(re.datos.color, '#ff9f0a', 'un color que no vale: el de siempre');
    assert.throws(() => frases.crear({ tipo: 'notion', datos: { titulo: '', cuerpo: ' ' } }), /título o el texto/);
    const nt = frases.crear({ tipo: 'notion', datos: { icono: '✅', titulo: 'Playbook', propiedad: 'Estado', valor: 'En marcha', cuerpo: '## Cada día\n[x] Bienvenidas\n> No te falta tiempo' } });
    const r3 = await frases.aprobar({ ids: [co.id, re.id, nt.id] });
    assert.equal(r3.hechas, 3);
    const l3 = frases.listar().frases;
    const cap = (id) => jarvis.leerPieza(l3.find((x) => x.id === id).imagen.id).caption;
    for (const id of [co.id, re.id, nt.id]) assert.deepEqual(medidas(readFileSync(archivos.ruta(l3.find((x) => x.id === id).imagen.archivo.path))), [1080, 1350]);
    assert.equal(cap(co.id), '«¿Cómo lo hago?»\n\n— @laura.fit\n\nComenta YA');
    assert.equal(cap(re.id), 'Hoy\n\n✅ 100 bienvenidas\n◻️ Seguimientos\n\nComenta YA');
    assert.equal(cap(nt.id), 'Playbook\n\nCada día\n✅ Bienvenidas\n“No te falta tiempo”\n\nComenta YA');

    // Una imagen hecha antes, en PNG: al mandarla a Instagram se pasa a JPG (la API no acepta PNG)
    const viejo = path.join(dir, 'viejo.png');
    spawnSync(ff, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=blue:s=1080x1350', '-frames:v', '1', viejo]);
    const aPng = await archivos.guardar(createReadStream(viejo), { nombre: 'frase-viejo.png', mime: 'image/png' });
    const idRe = l3.find((x) => x.id === re.id).imagen.id;
    jarvis.actualizarPieza(idRe, { archivos: [aPng] });
    await frases.aInstagram({ ids: [re.id], fecha: '2026-12-21', hora: '09:00' });
    const conv = jarvis.leerPieza(idRe).archivos;
    assert.deepEqual([conv.length, conv[0].mime, conv[0].nombre], [1, 'image/jpeg', 'frase-viejo.jpg']);
    assert.deepEqual(medidas(readFileSync(archivos.ruta(conv[0].path))), [1080, 1350]);
    assert.equal(archivos.existe(aPng.path), false, 'el PNG se quita');

    // Notificaciones del móvil: con icono subido (y sin él, la inicial); dos láminas → carrusel; su caption
    assert.throws(() => frases.crear({ tipo: 'notificaciones', datos: { laminas: [{ notis: [{ app: 'calendly', texto: ' ' }] }] } }), /al menos una notificación/);
    assert.throws(() => frases.crear({ tipo: 'notificaciones', datos: { laminas: [{ notis: [{ app: 'calendly', texto: 'x', icono: { path: 'no/existe.jpg', mime: 'image/jpeg' } }] }] } }), /El icono tiene que ser una imagen subida/);
    const nf = frases.crear({ tipo: 'notificaciones', datos: { hora: '7:02', laminas: [
      { notis: [{ app: 'calendly', nombre: 'Calendly', cuando: 'ahora', texto: 'Nuevo evento: Marta — lunes 10:30', icono: avatar }, { app: 'whatsapp', nombre: 'WhatsApp', remitente: 'Laura', texto: 'Perfecto, el lunes' }] },
      { titulo: 'Cada mañana', notis: [{ app: 'raro', nombre: 'Setter IA', texto: '4 llamadas agendadas' }] },
    ] } });
    assert.equal(nf.datos.laminas[1].notis[0].app, 'otra', 'una app que no existe: «otra»');
    await frases.aprobar({ ids: [nf.id] });
    const noHecho = frases.listar().frases.find((x) => x.id === nf.id);
    const pzNo = jarvis.leerPieza(noHecho.imagen.id);
    assert.equal(pzNo.formato, 'carrusel');
    assert.equal(pzNo.archivos.length, 2);
    for (const a of pzNo.archivos) assert.deepEqual(medidas(readFileSync(archivos.ruta(a.path))), [1080, 1350]);
    assert.equal(pzNo.caption, 'Calendly: Nuevo evento: Marta — lunes 10:30\nWhatsApp: Laura · Perfecto, el lunes\n\nCada mañana\nSetter IA: 4 llamadas agendadas\n\nComenta YA');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
