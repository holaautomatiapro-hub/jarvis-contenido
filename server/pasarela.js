import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer, request as peticion } from 'node:http';
import { connect } from 'node:net';

// Pasarela para un asistente de fuera (p. ej. Grok): un puerto aparte (por defecto 3340, solo en 127.0.0.1) que se
// publica a internet con Tailscale Funnel. Exige su propio token (Authorization: Bearer …) y solo deja pasar unas
// pocas rutas de la API; lo demás responde 404. El puerto de JARVIS (el del dashboard) sigue sin salir de Tailscale.
//
// Con Funnel en el 443 (el mismo nombre que el panel), Tailscale manda aquí TODO lo del 443. Lo que llega desde tu
// tailnet (Tailscale añade la cabecera Tailscale-User-Login con tu cuenta, y la quita si alguien de fuera la intenta
// poner) pasa tal cual al JARVIS de siempre, con su contraseña y su tiempo real. Lo que llega por Funnel (de internet:
// sin esa cabecera, o con Tailscale-Funnel-Request) solo entra con el token y a las rutas de la lista.
//
// El token se crea en el VPS con `npm run token-api` (se enseña una vez) y en el .env solo queda su huella
// (API_EXTERNA_HASH, sha256). `npm run token-api -- --revocar` lo anula al momento.

export const RUTAS = [
  ['GET', /^\/api\/contenido$/, 'listar el contenido'],
  ['POST', /^\/api\/contenido\/archivos$/, 'subir un archivo'],
  ['POST', /^\/api\/piezas$/, 'crear una pieza'],
  ['PATCH', /^\/api\/piezas\/\d+$/, 'editar o programar una pieza'],
  ['DELETE', /^\/api\/piezas\/\d+$/, 'borrar una pieza'],
  ['GET', /^\/api\/piezas\/\d+\/resultados$/, 'ver los resultados'],
  ['POST', /^\/api\/piezas\/desde-drive$/, 'crear una pieza con un archivo de Drive'],
  ['GET', /^\/api\/piezas\/desde-drive\/[\w-]+$/, 'ver cómo va una descarga de Drive'],
  ['GET', /^\/api\/contenido\/archivos\/\d{4}-\d{2}\/[^/]+$/, 'bajar un archivo de una pieza'],
  ['GET', /^\/api\/instagram\/stories$/, 'ver las stories activas de Instagram (con el enlace para bajarlas)'],
];

export const huella = (token) => createHash('sha256').update(String(token)).digest('hex');
export const nuevoToken = () => `jvs_${randomBytes(32).toString('base64url')}`;
export const permitida = (metodo, ruta) => RUTAS.some(([m, re]) => m === metodo && re.test(ruta));

const igual = (a, b) => { const x = Buffer.from(String(a)); const y = Buffer.from(String(b)); return x.length === y.length && timingSafeEqual(x, y); };

// handler(req, res): la app de JARVIS. claveLocal: la cabecera con la que la app deja pasar a los procesos del propio
// servidor (la pasarela entra como uno de ellos, ya comprobado el token y la ruta).
// ¿Viene de un dispositivo de tu tailnet (y no de internet por Funnel)? Ante la duda, de fuera.
export const deTailnet = (req) => Boolean(String(req.headers['tailscale-user-login'] || '').trim()) && !req.headers['tailscale-funnel-request'];

