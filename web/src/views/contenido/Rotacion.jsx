import { useEffect, useMemo, useState } from 'react';
import Icon from '../../components/Icon.jsx';
import { api, useRecurso } from '../../lib/api.js';
import { Modal, urlMiniatura } from './comun.jsx';
import PanelRotacion from './PanelRotacion.jsx';
import { TIPOS_CONTENIDO as TIPOS } from '../../lib/tiposContenido.js';

// Rotación: muchas publicaciones al día reciclando tu contenido, sola cada noche. Entran las stories del día y lo que
// añadas de la biblioteca; funciona como una cola que se publica sola (lo programado por delante, lo publicado vuelve al
// final y lo nuevo se pone delante) que se llena con lo que aún no ha salido, las stories nuevas y lo
// publicado que lleva más sin salir (las versiones de un vídeo del Laboratorio, de una en una), con un caption nuevo + tu cierre y audio en los vídeos en los que no habla nadie.

const fechaBonita = (f) => new Date(`${f}T12:00:00`).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });

function Mini({ a }) {
  const src = urlMiniatura(a);
  return <span className="rot-mini">{src ? <img src={src} alt="" loading="lazy" /> : <Icon name={/^video/.test(a?.mime || '') ? 'play' : 'eye'} size={14} />}</span>;
}
function Chip({ clase, cliente, persona, contenido }) {
  if (cliente) return <span className="rot-chip" style={{ '--c': TIPOS.testimonio.c }} title="Testimonio de cliente: van por turnos de cliente y nunca dos seguidos">{persona ? `Testimonio · ${persona}` : 'Testimonio'}</span>;
  if (contenido && TIPOS[contenido]) return <span className="rot-chip" style={{ '--c': TIPOS[contenido].c }} title={`${TIPOS[contenido].largo} (${clase === 'foto' ? 'foto' : 'vídeo'})`}>{TIPOS[contenido].nombre}</span>;
  return <span className="rot-chip" style={{ '--c': clase === 'foto' ? '#f59e0b' : '#3d8bff' }} title="JARVIS aún no ha mirado de qué tipo es">{clase === 'foto' ? 'Foto' : 'Vídeo'}</span>;
}

// Qué pasó al traer las stories en una revisión
function textoStories(st) {
  if (!st) return 'Stories: no se han traído.';
  if (st.error) return `Stories: no se han podido traer (${st.error}).`;
  const total = (st.nuevas || 0) + (st.yaEstaban || 0) + (st.sinArchivo || 0);
  if (!total) return 'Instagram no tiene ninguna story publicada ahora mismo (solo da las de las últimas 24 h).';
  const sin = st.sinArchivo ? ` ${st.sinArchivo === 1 ? '1 story no se ha podido traer' : `${st.sinArchivo} stories no se han podido traer`}: Instagram no deja descargar su archivo (suele pasar cuando llevan música de Instagram). Súbelas tú a Contenido si las quieres en el Engine.` : '';
  return `Stories: ${st.nuevas} nuevas${st.yaEstaban ? `, ${st.yaEstaban} ya estaban${st.eliminadas ? ` (${st.eliminadas} las eliminaste antes y no se vuelven a traer)` : ''}` : ''}.${sin}`;
}

