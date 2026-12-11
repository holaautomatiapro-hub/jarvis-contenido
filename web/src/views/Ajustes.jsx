import { useEffect, useRef, useState } from 'react';
import Icon from '../components/Icon.jsx';
import { api, useRecurso } from '../lib/api.js';

// Ajustes: tu WhatsApp (conectado por Evolution API escaneando un QR) y el caption de cada cliente para el Loop Engine
export default function Ajustes() {
  const [aviso, setAviso] = useState(null);
  const hacer = async (fn, ok) => {
    setAviso(null);
    try { const r = await fn(); if (ok) setAviso({ tipo: 'ok', texto: typeof ok === 'function' ? ok(r) : ok }); return r || true; } catch (e) { setAviso({ tipo: 'error', texto: e.message }); return null; }
  };
  return (
    <div className="aj">
      {aviso && <div className={`aviso ${aviso.tipo}`}>{aviso.texto}</div>}
      <WhatsApp hacer={hacer} />
      <CaptionsClientes hacer={hacer} />
    </div>
  );
}

const ESTADOS = { open: 'Conectado', connecting: 'Esperando a que escanees el QR', close: 'Desconectado', sin_instancia: 'Sin conectar todavía' };

function WhatsApp({ hacer }) {
  const [d, recargar, error, poner] = useRecurso('/api/ajustes/whatsapp', null);
  const [c, setC] = useState(null);
  const [qr, setQr] = useState(null);
  const sondeo = useRef(null);
  const v = c || (d ? { url: d.url || '', instancia: d.instancia || 'jarvis', apikey: '', numero: d.numero || '' } : null);
  // Mientras se ve el QR, mira cada 3 s si ya lo has escaneado
  useEffect(() => {
    if (!qr) return undefined;
    sondeo.current = setInterval(async () => {
      try {
        const e = await api('/api/ajustes/whatsapp/estado');
        if (e.estado === 'open') { setQr(null); recargar(); }
      } catch { /* sigue mirando */ }
    }, 3000);
    const fin = setTimeout(() => setQr(null), 3 * 60_000);
    return () => { clearInterval(sondeo.current); clearTimeout(fin); };
  }, [qr, recargar]);
  if (!d) return <div className="panel panel-pad">{error ? <span className="t-dim">{error}</span> : 'Cargando…'}</div>;
  const cambiado = c && (c.url !== (d.url || '') || c.instancia !== (d.instancia || 'jarvis') || c.apikey || c.numero !== (d.numero || ''));
  const guardar = async () => {
    const body = { url: c.url, instancia: c.instancia, numero: c.numero };
    if (c.apikey) body.apikey = c.apikey;
    const r = await hacer(() => api('/api/ajustes/whatsapp', { method: 'PUT', body }), 'Guardado.');
    if (r) { setC(null); poner(r); recargar(); }
  };
  const conectar = async () => {
    const r = await hacer(() => api('/api/ajustes/whatsapp/conectar', { method: 'POST' }), (x) => (x.estado === 'open' ? 'Tu WhatsApp ya estaba conectado.' : 'Escanea el QR con tu móvil.'));
    if (r) { setQr(r.qr || null); poner({ ...d, ...r }); }
  };
  const conectado = d.estado === 'open';
  return (
    <section className="panel panel-pad aj-bloque">
      <div className="aj-tit">
        <h2><Icon name="send" size={18} />WhatsApp</h2>
        {d.configurado && <span className="tag-estado" style={{ '--c': conectado ? 'rgb(34,197,94)' : 'var(--accent-2)' }}>{ESTADOS[d.estado] || 'Sin comprobar'}</span>}
      </div>
      <p className="t-dim">Conecta tu WhatsApp con tu servidor de <b>Evolution API</b> para que JARVIS te mande las imágenes del Laboratorio directamente, sin copiar ni pegar. Evolution no es la API oficial de WhatsApp: úsalo para mandarte cosas a ti, no para envíos masivos.</p>
      {d.error && !cambiado && <small className="motor-err">{d.error}</small>}
      <div className="aj-campos">
        <label className="mp-campo"><span className="label">Dirección de tu servidor de Evolution API</span><input className="campo" placeholder="http://localhost:8080" value={v.url} onChange={(e) => setC({ ...v, url: e.target.value })} /></label>
        <label className="mp-campo"><span className="label">API key {d.conClave && <small className="t-dim">(ya puesta: escribe otra solo para cambiarla)</small>}</span><input className="campo" type="password" autoComplete="off" placeholder={d.conClave ? '••••••••' : 'La AUTHENTICATION_API_KEY de tu servidor'} value={v.apikey} onChange={(e) => setC({ ...v, apikey: e.target.value })} /></label>
        <label className="mp-campo"><span className="label">Nombre de la instancia</span><input className="campo" value={v.instancia} maxLength={40} onChange={(e) => setC({ ...v, instancia: e.target.value })} /></label>
        <label className="mp-campo"><span className="label">Tu número (te mando las imágenes a este)</span><input className="campo" inputMode="tel" placeholder="34 y tu número" value={v.numero} onChange={(e) => setC({ ...v, numero: e.target.value })} /></label>
      </div>
      <div className="me-fila">
        {cambiado && <button type="button" className="btn" onClick={guardar}><Icon name="check" size={14} />Guardar</button>}
        {d.configurado && !cambiado && !conectado && <button type="button" className="btn" onClick={conectar}><Icon name="link" size={14} />Conectar con QR</button>}
        {d.configurado && !cambiado && conectado && <button type="button" className="btn btn-sec" onClick={() => hacer(() => api('/api/ajustes/whatsapp/prueba', { method: 'POST' }), 'Mensaje de prueba enviado: míralo en tu WhatsApp.')}><Icon name="send" size={14} />Mandarme una prueba</button>}
        {d.configurado && !cambiado && conectado && <button type="button" className="link-btn" onClick={async () => { if (!window.confirm('¿Desconectar tu WhatsApp de JARVIS?')) return; const r = await hacer(() => api('/api/ajustes/whatsapp/desconectar', { method: 'POST' }), 'Desconectado.'); if (r) poner({ ...d, ...r }); }}>Desconectar</button>}
        {d.configurado && !cambiado && <button type="button" className="link-btn" onClick={recargar}><Icon name="refresh" size={14} />Comprobar</button>}
      </div>
      {qr && (
        <div className="aj-qr">
          <img src={qr} alt="QR para conectar WhatsApp" />
          <ol className="t-dim">
            <li>Abre WhatsApp en tu móvil.</li>
            <li>Ajustes → <b>Dispositivos vinculados</b> → Vincular un dispositivo.</li>
            <li>Escanea este código. En cuanto lo hagas, aquí saldrá «Conectado».</li>
          </ol>
          <button type="button" className="link-btn" onClick={conectar}><Icon name="refresh" size={14} />Otro QR</button>
        </div>
      )}
    </section>
  );
}

