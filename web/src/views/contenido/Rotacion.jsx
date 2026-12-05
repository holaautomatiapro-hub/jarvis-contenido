import { useEffect, useMemo, useRef, useState } from 'react';
import Icon from '../../components/Icon.jsx';
import { api, useRecurso } from '../../lib/api.js';
import { Modal, urlMiniatura } from './comun.jsx';
import PanelRotacion from './PanelRotacion.jsx';

// Rotación: muchas publicaciones al día reciclando tu contenido, sola cada noche. Entran las stories del día y lo que
// añadas de la biblioteca; cada noche se prepara el día siguiente (lo nuevo, todo lo publicado hoy en otro orden y lo
// que lleva más sin salir), con un caption nuevo + tu cierre y audio en los vídeos en los que no habla nadie.

const COLOR_TIPO = { grabado: '#3d8bff', testimonio: '#22c55e', exito: '#f59e0b', reflexion: '#a855f7', personal: '#ec4899', cta: '#ef4444' };
const fechaBonita = (f) => new Date(`${f}T12:00:00`).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });

function Mini({ a }) {
  const src = urlMiniatura(a);
  return <span className="rot-mini">{src ? <img src={src} alt="" loading="lazy" /> : <Icon name={/^video/.test(a?.mime || '') ? 'play' : 'eye'} size={14} />}</span>;
}
function Chip({ tipo, tipos }) {
  const t = tipos.find((x) => x.id === tipo);
  return <span className="rot-chip" style={{ '--c': COLOR_TIPO[tipo] || 'var(--muted)' }}>{t?.nombre || 'Sin tipo'}</span>;
}

