import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, ajustes } from '../server/db.js';
import { createEvolution } from '../server/integrations/evolution.js';

// Un servidor de Evolution API de mentira: guarda lo que se le pide y contesta como el de verdad
function falso() {
  const pedidos = [];
  let estado = null; // null = no existe la instancia
  const fetchImpl = async (url, o = {}) => {
    const u = new URL(url);
    const cuerpo = o.body ? JSON.parse(o.body) : null;
    pedidos.push({ metodo: o.method, ruta: u.pathname, apikey: o.headers?.apikey, cuerpo });
    const json = (d, status = 200) => new Response(JSON.stringify(d), { status, headers: { 'Content-Type': 'application/json' } });
    if (o.headers?.apikey !== 'CLAVE') return json({ response: { message: 'Unauthorized' } }, 401);
    if (u.pathname === '/instance/connectionState/jarvis') return estado ? json({ instance: { instanceName: 'jarvis', state: estado } }) : json({ response: { message: ['The "jarvis" instance does not exist'] } }, 404);
    if (u.pathname === '/instance/create') { estado = 'connecting'; return json({ instance: { instanceName: cuerpo.instanceName }, qrcode: { base64: 'data:image/png;base64,QR1' } }, 201); }
    if (u.pathname === '/instance/connect/jarvis') return json({ base64: 'QR2', code: '2@x' });
    if (u.pathname === '/instance/logout/jarvis') { estado = 'close'; return json({ status: 'SUCCESS' }); }
    if (u.pathname === '/message/sendMedia/jarvis') return json({ key: { id: 'MSG1' } }, 201);
    if (u.pathname === '/message/sendText/jarvis') return json({ key: { id: 'MSG2' } }, 201);
    return json({ message: 'no' }, 404);
  };
  return { fetchImpl, pedidos, conectar: () => { estado = 'open'; } };
}

test('WhatsApp por Evolution API: ajustes, QR, estado, enviar y desconectar', async () => {
  const db = openDb(':memory:');
  const f = falso();
  const ev = createEvolution({ aj: ajustes(db), fetchImpl: f.fetchImpl });

  assert.equal(ev.configurado(), false);
  await assert.rejects(ev.conectar(), /Primero pon la dirección/);
  assert.throws(() => ev.guardar({ url: 'servidor' }), /http/);
  assert.throws(() => ev.guardar({ instancia: 'mi instancia' }), /sin espacios/);
  ev.guardar({ url: 'http://localhost:8080/', apikey: 'MAL' });
  assert.equal(ev.ver().url, 'http://localhost:8080', 'sin la barra del final');
  assert.equal(ev.ver().conClave, true);
  assert.equal(JSON.stringify(ev.ver()).includes('MAL'), false, 'la API key no sale nunca');
  await assert.rejects(ev.estado(), /Unauthorized/);
  ev.guardar({ apikey: 'CLAVE' });
  ev.guardar({ apikey: '' });
  assert.equal(ev.configurado(), true, 'dejar la clave vacía no la borra');

  // Conectar: la instancia no existe, se crea y sale el QR
  assert.equal((await ev.estado()).estado, 'sin_instancia');
  const c = await ev.conectar();
  assert.equal(c.qr, 'data:image/png;base64,QR1');
  assert.equal(c.estado, 'connecting');
  assert.deepEqual(f.pedidos.find((p) => p.ruta === '/instance/create').cuerpo, { instanceName: 'jarvis', qrcode: true, integration: 'WHATSAPP-BAILEYS' });
  // Otro QR (ya existe): el de /instance/connect, con el prefijo puesto
  assert.equal((await ev.conectar()).qr, 'data:image/png;base64,QR2');
  // Escaneado
  f.conectar();
  assert.equal((await ev.estado()).estado, 'open');
  const ya = await ev.conectar();
  assert.equal(ya.qr, null, 'ya conectado: sin QR');

  // Mandar una imagen
  assert.deepEqual(await ev.enviarImagen({ numero: '+34 600 11 22 33', base64: 'AAAA', nombre: 'frase.png' }), { id: 'MSG1' });
  assert.deepEqual(f.pedidos.find((p) => p.ruta === '/message/sendMedia/jarvis').cuerpo, { number: '34600112233', mediatype: 'image', mimetype: 'image/png', caption: '', media: 'AAAA', fileName: 'frase.png' });
  assert.ok(f.pedidos.every((p) => p.apikey === 'CLAVE' || p.apikey === 'MAL'), 'con la API key en la cabecera');
  await assert.rejects(ev.enviarImagen({ numero: '', base64: 'A' }), /Falta el número/);
  assert.deepEqual(await ev.enviarTexto({ numero: '34600112233', texto: 'hola' }), { id: 'MSG2' });

  // Desconectar
  assert.equal((await ev.desconectar()).estado, 'close');

  // Sin servidor
  const caido = createEvolution({ aj: ajustes(openDb(':memory:')), fetchImpl: async () => { throw new Error('ECONNREFUSED'); } });
  caido.guardar({ url: 'http://localhost:9', apikey: 'X' });
  await assert.rejects(caido.estado(), /No llego a tu servidor de Evolution API/);
});
