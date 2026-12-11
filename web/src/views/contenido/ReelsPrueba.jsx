import { useMemo, useState } from 'react';
import Icon from '../../components/Icon.jsx';
import { api, useRecurso } from '../../lib/api.js';
import { Modal, urlMiniatura } from './comun.jsx';
import { FormPruebas, cuerpoPruebas, pruebasInicial } from '../laboratorio/MotorPiezas.jsx';

// Loop Engine → Reels de prueba: los que tienes en prueba (programados y publicados) con sus métricas, pasarlos al
// feed (desde la app de Instagram: Meta no deja hacerlo desde fuera), quitarlos o borrarlos, y elegir qué contenido
// mandar a prueba.

const num = (n) => (n == null ? '—' : Number(n) >= 10000 ? `${(Number(n) / 1000).toFixed(1).replace('.', ',')} mil` : Number(n).toLocaleString('es-ES'));
const diaHora = (f, h) => `${new Date(`${f}T12:00:00`).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' })}${h ? ` · ${h}` : ''}`;
const cuando = (iso) => new Date(iso).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

function estadoDe(x) {
  if (x.ig_estado === 'publicado') return { texto: `Publicado ${x.publicada ? cuando(x.publicada) : ''}`.trim(), clase: 'ok' };
  if (x.ig_estado === 'procesando') return { texto: 'Publicándose…', clase: '' };
  if (x.ig_estado === 'error') return { texto: `Error: ${x.ig_error || 'no se pudo publicar'}`, clase: 'mal' };
  if (x.fecha) return { texto: `Programado ${diaHora(x.fecha, x.hora)}`, clase: '' };
  return { texto: 'Sin fecha', clase: '' };
}

const ORDEN = [
  { id: 'recientes', nombre: 'Más recientes', f: () => 0 },
  { id: 'views', nombre: 'Más vistos', f: (a, b) => (b.metricas?.views ?? -1) - (a.metricas?.views ?? -1) },
  { id: 'alcance', nombre: 'Más alcance', f: (a, b) => (b.metricas?.alcance ?? -1) - (a.metricas?.alcance ?? -1) },
];