export default function Rotacion() {
  const [d, recargar, error] = useRecurso('/api/rotacion', null);
  const [aviso, setAviso] = useState(null);
  const [verFondo, setVerFondo] = useState(null);
  const [anadiendo, setAnadiendo] = useState(false);
  const hacer = async (fn, ok) => {
    setAviso(null);
    try { const r = await fn(); if (ok) setAviso({ tipo: 'ok', texto: typeof ok === 'function' ? ok(r) : ok }); recargar(); return r; } catch (e) { setAviso({ tipo: 'error', texto: e.message }); return null; }
  };
  if (!d) return <div className="panel panel-pad vacio">{error ? `No se ha podido cargar el Loop Engine: ${error}` : 'Cargando…'}</div>;
  const a = d.ajustes;

  return (
    <div className="rot">
      <PanelRotacion onAviso={setAviso} />
      <div className="panel panel-pad rot-cabecera">
        <div className="rot-estado">
          <button className={`rot-interruptor${a.activa ? ' on' : ''}`} onClick={() => hacer(() => api('/api/rotacion/ajustes', { method: 'PUT', body: { activa: !a.activa } }), a.activa ? 'Loop Engine en pausa: no se programa nada nuevo (lo ya programado sigue saliendo).' : `Loop Engine en marcha: programa solo ${a.porDelante} días por delante, lo que se publica vuelve a la cola y lo nuevo se pone delante. En cada revisión (${a.revisiones || '12:00, 17:00, 23:00'}) trae las stories y llena los contenedores; a las ${a.ingesta} programa.`)}>
            <i /><span>{a.activa ? 'En marcha' : 'En pausa'}</span>
          </button>
          <button className="btn btn-sec" title="Pone el Engine en pausa y borra del calendario lo que tenía programado y aún no ha salido" onClick={() => window.confirm('¿Dejar de publicar en masa? El Loop Engine se pone en pausa y se borra del calendario todo lo que tiene programado y aún no ha salido. Lo publicado y lo que programaste tú fuera del Engine no se toca; el fondo se queda como está.') && hacer(() => api('/api/rotacion/vaciar-programado', { method: 'POST', body: {} }), (x) => `Loop Engine en pausa. ${x.borradas} ${x.borradas === 1 ? 'publicación programada borrada' : 'publicaciones programadas borradas'} del calendario.`)}><Icon name="trash" size={14} />Vaciar lo programado</button>
          <div className="rot-cifras">
            <div title="Las del Engine que siguen hoy en el calendario (sin las que dieron error al prepararse ni las que has borrado o movido a otro día)"><b>{d.hoy.plan.filter((x) => x.pieza && (!x.pieza.fecha || x.pieza.fecha === d.hoy.fecha)).length || '—'}</b><span>del Engine hoy</span></div>
            <div><b>{d.cola?.total || '—'}</b><span>{d.cola?.hasta ? `en la cola, hasta el ${new Date(`${d.cola.hasta}T12:00:00`).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' })}` : 'en la cola'}</span></div>
            <div><b>{d.fondo.activos}</b><span>en el fondo</span></div>
          </div>
        </div>
        <div className="motor-fila">
          <button className="btn" disabled={d.trabajando} title={`No hace falta: se hace solo cada día a las ${a.ingesta}. Esto pasa ya lo de los contenedores al de publicación, que lo reparte en el calendario.`} onClick={() => hacer(() => api('/api/rotacion/ciclo', { method: 'POST' }), 'Programando: el contenedor de publicación reparte lo nuevo delante y lo publicado en los huecos libres. Lo verás en el calendario.')}>
            <Icon name="calendar" size={14} />{d.trabajando ? 'Programando…' : 'Programar ahora'}
          </button>
        </div>
        {!a.activa && <small className="t-dim">Antes de ponerlo en marcha, quita la programación que hace Grok para no publicar dos veces.</small>}
        {(!d.instagram?.disponible || d.instagram?.motivo) && <small className="motor-err">{d.instagram?.motivo || 'Conecta Instagram para que se publiquen solas.'}{d.sinMarcar ? ` · ${d.sinMarcar} programadas esperan para salir solas: se marcan en cuanto lo arregles (o pulsa «Programar ya»).` : ''}</small>}
        {d.fondo.clientes > 0 && d.fondo.otros < Math.ceil(a.porDia / 2) && <small className="motor-err">Para alternar tus {a.porDia} al día con los clientes hacen falta al menos {Math.ceil(a.porDia / 2)} piezas que no sean de clientes y tienes {d.fondo.otros}: se reutilizan las publicadas hace más tiempo, pero ninguna sale dos veces el mismo día, así que algunos días saldrán menos. Añade más fotos, stories o vídeos tuyos.</small>}
        {d.sinPoderMirar && <small className="motor-err">JARVIS no puede mirar los vídeos para saber cuáles son de clientes ({d.sinPoderMirar}). Mientras no pueda, los que no ha mirado cuentan como lo demás y pueden salir testimonios seguidos; lo vuelve a intentar cada hora. Puedes marcarlos tú en el fondo o desde el calendario.</small>}
        {d.fondo.sinMirar > 0 && !d.sinPoderMirar && <small className="t-dim">JARVIS está mirando qué vídeos son de clientes hablando ({d.fondo.sinMirar} por mirar). Mientras, los días mal repartidos se vacían y solo se preparan hoy y mañana; al terminar se vuelven a llenar los {a.porDelante} días con los clientes alternados.</small>}
        {d.capacidad && d.capacidad.piezas > 0 && d.capacidad.dias < a.porDelante && <small className="t-dim">Tu fondo da para unos <b>{Math.max(1, d.capacidad.dias)} días</b> a {a.porDia} al día, no para los {a.porDelante} de Ajustes: tiene {d.capacidad.piezas} piezas distintas (las versiones de un mismo vídeo cuentan como una) y cada una está en la cola una sola vez hasta que sale; al publicarse vuelve al final. Para llenar los {a.porDelante} días harían falta unas {a.porDia * a.porDelante - d.capacidad.piezas} piezas más (o menos publicaciones al día).</small>}
        {!a.cierre && <small className="motor-err">Falta tu cierre del caption (en Ajustes): sin él, los captions salen sin tu llamada a la acción.</small>}
      </div>
      {aviso && <div className={`aviso ${aviso.tipo}`}>{aviso.texto}</div>}

      {d.cajas && <Contenedores d={d} hacer={hacer} />}

      <div className="rot-abajo">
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
            {d.fondo.tipos && (
              <div className="rot-tipos">
                {Object.entries(TIPOS).map(([k, t]) => <button key={k} className="rot-tipo" style={{ '--c': t.c }} onClick={() => setVerFondo(k)}><b>{d.fondo.tipos[k] ?? 0}</b><span>{t.largo}</span></button>)}
                {d.fondo.tipos.sintipo > 0 && <button className="rot-tipo" style={{ '--c': 'var(--muted)' }} onClick={() => setVerFondo('sintipo')} title="JARVIS los está mirando; mientras, cuentan como fotos o vídeos"><b>{d.fondo.tipos.sintipo}</b><span>Sin tipo</span><small>JARVIS los mira</small></button>}
              </div>
            )}
            <small className="t-dim">Cada día se alternan los tipos: testimonio, reflexión, éxito, tú hablando… por turnos y nunca dos del mismo seguidos. JARVIS pone el tipo solo; si se equivoca, cámbialo en la pieza. Lo que aún no ha salido va delante y lo publicado vuelve al final de la cola.{d.fondo.pendientes ? ` ${d.fondo.pendientes} esperan hueco.` : ''}</small>
          </div>
          <Ajustes a={d.ajustes} hacer={hacer} />
        </div>
      </div>

      {verFondo && <Fondo tipo={verFondo} onClose={() => { setVerFondo(null); recargar(); }} />}
      {anadiendo && <AnadirBiblioteca onClose={() => setAnadiendo(false)} onHecho={(r) => { setAnadiendo(false); setAviso({ tipo: 'ok', texto: `${r.anadidas} piezas añadidas al Engine.` }); recargar(); }} />}
    </div>
  );
}