function CaptionsClientes({ hacer }) {
  const [d, recargar] = useRecurso('/api/ajustes/captions-clientes', null);
  const [l, setL] = useState(null);
  const [aplicar, setAplicar] = useState(true);
  const lista = l || d?.lista || [];
  if (!d) return <div className="panel panel-pad">Cargando…</div>;
  const cambiar = (i, k, x) => setL(lista.map((f, j) => (j === i ? { ...f, [k]: x } : f)));
  const cambiado = l && JSON.stringify(l) !== JSON.stringify(d.lista);
  const sinCaption = (d.personas || []).filter((p) => !lista.some((x) => x.nombre.trim().toLowerCase() === p.toLowerCase()));
  const guardar = async () => {
    const r = await hacer(() => api('/api/ajustes/captions-clientes', { method: 'PUT', body: { lista, aplicar } }), (x) => `Captions guardados.${x.cambiadas ? ` ${x.cambiadas} ${x.cambiadas === 1 ? 'publicación programada cambiada' : 'publicaciones programadas cambiadas'}.` : ''}`);
    if (r) { setL(null); recargar(); }
  };
  return (
    <section className="panel panel-pad aj-bloque">
      <div className="aj-tit"><h2><Icon name="users" size={18} />Captions de clientes</h2></div>
      <p className="t-dim">Cuando el Loop Engine publique un testimonio de un cliente de esta lista, usará su caption tal cual (y tu cierre debajo, si no lo lleva ya), sin que JARVIS lo reescriba. Los clientes que no estén aquí siguen con un caption nuevo cada vez.</p>
      <datalist id="aj-personas">{(d.personas || []).map((p) => <option key={p} value={p} />)}</datalist>
      <div className="aj-clientes">
        {lista.map((f, i) => (
          <div key={i} className="aj-cliente">
            <input className="campo" list="aj-personas" placeholder="Nombre del cliente" value={f.nombre} maxLength={80} onChange={(e) => cambiar(i, 'nombre', e.target.value)} />
            <textarea className="campo" rows={4} placeholder="Su caption" value={f.caption} maxLength={2200} onChange={(e) => cambiar(i, 'caption', e.target.value)} />
            <button type="button" className="icon-btn" title="Quitar" onClick={() => setL(lista.filter((_, j) => j !== i))}><Icon name="trash" size={14} /></button>
          </div>
        ))}
      </div>
      <div className="me-fila">
        <button type="button" className="btn btn-sec" onClick={() => setL([...lista, { nombre: '', caption: '' }])}><Icon name="plus" size={14} />Añadir cliente</button>
        {cambiado && <label className="lab-check"><input type="checkbox" checked={aplicar} onChange={(e) => setAplicar(e.target.checked)} /><span>Cambiar también lo ya programado que aún no ha salido</span></label>}
        {cambiado && <button type="button" className="btn" onClick={guardar}><Icon name="check" size={14} />Guardar</button>}
      </div>
      {sinCaption.length > 0 && <small className="t-dim">Clientes que el Engine conoce y aún no tienen caption: {sinCaption.join(', ')}.</small>}
    </section>
  );
}
