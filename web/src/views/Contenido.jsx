import { useCallback, useEffect, useMemo, useState } from 'react';
import Icon from '../components/Icon.jsx';
import { api, useRecurso } from '../lib/api.js';
import { hoyIso } from '../lib/fechas.js';
import { useIr } from '../lib/ir.js';
import { Calendario } from './contenido/Vistas.jsx';
import { Biblioteca } from './contenido/Biblioteca.jsx';
import { EditorContenido, ProgramarContenido, Visor } from './contenido/Editor.jsx';
import { FichaReferencia, esReferencia } from './contenido/FichaReferencia.jsx';
import { LeadMagnetsBiblioteca } from './contenido/LeadMagnetsBiblioteca.jsx';
import ProgramarStories from './contenido/ProgramarStories.jsx';
import Rotacion from './contenido/Rotacion.jsx';
import ReelsPrueba from './contenido/ReelsPrueba.jsx';

// Contenido: el calendario y la biblioteca. Loop Engine: el mismo calendario, la publicación diaria (el contenido
// reciclado en bucle) y los reels de prueba.
const VISTAS_DE = {
  contenido: [
    { id: 'calendario', label: 'Calendario', icon: 'calendar' },
    { id: 'biblioteca', label: 'Biblioteca', icon: 'book' },
  ],
  loop: [
    { id: 'calendario', label: 'Calendario', icon: 'calendar' },
    { id: 'rotacion', label: 'Publicación diaria', icon: 'bolt' },
    { id: 'pruebas', label: 'Reels de prueba', icon: 'play' },
  ],
};
const vistaGuardada = (modo, VISTAS) => { try { const v = localStorage.getItem(`${modo}_vista`); return VISTAS.some((x) => x.id === v) ? v : VISTAS[modo === 'loop' ? 1 : 0].id; } catch { return 'calendario'; } };

