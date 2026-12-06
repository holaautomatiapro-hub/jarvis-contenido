import { useEffect, useMemo, useState } from 'react';
import Icon from '../../components/Icon.jsx';
import { LIMPIEZA, esMuletilla, huecosLimpieza, sugerirQuitar } from '../../lib/estiloReel.js';

// La transcripción del vídeo entero en el paso de los subtítulos: corriges el texto (sale así en los subtítulos) y
// quitas del vídeo las muletillas, los arranques en falso y los silencios largos. Se guarda en la grabación y se aplica
// a todos los vídeos que se monten después (el servidor corta lo mismo: huecosLimpieza en web/src/lib/estiloReel.js).

const mmss = (s) => { const n = Math.max(0, Math.round(Number(s) || 0)); return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`; };
const seg = (x) => `${(Math.round(x * 10) / 10).toString().replace('.', ',')} s`;
const rango = (sel) => (sel ? Array.from({ length: sel[1] - sel[0] + 1 }, (_, k) => sel[0] + k) : []);

export function Transcripcion({ p, palabras, cambiar, escuchar }) {
  const l = p.limpieza || { quitadas: [], silencios: false, pausa: LIMPIEZA.pausa };
  const q = useMemo(() => new Set(l.quitadas), [l.quitadas.join(',')]);
  const sugeridas = useMemo(() => sugerirQuitar(palabras || []), [palabras]);
  const faltan = sugeridas.filter((i) => !q.has(i));
  const [sel, setSel] = useState(null); // [primera, última]
  const [ancla, setAncla] = useState(null);
  const [editando, setEditando] = useState(false);
  const [texto, setTexto] = useState('');
  useEffect(() => { setEditando(false); }, [p.palabrasClave]);

  if (!palabras) return <div className="vacio">Cargando la transcripción…</div>;
  if (!palabras.length) return <div className="vacio">Transcribe el vídeo para ver aquí lo que dices.</div>;

  const total = Math.max(p.clips?.[0]?.duracion || 0, palabras[palabras.length - 1][1]);
  const huecos = huecosLimpieza(palabras, l, total);
  const cortado = huecos.reduce((s, [a, b]) => s + (Math.min(b, total) - a), 0);
  const editadas = palabras.filter((w) => w[3] !== undefined).length;
  const guardar = (o) => cambiar({ limpieza: o });

  const tocar = (i, ev) => {
    setEditando(false);
    if (ev.shiftKey && ancla !== null) setSel([Math.min(ancla, i), Math.max(ancla, i)]);
    else { setAncla(i); setSel(sel && sel[0] === i && sel[1] === i ? null : [i, i]); }
  };
  const elegidas = rango(sel);
  const enSel = (i) => sel && i >= sel[0] && i <= sel[1];
  const todasFuera = elegidas.length > 0 && elegidas.every((i) => q.has(i));
  const textoSel = elegidas.map((i) => palabras[i][2]).filter(Boolean).join(' ');
  const conOriginal = elegidas.filter((i) => palabras[i][3] !== undefined);
  const quitarSel = () => guardar({ quitadas: todasFuera ? l.quitadas.filter((i) => !enSel(i)) : [...l.quitadas, ...elegidas] });
  const empezar = () => { setTexto(textoSel); setEditando(true); };
  // Si escribes tantas palabras como había, cada una va a su sitio (el karaoke sigue al tiempo de cada una); si no, todo
  // el texto va en la primera y las demás se quedan sin texto (se oyen, pero no salen en los subtítulos)
  const corregir = async () => {
    const nuevas = texto.trim().split(/\s+/).filter(Boolean);
    const o = {};
    elegidas.forEach((i, k) => { o[i] = nuevas.length === elegidas.length ? nuevas[k] : k === 0 ? nuevas.join(' ') : ''; });
    if (await cambiar({ textos: o })) setEditando(false);
  };
  const restaurar = () => cambiar({ textos: Object.fromEntries(conOriginal.map((i) => [i, palabras[i][3]])) });

  return (
    <div className="mt">
      <div className="mt-barra">
        <button type="button" className="btn btn-sec" disabled={!faltan.length} onClick={() => guardar({ quitadas: [...l.quitadas, ...faltan] })} title="«eh», «em», «mmm» y la primera de dos palabras repetidas seguidas">
          <Icon name="sparkle" size={14} />Quitar muletillas{faltan.length ? ` (${faltan.length})` : ''}
        </button>
        <label className="lab-check mt-check"><input type="checkbox" checked={l.silencios} onChange={(ev) => guardar({ silencios: ev.target.checked })} />Quitar los silencios de más de</label>
        <select className="campo mt-pausa-sel" value={String(l.pausa)} onChange={(ev) => guardar({ pausa: Number(ev.target.value), silencios: true })} aria-label="Silencios de más de">
          {[...new Set([...LIMPIEZA.pausas, l.pausa])].sort((a, b) => a - b).map((x) => <option key={x} value={String(x)}>{seg(x)}</option>)}
        </select>
        {(l.quitadas.length > 0 || l.silencios) && <button type="button" className="chip" onClick={() => guardar({ quitadas: [], silencios: false })}><Icon name="refresh" />Volver a ponerlo todo</button>}
        {editadas > 0 && <button type="button" className="chip" onClick={() => window.confirm(`¿Volver al texto original en las ${editadas} palabras que has corregido?`) && cambiar({ restaurarTextos: true })}>Texto original</button>}
      </div>
      <small className="t-dim mt-resumen">
        {cortado > 0.05
          ? <>Se quitan {l.quitadas.length} {l.quitadas.length === 1 ? 'palabra' : 'palabras'}{l.silencios ? ` y los silencios de más de ${seg(l.pausa)}` : ''}: el vídeo pasa de <b>{mmss(total)}</b> a <b>{mmss(total - cortado)}</b> ({seg(cortado)} menos).</>
          : <>Toca una palabra para escucharla, corregirla o quitarla del vídeo; con Mayús elegirás varias seguidas. Doble clic para corregir.</>}
        {editadas > 0 && <> {editadas} {editadas === 1 ? 'palabra corregida' : 'palabras corregidas'}.</>}
      </small>

      {sel && (
        <div className="mt-sel">
          <span className="mt-cita">«{textoSel || '…'}»<small className="t-dim"> {mmss(palabras[sel[0]][0])}</small></span>
          {editando ? (
            <div className="mt-editar">
              <input className="campo" autoFocus value={texto} maxLength={200} onChange={(ev) => setTexto(ev.target.value)} onKeyDown={(ev) => { if (ev.key === 'Enter') corregir(); if (ev.key === 'Escape') setEditando(false); }} placeholder="Déjalo vacío para que no salga en los subtítulos" />
              <button type="button" className="btn" onClick={corregir}>Guardar</button>
              <button type="button" className="btn btn-sec" onClick={() => setEditando(false)}>Cancelar</button>
            </div>
          ) : (
            <div className="mt-acciones">
              <button type="button" className="chip" onClick={() => escuchar(Math.max(0, palabras[sel[0]][0] - 0.15), palabras[sel[1]][1] + 0.25)}><Icon name="play" />Escuchar</button>
              <button type="button" className="chip" onClick={empezar}><Icon name="pen" />Corregir el texto</button>
              <button type="button" className={`chip${todasFuera ? ' on' : ''}`} onClick={quitarSel}><Icon name={todasFuera ? 'refresh' : 'trash'} />{todasFuera ? 'Volver a ponerlo' : 'Quitar del vídeo'}</button>
              {conOriginal.length > 0 && <button type="button" className="chip" onClick={restaurar} title={conOriginal.map((i) => palabras[i][3]).join(' ')}>Texto original</button>}
              <button type="button" className="icon-btn" onClick={() => setSel(null)} title="Cerrar"><Icon name="x" size={14} /></button>
            </div>
          )}
        </div>
      )}

      <div className="mp-transcripcion mt-texto">
        {palabras.map((w, i) => {
          const hueco = i > 0 ? w[0] - palabras[i - 1][1] : 0;
          const fuera = q.has(i);
          const cls = ['mp-pal', 'mt-pal', fuera && 'fuera', !fuera && esMuletilla(w[2]) && 'muletilla', w[3] !== undefined && 'editada', !w[2] && 'vacia', enSel(i) && 'sel'].filter(Boolean).join(' ');
          return (
            <span key={i}>
              {hueco >= 0.5 && <span className={`mt-pausa${l.silencios && hueco > l.pausa ? ' fuera' : ''}`} title={l.silencios && hueco > l.pausa ? 'Este silencio se quita' : 'Silencio'}>{seg(hueco)}</span>}
              <span className={cls} title={`${mmss(w[0])}${w[3] !== undefined ? ` · antes: «${w[3]}»` : ''}${fuera ? ' · quitada del vídeo' : ''}`} onClick={(ev) => tocar(i, ev)} onDoubleClick={() => { setSel([i, i]); setAncla(i); setTexto(w[2]); setEditando(true); }}>{w[2] || '·'}</span>{' '}
            </span>
          );
        })}
      </div>
    </div>
  );
}