// ---------- Los contenedores: entrada → clasificados → publicación (a la hora de Ajustes), y pendiente / residuos ----------
const CAJAS = {
  entrada: { nombre: 'Entrada', color: '#8b5cf6', ayuda: 'Todo lo que llega. JARVIS lo mira y lo clasifica.' },
  stories: { nombre: 'Stories de hoy', color: '#ec4899', ayuda: 'Solo las stories de hoy que sirven: salen delante como reels.' },
  nuevo: { nombre: 'Aún no han salido', color: '#3d8bff', ayuda: 'Lo que has subido o se ha editado en el Laboratorio y aún no está programado ni ha salido: entra delante, apartando republicaciones.' },
  repe: { nombre: 'Ya publicadas', color: '#f59e0b', ayuda: 'Lo publicado hoy (entra en cada revisión): vuelve a programarse en el siguiente hueco libre (de un vídeo del Laboratorio con varias versiones, la siguiente que toca).' },
  publicacion: { nombre: 'Publicación', color: '#10b981', ayuda: 'Lo reparte en el calendario y le pone su nombre.' },
  pendiente: { nombre: 'Pendiente', color: '#f97316', ayuda: 'JARVIS no sabe si sirve: decide tú.' },
  residuos: { nombre: 'Residuos', color: '#6b7280', ayuda: 'Lo que no sirve o no quieres. No se programa.' },
};
const diaCorto = (f) => new Date(`${f}T12:00:00`).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' });