export default function Contenido({ modo = 'contenido' }) {
  const VISTAS = VISTAS_DE[modo] || VISTAS_DE.contenido;
  const [data, recargar, errorCarga, setData] = useRecurso('/api/contenido', null);
  const [vista, setVistaEstado] = useState(() => vistaGuardada(modo, VISTAS));
  const [dia, setDia] = useState(hoyIso);
  const [editando, setEditando] = useState(null);
  const [programando, setProgramando] = useState(null);
  const [visor, setVisor] = useState(null);
  const [subiendoStories, setSubiendoStories] = useState(false);
  const [aviso, setAviso] = useState('');
  const [girando, setGirando] = useState(false);

  const setVista = (v) => { setVistaEstado(v); try { localStorage.setItem(`${modo}_vista`, v); } catch { /* sin localStorage */ } };
  const piezas = useMemo(() => data?.piezas || [], [data]);
  // Desde «Trabajando en…»: abrir la pieza (p. ej. la de la portada que se acaba de hacer)
  useIr((d) => {
    if (d.tab !== modo || !d.pieza) return d.tab === modo;
    const p = piezas.find((x) => x.id === d.pieza);
    if (!p) return false;
    setEditando(p);
    return true;
  });
  const carpetas = data?.carpetas || [];
  // Del Loop Engine: qué publicaciones son de clientes hablando y de quién
  const [marcas, recargarMarcas] = useRecurso('/api/rotacion/marcas', null);
  const marcaDe = useCallback((p) => {
    const m = String(p?.origen_ref || '').match(/^rotacion:(\d+)$/);
    const x = m && marcas?.porFondo?.[m[1]];
    return x ? { ...x, fondo: Number(m[1]) } : null;
  }, [marcas]);
  const cambiarMarca = async (p, cambios) => {
    const m = marcaDe(p);
    if (!m) return;
    try { await api(`/api/rotacion/fondo/${m.fondo}`, { method: 'PATCH', body: cambios }); recargarMarcas(); setAviso(''); }
    catch (e) { setAviso(`No se pudo guardar. ${e.message}`); }
  };
  // En el calendario, pasar de una publicación a otra (por fecha y hora) sin cerrar la ventana
  const enOrden = useMemo(() => piezas.filter((p) => p.fecha).sort((a, b) => a.fecha.localeCompare(b.fecha) || (a.hora || '').localeCompare(b.hora || '') || a.id - b.id), [piezas]);
  const navDe = (p) => {
    if (vista !== 'calendario' || !p?.id) return null;
    const i = enOrden.findIndex((x) => x.id === p.id);
    if (i < 0) return null;
    const delDia = enOrden.filter((x) => x.fecha === enOrden[i].fecha);
    const f = new Date(`${enOrden[i].fecha}T12:00:00`).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' });
    return { anterior: enOrden[i - 1] || null, siguiente: enOrden[i + 1] || null, texto: `${f} · ${delDia.findIndex((x) => x.id === p.id) + 1} de ${delDia.length}` };
  };
  // Biblioteca: lo que tiene archivos o ya está en marcha y aún no tiene día (también lo que estaba en reserva)
  const biblioteca = useMemo(() => piezas.filter((p) => !p.fecha && p.estado !== 'publicado' && (p.estado !== 'idea' || p.archivos.length)), [piezas]);
  const publicados = useMemo(() => piezas.filter((p) => p.estado === 'publicado' || p.ig_estado === 'publicado'), [piezas]);
  // Lo que se está publicando ahora, lo que falló y lo recién publicado (últimos 30 min)
  const enCurso = piezas.filter((p) => p.ig_estado === 'procesando');
  const fallidas = piezas.filter((p) => p.ig_estado === 'error');
  const recientes = piezas.filter((p) => p.ig_estado === 'publicado' && p.ig_publicado_en && Date.now() - new Date(p.ig_publicado_en).getTime() < 30 * 60000);
  const pasoDe = (p) => { try { return JSON.parse(p.ig_contenedor || '{}').paso || 'empezando…'; } catch { return 'empezando…'; } };

  // Volver a publicar: copia con los mismos archivos y caption, y se elige el día
  const republicar = useCallback(async (p) => {
    try { const copia = await api(`/api/piezas/${p.id}/duplicar`, { method: 'POST' }); setProgramando({ p: copia }); recargar(); }
    catch (e) { setAviso(`No se pudo copiar la pieza. ${e.message}`); }
  }, [recargar]);

  // Cambio optimista (estado o fecha): se ve al momento y, si falla, se deshace
  const mover = useCallback(async (p, cambios) => {
    setData((d) => ({ ...d, piezas: d.piezas.map((x) => (x.id === p.id ? { ...x, ...cambios } : x)) }));
    try { await api(`/api/piezas/${p.id}`, { method: 'PATCH', body: cambios }); setAviso(''); }
    catch (e) { setData((d) => ({ ...d, piezas: d.piezas.map((x) => (x.id === p.id ? p : x)) })); setAviso(`No se pudo guardar el cambio. ${e.message}`); }
  }, [setData]);

  const actualizar = () => { setGirando(true); recargar(); setTimeout(() => setGirando(false), 700); };
  const nuevo = (fecha = vista === 'calendario' ? dia : '') => setEditando({ fecha, estado: 'idea', archivos: [] });
  const abrirVisor = useCallback((archivos, inicio) => setVisor({ archivos, inicio }), []);

  return (
    <section className="contenido-vista">
      <div className="contenido-barra">
        <div className="seg seg-grande">
          {VISTAS.map((v) => (
            <button key={v.id} className={vista === v.id ? 'on' : ''} onClick={() => setVista(v.id)}>
              <Icon name={v.icon} />{v.label}{v.id === 'biblioteca' && biblioteca.length > 0 && <span className="seg-n">· {biblioteca.length}</span>}
            </button>
          ))}
        </div>
        <div className="cabecera-acciones">
          <button className="btn btn-sec" onClick={actualizar}><span className={girando ? 'girar' : ''}><Icon name="refresh" size={14} /></span><span className="hide-sm">Actualizar</span></button>
          <button className="btn btn-sec" onClick={() => setSubiendoStories(true)} title="Sube tus stories (fotos o vídeos) y prográmalas para que se publiquen solas en Instagram"><Icon name="calendar" size={14} /><span className="hide-sm">Subir stories</span></button>
          <button className="btn" onClick={() => nuevo()}><Icon name="plus" size={14} />Nuevo contenido</button>
        </div>
      </div>

      {(aviso || errorCarga) && <div className="aviso error">{aviso || `No se pudo cargar el contenido. ${errorCarga}`}</div>}
      {enCurso.map((p) => <div key={`c${p.id}`} className="aviso ig-aviso"><Icon name="instagram" size={14} />Publicando en Instagram «{p.titulo}»: {pasoDe(p)}</div>)}
      {data?.instagram?.caducada && <div className="aviso error ig-aviso"><Icon name="instagram" size={14} /><span>Meta ha cortado la conexión con Instagram: no se publicará nada hasta que la vuelvas a conectar.</span><a className="link-btn" href="#instagram">Volver a conectar</a></div>}
      {fallidas.map((p) => <div key={`e${p.id}`} className="aviso error ig-aviso"><Icon name="instagram" size={14} /><span>No se pudo publicar «{p.titulo}»: {p.ig_error}</span><button className="link-btn" onClick={() => setEditando(p)}>Abrir</button></div>)}
      {recientes.map((p) => <div key={`r${p.id}`} className="aviso ok ig-aviso"><Icon name="instagram" size={14} /><span>Publicado en Instagram: «{p.titulo}»</span>{p.ig_permalink && <a className="link-btn" href={p.ig_permalink} target="_blank" rel="noreferrer">Verlo ↗</a>}</div>)}

      {vista === 'calendario' && <Calendario piezas={piezas} marcaDe={marcaDe} versiones={data?.versiones || []} carpetas={carpetas} dia={dia} setDia={setDia} onAbrir={setEditando} onNuevo={nuevo} onMover={mover} onProgramar={(p, f) => setProgramando({ p, f })} />}
      {vista === 'biblioteca' && <Biblioteca piezas={biblioteca} publicados={publicados} carpetas={carpetas} onAbrir={setEditando} onProgramar={(p) => setProgramando({ p })} onRepublicar={republicar} recargar={recargar} />}
      {vista === 'biblioteca' && <LeadMagnetsBiblioteca />}
      {vista === 'rotacion' && <Rotacion />}
      {vista === 'pruebas' && <ReelsPrueba />}

      {editando && esReferencia(editando) && !editando.comoPieza && <FichaReferencia key={`ref-${editando.id}`} pieza={editando} onClose={() => { setEditando(null); recargar(); }} onGuardado={recargar} onEditar={() => setEditando({ ...editando, comoPieza: true })} />}
      {editando && (!esReferencia(editando) || editando.comoPieza) && <EditorContenido key={editando.id || `nuevo-${editando.padre_id || ''}`} pieza={editando} carpetas={carpetas} ig={data?.instagram} piezas={piezas} pilares={data?.pilares || []} onAbrir={setEditando} onDerivada={setEditando} onClose={() => setEditando(null)} onGuardado={recargar} onVisor={abrirVisor} onRepublicar={republicar} nav={navDe(editando)} marca={marcaDe(editando)} onMarca={(c) => cambiarMarca(editando, c)} />}
      {programando && <ProgramarContenido pieza={programando.p} fecha={programando.f} ig={data?.instagram} onClose={() => setProgramando(null)} onGuardado={recargar} />}
      {visor && <Visor archivos={visor.archivos} inicio={visor.inicio} onClose={() => setVisor(null)} />}
      {subiendoStories && <ProgramarStories ig={data?.instagram} titulo="Stories" onClose={() => setSubiendoStories(false)} onHecho={(n, conErrores) => { setAviso(''); recargar(); if (!conErrores) setSubiendoStories(false); }} />}
    </section>
  );
}
