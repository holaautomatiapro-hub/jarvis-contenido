import { useEffect, useRef, useState } from 'react';
import Icon from '../../components/Icon.jsx';
import ChatJarvis from '../../components/ChatJarvis.jsx';
import { api } from '../../lib/api.js';
import { avanceDiseno } from '../../lib/avance.js';

// El detalle de un diseño (carrusel, stories o creativo de anuncio) hecho con tu sistema de diseño: se ve, se revisa
// y se exporta a la biblioteca. Lo usa Meta Ads → Creativos (la sección Diseño de Laboratorio se ha quitado).

const NOMBRE_FORMATO = { carrusel: 'Carrusel', story: 'Stories' };
export { avanceDiseno };
const mmss = (ms) => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
function useAhora() {
  const [ahora, setAhora] = useState(Date.now);
  useEffect(() => { const i = setInterval(() => setAhora(Date.now()), 1000); return () => clearInterval(i); }, []);
  return ahora;
}

function ProgresoDiseno({ t }) {
  const ahora = useAhora();
  const [parando, setParando] = useState(false);
  const detener = async () => {
    if (!window.confirm('¿Parar a Claude? Lo que ya haya guardado se queda y puedes pulsar Rediseñar después.')) return;
    setParando(true);
    try { await api('/api/jarvis/cancelar', { method: 'POST', body: { conversacion: t.conversacion } }); } catch { setParando(false); }
  };
  const { pct, pasado, queda, quieto } = avanceDiseno(t, ahora);
  // Al escribir las diapositivas, Claude las manda todas de una vez: puede pasar un rato sin dar señales
  const paciencia = t.paso === 'escribiendo' ? 6 * 60_000 : 3 * 60_000;
  return (
    <div className="diseno-progreso trabajando">
      <div className="diseno-progreso-cab"><b>{t.texto}…</b><span>{pct}% <button type="button" className="link-btn peligro" onClick={detener} disabled={parando}>{parando ? 'Parando…' : 'Parar'}</button></span></div>
      <div className="bar"><span style={{ width: `${pct}%`, background: 'var(--accent-2)' }} /></div>
      <div className="diseno-progreso-pie">
        <span>Lleva {mmss(pasado)}</span>
        <span>{queda > 60_000 ? `Quedan unos ${Math.round(queda / 60_000)} min` : queda > 0 ? 'Le queda menos de un minuto' : 'Tarda más de lo normal, pero sigue'}</span>
        <span className={quieto > paciencia ? 't-mal' : ''}>
          <span className={`punto-vivo${quieto > paciencia ? ' parado' : ''}`} />
          {quieto < 15_000 ? `Trabajando${t.herramienta ? ` (${t.herramienta})` : ''}` : `Última señal hace ${mmss(quieto)}`}
        </span>
      </div>
      {quieto > paciencia
        ? <div className="ayuda">Lleva un rato sin dar señales. Si en unos minutos sigue igual, pulsa <b>Parar</b> y luego <b>Rediseñar</b>.</div>
        : t.paso === 'escribiendo' && quieto > 30_000 && <div className="ayuda">Está escribiendo todas las diapositivas de una vez: es normal que pase un par de minutos sin señales.</div>}
    </div>
  );
}