function Contenedores({ d, hacer }) {
  const c = d.cajas;
  const a = d.ajustes;
  const post = (ruta, ids, ok) => hacer(() => api(`/api/rotacion/cajas/${ruta}`, { method: 'POST', body: { ids } }), ok);
  const mover = (k, id, paso) => {
    const l = c[k].map((x) => x.id);
    const i = l.indexOf(id);
    const j = i + paso;
    if (i < 0 || j < 0 || j >= l.length) return;
    [l[i], l[j]] = [l[j], l[i]];
    hacer(() => api('/api/rotacion/cajas/orden', { method: 'PUT', body: { ids: l } }));
  };
  const clasificadas = c.stories.length + c.nuevo.length + c.repe.length;
  // «Ya publicadas» frente a lo que ves en Instagram: de dónde sale cada cifra
  const sal = c.salidasHoy;
  const partes = sal ? [
    sal.delFondo > 0 && `${sal.delFondo} del fondo${sal.delFondo > c.publicadasHoy ? ` (${c.publicadasHoy} piezas distintas: alguna ha salido más de una vez)` : ''}`,
    sal.sinFondo.length > 0 && `${sal.sinFondo.length} de la biblioteca que no ${sal.sinFondo.length === 1 ? 'está' : 'están'} en el Engine`,
    sal.fueraDeJarvis > 0 && `${sal.fueraDeJarvis} ${sal.fueraDeJarvis === 1 ? 'publicada' : 'publicadas'} fuera de JARVIS`,
  ].filter(Boolean) : [];
  const ya = c.repeYa || [];
  const notaRepe = !sal?.total ? 'Hoy aún no ha salido nada.'
    : `Hoy han salido ${sal.total} en Instagram: ${partes.join(', ')}.${ya.length ? ` Abajo, con su motivo, ${ya.length === 1 ? 'la que no se reprograma desde aquí' : `las ${ya.length} que no se reprograman desde aquí`} (p. ej. porque ya ${ya.length === 1 ? 'vuelve' : 'vuelven'} a estar ${ya.length === 1 ? 'programada' : 'programadas'}).` : ''}`;
  const anadibles = (sal?.sinFondo || []).filter((x) => x.anadible);
  return (
    <div className="panel panel-pad rot-cajas-panel">
      <div className="panel-head">
        <span className="label">Contenedores del día</span>
        <small className="t-dim">Hoy a las <b>{a.ingesta}</b> {a.activa ? '' : '(con el Engine en marcha) '}pasa todo lo clasificado ({clasificadas}) al contenedor de publicación{d.libres != null ? ` · ${d.libres} huecos libres en los ${a.porDelante} días por delante` : ''}</small>
        <small className="t-dim">Revisiones: <b>{(d.revisiones || []).join(' · ') || 'ninguna'}</b>{d.proximaRevision ? ` (la próxima, a las ${d.proximaRevision})` : ''}: traen las stories y añaden las de hoy, lo nuevo y lo publicado hoy.</small>
        <button className="btn" disabled={d.trabajando} onClick={() => hacer(() => api('/api/rotacion/revisar', { method: 'POST' }), (r) => `Revisado. ${textoStories(r?.stories)} Lo nuevo sin programar y lo publicado hoy, en sus contenedores.`)}>Revisar ahora</button>
      </div>
      <div className="rot-flujo">
        <div className="rot-clasif">
          {['stories', 'nuevo', 'repe'].map((k) => (
            <Caja key={k} k={k} items={k === 'repe' ? [...c.repe, ...ya] : c[k]} nota={k === 'repe' ? notaRepe : null} ordenable
              pie={k === 'repe' && anadibles.length > 0 && (
                <div className="rot-reparto">
                  <small className="t-dim" title={anadibles.map((x) => x.titulo).join('\n')}>Han salido hoy y no están en el Engine: {anadibles.slice(0, 3).map((x) => `«${x.titulo}»`).join(', ')}{anadibles.length > 3 ? ` y ${anadibles.length - 3} más` : ''}.</small>
                  <button className="btn btn-sec" onClick={() => hacer(() => api('/api/rotacion/fondo', { method: 'POST', body: { piezas: anadibles.map((x) => x.id) } }), (x) => `${x.anadidas} ${x.anadidas === 1 ? 'pieza añadida' : 'piezas añadidas'} al Engine: ${x.anadidas === 1 ? 'entra' : 'entran'} en «Ya publicadas» en la siguiente revisión.`)}><Icon name="plus" size={14} />Añadir {anadibles.length === 1 ? 'la' : `las ${anadibles.length}`} al Engine</button>
                </div>
              )} onMover={(id, p) => mover(k, id, p)} hacer={hacer} onQuitar={(id) => post('quitar', [id])}
              vacio={k === 'stories' ? 'Sin stories de hoy (entran en cada revisión).' : k === 'nuevo' ? 'Nada nuevo sin programar. Lo que subas o edites en el Laboratorio entra en la siguiente revisión.' : 'Lo que se publique hoy entra en la siguiente revisión.'} />
          ))}
        </div>
        <span className="rot-flecha" aria-hidden="true">→</span>
        <Caja k="publicacion" items={c.publicacion} ordenable onMover={(id, p) => mover('publicacion', id, p)} hacer={hacer} onQuitar={(id) => post('quitar', [id])}
          vacio="Vacío hasta la hora de programar." />
      </div>
      <div className="rot-revisar-fila">
        <Caja k="pendiente" items={c.pendiente} vacio="Nada que revisar." acciones={(x) => (<>
          <button className="chip on" onClick={() => post('devolver', [x.id])}>✓ Sirve</button>
          <button className="chip" onClick={() => post('quitar', [x.id])}>A residuos</button>
        </>)} />
        <Caja k="residuos" items={c.residuos} vacio="Vacío." acciones={(x) => <button className="chip" onClick={() => post('devolver', [x.id])}>Recuperar</button>}
          pie={c.residuos.length > 0 && <button className="btn btn-sec" onClick={() => window.confirm(`¿Vaciar residuos? Las ${c.residuos.length} piezas salen del Engine (las stories se borran de la biblioteca y no se vuelven a traer).`) && hacer(() => api('/api/rotacion/cajas/vaciar', { method: 'POST', body: {} }), (x) => `${x.borradas} borradas.`)}><Icon name="trash" size={14} />Vaciar residuos</button>} />
      </div>
    </div>
  );
}