export default function ReelsPrueba() {
  const [d, recargar, error] = useRecurso('/api/pruebas', null);
  const [aviso, setAviso] = useState(null);
  const [orden, setOrden] = useState('recientes');
  const [filtro, setFiltro] = useState('todos');
  const [mandando, setMandando] = useState(false);
  const hacer = async (fn, ok) => {
    setAviso(null);
    try { const r = await fn(); if (ok) setAviso({ tipo: 'ok', texto: typeof ok === 'function' ? ok(r) : ok }); recargar(); return r; } catch (e) { setAviso({ tipo: 'error', texto: e.message }); return null; }
  };
  const lista = useMemo(() => {
    const l = (d?.enPrueba || []).filter((x) => filtro === 'todos' || (filtro === 'publicados' ? x.ig_estado === 'publicado' : x.ig_estado !== 'publicado'));
    const o = ORDEN.find((x) => x.id === orden);
    return orden === 'recientes' ? l : [...l].sort(o.f);
  }, [d, orden, filtro]);
  if (!d) return <div className="panel panel-pad vacio">{error ? `No se han podido cargar los reels de prueba: ${error}` : 'Cargando…'}</div>;
  const publicados = d.enPrueba.filter((x) => x.ig_estado === 'publicado').length;
  const programados = d.enPrueba.length - publicados;

  const eliminar = (x) => {
    const pub = x.ig_estado === 'publicado';
    if (!window.confirm(pub ? `¿Borrar «${x.titulo}» de Instagram? No se puede deshacer. El vídeo vuelve a la biblioteca, sin fecha.` : `¿Quitar «${x.titulo}» de la programación? Vuelve a la biblioteca, sin fecha.`)) return;
    hacer(() => (pub ? api(`/api/pruebas/${x.id}`, { method: 'DELETE' }) : api(`/api/pruebas/${x.id}/quitar`, { method: 'POST' })), pub ? 'Borrado de Instagram.' : 'Quitado de la programación.');
  };

  return (
    <div className="pr">
      <div className="panel panel-pad pr-cabecera">
        <div className="rot-cifras">
          <div><b>{publicados || '—'}</b><span>publicados en prueba</span></div>
          <div><b>{programados || '—'}</b><span>programados</span></div>
          <div><b>{d.disponibles.length || '—'}</b><span>vídeos que puedes mandar</span></div>
        </div>
        <button className="btn" disabled={!d.disponibles.length} onClick={() => setMandando(true)}><Icon name="plus" size={14} />Mandar a prueba</button>
      </div>
      {aviso && <div className={`aviso ${aviso.tipo}`}>{aviso.texto}</div>}
      <div className="me-fila pr-filtros">
        {[['todos', 'Todos'], ['publicados', 'Publicados'], ['programados', 'Programados']].map(([id, n]) => <button key={id} className={`chip${filtro === id ? ' on' : ''}`} onClick={() => setFiltro(id)}>{n}</button>)}
        <span className="pr-sep" />
        {ORDEN.map((o) => <button key={o.id} className={`chip${orden === o.id ? ' on' : ''}`} onClick={() => setOrden(o.id)}>{o.nombre}</button>)}
      </div>
      {!lista.length ? (
        <div className="panel panel-pad vacio">{d.enPrueba.length ? 'Nada con este filtro.' : 'Aún no tienes reels de prueba. Pulsa «Mandar a prueba» o compártelos desde el Laboratorio.'}</div>
      ) : (
        <div className="pr-lista">
          {lista.map((x) => {
            const e = estadoDe(x);
            const m = x.metricas;
            const pub = x.ig_estado === 'publicado';
            return (
              <div key={x.id} className="panel pr-item">
                <div className="pr-video">{x.archivo ? <video src={x.archivo.url} poster={urlMiniatura(x.archivo) || undefined} preload="none" controls playsInline /> : <Icon name="play" />}</div>
                <div className="pr-cuerpo">
                  <b className="pr-titulo" title={x.titulo}>{x.titulo}</b>
                  <small className={`motor-estado ${e.clase === 'ok' ? 'aprobada' : ''}${e.clase === 'mal' ? ' mal' : ''}`}>{e.texto}</small>
                  <small className="t-dim">{x.prueba === 'automatica' ? 'Pasa al feed solo si funciona (Instagram)' : 'Lo pasas tú al feed'}{x.enEngine ? ' · también en el Loop Engine' : ''}</small>
                  {pub && (m ? (
                    <div className="pr-metricas">
                      <span><b>{num(m.views)}</b>visualizaciones</span>
                      <span><b>{num(m.alcance)}</b>alcance</span>
                      <span><b>{num(m.likes)}</b>me gusta</span>
                      <span><b>{num(m.comentarios)}</b>comentarios</span>
                      <span><b>{num(m.compartidos)}</b>compartidos</span>
                      <span><b>{num(m.guardados)}</b>guardados</span>
                      {m.ver_medio_ms != null && <span><b>{(m.ver_medio_ms / 1000).toFixed(1).replace('.', ',')} s</b>de media</span>}
                    </div>
                  ) : <small className="t-dim">Sin métricas aún: llegan con la siguiente sincronización de Instagram.</small>)}
                  <div className="motor-fila">
                    {pub && x.prueba !== 'automatica' && x.enlace && <a className="btn" href={x.enlace} target="_blank" rel="noreferrer" title="Meta no deja pasarlo al feed desde fuera de Instagram: se abre el reel y, en la app, lo compartes con tus seguidores">Pasar al feed ↗</a>}
                    {pub && x.enlace && x.prueba === 'automatica' && <a className="btn btn-sec" href={x.enlace} target="_blank" rel="noreferrer">Verlo ↗</a>}
                    {x.ig_estado !== 'procesando' && <button className="btn btn-sec" onClick={() => eliminar(x)}><Icon name="trash" size={14} />{pub ? 'Eliminar' : 'Quitar'}</button>}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
      {mandando && <Mandar d={d} cerrar={() => setMandando(false)} hacer={hacer} />}
    </div>
  );
}

// Elegir qué contenido mandar a prueba (vídeos sin publicar ni programar) y cuándo
function Mandar({ d, cerrar, hacer }) {
  const [elegidos, setElegidos] = useState([]);
  const [buscar, setBuscar] = useState('');
  const [o, setO] = useState(() => pruebasInicial(d.cola));
  const vis = d.disponibles.filter((x) => !buscar.trim() || `${x.titulo} ${x.carpeta || ''}`.toLowerCase().includes(buscar.trim().toLowerCase()));
  const marcar = (id) => setElegidos((l) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id]));
  const enviar = async () => {
    const r = await hacer(() => api('/api/pruebas/programar', { method: 'POST', body: { piezas: elegidos, ...cuerpoPruebas(o, d.cola) } }),
      (x) => x?.aviso || (x.ahora ? `${x.n} reels de prueba publicándose en Instagram, uno detrás de otro.` : `${x.n} reels de prueba programados${x.desde ? ` del ${x.desde.slice(8)}/${x.desde.slice(5, 7)} al ${x.hasta.slice(8)}/${x.hasta.slice(5, 7)}` : ''}.`));
    if (r) cerrar();
  };
  return (
    <Modal titulo="Mandar a prueba" onClose={cerrar} ancho={980}>
      <div className="pr-mandar">
        <div className="me-fila">
          <input className="campo" placeholder="Buscar por título o carpeta" value={buscar} onChange={(e) => setBuscar(e.target.value)} />
          <button type="button" className="link-btn" onClick={() => setElegidos(elegidos.length ? [] : vis.map((x) => x.id))}>{elegidos.length ? 'Ninguno' : 'Todos'}</button>
        </div>
        <small className="t-dim">Salen en el orden en que los marques. {elegidos.length} elegido{elegidos.length === 1 ? '' : 's'}.</small>
        <div className="mp-elegir pr-elegir">
          {vis.map((x) => (
            <label key={x.id} className={`mp-elegible${elegidos.includes(x.id) ? ' on' : ''}`}>
              <input type="checkbox" checked={elegidos.includes(x.id)} onChange={() => marcar(x.id)} />
              {urlMiniatura(x.archivo) ? <img src={urlMiniatura(x.archivo)} alt="" loading="lazy" /> : <span className="mp-elegible-sin"><Icon name="play" size={12} /></span>}
              <span>
                <b>{elegidos.includes(x.id) ? `${elegidos.indexOf(x.id) + 1}. ` : ''}{x.titulo}</b>
                <small>{[x.carpeta, x.laboratorio && 'Laboratorio', x.porRevisar && 'por revisar', x.enEngine && 'en el Loop Engine'].filter(Boolean).join(' · ')}</small>
              </span>
            </label>
          ))}
          {!vis.length && <small className="t-dim">No hay vídeos sin publicar ni programar{buscar ? ' con ese nombre' : ''}.</small>}
        </div>
        <FormPruebas o={o} setO={setO} cola={d.cola} ig={d.instagram} />
        <div className="motor-fila">
          <button className="btn btn-sec" onClick={cerrar}>Cancelar</button>
          <button className="btn" disabled={!elegidos.length} onClick={enviar}><Icon name="check" size={14} />{o.cuando === 'ahora' ? `Publicar ${elegidos.length} ahora` : `Programar ${elegidos.length}`}</button>
        </div>
      </div>
    </Modal>
  );
}