export function createPasarela({ handler, claveLocal, hostInterno = '127.0.0.1:3333', env = process.env, db = null, ahora = () => Date.now(), log = () => {} }) {
  if (db) {
    db.exec(`CREATE TABLE IF NOT EXISTS api_externa_registro (
      id INTEGER PRIMARY KEY, fecha TEXT NOT NULL, metodo TEXT NOT NULL, ruta TEXT NOT NULL, estado INTEGER, motivo TEXT
    )`);
  }
  const apuntar = (req, estado, motivo = null) => {
    try { db?.prepare('INSERT INTO api_externa_registro (fecha, metodo, ruta, estado, motivo) VALUES (?, ?, ?, ?, ?)').run(new Date(ahora()).toISOString(), req.method, String(req.url).split('?')[0].slice(0, 200), estado, motivo); } catch { /* sin registro */ }
  };
  // Freno ante tokens malos: con 20 fallos en 10 minutos, se cierra 10 minutos
  let fallos = [];
  let cerradoHasta = 0;
  const responder = (req, res, estado, error) => { apuntar(req, estado, error); res.writeHead(estado, { 'content-type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ error })); };

  // Lo de la tailnet: al JARVIS de siempre, sin tocar nada (su contraseña sigue pidiéndose allí)
  const [hostApp, puertoApp] = (() => { const i = hostInterno.lastIndexOf(':'); return [hostInterno.slice(0, i), Number(hostInterno.slice(i + 1))]; })();
  function reenviar(req, res) {
    const p = peticion({ host: hostApp, port: puertoApp, method: req.method, path: req.url, headers: req.headers }, (r) => { res.writeHead(r.statusCode, r.statusMessage, r.rawHeaders); r.pipe(res); });
    p.on('error', () => { if (!res.headersSent) res.writeHead(502, { 'content-type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ error: 'JARVIS no responde' })); });
    req.pipe(p);
  }
  // El tiempo real del panel (WebSocket): solo desde la tailnet
  function subir(req, socket, cabeza) {
    if (!deTailnet(req)) { socket.end('HTTP/1.1 404 Not Found\r\nconnection: close\r\n\r\n'); return; }
    const s = connect(puertoApp, hostApp, () => {
      const lineas = [];
      for (let i = 0; i < req.rawHeaders.length; i += 2) lineas.push(`${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}`);
      s.write(`${req.method} ${req.url} HTTP/1.1\r\n${lineas.join('\r\n')}\r\n\r\n`);
      if (cabeza?.length) s.write(cabeza);
      s.pipe(socket); socket.pipe(s);
    });
    s.on('error', () => socket.destroy());
    socket.on('error', () => s.destroy());
  }

  function atender(req, res) {
    if (deTailnet(req)) return reenviar(req, res);
    const ruta = String(req.url || '').split('?')[0];
    const esperado = String(env.API_EXTERNA_HASH || '').trim();
    if (!esperado) return responder(req, res, 503, 'El acceso externo está desactivado (crea un token en el VPS con npm run token-api).');
    if (ahora() < cerradoHasta) return responder(req, res, 429, 'Demasiados intentos con un token incorrecto: espera unos minutos.');
    const m = /^Bearer\s+(\S+)$/i.exec(String(req.headers.authorization || ''));
    if (!m || !igual(huella(m[1]), esperado)) {
      fallos = [...fallos.filter((t) => ahora() - t < 10 * 60_000), ahora()];
      if (fallos.length >= 20) { cerradoHasta = ahora() + 10 * 60_000; fallos = []; log('Acceso externo: demasiados tokens incorrectos, cerrado 10 minutos'); }
      return responder(req, res, 401, 'Token incorrecto o revocado');
    }
    if (!permitida(req.method, ruta)) return responder(req, res, 404, 'Esa ruta no está permitida para el acceso externo');
    // Ya comprobado: entra a la app como un proceso del propio servidor (sin cookies ni otras cabeceras de acceso)
    for (const k of ['cookie', 'x-jarvis-local', 'x-forwarded-for', 'x-forwarded-host', 'origin', 'referer', 'sec-fetch-site']) delete req.headers[k];
    req.headers['x-jarvis-local'] = claveLocal;
    req.headers.host = hostInterno; // la app solo acepta su propio host
    delete req.headers.authorization;
    // Un cuerpo sin tipo o como texto en una petición de cambios se lee como JSON (hay clientes que no lo indican)
    if (['POST', 'PATCH', 'PUT'].includes(req.method) && ruta !== '/api/contenido/archivos' && /^(text\/plain\b|$)/i.test(String(req.headers['content-type'] || ''))) req.headers['content-type'] = 'application/json';
    // En el registro, el motivo de los errores (lo que respondió JARVIS)
    let motivo = '';
    const fin = res.end.bind(res);
    res.end = (trozo, ...resto) => {
      if (res.statusCode >= 400 && trozo && !motivo) { try { motivo = JSON.parse(String(trozo)).error || ''; } catch { motivo = String(trozo).slice(0, 200); } }
      return fin(trozo, ...resto);
    };
    res.on('finish', () => apuntar(req, res.statusCode, motivo ? String(motivo).slice(0, 300) : null));
    return handler(req, res);
  }

  const registro = (limite = 50) => (db ? db.prepare('SELECT * FROM api_externa_registro ORDER BY id DESC LIMIT ?').all(Math.min(Number(limite) || 50, 500)).map((r) => ({ ...r })) : []);
  const estado = (limite) => ({ activo: Boolean(String(env.API_EXTERNA_HASH || '').trim()), puerto: servidor?.address()?.port || null, rutas: RUTAS.map(([m, re, d]) => ({ metodo: m, ruta: re.source.replace(/^\^\\|\$$/g, '').replace(/\\\//g, '/'), para: d })), registro: registro(limite) });
  let servidor = null;
  function iniciar(puerto = Number(env.API_EXTERNA_PUERTO) || 3340) {
    if (servidor) return servidor;
    servidor = createServer(atender);
    servidor.requestTimeout = 0; // las subidas de vídeo pueden tardar
    servidor.on('upgrade', subir);
    servidor.on('error', (e) => log(`Acceso externo: no se pudo abrir el puerto ${puerto} (${e.code || e.message})`));
    servidor.listen(puerto, '127.0.0.1', () => log(`Acceso externo escuchando en 127.0.0.1:${puerto} (publícalo con Tailscale Funnel)`));
    return servidor;
  }
  const parar = () => new Promise((ok) => (servidor ? servidor.close(() => ok()) : ok()));
  return { atender, iniciar, parar, registro, estado };
}