function Caja({ k, items, vacio, acciones, ordenable, onMover, onQuitar, hacer, pie, nota }) {
  const def = CAJAS[k];
  return (
    <div className={`rot-caja rot-caja-${k}`} style={{ '--c': def.color }}>
      <div className="rot-caja-cab" title={nota ? `${def.ayuda}\n\n${nota}` : def.ayuda}><b>{def.nombre}</b><span className="rot-caja-n">{items.length}</span></div>
      <div className="rot-caja-lista">
        {!items.length && <small className="t-dim rot-caja-vacio">{vacio}</small>}
        {items.map((x, i) => <ItemCaja key={x.id} x={x} primero={i === 0} ultimo={i === items.length - 1 || Boolean(items[i + 1]?.soloVer)} acciones={acciones} ordenable={ordenable} onMover={onMover} onQuitar={onQuitar} hacer={hacer} />)}
      </div>
      {pie}
    </div>
  );
}

// Ver un contenido: el vídeo (con sonido) o la foto, en grande
function Previa({ x, onClose }) {
  const a = x.archivo;
  const video = /^video\//.test(a?.mime || '');
  return (
    <Modal titulo={x.titulo} onClose={onClose} ancho={440}>
      <div className="rot-previa">
        {a?.url ? (video ? <video src={a.url} controls autoPlay playsInline /> : <img src={a.url} alt={x.titulo} />)
          : x.miniatura ? <img src={x.miniatura} alt={x.titulo} /> : <small className="t-dim">No hay archivo que enseñar.</small>}
      </div>
      {x.permalink && <a className="btn btn-sec" href={x.permalink} target="_blank" rel="noreferrer">Ver en Instagram</a>}
    </Modal>
  );
}

