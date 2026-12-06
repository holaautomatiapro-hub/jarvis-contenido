import { useEffect, useMemo, useState } from 'react';
import Icon from '../../components/Icon.jsx';
import { api, useRecurso } from '../../lib/api.js';
import { Modal, urlMiniatura } from './comun.jsx';
import PanelRotacion from './PanelRotacion.jsx';

// Rotación: muchas publicaciones al día reciclando tu contenido, sola cada noche. Entran las stories del día y lo que
// añadas de la biblioteca; cada noche se prepara el día siguiente (lo que aún no ha salido, las stories nuevas y lo
// publicado que lleva más sin salir; las versiones de un vídeo del Laboratorio, de una en una), con un caption nuevo + tu cierre y audio en los vídeos en los que no habla nadie.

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
  if (!d) return <div className="panel panel-pad vacio">{error ? `No se ha podido cargar el Reel AI Engine: ${error}` : 'Cargando…'}</div>;
  const a = d.ajustes;
  const plan = cual === 'hoy' ? d.hoy : d.manana;

  return (
    <div className="rot">
      <PanelRotacion onAviso={setAviso} />
      <div className="panel panel-pad rot-cabecera">
        <div className="rot-estado">
          <button className={`rot-interruptor${a.activa ? ' on' : ''}`} onClick={() => hacer(() => api('/api/rotacion/ajustes', { method: 'PUT', body: { activa: !a.activa } }), a.activa ? 'Reel AI Engine en pausa: no se preparan días nuevos (lo ya programado sigue saliendo).' : 'Reel AI Engine en marcha: cada noche a las ' + a.ingesta + ' trae las stories y prepara el día siguiente.')}>
            <i /><span>{a.activa ? 'En marcha' : 'En pausa'}</span>
          </button>
          <div className="rot-cifras">
            <div><b>{d.hoy.plan.length || '—'}</b><span>del Engine hoy</span></div>
            <div><b>{d.manana.plan.length || '—'}</b><span>{d.manana.plan.length ? 'listas para mañana' : `mañana se prepara a las ${a.ingesta}`}</span></div>
            <div><b>{d.fondo.activos}</b><span>en el fondo{d.fondo.sinTipo ? ` · ${d.fondo.sinTipo} sin tipo` : ''}</span></div>
          </div>
        </div>
        <div className="motor-fila">
          <button className="btn btn-sec" disabled={d.trabajando} onClick={() => hacer(() => api('/api/rotacion/ingerir', { method: 'POST' }), (r) => `${r.nuevas} stories nuevas en la biblioteca y en el fondo (${r.yaEstaban} ya estaban). JARVIS las está clasificando.`)}><Icon name="publish" size={14} style={{ transform: 'rotate(180deg)' }} />Traer las stories de hoy</button>
          {d.manana.plan.length ? (<>
            <button className="btn btn-sec" disabled={d.trabajando} title="Añade a mañana lo del fondo que aún no está, sin tocar lo ya programado" onClick={() => hacer(() => api('/api/rotacion/planificar', { method: 'POST', body: { completar: true } }), (r) => { const otros = (r.otrosDias || []).map((x) => `${x.programadas} el ${new Date(`${x.fecha}T12:00:00`).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric' })}`); return r.programadas || otros.length ? `${r.programadas ? `Mañana: ${r.programadas} nuevas añadidas.` : 'Mañana ya está completo.'}${otros.length ? ` Lo que no cabía va al siguiente día con hueco: ${otros.join(', ')}.` : ''}${r.errores?.length ? ` (${r.errores.length} con error)` : ''}` : r.lleno ? 'Mañana ya está completo y no hay nada nuevo que repartir.' : 'No había nada nuevo que añadir (si acabas de traer stories, espera a que JARVIS las clasifique).'; })}>
              <Icon name="calendar" size={14} />{d.trabajando ? 'Preparando…' : 'Añadir lo nuevo a mañana'}
            </button>
            <button className="btn btn-sec" disabled={d.trabajando} title="Borra lo de mañana que aún no ha salido y lo prepara de cero" onClick={() => hacer(() => api('/api/rotacion/planificar', { method: 'POST', body: { rehacer: true } }), (r) => `Mañana: ${r.programadas} publicaciones programadas${r.errores?.length ? ` (${r.errores.length} con error)` : ''}.`)}>Rehacer mañana</button>
          </>) : (
            <button className="btn btn-sec" disabled={d.trabajando} onClick={() => hacer(() => api('/api/rotacion/planificar', { method: 'POST', body: {} }), (r) => `Mañana: ${r.programadas} publicaciones programadas${r.errores?.length ? ` (${r.errores.length} con error)` : ''}.`)}>
              <Icon name="calendar" size={14} />{d.trabajando ? 'Preparando…' : 'Preparar mañana ahora'}
            </button>
          )}
        </div>
        {!a.activa && <small className="t-dim">Antes de ponerlo en marcha, quita la programación que hace Grok para no publicar dos veces.</small>}
        {!d.instagram?.disponible && <small className="motor-err">{d.instagram?.motivo || 'Conecta Instagram para que se publiquen solas.'}</small>}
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
          {!plan.plan.length ? <div className="vacio">{cual === 'hoy' ? 'Hoy no hay publicaciones del Engine.' : `Se prepara solo a las ${a.ingesta} (o pulsa «Preparar mañana ahora»).`}</div> : (
            <div className="rot-plan">
              {plan.plan.map((x) => (
                <div key={x.id} className={`rot-fila ${x.pieza?.ig_estado || (x.error ? 'error' : '')}`}>
                  <b className="rot-hora">{x.hora}</b>
                  <Mini a={x.pieza?.archivo || x.fondo?.archivo} />
                  <div className="rot-txt">
                    <span className="rot-chips"><Chip tipo={x.tipo} tipos={d.tipos} />{x.fondo?.nivel === 'top' && <span className="rot-nivel top" title={`Va ×${String(x.fondo.ratio).replace('.', ',')} frente a la media`}>★ de las que mejor van</span>}</span>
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
              {d.fondo.revisar > 0 && <button className="rot-tipo rot-revisar" style={{ '--c': 'var(--marca-naranja)' }} onClick={() => setVerFondo('revisar')}><b>{d.fondo.revisar}</b><span>Por decidir</span><small>stories que no entran solas</small></button>}
              {d.fondo.sinTipo > 0 && <button className="rot-tipo" style={{ '--c': 'var(--muted)' }} onClick={() => setVerFondo('sin')}><b>{d.fondo.sinTipo}</b><span>Sin tipo</span><small>{d.fondo.clasificando ? 'JARVIS clasificando…' : 'elige el tipo'}</small></button>}
            </div>
            <small className="t-dim">Todo lo publicado un día se vuelve a publicar al siguiente, en otro orden y con otro caption.{d.fondo.pendientes ? ` ${d.fondo.pendientes} esperan hueco para mañana.` : ''}</small>
          </div>
          <Ajustes a={d.ajustes} tipos={d.tipos} hacer={hacer} />
        </div>
      </div>

      {verFondo && <Fondo tipo={verFondo} tipos={d.tipos} onClose={() => { setVerFondo(null); recargar(); }} />}
      {anadiendo && <AnadirBiblioteca tipos={d.tipos} onClose={() => setAnadiendo(false)} onHecho={(r) => { setAnadiendo(false); setAviso({ tipo: 'ok', texto: `${r.anadidas} piezas añadidas al Engine.` }); recargar(); }} />}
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
      <label className="lab-check rot-aprender"><input type="checkbox" checked={f.aprender !== false} onChange={(e) => setF({ ...f, aprender: e.target.checked })} /><span><b>Aprender de los resultados</b><small className="t-dim">Repite delante lo que más se ve, deja descansar lo flojo y pone lo mejor a las mejores horas. Apagado, se republica todo cada día.</small></span></label>
      <div className="label motor-sub">Qué entra solo de las stories</div>
      <small className="t-dim">JARVIS mira cada story: las de los tipos marcados entran solas en el Engine. Las demás se guardan en la biblioteca y quedan en «Por decidir» hasta que las metes o las eliminas.</small>
      <div className="rot-audios-tipo">
        {tipos.map((t) => <label key={t.id} className="lab-check"><input type="checkbox" checked={Boolean(f.deStories?.[t.id])} onChange={(e) => setF({ ...f, deStories: { ...f.deStories, [t.id]: e.target.checked } })} />{t.nombre}</label>)}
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

const x100 = (r) => (r == null ? '' : `×${String(r).replace('.', ',')}`);
const NIVELES = { top: 'Van muy bien', floja: 'Flojas', 'sin-datos': 'Sin medir', descansando: 'Descansando' };
function Fondo({ tipo: cual, tipos, onClose }) {
  const nivel = String(cual).startsWith('nivel:') ? cual.slice(6) : null;
  const tipo = nivel ? null : cual;
  const [lista, recargar] = useRecurso(nivel ? `/api/rotacion/fondo?nivel=${nivel}` : `/api/rotacion/fondo?tipo=${tipo}`, null);
  const [error, setError] = useState(null);
  const hacer = async (fn) => { setError(null); try { await fn(); recargar(); } catch (e) { setError(e.message); } };
  const nombre = nivel ? NIVELES[nivel] : tipo === 'sin' ? 'Sin tipo' : tipo === 'revisar' ? 'Por decidir' : tipos.find((t) => t.id === tipo)?.nombre;
  const items = lista?.fondo || [];
  const revisar = tipo === 'revisar';
  const eliminar = (ids) => window.confirm(ids.length === 1 ? '¿Eliminarla? Se borra de la biblioteca y no se vuelve a traer.' : `¿Eliminar las ${ids.length}? Se borran de la biblioteca y no se vuelven a traer.`) && hacer(() => api('/api/rotacion/fondo/eliminar', { method: 'POST', body: { ids } }));
  const meter = (ids) => hacer(() => api('/api/rotacion/fondo/meter', { method: 'POST', body: { ids } }));
  return (
    <Modal titulo={`El fondo · ${nombre} (${items.length})`} onClose={onClose} ancho={980}>
      {error && <div className="aviso error">{error}</div>}
      {revisar && items.length > 0 && (
        <div className="motor-fila">
          <small className="t-dim" style={{ flex: 1 }}>Stories de un tipo que no entra solo en el Engine (lo eliges en Ajustes). No se publican ni se borran hasta que tú decidas.</small>
          <button className="btn" onClick={() => meter(items.map((x) => x.id))}><Icon name="check" size={14} />Meter todas</button>
          <button className="btn btn-sec" onClick={() => eliminar(items.map((x) => x.id))}><Icon name="trash" size={14} />Eliminar todas</button>
        </div>
      )}
      {tipo === 'sin' && items.length > 0 && <div className="motor-fila"><button className="btn btn-sec" onClick={() => hacer(() => api('/api/rotacion/fondo/clasificar', { method: 'POST', body: { ids: items.map((x) => x.id) } }))}><Icon name="sparkle" size={14} />Que JARVIS los clasifique</button></div>}
      {!lista ? <div className="vacio">Cargando…</div> : !items.length ? <div className="vacio">No hay nada de este tipo.</div> : (
        <div className="rot-fondo">
          {items.map((x) => (
            <div key={x.id} className={`rot-ficha${x.activa || revisar ? '' : ' apagada'}`}>
              <Mini a={x.archivo} />
              <small title={x.descripcion || ''}>{x.descripcion || x.archivo?.nombre}</small>
              {x.error && <small className="motor-err">{x.error}</small>}
              <small className="t-dim">{x.veces ? `Publicada ${x.veces} ${x.veces === 1 ? 'vez' : 'veces'} · última ${x.ultima}` : 'Aún no ha salido'}{x.pendiente ? ' · espera hueco' : ''}</small>
              {x.familia && <small className="t-dim" title="Las versiones de un mismo vídeo salen de una en una, una en cada vuelta al fondo">Versión del Laboratorio · {x.orden % 100 ? `gancho ${x.orden % 100}` : 'sin gancho'} · título {Math.floor(x.orden / 100) + 1}</small>}
              {x.medida > 0 && <small className={`rot-nivel ${x.nivel || ''}`}>{x.nivel === 'top' ? '★ ' : ''}{Number(x.media).toLocaleString('es-ES')} de media ({x.medida} {x.medida === 1 ? 'vez' : 'veces'}){x.ratio != null ? ` · ${x100(x.ratio)}` : ''}{x.descansaHasta ? ` · descansa hasta el ${new Date(`${x.descansaHasta}T12:00:00`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })}` : ''}</small>}
              <select className="campo" value={x.tipo || ''} onChange={(e) => hacer(() => api(`/api/rotacion/fondo/${x.id}`, { method: 'PATCH', body: { tipo: e.target.value || null } }))}>
                <option value="">Sin tipo</option>
                {tipos.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
              </select>
              {revisar ? (
                <div className="motor-fila">
                  <button className="chip on" onClick={() => meter([x.id])}><Icon name="check" />Meter en el Engine</button>
                  <button className="chip" onClick={() => eliminar([x.id])}><Icon name="trash" />Eliminar</button>
                </div>
              ) : (
              <div className="motor-fila">
                <button className="chip" onClick={() => hacer(() => api(`/api/rotacion/fondo/${x.id}`, { method: 'PATCH', body: { activa: !x.activa } }))}>{x.activa ? 'Pausar' : 'Reactivar'}</button>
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
        <select className="campo" value={tipo} onChange={(e) => setTipo(e.target.value)}>
          <option value="">Que JARVIS ponga el tipo</option>
          {tipos.map((t) => <option key={t.id} value={t.id}>Todas: {t.nombre}</option>)}
        </select>
        <button className="btn" disabled={!marcadas.length} onClick={anadir}><Icon name="plus" size={14} />Añadir {marcadas.length || ''}</button>
      </div>
    </Modal>
  );
}
