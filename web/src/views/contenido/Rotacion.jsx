import { useEffect, useMemo, useState } from 'react';
import Icon from '../../components/Icon.jsx';
import { api, useRecurso } from '../../lib/api.js';
import { Modal, urlMiniatura } from './comun.jsx';
import PanelRotacion from './PanelRotacion.jsx';

// Rotación: muchas publicaciones al día reciclando tu contenido, sola cada noche. Entran las stories del día y lo que
// añadas de la biblioteca; funciona como una cola que se publica sola (lo programado por delante, lo publicado vuelve al
// final y lo nuevo se pone delante) que se llena con lo que aún no ha salido, las stories nuevas y lo
// publicado que lleva más sin salir (las versiones de un vídeo del Laboratorio, de una en una), con un caption nuevo + tu cierre y audio en los vídeos en los que no habla nadie.

const fechaBonita = (f) => new Date(`${f}T12:00:00`).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });

function Mini({ a }) {
  const src = urlMiniatura(a);
  return <span className="rot-mini">{src ? <img src={src} alt="" loading="lazy" /> : <Icon name={/^video/.test(a?.mime || '') ? 'play' : 'eye'} size={14} />}</span>;
}
function Chip({ clase, cliente, persona }) {
  if (cliente) return <span className="rot-chip" style={{ '--c': '#10b981' }} title="Cliente hablando: nunca salen dos seguidos y van por turnos">{persona ? `Cliente · ${persona}` : 'Cliente'}</span>;
  return <span className="rot-chip" style={{ '--c': clase === 'foto' ? '#f59e0b' : '#3d8bff' }}>{clase === 'foto' ? 'Foto' : 'Vídeo'}</span>;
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
  if (!d) return <div className="panel panel-pad vacio">{error ? `No se ha podido cargar el Reel AI Engine: ${error}` : 'Cargando…'}</div>;
  const a = d.ajustes;
  const plan = cual === 'hoy' ? d.hoy : d.manana;

  return (
    <div className="rot">
      <PanelRotacion onAviso={setAviso} />
      <div className="panel panel-pad rot-cabecera">
        <div className="rot-estado">
          <button className={`rot-interruptor${a.activa ? ' on' : ''}`} onClick={() => hacer(() => api('/api/rotacion/ajustes', { method: 'PUT', body: { activa: !a.activa } }), a.activa ? 'Reel AI Engine en pausa: no se programa nada nuevo (lo ya programado sigue saliendo).' : `Reel AI Engine en marcha: programa solo ${a.porDelante} días por delante, lo que se publica vuelve a la cola y lo nuevo se pone delante. Cada noche a las ${a.ingesta} trae las stories.`)}>
            <i /><span>{a.activa ? 'En marcha' : 'En pausa'}</span>
          </button>
          <div className="rot-cifras">
            <div><b>{d.hoy.plan.length || '—'}</b><span>del Engine hoy</span></div>
            <div><b>{d.cola?.total || '—'}</b><span>{d.cola?.hasta ? `en la cola, hasta el ${new Date(`${d.cola.hasta}T12:00:00`).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' })}` : 'en la cola'}</span></div>
            <div><b>{d.fondo.activos}</b><span>en el fondo</span></div>
          </div>
        </div>
        <div className="motor-fila">
          <button className="btn btn-sec" disabled={d.trabajando} onClick={() => hacer(() => api('/api/rotacion/ingerir', { method: 'POST' }), (r) => `${r.nuevas} stories nuevas en la biblioteca y en el fondo (${r.yaEstaban} ya estaban). Entran delante en la cola.`)}><Icon name="publish" size={14} style={{ transform: 'rotate(180deg)' }} />Traer las stories de hoy</button>
          <button className="btn" disabled={d.trabajando} title="Pone delante lo nuevo y llena ya todos los huecos libres hasta los días por delante de Ajustes" onClick={() => hacer(() => api('/api/rotacion/ciclo', { method: 'POST' }), 'Programando: lo nuevo va delante y se llenan los huecos libres. Lo verás aparecer aquí y en el calendario.')}>
            <Icon name="calendar" size={14} />{d.trabajando ? 'Programando…' : 'Programar ya'}
          </button>
        </div>
        {!a.activa && <small className="t-dim">Antes de ponerlo en marcha, quita la programación que hace Grok para no publicar dos veces.</small>}
        {(!d.instagram?.disponible || d.instagram?.motivo) && <small className="motor-err">{d.instagram?.motivo || 'Conecta Instagram para que se publiquen solas.'}{d.sinMarcar ? ` · ${d.sinMarcar} programadas esperan para salir solas: se marcan en cuanto lo arregles (o pulsa «Programar ya»).` : ''}</small>}
        {d.fondo.clientes > 0 && d.fondo.otros < Math.ceil(a.porDia / 2) && <small className="motor-err">Para alternar tus {a.porDia} al día con los clientes hacen falta al menos {Math.ceil(a.porDia / 2)} piezas que no sean de clientes y tienes {d.fondo.otros}: se reutilizan las publicadas hace más tiempo, pero ninguna sale dos veces el mismo día, así que algunos días saldrán menos. Añade más fotos, stories o vídeos tuyos.</small>}
        {d.sinPoderMirar && <small className="motor-err">JARVIS no puede mirar los vídeos para saber cuáles son de clientes ({d.sinPoderMirar}). Mientras no pueda, los que no ha mirado cuentan como lo demás y pueden salir testimonios seguidos; lo vuelve a intentar cada hora. Puedes marcarlos tú en el fondo o desde el calendario.</small>}
        {d.fondo.sinMirar > 0 && !d.sinPoderMirar && <small className="t-dim">JARVIS está mirando qué vídeos son de clientes hablando ({d.fondo.sinMirar} por mirar). Mientras, los días mal repartidos se vacían y solo se preparan hoy y mañana; al terminar se vuelven a llenar los {a.porDelante} días con los clientes alternados.</small>}
        {!a.cierre && <small className="motor-err">Falta tu cierre del caption (en Ajustes): sin él, los captions salen sin tu llamada a la acción.</small>}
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
          {!plan.plan.length ? <div className="vacio">{cual === 'hoy' ? 'Hoy no hay publicaciones del Engine.' : a.activa ? 'Se programa solo en unos minutos (o pulsa «Programar ya»).' : 'Pulsa «Programar ya» o pon el Engine en marcha.'}</div> : (
            <div className="rot-plan">
              {plan.plan.map((x) => (
                <div key={x.id} className={`rot-fila ${x.pieza?.ig_estado || (x.error ? 'error' : '')}`}>
                  <b className="rot-hora">{x.hora}</b>
                  <Mini a={x.pieza?.archivo || x.fondo?.archivo} />
                  <div className="rot-txt">
                    <span className="rot-chips"><Chip clase={x.clase} cliente={x.cliente} persona={x.persona} />{x.fondo?.nivel === 'top' && <span className="rot-nivel top" title={`Va ×${String(x.fondo.ratio).replace('.', ',')} frente a la media`}>★ de las que mejor van</span>}</span>
                    {x.fondo?.titulo && <small className="t-dim">{x.fondo.titulo}</small>}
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
              <button className="rot-tipo" style={{ '--c': 'var(--marca-violeta, #8b5cf6)' }} onClick={() => setVerFondo('todo')}><b>{d.fondo.activos}</b><span>Todo</span><small>en la rotación</small></button>
              <button className="rot-tipo" style={{ '--c': '#f59e0b' }} onClick={() => setVerFondo('foto')}><b>{d.fondo.fotos}</b><span>Fotos</span><small>con audio del banco</small></button>
              <button className="rot-tipo" style={{ '--c': '#3d8bff' }} onClick={() => setVerFondo('video')}><b>{d.fondo.videos}</b><span>Vídeos</span><small>con su sonido</small></button>
              <button className="rot-tipo" style={{ '--c': '#10b981' }} onClick={() => setVerFondo('cliente')} title="JARVIS los detecta solo; si se equivoca, cámbialo en la pieza"><b>{d.fondo.clientes ?? 0}</b><span>Clientes</span><small>{d.fondo.sinMirar ? `${d.fondo.sinMirar} por mirar` : d.fondo.personas ? `${d.fondo.personas} personas, por turnos` : 'nunca dos seguidos'}</small></button>
              {d.fondo.pausadas > 0 && <button className="rot-tipo" style={{ '--c': 'var(--muted)' }} onClick={() => setVerFondo('todo')}><b>{d.fondo.pausadas}</b><span>Pausadas</span><small>no salen</small></button>}
              {d.fondo.revisar > 0 && <button className="rot-tipo rot-revisar" style={{ '--c': 'var(--marca-naranja)' }} onClick={() => setVerFondo('revisar')}><b>{d.fondo.revisar}</b><span>Por decidir</span><small>stories apartadas</small></button>}
            </div>
            <small className="t-dim">Todo lo del fondo sale tal cual, sin clasificar: lo que aún no ha salido va delante y lo publicado vuelve al final de la cola.{d.fondo.pendientes ? ` ${d.fondo.pendientes} esperan hueco.` : ''}</small>
          </div>
          <Ajustes a={d.ajustes} hacer={hacer} />
        </div>
      </div>

      {verFondo && <Fondo tipo={verFondo} onClose={() => { setVerFondo(null); recargar(); }} />}
      {anadiendo && <AnadirBiblioteca onClose={() => setAnadiendo(false)} onHecho={(r) => { setAnadiendo(false); setAviso({ tipo: 'ok', texto: `${r.anadidas} piezas añadidas al Engine.` }); recargar(); }} />}
    </div>
  );
}

function Ajustes({ a, hacer }) {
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
        <label className="lab-campo"><span className="label">Días por delante</span><input className="campo" type="number" min={1} max={30} value={f.porDelante ?? 7} onChange={(e) => setF({ ...f, porDelante: Number(e.target.value) })} /></label>
        <label className="lab-campo"><span className="label">Stories cada noche a las</span><input className="campo" type="time" value={f.ingesta} onChange={(e) => setF({ ...f, ingesta: e.target.value })} /></label>
        <label className="lab-campo lab-ancho"><span className="label">Objetivo del mes (0 = {f.porDia} al día × los días del mes)</span><input className="campo" type="number" min={0} max={5000} value={f.objetivoMes || 0} onChange={(e) => setF({ ...f, objetivoMes: Number(e.target.value) })} /></label>
      </div>
      <label className="lab-check rot-aprender"><input type="checkbox" checked={f.aprender !== false} onChange={(e) => setF({ ...f, aprender: e.target.checked })} /><span><b>Aprender de los resultados</b><small className="t-dim">Repite delante lo que más se ve, deja descansar lo flojo y pone lo mejor a las mejores horas. Apagado, se republica todo cada día.</small></span></label>
      <small className="t-dim">Sin tipos: todo lo que entra en el fondo (las stories de cada noche y lo que añades) sale tal cual. Las fotos salen como un vídeo de {a.segundosFoto || 7} s con un audio de tu banco; los vídeos, con su sonido (si no tienen, con uno del banco). JARVIS escribe cada caption mirando la foto o el vídeo.</small>
      <label className="lab-campo lab-ancho"><span className="label">Cierre del caption (va igual en todas)</span>
        <textarea className="campo" rows={6} maxLength={2000} value={f.cierre} onChange={(e) => setF({ ...f, cierre: e.target.value })} placeholder="Si no me conoces, soy … · Comenta «PALABRA» y te lo envío👇" />
      </label>
      {cambiado && <div className="motor-fila"><button className="btn" onClick={() => hacer(() => api('/api/rotacion/ajustes', { method: 'PUT', body: f }), 'Guardado.')}>Guardar</button><button className="btn btn-sec" onClick={() => setF(a)}>Deshacer</button></div>}
    </div>
  );
}

const x100 = (r) => (r == null ? '' : `×${String(r).replace('.', ',')}`);
const NIVELES = { top: 'Van muy bien', floja: 'Flojas', 'sin-datos': 'Sin medir', descansando: 'Descansando' };
function Fondo({ tipo: cual, onClose }) {
  const nivel = String(cual).startsWith('nivel:') ? cual.slice(6) : null;
  const tipo = nivel ? null : cual === 'todo' ? '' : cual;
  const [lista, recargar] = useRecurso(nivel ? `/api/rotacion/fondo?nivel=${nivel}` : `/api/rotacion/fondo?tipo=${tipo}`, null);
  const [error, setError] = useState(null);
  const hacer = async (fn) => { setError(null); try { await fn(); recargar(); } catch (e) { setError(e.message); } };
  const nombre = nivel ? NIVELES[nivel] : { revisar: 'Por decidir', foto: 'Fotos', video: 'Vídeos', cliente: 'Clientes hablando', otros: 'Lo demás' }[tipo] || 'Todo';
  const items = lista?.fondo || [];
  const revisar = tipo === 'revisar';
  const eliminar = (ids) => window.confirm(ids.length === 1 ? '¿Eliminarla? Se borra de la biblioteca y no se vuelve a traer.' : `¿Eliminar las ${ids.length}? Se borran de la biblioteca y no se vuelven a traer.`) && hacer(() => api('/api/rotacion/fondo/eliminar', { method: 'POST', body: { ids } }));
  const meter = (ids) => hacer(() => api('/api/rotacion/fondo/meter', { method: 'POST', body: { ids } }));
  return (
    <Modal titulo={`El fondo · ${nombre} (${items.length})`} onClose={onClose} ancho={980}>
      {error && <div className="aviso error">{error}</div>}
      {revisar && items.length > 0 && (
        <div className="motor-fila">
          <small className="t-dim" style={{ flex: 1 }}>Stories que se apartaron antes. No se publican ni se borran hasta que tú decidas.</small>
          <button className="btn" onClick={() => meter(items.map((x) => x.id))}><Icon name="check" size={14} />Meter todas</button>
          <button className="btn btn-sec" onClick={() => eliminar(items.map((x) => x.id))}><Icon name="trash" size={14} />Eliminar todas</button>
        </div>
      )}
      {!lista ? <div className="vacio">Cargando…</div> : !items.length ? <div className="vacio">No hay nada aquí.</div> : (
        <div className="rot-fondo">
          {items.map((x) => (
            <div key={x.id} className={`rot-ficha${x.activa || revisar ? '' : ' apagada'}`}>
              <Mini a={x.archivo} />
              <small title={x.titulo || x.descripcion || ''}>{x.titulo || x.descripcion || x.archivo?.nombre}</small>
              {x.error && <small className="motor-err">{x.error}</small>}
              <small className="t-dim">{x.veces ? `Publicada ${x.veces} ${x.veces === 1 ? 'vez' : 'veces'} · última ${x.ultima}` : 'Aún no ha salido'}{x.pendiente ? ' · espera hueco' : ''}</small>
              {x.familia && <small className="t-dim" title="Las versiones de un mismo vídeo salen de una en una, una en cada vuelta al fondo">Versión del Laboratorio · {x.orden % 100 ? `gancho ${x.orden % 100}` : 'sin gancho'} · título {Math.floor(x.orden / 100) + 1}</small>}
              {x.medida > 0 && <small className={`rot-nivel ${x.nivel || ''}`}>{x.nivel === 'top' ? '★ ' : ''}{Number(x.media).toLocaleString('es-ES')} de media ({x.medida} {x.medida === 1 ? 'vez' : 'veces'}){x.ratio != null ? ` · ${x100(x.ratio)}` : ''}{x.descansaHasta ? ` · descansa hasta el ${new Date(`${x.descansaHasta}T12:00:00`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })}` : ''}</small>}
              {revisar ? (
                <div className="motor-fila">
                  <button className="chip on" onClick={() => meter([x.id])}><Icon name="check" />Meter en el Engine</button>
                  <button className="chip" onClick={() => eliminar([x.id])}><Icon name="trash" />Eliminar</button>
                </div>
              ) : (
              <div className="motor-fila">
                <button className="chip" onClick={() => hacer(() => api(`/api/rotacion/fondo/${x.id}`, { method: 'PATCH', body: { activa: !x.activa } }))}>{x.activa ? 'Pausar' : 'Reactivar'}</button>
                <button className={`chip${x.cliente ? ' on' : ''}`} title={x.cliente_fijo ? 'Lo has dicho tú' : x.cliente == null ? 'JARVIS aún no lo ha mirado' : 'Lo ha detectado JARVIS: pulsa para cambiarlo'} onClick={() => hacer(() => api(`/api/rotacion/fondo/${x.id}`, { method: 'PATCH', body: { cliente: !x.cliente } }))}>{x.cliente ? 'Cliente hablando ✓' : x.cliente == null ? '¿Cliente? (sin mirar)' : 'No es cliente'}</button>
                {x.cliente && <button className="chip" title="Los testimonios van por turnos de cliente: corrige el nombre si JARVIS se ha equivocado (el mismo nombre = la misma persona)" onClick={() => { const n = window.prompt('¿Quién es el cliente? (nombre y apellido; vacío si no se sabe)', x.persona || ''); if (n !== null) hacer(() => api(`/api/rotacion/fondo/${x.id}`, { method: 'PATCH', body: { persona: n } })); }}>{x.persona || '¿Quién es?'}</button>}
                <button className="chip" onClick={() => window.confirm('¿Sacarla del Engine? (Sigue en la biblioteca.)') && hacer(() => api(`/api/rotacion/fondo/${x.id}`, { method: 'DELETE' }))}><Icon name="x" />Sacar</button>
              </div>
              )}
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}

function AnadirBiblioteca({ onClose, onHecho }) {
  const [lista] = useRecurso('/api/rotacion/candidatas', null);
  const [marcadas, setMarcadas] = useState([]);
  const [busca, setBusca] = useState('');
  const [error, setError] = useState(null);
  const piezas = useMemo(() => (lista?.piezas || []).filter((p) => !busca || `${p.titulo} ${p.carpeta || ''}`.toLowerCase().includes(busca.toLowerCase())), [lista, busca]);
  const todas = piezas.length > 0 && piezas.every((p) => marcadas.includes(p.id));
  const anadir = async () => {
    setError(null);
    try { onHecho(await api('/api/rotacion/fondo', { method: 'POST', body: { piezas: marcadas } })); } catch (e) { setError(e.message); }
  };
  return (
    <Modal titulo="Añadir de la biblioteca al Engine" onClose={onClose} ancho={980}>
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
        <button className="btn" disabled={!marcadas.length} onClick={anadir}><Icon name="plus" size={14} />Añadir {marcadas.length || ''}</button>
      </div>
    </Modal>
  );
}