function ItemCaja({ x, primero, ultimo, acciones, ordenable, onMover, onQuitar, hacer }) {
  const [hora, setHora] = useState(null); // { fecha, hora } mientras la editas
  const [ver, setVer] = useState(false);
  const guardar = (v) => hacer(() => api(`/api/rotacion/cajas/${x.id}`, { method: 'PATCH', body: v })).then((r) => r && setHora(null));
  const manana = (() => { const t = new Date(); t.setDate(t.getDate() + 1); return t.toLocaleDateString('sv-SE'); })();
  return (
    <div className={`rot-item${x.soloVer ? ' rot-item-ver' : ''}`}>
      <button type="button" className="rot-item-ver-btn" onClick={() => setVer(true)} title="Ver" aria-label={`Ver «${x.titulo}»`}>
        {x.miniatura ? <span className="rot-mini"><img src={x.miniatura} alt="" loading="lazy" /></span> : <Mini a={x.archivo} />}
      </button>
      {ver && <Previa x={x} onClose={() => setVer(false)} />}
      <div className="rot-item-txt">
        <button type="button" className="rot-item-titulo" title={`Ver «${x.titulo}»`} onClick={() => setVer(true)}>{x.titulo}</button>
        <span className="rot-item-fila">
          <span className="rot-chips"><Chip clase={x.clase} cliente={x.cliente} persona={x.persona} contenido={x.contenido} />{x.version && <span className="rot-chip" style={{ '--c': '#94a3b8' }} title={`Versión ${x.version.puesto} de ${x.version.de} de este vídeo del Laboratorio: salen de una en una, una por vuelta, en orden (sin gancho · título 1, gancho 1 · título 1…)`}>{x.version.puesto}/{x.version.de} · {x.version.texto}</span>}{x.fecha && <span className="rot-chip" style={{ '--c': '#10b981' }} title="A la hora que has elegido">🕒 {diaCorto(x.fecha)} {x.hora}</span>}{x.salio && <span className="rot-chip" style={{ '--c': '#f59e0b' }} title="Hora a la que salió hoy en Instagram">Salió {x.salio}</span>}</span>
        <span className="rot-item-acc">
          {x.soloVer ? (x.permalink ? <a className="chip" href={x.permalink} target="_blank" rel="noreferrer">Ver en Instagram</a> : null) : acciones ? acciones(x) : (<>
            {ordenable && <button className="icon-btn" disabled={primero} onClick={() => onMover(x.id, -1)} title="Antes" aria-label="Subir">↑</button>}
            {ordenable && <button className="icon-btn" disabled={ultimo} onClick={() => onMover(x.id, 1)} title="Después" aria-label="Bajar">↓</button>}
            <button className="icon-btn" onClick={() => setHora(hora ? null : { fecha: x.fecha || manana, hora: x.hora || '12:00' })} title="Elegir día y hora" aria-label="Elegir día y hora">🕒</button>
            <button className="icon-btn" onClick={() => onQuitar(x.id)} title="A residuos" aria-label="A residuos">✕</button>
          </>)}
        </span>
        </span>
        {x.motivo && <small className="t-dim">{x.vuelve ? <>Ya vuelve: <b>{diaCorto(x.vuelve.fecha)} {x.vuelve.hora}</b>{x.vuelve.version ? ` (${x.vuelve.version})` : ''}</> : x.motivo}</small>}
        {hora && (
          <span className="rot-item-hora">
            <input className="campo" type="date" value={hora.fecha} onChange={(e) => setHora({ ...hora, fecha: e.target.value })} />
            <input className="campo" type="time" value={hora.hora} onChange={(e) => setHora({ ...hora, hora: e.target.value })} />
            <button className="chip on" onClick={() => guardar(hora)}>Guardar</button>
            {x.fecha && <button className="chip" onClick={() => guardar({ fecha: null, hora: null })} title="Que la ponga el Engine">Sin hora</button>}
            <button className="chip" onClick={() => setHora(null)}>✕</button>
          </span>
        )}
      </div>
    </div>
  );
}