export default function Rotacion() {
  const [d, recargar, error] = useRecurso('/api/rotacion', null);
  const [aviso, setAviso] = useState(null);
  const [cual, setCual] = useState('hoy');
  const [verFondo, setVerFondo] = useState(null);
  const [anadiendo, setAnadiendo] = useState(false);
  const hacer = async (fn, ok) => {
    setAviso(null);
    try { const r = await fn(); if (ok) setAviso({ tipo: 'ok', texto: typeof ok === 'function' ? ok(r) : ok }); recargar(); return r; } catch (e) { setAviso({ tipo: 'error', texto: e.message }); return null; }
  };
  if (!d) return <div className="panel panel-pad vacio">{error ? `No se ha podido cargar la rotación: ${error}` : 'Cargando…'}</div>;
  const a = d.ajustes;
  const plan = cual === 'hoy' ? d.hoy : d.manana;

  return (
    <div className="rot">
      <PanelRotacion onAviso={setAviso} />
      <div className="panel panel-pad rot-cabecera">
        <div className="rot-estado">
          <button className={`rot-interruptor${a.activa ? ' on' : ''}`} onClick={() => hacer(() => api('/api/rotacion/ajustes', { method: 'PUT', body: { activa: !a.activa } }), a.activa ? 'Rotación en pausa: no se preparan días nuevos (lo ya programado sigue saliendo).' : 'Rotación en marcha: cada noche a las ' + a.ingesta + ' trae las stories y prepara el día siguiente.')}>
            <i /><span>{a.activa ? 'En marcha' : 'En pausa'}</span>
          </button>
          <div className="rot-cifras">
            <div><b>{d.hoy.plan.length || '—'}</b><span>de la rotación hoy</span></div>
            <div><b>{d.manana.plan.length || '—'}</b><span>{d.manana.plan.length ? 'listas para mañana' : `mañana se prepara a las ${a.ingesta}`}</span></div>
            <div><b>{d.fondo.activos}</b><span>en el fondo{d.fondo.sinTipo ? ` · ${d.fondo.sinTipo} sin tipo` : ''}</span></div>
          </div>
        </div>
        <div className="motor-fila">
          <button className="btn btn-sec" disabled={d.trabajando} onClick={() => hacer(() => api('/api/rotacion/ingerir', { method: 'POST' }), (r) => `${r.nuevas} stories nuevas en la biblioteca y en el fondo (${r.yaEstaban} ya estaban). JARVIS las está clasificando.`)}><Icon name="publish" size={14} style={{ transform: 'rotate(180deg)' }} />Traer las stories de hoy</button>
          <button className="btn btn-sec" disabled={d.trabajando} onClick={() => hacer(() => api('/api/rotacion/planificar', { method: 'POST', body: { rehacer: d.manana.plan.length > 0 } }), (r) => `Mañana: ${r.programadas} publicaciones programadas${r.errores?.length ? ` (${r.errores.length} con error)` : ''}.`)}>
            <Icon name="calendar" size={14} />{d.trabajando ? 'Preparando…' : d.manana.plan.length ? 'Rehacer mañana' : 'Preparar mañana ahora'}
          </button>
        </div>
        {!a.activa && <small className="t-dim">Antes de ponerla en marcha, quita la programación que hace Grok para no publicar dos veces.</small>}
        {!d.instagram?.disponible && <small className="motor-err">{d.instagram?.motivo || 'Conecta Instagram para que se publiquen solas.'}</small>}
        {!a.cierre && <small className="motor-err">Falta tu cierre del caption (en Ajustes): sin él, los captions salen sin tu llamada a la acción.</small>}
        {!d.audios.length && <small className="motor-err">El banco de audios está vacío: los vídeos que llevan audio saldrán con el suyo.</small>}
      </div>
      {aviso && <div className={`aviso ${aviso.tipo}`}>{aviso.texto}</div>}

      <div className="rot-dos">
        <div className="panel panel-pad">
          <div className="panel-head">
            <div className="seg">
              <button className={cual === 'hoy' ? 'on' : ''} onClick={() => setCual('hoy')}>Hoy</button>
              <button className={cual === 'manana' ? 'on' : ''} onClick={() => setCual('manana')}>Mañana</button>
            </div>
            <small className="t-dim">{fechaBonita(plan.fecha)} · {plan.plan.length} publicaciones</small>
          </div>
          {!plan.plan.length ? <div className="vacio">{cual === 'hoy' ? 'Hoy no hay publicaciones de la rotación.' : `Se prepara solo a las ${a.ingesta} (o pulsa «Preparar mañana ahora»).`}</div> : (
            <div className="rot-plan">
              {plan.plan.map((x) => (
                <div key={x.id} className={`rot-fila ${x.pieza?.ig_estado || (x.error ? 'error' : '')}`}>
                  <b className="rot-hora">{x.hora}</b>
                  <Mini a={x.pieza?.archivo || x.fondo?.archivo} />
                  <div className="rot-txt">
                    <Chip tipo={x.tipo} tipos={d.tipos} />
                    <small>{x.error || x.pieza?.ig_error || (x.pieza?.caption || '').split('\n')[0] || x.fondo?.descripcion || ''}</small>
                  </div>
                  <span className="rot-est">
                    {x.pieza?.ig_estado === 'publicado' ? (x.pieza.ig_permalink ? <a href={x.pieza.ig_permalink} target="_blank" rel="noreferrer">Publicado ↗</a> : 'Publicado')
                      : x.pieza?.ig_estado === 'procesando' ? 'Publicando…' : x.pieza?.ig_estado === 'error' || x.error ? 'Error' : 'Programado'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rot-lado">
          <div className="panel panel-pad">
            <div className="panel-head"><span className="label">El fondo</span><button className="btn" onClick={() => setAnadiendo(true)}><Icon name="plus" size={14} />Añadir de la biblioteca</button></div>
            <div className="rot-tipos">
              {d.tipos.map((t) => (
                <button key={t.id} className="rot-tipo" style={{ '--c': COLOR_TIPO[t.id] }} onClick={() => setVerFondo(t.id)}>
                  <b>{d.fondo.porTipo[t.id]}</b><span>{t.nombre}</span><small>{a.conAudio[t.id] ? 'con audio' : 'con su sonido'}</small>
                </button>
              ))}
              {d.fondo.sinTipo > 0 && <button className="rot-tipo" style={{ '--c': 'var(--muted)' }} onClick={() => setVerFondo('sin')}><b>{d.fondo.sinTipo}</b><span>Sin tipo</span><small>{d.fondo.clasificando ? 'JARVIS clasificando…' : 'elige el tipo'}</small></button>}
            </div>
            <small className="t-dim">Todo lo publicado un día se vuelve a publicar al siguiente, en otro orden y con otro caption.{d.fondo.pendientes ? ` ${d.fondo.pendientes} esperan hueco para mañana.` : ''}</small>
          </div>
          <Ajustes a={d.ajustes} tipos={d.tipos} hacer={hacer} />
          <Audios lista={d.audios} hacer={hacer} />
          {d.registro.length > 0 && (
            <div className="panel panel-pad">
              <div className="panel-head"><span className="label">Lo último que ha hecho</span></div>
              <div className="rot-registro">{d.registro.slice(0, 8).map((r) => <div key={r.id}><small className="t-dim">{new Date(r.fecha).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</small><span className={r.que === 'error' ? 'motor-err' : ''}>{r.detalle}</span></div>)}</div>
            </div>
          )}
        </div>
      </div>

      {verFondo && <Fondo tipo={verFondo} tipos={d.tipos} onClose={() => { setVerFondo(null); recargar(); }} />}
      {anadiendo && <AnadirBiblioteca tipos={d.tipos} onClose={() => setAnadiendo(false)} onHecho={(r) => { setAnadiendo(false); setAviso({ tipo: 'ok', texto: `${r.anadidas} piezas añadidas a la rotación.` }); recargar(); }} />}
    </div>
  );
}

function Ajustes({ a, tipos, hacer }) {
  const [f, setF] = useState(a);
  useEffect(() => { setF(a); }, [JSON.stringify(a)]);
  const cambiado = JSON.stringify(f) !== JSON.stringify(a);
  return (
    <div className="panel panel-pad">
      <div className="panel-head"><span className="label">Ajustes</span></div>
      <div className="rot-ajustes">
        <label className="lab-campo"><span className="label">Al día</span><input className="campo" type="number" min={1} max={50} value={f.porDia} onChange={(e) => setF({ ...f, porDia: Number(e.target.value) })} /></label>
        <label className="lab-campo"><span className="label">Desde</span><input className="campo" type="time" value={f.desde} onChange={(e) => setF({ ...f, desde: e.target.value })} /></label>
        <label className="lab-campo"><span className="label">Hasta</span><input className="campo" type="time" value={f.hasta} onChange={(e) => setF({ ...f, hasta: e.target.value })} /></label>
        <label className="lab-campo"><span className="label">Cada noche a las</span><input className="campo" type="time" value={f.ingesta} onChange={(e) => setF({ ...f, ingesta: e.target.value })} /></label>
        <label className="lab-campo lab-ancho"><span className="label">Objetivo del mes (0 = {f.porDia} al día × los días del mes)</span><input className="campo" type="number" min={0} max={5000} value={f.objetivoMes || 0} onChange={(e) => setF({ ...f, objetivoMes: Number(e.target.value) })} /></label>
      </div>
      <div className="label motor-sub">Audio del banco</div>
      <div className="rot-audios-tipo">
        {tipos.map((t) => <label key={t.id} className="lab-check"><input type="checkbox" checked={Boolean(f.conAudio[t.id])} onChange={(e) => setF({ ...f, conAudio: { ...f.conAudio, [t.id]: e.target.checked } })} />{t.nombre}</label>)}
      </div>
      <label className="lab-campo lab-ancho"><span className="label">Cierre del caption (va igual en todas)</span>
        <textarea className="campo" rows={6} maxLength={2000} value={f.cierre} onChange={(e) => setF({ ...f, cierre: e.target.value })} placeholder="Si no me conoces, soy … · Comenta «PALABRA» y te lo envío👇" />
      </label>
      {cambiado && <div className="motor-fila"><button className="btn" onClick={() => hacer(() => api('/api/rotacion/ajustes', { method: 'PUT', body: f }), 'Guardado.')}>Guardar</button><button className="btn btn-sec" onClick={() => setF(a)}>Deshacer</button></div>}
    </div>
  );
}

function Audios({ lista, hacer }) {
  const ref = useRef(null);
  const [subiendo, setSubiendo] = useState(false);
  const subir = async (files) => {
    setSubiendo(true);
    for (const f of [...files]) {
      await hacer(async () => {
        const r = await fetch(`/api/rotacion/audios?nombre=${encodeURIComponent(f.name)}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: f });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || `No se pudo subir «${f.name}»`);
        return j;
      });
    }
    setSubiendo(false);
    if (ref.current) ref.current.value = '';
  };
  return (
    <div className="panel panel-pad">
      <div className="panel-head"><span className="label">Banco de audios ({lista.length})</span><button className="btn btn-sec" disabled={subiendo} onClick={() => ref.current?.click()}><Icon name="plus" size={14} />{subiendo ? 'Subiendo…' : 'Subir audios'}</button></div>
      <input ref={ref} type="file" accept="audio/*,.mp3,.m4a,.aac,.wav,.ogg" multiple hidden onChange={(e) => e.target.files?.length && subir(e.target.files)} />
      <small className="t-dim">Van rotando. Por la API no se puede usar la música de Instagram: sube audios propios o libres de derechos (una canción con derechos puede dejar el reel sin sonido).</small>
      <div className="rot-lista-audios">
        {lista.map((x) => (
          <div key={x.nombre}>
            <span title={x.nombre}>{x.nombre}</span>
            <audio src={`/api/rotacion/audios/${encodeURIComponent(x.nombre)}`} controls preload="none" />
            <button className="icon-btn" title="Quitar" onClick={() => window.confirm(`¿Quitar «${x.nombre}»?`) && hacer(() => api(`/api/rotacion/audios/${encodeURIComponent(x.nombre)}`, { method: 'DELETE' }))}><Icon name="x" size={14} /></button>
          </div>
        ))}
      </div>
    </div>
  );
}

function Fondo({ tipo, tipos, onClose }) {
  const [lista, recargar] = useRecurso(`/api/rotacion/fondo?tipo=${tipo}`, null);
  const [error, setError] = useState(null);
  const hacer = async (fn) => { setError(null); try { await fn(); recargar(); } catch (e) { setError(e.message); } };
  const nombre = tipo === 'sin' ? 'Sin tipo' : tipos.find((t) => t.id === tipo)?.nombre;
  const items = lista?.fondo || [];
  return (
    <Modal titulo={`El fondo · ${nombre} (${items.length})`} onClose={onClose} ancho={980}>
      {error && <div className="aviso error">{error}</div>}
      {tipo === 'sin' && items.length > 0 && <div className="motor-fila"><button className="btn btn-sec" onClick={() => hacer(() => api('/api/rotacion/fondo/clasificar', { method: 'POST', body: { ids: items.map((x) => x.id) } }))}><Icon name="sparkle" size={14} />Que JARVIS los clasifique</button></div>}
      {!lista ? <div className="vacio">Cargando…</div> : !items.length ? <div className="vacio">No hay nada de este tipo.</div> : (
        <div className="rot-fondo">
          {items.map((x) => (
            <div key={x.id} className={`rot-ficha${x.activa ? '' : ' apagada'}`}>
              <Mini a={x.archivo} />
              <small title={x.descripcion || ''}>{x.descripcion || x.archivo?.nombre}</small>
              {x.error && <small className="motor-err">{x.error}</small>}
              <small className="t-dim">{x.veces ? `Publicada ${x.veces} ${x.veces === 1 ? 'vez' : 'veces'} · última ${x.ultima}` : 'Aún no ha salido'}{x.pendiente ? ' · espera hueco' : ''}</small>
              <select className="campo" value={x.tipo || ''} onChange={(e) => hacer(() => api(`/api/rotacion/fondo/${x.id}`, { method: 'PATCH', body: { tipo: e.target.value || null } }))}>
                <option value="">Sin tipo</option>
                {tipos.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
              </select>
              <div className="motor-fila">
                <button className="chip" onClick={() => hacer(() => api(`/api/rotacion/fondo/${x.id}`, { method: 'PATCH', body: { activa: !x.activa } }))}>{x.activa ? 'Pausar' : 'Reactivar'}</button>
                <button className="chip" onClick={() => window.confirm('¿Sacarla de la rotación? (Sigue en la biblioteca.)') && hacer(() => api(`/api/rotacion/fondo/${x.id}`, { method: 'DELETE' }))}><Icon name="x" />Sacar</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}

function AnadirBiblioteca({ tipos, onClose, onHecho }) {
  const [lista] = useRecurso('/api/rotacion/candidatas', null);
  const [marcadas, setMarcadas] = useState([]);
  const [tipo, setTipo] = useState('');
  const [busca, setBusca] = useState('');
  const [error, setError] = useState(null);
  const piezas = useMemo(() => (lista?.piezas || []).filter((p) => !busca || `${p.titulo} ${p.carpeta || ''}`.toLowerCase().includes(busca.toLowerCase())), [lista, busca]);
  const todas = piezas.length > 0 && piezas.every((p) => marcadas.includes(p.id));
  const anadir = async () => {
    setError(null);
    try { onHecho(await api('/api/rotacion/fondo', { method: 'POST', body: { piezas: marcadas, tipo: tipo || null } })); } catch (e) { setError(e.message); }
  };
  return (
    <Modal titulo="Añadir de la biblioteca a la rotación" onClose={onClose} ancho={980}>
      {error && <div className="aviso error">{error}</div>}
      <div className="motor-fila">
        <input className="campo" placeholder="Buscar por título o carpeta" value={busca} onChange={(e) => setBusca(e.target.value)} style={{ flex: 1 }} />
        <button className="chip" onClick={() => setMarcadas(todas ? marcadas.filter((id) => !piezas.some((p) => p.id === id)) : [...new Set([...marcadas, ...piezas.map((p) => p.id)])])}>{todas ? 'Quitar todas' : 'Marcar todas'}</button>
      </div>
      {!lista ? <div className="vacio">Cargando…</div> : !piezas.length ? <div className="vacio">No hay más fotos ni vídeos en la biblioteca.</div> : (
        <div className="rot-fondo rot-elegir">
          {piezas.map((p) => (
            <label key={p.id} className={`rot-ficha${marcadas.includes(p.id) ? ' on' : ''}`}>
              <input type="checkbox" checked={marcadas.includes(p.id)} onChange={(e) => setMarcadas(e.target.checked ? [...marcadas, p.id] : marcadas.filter((x) => x !== p.id))} />
              <Mini a={p.archivo} />
              <small>{p.titulo}</small>
              {p.carpeta && <small className="t-dim">{p.carpeta}</small>}
            </label>
          ))}
        </div>
      )}
      <div className="modal-pie">
        <select className="campo" value={tipo} onChange={(e) => setTipo(e.target.value)}>
          <option value="">Que JARVIS ponga el tipo</option>
          {tipos.map((t) => <option key={t.id} value={t.id}>Todas: {t.nombre}</option>)}
        </select>
        <button className="btn" disabled={!marcadas.length} onClick={anadir}><Icon name="plus" size={14} />Añadir {marcadas.length || ''}</button>
      </div>
    </Modal>
  );
}