export function DetalleDiseno({ d, kit, piezas, ig, progreso, onVisor, onAbrir, onProgramar, onAviso, onBorrado, recargar }) {
  const [ocupado, setOcupado] = useState('');
  const plantilla = kit?.plantillas.find((p) => p.id === d.plantilla);
  const anuncio = d.uso === 'anuncio';
  const trabajando = ['generando', 'renderizando', 'exportando'].includes(d.estado);
  const exportadas = (d.exportado?.piezas || []).map((id) => piezas.find((p) => p.id === id)).filter(Boolean);
  const archivosVisor = d.previas.map((url, i) => ({ url, mime: 'image/jpeg', nombre: `${d.titulo} · ${i + 1}` }));

  const accion = async (nombre, fn) => {
    setOcupado(nombre); onAviso('');
    try { await fn(); recargar(); } catch (e) { onAviso(e.message); }
    setOcupado('');
  };
  // Tiene diapositivas pero no vistas previas (el dibujo falló en su momento): se vuelven a dibujar al abrirlo, una vez
  const sinPrevias = d.diapositivas > 0 && !d.previas.length && !trabajando;
  const redibujar = () => accion('redibujar', () => api(`/api/disenos/${d.id}/redibujar`, { method: 'POST' }));
  const intentado = useRef(new Set());
  useEffect(() => {
    if (sinPrevias && !d.error && !intentado.current.has(d.id)) { intentado.current.add(d.id); redibujar(); }
  }, [d.id, sinPrevias]); // eslint-disable-line react-hooks/exhaustive-deps
  // Diapositivas marcadas para volver a exportar solo esas (si no hay ninguna, solo las que han cambiado)
  const [marcadas, setMarcadas] = useState([]);
  useEffect(() => setMarcadas([]), [d.id]);
  const marcar = (n) => setMarcadas((l) => (l.includes(n) ? l.filter((x) => x !== n) : [...l, n].sort((a, b) => a - b)));
  // Qué se exportará en ese formato: null = todas; [] = nada ha cambiado
  const queExporta = (tipo) => {
    if (d.exportado?.tipo !== tipo || !Array.isArray(d.cambiadas)) return null;
    return marcadas.length ? marcadas : d.cambiadas;
  };
  const exportar = (tipo) => {
    const que = queExporta(tipo);
    if (que && !que.length) {
      if (!window.confirm('No ha cambiado nada desde la última exportación. ¿Volver a exportarlo todo?')) return;
      return accion(tipo, () => api(`/api/disenos/${d.id}/exportar`, { method: 'POST', body: { tipo, todo: true } }));
    }
    return accion(tipo, async () => { await api(`/api/disenos/${d.id}/exportar`, { method: 'POST', body: { tipo, solo: que || undefined } }); setMarcadas([]); });
  };
  const textoQue = (tipo) => {
    const que = queExporta(tipo);
    if (!que) return '';
    if (!que.length) return ' · todo de nuevo';
    return que.length === 1 ? ` · solo la ${que[0]}` : ` · ${que.length} diapositivas`;
  };
  const pedirCorreccion = () => accion('corregir', () => api('/api/jarvis/preguntar', { method: 'POST', body: { conversacion: 'diseno', texto: `[Diseño #${d.id}] Corrige estos avisos de la revisión y vuelve a guardar:\n${d.avisos.map((a) => `- Diapositiva ${a.diapositiva}: ${a.texto}`).join('\n')}` } }));
  const regenerar = () => {
    if (d.version && !window.confirm('Claude volverá a diseñarlo desde cero (el diseño actual se sustituye). ¿Seguir?')) return;
    accion('regenerar', () => api(`/api/disenos/${d.id}/generar`, { method: 'POST', body: {} }));
  };
  const borrar = () => {
    if (!window.confirm(`¿Borrar el diseño «${d.titulo}»? Lo que ya exportaste a la biblioteca se queda.`)) return;
    accion('borrar', async () => { await api(`/api/disenos/${d.id}`, { method: 'DELETE' }); onBorrado(); });
  };

  return (
    <div className="panel panel-pad diseno-detalle">
      <div className="panel-head">
        <div>
          <div className="label">{anuncio ? (d.formato === 'story' ? 'Anuncio · vídeo 9:16' : `Anuncio · imagen 4:5 · ${d.previas.length || '—'} variante${d.previas.length === 1 ? '' : 's'}`) : NOMBRE_FORMATO[d.formato]} · {plantilla?.nombre || d.plantilla}</div>
          <h2 className="diseno-titulo">{d.titulo}</h2>
        </div>
        <div className="diseno-acciones-cab">
          <button className="link-btn" onClick={regenerar} disabled={trabajando || Boolean(ocupado)}>Rediseñar</button>
          <button className="link-btn peligro" onClick={borrar} disabled={d.estado === 'exportando' || Boolean(ocupado)}>Borrar</button>
        </div>
      </div>

      {d.trabajo && ['generando', 'renderizando'].includes(d.estado) ? <ProgresoDiseno t={d.trabajo} /> : (
        <>
          {d.estado === 'generando' && <div className="aviso ig-aviso"><span className="cursor" />Claude está diseñando con tu sistema. Verás aquí cada versión en cuanto la guarde.</div>}
          {d.estado === 'renderizando' && <div className="aviso ig-aviso">Dibujando la vista previa…</div>}
        </>
      )}
      {d.estado === 'exportando' && (
        <div className="diseno-progreso"><span>Exportando a la biblioteca… {progreso ?? 0}%</span><div className="bar"><span style={{ width: `${progreso ?? 0}%`, background: 'var(--accent-2)' }} /></div></div>
      )}
      {d.error && <div className="caja-error">{d.error}</div>}

      {d.previas.length > 0 ? (
        <div className={`diseno-previas ${d.formato}`}>
          {d.previas.map((url, i) => (
            <div key={url} className={`diseno-previa-c${marcadas.includes(i + 1) ? ' marcada' : ''}`}>
              <button className="diseno-previa" onClick={() => onVisor({ archivos: archivosVisor, inicio: i })} title="Ver en grande">
                <img src={url} alt={anuncio ? `Variante ${i + 1}` : `Diapositiva ${i + 1}`} loading="lazy" />
                <span className="diseno-n">{i + 1}</span>
                {d.avisos.some((a) => a.diapositiva === i + 1) && <span className="diseno-alerta" title="Tiene avisos">!</span>}
                {d.cambiadas?.includes(i + 1) && <span className="diseno-cambiada" title="Ha cambiado desde la última exportación">cambiada</span>}
              </button>
              {d.exportado && (
                <button type="button" className="diseno-check" onClick={() => marcar(i + 1)} aria-pressed={marcadas.includes(i + 1)} title={marcadas.includes(i + 1) ? 'No volver a exportar esta' : 'Volver a exportar solo esta (y las que marques)'}>
                  {marcadas.includes(i + 1) ? '✓' : ''}
                </button>
              )}
            </div>
          ))}
        </div>
      ) : !trabajando && (d.diapositivas > 0
        ? <p className="ayuda">{ocupado === 'redibujar' ? `Dibujando sus ${d.diapositivas} diapositivas…` : <>Tiene {d.diapositivas} diapositivas, pero no se han podido dibujar las vistas previas. <button type="button" className="link-btn" onClick={redibujar} disabled={Boolean(ocupado)}>Volver a dibujarlas</button></>}</p>
        : <p className="ayuda">Este diseño aún no tiene diapositivas. Pulsa <b>Rediseñar</b> o pídeselo a Claude en el chat.</p>)}

      {d.avisos.length > 0 && (
        <div className="diseno-avisos">
          <div className="label">Revisión: {d.avisos.length} aviso{d.avisos.length === 1 ? '' : 's'}</div>
          <ul>{d.avisos.map((a, i) => <li key={i}><b>{a.diapositiva}</b> {a.texto}</li>)}</ul>
          <button className="btn btn-sec" onClick={pedirCorreccion} disabled={trabajando || Boolean(ocupado)}>Pedir a Claude que lo corrija</button>
        </div>
      )}
      {d.previas.length > 0 && !d.avisos.length && d.estado === 'listo' && <div className="aviso ok">Revisión sin avisos: todo cabe y nada se pisa.</div>}

      {d.caption && (
        <details className="diseno-caption" open={anuncio || undefined}>
          <summary>{anuncio ? 'Textos para Meta (texto principal, titular y descripción)' : 'Caption'}</summary>
          <p>{d.caption}</p>
        </details>
      )}

      {d.previas.length > 0 && (
        <div className="diseno-exportar">
          <div>
            <div className="label">Exportar a la biblioteca</div>
            <p className="ayuda">
              {d.exportado
                ? <>Solo se vuelven a exportar las diapositivas que han cambiado{d.cambiadas?.length ? ` (${d.cambiadas.length === 1 ? `la ${d.cambiadas[0]}` : d.cambiadas.join(', ')})` : ''} y se sustituyen en la biblioteca. Para elegir tú cuáles, márcalas con el ✓ de cada una.{marcadas.length > 0 && <> <button type="button" className="link-btn" onClick={() => setMarcadas([])}>Desmarcar</button>.</>}</>
                : <>{anuncio ? 'Será una pieza «Anuncio» con todas sus variantes y los textos para Meta, en la carpeta Anuncios de la biblioteca.' : d.formato === 'story' ? 'Cada story será una pieza, todas en una carpeta con el nombre del diseño.' : 'Será una pieza de tipo Carrusel con su caption, lista para programar.'}</>}
              {' '}El vídeo tarda unos 15 s por diapositiva.
            </p>
          </div>
          <div className="diseno-botones">
            <button className={`btn${anuncio && d.formato !== 'story' ? '' : ' btn-sec'}`} onClick={() => exportar('jpg')} disabled={trabajando || Boolean(ocupado)}><Icon name="doc" size={14} />Imágenes (JPG){textoQue('jpg')}</button>
            <button className={`btn${anuncio && d.formato !== 'story' ? ' btn-sec' : ''}`} onClick={() => exportar('mp4')} disabled={trabajando || Boolean(ocupado)}><Icon name="play" size={14} />Vídeo (MP4){textoQue('mp4')}</button>
          </div>
        </div>
      )}

      {exportadas.length > 0 && (
        <div className="diseno-exportado">
          <Icon name="checkCircle" size={16} color="var(--green)" />
          <span>En la biblioteca como {d.exportado.tipo === 'mp4' ? 'vídeo' : 'imágenes'}{exportadas.length > 1 ? ` (${exportadas.length} stories)` : ''}.</span>
          {exportadas.length === 1 && <>
            {!anuncio && <button className="link-btn" onClick={() => onProgramar(exportadas[0])}>Programar…</button>}
            <button className="link-btn" onClick={() => onAbrir(exportadas[0])}>{ig?.disponible ? 'Abrir y publicar' : 'Abrir'}</button>
          </>}
          {exportadas.length > 1 && <button className="link-btn" onClick={() => onAbrir(exportadas[0])}>Abrir la primera</button>}
        </div>
      )}
    </div>
  );
}
