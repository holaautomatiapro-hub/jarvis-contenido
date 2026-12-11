// WhatsApp por Evolution API (https://doc.evolution-api.com): tu propio servidor de Evolution conecta tu WhatsApp
// escaneando un QR, y JARVIS lo usa para mandarte las imágenes del Laboratorio sin pasos a mano.
// Ajustes (en la base de datos local, no en el repositorio): url del servidor, su API key y el nombre de la instancia.
// Evolution no es una API oficial de WhatsApp: úsalo para mandarte cosas a ti, no para envíos masivos.

export class EvolutionError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; this.publico = true; }
}

const POR_DEFECTO = { url: '', apikey: '', instancia: 'jarvis' };
const limpiarUrl = (u) => String(u || '').trim().replace(/\/+$/, '');

export function createEvolution({ aj, fetchImpl = fetch, timeoutMs = 20_000 } = {}) {
  const config = () => ({ ...POR_DEFECTO, ...(aj.leer('evolution', {}) || {}) });
  const configurado = () => { const c = config(); return Boolean(c.url && c.apikey && c.instancia); };
  let ultimoEstado = null;

  async function llamar(metodo, ruta, cuerpo) {
    const c = config();
    if (!c.url || !c.apikey) throw new EvolutionError('Primero pon la dirección de tu servidor de Evolution API y su API key');
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    let r;
    try {
      r = await fetchImpl(`${c.url}${ruta}`, {
        method: metodo,
        headers: { apikey: c.apikey, ...(cuerpo ? { 'Content-Type': 'application/json' } : {}) },
        body: cuerpo ? JSON.stringify(cuerpo) : undefined,
        signal: ctrl.signal,
      });
    } catch (e) {
      throw new EvolutionError(e.name === 'AbortError' ? 'Tu servidor de Evolution API no contesta' : `No llego a tu servidor de Evolution API (${e.message})`, 502);
    } finally { clearTimeout(t); }
    const texto = await r.text();
    let datos = null;
    try { datos = texto ? JSON.parse(texto) : null; } catch { datos = { texto }; }
    if (!r.ok) {
      const msg = datos?.response?.message ?? datos?.message ?? datos?.error ?? texto;
      const err = new EvolutionError(`Evolution API: ${(Array.isArray(msg) ? msg.flat().join(' · ') : String(msg || r.status)).slice(0, 300)}`, r.status === 401 || r.status === 403 ? 401 : 502);
      err.http = r.status;
      throw err;
    }
    return datos;
  }
  const inst = () => encodeURIComponent(config().instancia);

  // Lo que se ve en Ajustes (la API key no sale nunca: solo si está puesta)
  function ver() {
    const c = config();
    return { url: c.url, instancia: c.instancia, conClave: Boolean(c.apikey), configurado: configurado(), estado: ultimoEstado };
  }
  function guardar(c = {}) {
    const a = config();
    const n = { ...a };
    if ('url' in c) {
      const u = limpiarUrl(c.url);
      if (u && !/^https?:\/\/[^\s/]+/i.test(u)) throw new EvolutionError('La dirección tiene que empezar por http:// o https://');
      n.url = u;
    }
    if ('apikey' in c && c.apikey !== undefined && c.apikey !== null && String(c.apikey).trim() !== '') n.apikey = String(c.apikey).trim().slice(0, 300);
    if (c.quitarClave) n.apikey = '';
    if ('instancia' in c) {
      const i = String(c.instancia || '').trim();
      if (!/^[\w.-]{1,40}$/.test(i)) throw new EvolutionError('El nombre de la instancia: letras, números, guiones o puntos, sin espacios');
      n.instancia = i;
    }
    if (n.url !== a.url || n.instancia !== a.instancia || n.apikey !== a.apikey) ultimoEstado = null;
    aj.guardar('evolution', n);
    return ver();
  }

  // open = conectado; connecting = esperando el QR; close = desconectado; sin_instancia = aún no existe
  async function estado() {
    if (!configurado()) { ultimoEstado = null; return ver(); }
    try {
      const d = await llamar('GET', `/instance/connectionState/${inst()}`);
      ultimoEstado = d?.instance?.state || d?.state || 'close';
    } catch (e) {
      if (e.http === 404) ultimoEstado = 'sin_instancia';
      else throw e;
    }
    return ver();
  }

  const aDataUrl = (b) => (!b ? null : String(b).startsWith('data:') ? String(b) : `data:image/png;base64,${b}`);
  // Conectar: crea la instancia si no existe y devuelve el QR para escanearlo con WhatsApp (Dispositivos vinculados)
  async function conectar() {
    await estado();
    if (ultimoEstado === 'open') return { ...ver(), qr: null };
    let qr = null;
    if (ultimoEstado === 'sin_instancia') {
      const d = await llamar('POST', '/instance/create', { instanceName: config().instancia, qrcode: true, integration: 'WHATSAPP-BAILEYS' });
      qr = aDataUrl(d?.qrcode?.base64);
    }
    if (!qr) {
      const d = await llamar('GET', `/instance/connect/${inst()}`);
      qr = aDataUrl(d?.base64 || d?.qrcode?.base64);
    }
    await estado().catch(() => {});
    if (!qr && ultimoEstado !== 'open') throw new EvolutionError('Evolution API no ha dado el QR. Vuelve a intentarlo en unos segundos');
    return { ...ver(), qr };
  }
  async function desconectar() {
    if (!configurado()) return ver();
    try { await llamar('DELETE', `/instance/logout/${inst()}`); } catch (e) { if (e.http !== 404 && e.http !== 400) throw e; }
    ultimoEstado = 'close';
    return ver();
  }

  // Mandar una imagen (PNG en base64, sin el prefijo data:) a un número con el prefijo del país
  async function enviarImagen({ numero, base64, caption = '', nombre = 'imagen.png', mime = 'image/png' }) {
    const n = String(numero || '').replace(/[^\d]/g, '');
    if (!n) throw new EvolutionError('Falta el número de WhatsApp');
    const d = await llamar('POST', `/message/sendMedia/${inst()}`, { number: n, mediatype: 'image', mimetype: mime, caption: String(caption || ''), media: base64, fileName: nombre });
    ultimoEstado = 'open';
    return { id: d?.key?.id || null };
  }
  async function enviarTexto({ numero, texto }) {
    const n = String(numero || '').replace(/[^\d]/g, '');
    if (!n) throw new EvolutionError('Falta el número de WhatsApp');
    const d = await llamar('POST', `/message/sendText/${inst()}`, { number: n, text: String(texto || '') });
    ultimoEstado = 'open';
    return { id: d?.key?.id || null };
  }

  return { ver, guardar, estado, conectar, desconectar, enviarImagen, enviarTexto, configurado };
}