function Ajustes({ a, hacer }) {
  const [f, setF] = useState(a);
  useEffect(() => { setF(a); }, [JSON.stringify(a)]);
  const cambiado = JSON.stringify(f) !== JSON.stringify(a);
  const guardar = () => hacer(() => api('/api/rotacion/ajustes', { method: 'PUT', body: f }), 'Guardado.');
  return (
    <div className="panel panel-pad">
      <div className="panel-head"><span className="label">Ajustes</span>{cambiado && <span className="motor-fila"><small className="motor-err">Cambios sin guardar</small><button className="btn" onClick={guardar}>Guardar</button></span>}</div>
      <div className="rot-ajustes">
        <label className="lab-campo"><span className="label">Al día</span><input className="campo" type="number" min={1} max={50} value={f.porDia} onChange={(e) => setF({ ...f, porDia: Number(e.target.value) })} /></label>
        <label className="lab-campo"><span className="label">Desde</span><input className="campo" type="time" value={f.desde} onChange={(e) => setF({ ...f, desde: e.target.value })} /></label>
        <label className="lab-campo"><span className="label">Hasta</span><input className="campo" type="time" value={f.hasta} onChange={(e) => setF({ ...f, hasta: e.target.value })} /></label>
        <label className="lab-campo"><span className="label">Días por delante</span><input className="campo" type="number" min={1} max={30} value={f.porDelante ?? 7} onChange={(e) => setF({ ...f, porDelante: Number(e.target.value) })} /></label>
        <label className="lab-campo"><span className="label">Programar cada día a las</span><input className="campo" type="time" value={f.ingesta} onChange={(e) => setF({ ...f, ingesta: e.target.value })} /></label>
        <label className="lab-campo lab-ancho"><span className="label">Revisiones del día (llenan los contenedores)</span><input className="campo" placeholder="12:00, 17:00, 23:00" value={f.revisiones ?? ''} onChange={(e) => setF({ ...f, revisiones: e.target.value })} /></label>
        <label className="lab-campo lab-ancho"><span className="label">Objetivo del mes (0 = {f.porDia} al día × los días del mes)</span><input className="campo" type="number" min={0} max={5000} value={f.objetivoMes || 0} onChange={(e) => setF({ ...f, objetivoMes: Number(e.target.value) })} /></label>
      </div>
      <label className="lab-check rot-aprender"><input type="checkbox" checked={f.aprender !== false} onChange={(e) => setF({ ...f, aprender: e.target.checked })} /><span><b>Aprender de los resultados</b><small className="t-dim">Repite delante lo que más se ve, deja descansar lo flojo y pone lo mejor a las mejores horas. Apagado, se republica todo cada día.</small></span></label>
      <small className="t-dim">Sin tipos: todo lo que entra en el fondo (las stories de cada noche y lo que añades) sale tal cual. Las fotos salen como un vídeo de {a.segundosFoto || 7} s con un audio de tu banco; los vídeos, con su sonido (si no tienen, con uno del banco). JARVIS escribe cada caption mirando la foto o el vídeo.</small>
      <label className="lab-campo lab-ancho"><span className="label">Cierre del caption (va igual en todas)</span>
        <textarea className="campo" rows={6} maxLength={2000} value={f.cierre} onChange={(e) => setF({ ...f, cierre: e.target.value })} placeholder="Si no me conoces, soy … · Comenta «PALABRA» y te lo envío👇" />
      </label>
      {cambiado && <div className="motor-fila"><button className="btn" onClick={guardar}>Guardar</button><button className="btn btn-sec" onClick={() => setF(a)}>Deshacer</button></div>}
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
  const nombre = nivel ? NIVELES[nivel] : { revisar: 'Por decidir', foto: 'Fotos', video: 'Vídeos', cliente: 'Clientes hablando', otros: 'Lo demás', sintipo: 'Sin tipo', ...Object.fromEntries(Object.entries(TIPOS).map(([k, t]) => [k, t.largo])) }[tipo] || 'Todo';
  const items = lista?.fondo || [];
  const revisar = tipo === 'revisar';
  const eliminar = (ids) => window.confirm(ids.length === 1 ? '¿Eliminarla? Se borra de la biblioteca y no se vuelve a traer.' : `¿Eliminar las ${ids.length}? Se borran de la biblioteca y no se vuelven a traer.`) && hacer(() => api('/api/rotacion/fondo/eliminar', { method: 'POST', body: { ids } }));
  const meter = (ids) => hacer(() => api('/api/rotacion/fondo/meter', { method: 'POST', body: { ids } }));
  // Selección de varias: las acciones van una a una (lo de una versión del Laboratorio vale para todo su vídeo)
  const [sel, setSel] = useState([]);
  const [haciendo, setHaciendo] = useState(null);
  const vivos = new Set(items.map((x) => x.id));
  const marcadas = sel.filter((id) => vivos.has(id));
  const todas = items.length > 0 && items.every((x) => marcadas.includes(x.id));
  const alternarSel = (id) => setSel((l) => (l.includes(id) ? l.filter((y) => y !== id) : [...l, id]));
  const aVarias = async (texto, fn, confirmar = null) => {
    if (!marcadas.length || (confirmar && !window.confirm(confirmar))) return;
    setError(null);
    const fallos = [];
    for (let k = 0; k < marcadas.length; k++) {
      setHaciendo(`${texto} ${k + 1} de ${marcadas.length}…`);
      try { await fn(marcadas[k]); } catch (e) { fallos.push(e.message); }
    }
    setHaciendo(null);
    if (fallos.length) setError(`${fallos.length} no se han podido cambiar: ${fallos[0]}`);
    setSel([]);
    recargar();
  };
  const patch = (body) => (id) => api(`/api/rotacion/fondo/${id}`, { method: 'PATCH', body });
  const enBloque = async (texto, fn, confirmar = null) => {
    if (!marcadas.length || (confirmar && !window.confirm(confirmar))) return;
    setError(null); setHaciendo(`${texto}…`);
    try { await fn(marcadas); setSel([]); } catch (e) { setError(e.message); }
    setHaciendo(null); recargar();
  };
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
      {!revisar && items.length > 0 && (
        <div className="rot-sel">
          <label className="rot-sel-todas"><input type="checkbox" checked={todas} onChange={() => setSel(todas ? [] : items.map((x) => x.id))} />{marcadas.length ? `${marcadas.length} seleccionadas` : 'Seleccionar todas'}</label>
          {haciendo ? <small className="t-dim">{haciendo}</small> : marcadas.length > 0 && (
            <div className="motor-fila">
              <button className="chip" onClick={() => aVarias('Pausando', patch({ activa: false }))}>Pausar</button>
              <button className="chip" onClick={() => aVarias('Reactivando', patch({ activa: true }))}>Reactivar</button>
              <button className="chip" title="Las mete en su contenedor del día para que se programen esta noche" onClick={() => enBloque('Metiendo', (ids) => api('/api/rotacion/cajas/meter', { method: 'POST', body: { ids } }))}><Icon name="plus" />Al contenedor</button>
              <select className="chip" value="" onChange={(e) => { const t = e.target.value; e.target.value = ''; if (t) aVarias('Cambiando el tipo', patch({ tipo: t })); }}>
                <option value="">Cambiar tipo…</option>
                {Object.entries(TIPOS).map(([k, t]) => <option key={k} value={k}>{t.largo}</option>)}
              </select>
              <button className="chip" onClick={() => aVarias('Marcando', patch({ cliente: true }))}>Cliente hablando ✓</button>
              <button className="chip" onClick={() => aVarias('Marcando', patch({ cliente: false }))}>No es cliente</button>
              <button className="chip" title="El mismo nombre = la misma persona (los testimonios van por turnos de cliente)" onClick={() => { const n = window.prompt('¿Quién es el cliente en todas las seleccionadas? (nombre y apellido; vacío si no se sabe)', ''); if (n !== null) aVarias('Poniendo el nombre', patch({ cliente: true, persona: n })); }}>Poner nombre…</button>
              <button className="chip" onClick={() => aVarias('Sacando', (id) => api(`/api/rotacion/fondo/${id}`, { method: 'DELETE' }), `¿Sacar las ${marcadas.length} del Engine? (Siguen en la biblioteca.)`)}><Icon name="x" />Sacar</button>
              <button className="chip" onClick={() => enBloque('Eliminando', (ids) => api('/api/rotacion/fondo/eliminar', { method: 'POST', body: { ids } }), `¿Eliminar las ${marcadas.length}? Se borran de la biblioteca y no se vuelven a traer.`)}><Icon name="trash" />Eliminar</button>
              <button className="chip" onClick={() => setSel([])}>Quitar selección</button>
            </div>
          )}
        </div>
      )}
      {!lista ? <div className="vacio">Cargando…</div> : !items.length ? <div className="vacio">No hay nada aquí.</div> : (
        <div className="rot-fondo">
          {items.map((x) => (
            <div key={x.id} className={`rot-ficha${x.activa || revisar ? '' : ' apagada'}${marcadas.includes(x.id) ? ' marcada' : ''}`}>
              {!revisar && <label className="rot-ficha-sel" title="Seleccionar"><input type="checkbox" checked={marcadas.includes(x.id)} onChange={() => alternarSel(x.id)} /></label>}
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
                {x.activa && <button className="chip" title="Lo mete en su contenedor del día para que se programe esta noche" onClick={() => hacer(() => api('/api/rotacion/cajas/meter', { method: 'POST', body: { ids: [x.id] } }))}><Icon name="plus" />Al contenedor</button>}
                <select className="chip" value={x.contenido || ''} title={x.categoria_fija ? 'Lo has dicho tú' : x.contenido ? 'Lo ha puesto JARVIS: cámbialo si se ha equivocado' : 'JARVIS aún no lo ha mirado'} onChange={(e) => e.target.value && hacer(() => api(`/api/rotacion/fondo/${x.id}`, { method: 'PATCH', body: { tipo: e.target.value } }))}>
                  {!x.contenido && <option value="">Tipo: sin mirar</option>}
                  {Object.entries(TIPOS).map(([k, t]) => <option key={k} value={k}>{t.largo}</option>)}
                </select>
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
