import { useEffect, useMemo, useRef, useState } from 'react';
import Icon from '../../components/Icon.jsx';
import { api, useRecurso } from '../../lib/api.js';
import { subirArchivo, urlMiniatura } from '../contenido/comun.jsx';

// Motor de reels: grabas una vez (el cuerpo del guion y varios hooks) y salen muchas versiones para publicarlas como
// reels de prueba todo el mes. 1 el bruto · 2 los cuerpos · 3 los hooks · 4 las versiones · y la cola en el calendario.

const mmss = (s) => { const n = Math.max(0, Math.round(Number(s) || 0)); return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`; };
const COLOR = (i) => `hsl(${(250 + i * 37) % 360} 70% 62%)`;
const ESTADO = { pendiente: 'En espera', montando: 'Montando…', lista: 'Por revisar', aprobada: 'Aprobado', error: 'Error' };
const PRUEBA = [
  { id: 'manual', label: 'De prueba · la paso yo', ayuda: 'Solo la ven quienes no te siguen; si va bien, la pasas tú a tus seguidores desde la app.' },
  { id: 'automatica', label: 'De prueba · automático', ayuda: 'Instagram la pasa sola a tus seguidores si funciona bien con quienes no te siguen.' },
  { id: null, label: 'Reel normal', ayuda: 'Se publica para todos, como un reel de siempre.' },
];
const guardado = () => { try { return Number(localStorage.getItem('motor_proyecto')) || null; } catch { return null; } };

export default function Motor() {
  const [d, recargar, error] = useRecurso('/api/motor', null);
  const [sel, setSelEstado] = useState(guardado);
  const [aviso, setAviso] = useState(null);
  const setSel = (id) => { setSelEstado(id); try { localStorage.setItem('motor_proyecto', String(id || '')); } catch { /* sin localStorage */ } };
  const proyectos = d?.proyectos || [];
  const p = proyectos.find((x) => x.id === sel) || proyectos[0] || null;

  const hacer = async (fn, ok) => {
    setAviso(null);
    try { const r = await fn(); if (ok) setAviso({ tipo: 'ok', texto: typeof ok === 'function' ? ok(r) : ok }); recargar(); return r; } catch (e) { setAviso({ tipo: 'error', texto: e.message }); return null; }
  };
  const cambiar = (cambios) => hacer(() => api(`/api/motor/proyectos/${p.id}`, { method: 'PATCH', body: cambios }));
  const nuevo = async () => {
    const nombre = window.prompt('Nombre de la grabación (p. ej. el tema del guion):', '');
    if (nombre === null) return;
    const r = await hacer(() => api('/api/motor/proyectos', { method: 'POST', body: { nombre } }));
    if (r) setSel(r.id);
  };

  if (!d) return <div className="panel panel-pad vacio">{error ? `No se ha podido cargar el motor: ${error}` : 'Cargando…'}</div>;

  return (
    <div className="motor">
      <div className="panel panel-pad motor-hero">
        <div>
          <h2>Graba una vez. <em>Publica todo el mes.</em></h2>
          <p className="ayuda">Con hooks: cada hook con 5 cuerpos distintos (5 × 5 = 25 reels). Sin hooks: JARVIS saca los clips de tu vídeo largo con 3 títulos cada uno. Todo se revisa y se reparte en el calendario como reels de prueba.</p>
        </div>
        <div className="motor-proyecto">
          {proyectos.length > 0 && (
            <select className="campo" value={p?.id || ''} onChange={(e) => setSel(Number(e.target.value))}>
              {proyectos.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
            </select>
          )}
          <button className="btn" onClick={nuevo}><Icon name="plus" size={14} />Nueva grabación</button>
        </div>
      </div>
      {aviso && <div className={`aviso ${aviso.tipo}`}>{aviso.texto}</div>}

      <div className="motor-dos">
        <div className="lab-col">
          {!p ? (
            <div className="panel panel-pad vacio">Empieza con <b>Nueva grabación</b>: un guion que hayas grabado, con su cuerpo y 5 hooks.</div>
          ) : (
            <Proyecto key={p.id} p={p} d={d} cambiar={cambiar} hacer={hacer} onBorrado={() => setSel(null)} />
          )}
        </div>
        <Cola c={d.cola} ig={d.instagram} hacer={hacer} />
      </div>
    </div>
  );
}

function Subir({ etiqueta, multiple = false, onSubidos, deshabilitado }) {
  const ref = useRef(null);
  const [subiendo, setSubiendo] = useState(null);
  const [error, setError] = useState(null);
  const elegir = async (files) => {
    setError(null);
    const lista = [...files];
    const subidos = [];
    try {
      for (const [i, f] of lista.entries()) {
        setSubiendo(lista.length > 1 ? `Subiendo ${i + 1} de ${lista.length}…` : 'Subiendo…');
        subidos.push(await subirArchivo(f));
      }
      await onSubidos(subidos);
    } catch (e) { setError(e.message); } finally { setSubiendo(null); if (ref.current) ref.current.value = ''; }
  };
  return (
    <div
      className={`motor-soltar${subiendo ? ' activo' : ''}`}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => { e.preventDefault(); if (!deshabilitado && !subiendo) elegir(e.dataTransfer.files); }}
      onClick={() => !deshabilitado && !subiendo && ref.current?.click()}
      role="button"
      tabIndex={0}
    >
      <span className="motor-soltar-ico"><Icon name="publish" size={18} /></span>
      <div><b>{subiendo || etiqueta}</b><small>{error || 'Arrástralo aquí o haz clic para elegirlo'}</small></div>
      <input ref={ref} type="file" accept="video/*,.mp4,.mov,.m4v" multiple={multiple} hidden onChange={(e) => e.target.files?.length && elegir(e.target.files)} />
    </div>
  );
}

function Paso({ n, titulo, ayuda, children, extra = null }) {
  return (
    <div className="panel panel-pad motor-paso">
      <div className="panel-head">
        <div><span className="label">{n} · {titulo}</span>{ayuda && <p className="ayuda">{ayuda}</p>}</div>
        {extra}
      </div>
      {children}
    </div>
  );
}

const MODOS = [
  { id: 'hooks', label: 'Hooks + cuerpos', icon: 'layers', ayuda: 'Grabaste el cuerpo del guion y varios hooks.' },
  { id: 'cortes', label: 'Cortes de un mismo vídeo', icon: 'play', ayuda: 'Solo tienes un vídeo largo: JARVIS saca los clips y 3 títulos por clip.' },
];
const MONTAJES = { avance: 'Avance', desenlace: 'Desenlace primero', pregunta: 'Pregunta y respuesta diferida' };
const CARA = { ok: ['No tapa la cara', 'ok'], tapa: ['Tapa la cara', 'mal'], 'sin comprobar': ['Cara sin comprobar', ''] };

function Encuadre({ p, d, cambiar }) {
  return (
    <div className="motor-encuadre">
      <div className="label motor-sub">Tipo de edición</div>
      <div className="motor-pruebas fila">
        {d.encuadres.map((e) => (
          <button key={e.id} type="button" className={`motor-opcion${p.encuadre === e.id ? ' on' : ''}`} onClick={() => p.encuadre !== e.id && cambiar({ encuadre: e.id })}>
            <span className={`motor-mini ${e.id}`}><i /><i /></span>
            <b>{e.nombre}</b><small>{e.ayuda}</small>
          </button>
        ))}
      </div>
      {p.encuadre === 'doble' && (p.arriba ? (
        <div className="motor-arriba"><video src={p.arriba.url} preload="none" controls playsInline /><small>Arriba: <b>{p.arriba.nombre}</b> (si es más corto, se repite)</small><button className="chip" onClick={() => cambiar({ arriba: null })}><Icon name="x" />Quitar</button></div>
      ) : <Subir etiqueta="Suelta aquí el vídeo de arriba" onSubidos={([a]) => cambiar({ arriba: a })} />)}
    </div>
  );
}

function Firma({ firma, hacer }) {
  const [f, setF] = useState(firma);
  useEffect(() => { setF(firma); }, [firma.quien, firma.cierre]);
  const cambiado = f.quien !== firma.quien || f.cierre !== firma.cierre;
  return (
    <div className="motor-firma">
      <label className="lab-campo"><span className="label">Quién habla</span>
        <input className="campo" value={f.quien} maxLength={60} placeholder="Tu nombre" onChange={(e) => setF({ ...f, quien: e.target.value })} />
      </label>
      <label className="lab-campo lab-ancho"><span className="label">Cierre del caption (igual en todos)</span>
        <textarea className="campo" rows={3} value={f.cierre} maxLength={1200} placeholder={'Soy … y creamos … para …\nComenta PALABRA y te cuento cómo funciona 👇'} onChange={(e) => setF({ ...f, cierre: e.target.value })} />
      </label>
      {cambiado && <button className="btn btn-sec" onClick={() => hacer(() => api('/api/motor/firma', { method: 'PUT', body: f }), 'Guardado: se usa en los captions de todos los clips.')}>Guardar</button>}
    </div>
  );
}

function TablaClips({ p, cambiar }) {
  const [abierto, setAbierto] = useState(null);
  const tramo = ([a, b]) => `${mmss(a)}–${mmss(b)}`;
  const guardarTitulo = (c, k, valor) => {
    if (valor.trim() === c.titulos[k] || !valor.trim()) return;
    cambiar({ clips: p.clips.map((x) => (x.id === c.id ? { ...x, titulos: x.titulos.map((t, i) => (i === k ? valor : t)) } : x)) });
  };
  return (
    <div className="motor-tabla-wrap">
      <table className="motor-tabla">
        <thead><tr><th>Clip</th><th>Tramos</th><th>Dura</th><th>Idea</th><th>Títulos (T1 · T2 · T3)</th><th /></tr></thead>
        <tbody>
          {p.clips.map((c) => (
            <tr key={c.id}>
              <td><b>C{String(c.id).padStart(2, '0')}</b><small className="t-dim">{c.tipo === 'combo' ? 'Combo' : 'Corte'}</small></td>
              <td className="motor-mono">{c.tiempos.map((t) => <div key={t[0]}>{tramo(t)}</div>)}</td>
              <td className="motor-mono">{mmss(c.duracion)}</td>
              <td>
                {c.idea}
                {c.aviso && <small className="motor-err">{c.aviso}</small>}
                <button className="chip motor-ver-caption" onClick={() => setAbierto(abierto === c.id ? null : c.id)}><Icon name="doc" />{abierto === c.id ? 'Ocultar caption' : 'Caption'}</button>
                {abierto === c.id && <pre className="motor-caption">{c.caption}</pre>}
              </td>
              <td className="motor-titulos">
                {c.titulos.map((t, k) => (
                  <label key={`${c.id}-${k}-${t}`}><span>T{k + 1}</span><textarea className="campo" rows={2} defaultValue={t} maxLength={90} onBlur={(e) => guardarTitulo(c, k, e.target.value)} /></label>
                ))}
              </td>
              <td><button className="icon-btn" title="Quitar este clip" onClick={() => cambiar({ clips: p.clips.filter((x) => x.id !== c.id) })}><Icon name="x" size={14} /></button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// El vídeo entero: una fila por versión, con su título y su gancho (lo único que cambia)
function TablaVariantes({ p, cambiar }) {
  const c = p.clips[0];
  const [abierto, setAbierto] = useState(null);
  const elegidos = new Set(c.elegidos || []);
  const marcar = (k) => cambiar({ elegidos: elegidos.has(k) ? [...elegidos].filter((x) => x !== k) : [...elegidos, k] });
  const hechos = new Set(p.versiones.map((v) => v.titulo));
  const guardar = (campo, k, valor) => {
    const lista = campo === 'titulos' ? c.titulos : c.ganchos;
    if (!valor.trim() || valor.trim() === lista[k]) return;
    cambiar({ clips: [{ ...c, [campo]: lista.map((x, i) => (i === k ? valor : x)) }] });
  };
  return (
    <>
      <div className="motor-entero-info">
        <span><b>{c.idea}</b><small className="t-dim">El vídeo entero{c.duracion ? ` · ${mmss(c.duracion)}` : ""}{c.cita ? <> · Cita: «{c.cita}»</> : null}</small></span>
        {c.aviso && <small className="motor-err">{c.aviso}</small>}
        {p.apertura && (c.inicio ? (
          <div className="motor-quitado">
            <span>Se quita el arranque: <s>«{c.inicio.quitado}»</s> · después del gancho, el vídeo empieza en <b>«{c.inicio.empieza}…»</b> ({mmss(c.inicio.tiempo)})</span>
            <button className="chip" onClick={() => cambiar({ clips: [{ ...c, inicio: null }] })}>Mantener el arranque original</button>
          </div>
        ) : c.aperturas && <small className="t-dim">El vídeo empieza desde el principio, sin quitar nada.</small>)}
      </div>
      <div className="motor-tabla-wrap">
        <table className="motor-tabla">
          <thead><tr><th className="motor-marcar"><input type="checkbox" title="Marcar todos" checked={elegidos.size === c.titulos.length} onChange={(e) => cambiar({ elegidos: e.target.checked ? c.titulos.map((_, k) => k + 1) : [] })} /></th><th>Versión</th>{p.apertura && <th>Gancho del propio vídeo</th>}<th>Título (encima del vídeo)</th><th>Gancho (1.ª frase del caption)</th></tr></thead>
          <tbody>
            {c.titulos.map((t, k) => (
              <tr key={`${k}-${t}-${c.ganchos[k]}`} className={elegidos.has(k + 1) ? 'motor-elegido' : ''}>
                <td className="motor-marcar"><input type="checkbox" checked={elegidos.has(k + 1)} onChange={() => marcar(k + 1)} title="Montar un vídeo con este título" /></td>
                <td>
                  <b>T{k + 1}</b>{hechos.has(k + 1) && <small className="t-dim motor-hecho">montado</small>}
                  <button className="icon-btn motor-quitar-titulo" title="Quitar este título" onClick={() => window.confirm(`¿Quitar «${t.replace(/\s*\n\s*/g, ' ')}»?${hechos.has(k + 1) ? ' Su vídeo, si aún no lo has aprobado, se borra también.' : ''}`) && cambiar({ quitarTitulo: k + 1 })}><Icon name="trash" size={14} /></button>
                </td>
                {p.apertura && (
                  <td className="motor-apertura">
                    {c.aperturas?.[k] ? (() => {
                      const a = c.aperturas[k];
                      const quitar = (v) => cambiar({ clips: [{ ...c, aperturas: c.aperturas.map((x, i) => (i === k ? v : x)) }] });
                      return (
                        <>
                          {a.montaje && <em className={`motor-montaje ${a.montaje}`}>{MONTAJES[a.montaje]}</em>}
                          <span>«{a.texto}»</span>
                          <small className="t-dim">{mmss(a.tiempos[0])}–{mmss(a.tiempos[1])} · {a.duracion.toFixed(1)} s · {a.quitar ? 'sale de su sitio (no se oye dos veces)' : 'se queda también en su sitio (al volver a oírse, hace de recompensa)'}</small>
                          {a.concreto && <small><b>Concreto:</b> {a.concreto}</small>}
                          {a.encaje && <small className="motor-encaje">{a.encaje}</small>}
                          {a.aviso && <small className="motor-err">{a.aviso}</small>}
                          <div className="motor-fila">
                            <button className="chip" onClick={() => quitar({ quitar: !a.quitar })}>{a.quitar ? 'Dejarlo también en su sitio' : 'Quitarlo de su sitio'}</button>
                            <button className="chip" onClick={() => quitar(null)}><Icon name="x" />Sin gancho</button>
                          </div>
                        </>
                      );
                    })() : <small className="t-dim">{c.aperturas ? 'Sin gancho: empieza directamente en el vídeo' : 'Vuelve a sacar los títulos para elegir los ganchos'}</small>}
                  </td>
                )}
                <td className="motor-titulos"><textarea className="campo" rows={2} defaultValue={t} maxLength={90} onBlur={(e) => guardar('titulos', k, e.target.value)} /></td>
                <td className="motor-titulos">
                  <textarea className="campo" rows={2} defaultValue={c.ganchos[k]} maxLength={300} placeholder="Opcional: la primera frase del caption" onBlur={(e) => guardar('ganchos', k, e.target.value)} />
                  <button className="chip motor-ver-caption" onClick={() => setAbierto(abierto === k ? null : k)}><Icon name="doc" />{abierto === k ? 'Ocultar caption' : 'Caption completa'}</button>
                  {abierto === k && <pre className="motor-caption">{c.captions?.[k]}</pre>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

// Escribir un título a mano (se añade a la lista ya marcado)
function NuevoTitulo({ cambiar, primero = false }) {
  const [t, setT] = useState('');
  const anadir = async () => { if (t.trim() && await cambiar({ anadirTitulo: t })) setT(''); };
  return (
    <div className="motor-nuevo-titulo">
      <textarea className="campo" rows={2} maxLength={90} value={t} placeholder={primero ? 'Escribe tu primer título (Intro para saltar de línea; si no, se parte solo)' : 'Escribe otro título a mano…'} onChange={(e) => setT(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) anadir(); }} />
      <button className="btn btn-sec" disabled={!t.trim()} onClick={anadir}><Icon name="plus" size={14} />Añadir título</button>
    </div>
  );
}

function Proyecto({ p, d, cambiar, hacer, onBorrado }) {
  const [caption, setCaption] = useState(p.caption || '');
  const [indicaciones, setIndicaciones] = useState(p.indicaciones || '');
  const [alturaTitulo, setAlturaTitulo] = useState(p.titulo_y);
  useEffect(() => { setCaption(p.caption || ''); }, [p.caption]);
  useEffect(() => { setAlturaTitulo(p.titulo_y); }, [p.titulo_y]);
  const esCta = useMemo(() => new Set(p.cta), [p.cta]);
  const cortes = p.modo === 'cortes';
  const transcribiendo = p.estado === 'transcribiendo';
  const sacando = p.estado === 'sacando';
  const creando = p.estado === 'creando' || p.trabajando;
  const usables = p.cuerposMontados.filter((c) => p.cuerpos.includes(c.id) && !c.igualQue && c.bloques.length).length;
  const porRevisar = p.versiones.filter((v) => v.estado === 'lista').length;
  const transcrito = cortes ? p.palabras > 0 : p.frases.length > 0;
  const borrar = async () => {
    if (!window.confirm(`¿Borrar «${p.nombre}»? Las versiones sin aprobar se borran; las aprobadas se quedan en Contenido.`)) return;
    if (await hacer(() => api(`/api/motor/proyectos/${p.id}`, { method: 'DELETE' }))) onBorrado();
  };
  const toggleCta = (i) => cambiar({ cta: esCta.has(i) ? p.cta.filter((x) => x !== i) : [...p.cta, i] });
  const toggleCuerpo = (id) => cambiar({ cuerpos: p.cuerpos.includes(id) ? p.cuerpos.filter((x) => x !== id) : [...p.cuerpos, id] });
  const grupos = useMemo(() => {
    if (!cortes) return [{ id: 'todas', titulo: null, versiones: p.versiones }];
    const m = new Map();
    for (const v of p.versiones) m.set(v.clip, [...(m.get(v.clip) || []), v]);
    if (p.entero) return [...m].map(([clip, vs]) => ({ id: clip, titulo: null, versiones: vs }));
    return [...m].map(([clip, vs]) => ({ id: clip, titulo: `Clip ${String(clip).padStart(2, '0')}${p.clips.find((c) => c.id === clip)?.idea ? ` · ${p.clips.find((c) => c.id === clip).idea}` : ''}`, versiones: vs }));
  }, [cortes, p.versiones, p.clips]);

  return (
    <>
      <Paso
        n="1"
        titulo={cortes ? 'El vídeo' : 'El bruto'}
        ayuda={cortes ? 'Tu vídeo largo hablando a cámara. Lo transcribe con el tiempo de cada palabra.' : 'El cuerpo del guion, sin el hook: tú hablando a cámara. Lo transcribe y lo parte en frases.'}
        extra={<button className="chip" onClick={borrar} title="Borrar esta grabación"><Icon name="trash" />Borrar</button>}
      >
        <div className="seg seg-ancho motor-modos">
          {MODOS.map((m) => <button key={m.id} type="button" className={p.modo === m.id ? 'on' : ''} title={m.ayuda} onClick={() => p.modo !== m.id && cambiar({ modo: m.id })}><Icon name={m.icon} />{m.label}</button>)}
        </div>
        <p className="ayuda motor-modo-ayuda">{MODOS.find((m) => m.id === p.modo).ayuda}</p>
        {p.bruto ? (
          <div className="motor-bruto">
            <video src={p.bruto.url} poster={urlMiniatura(p.bruto) || undefined} preload="none" controls playsInline />
            <div>
              <b>{p.bruto.nombre}</b>
              <small className="t-dim">{p.frases.length ? `${p.frases.length} frases · ${mmss(p.frases[p.frases.length - 1].fin)}` : 'Sin transcribir'}</small>
              <div className="motor-fila">
                <button className="btn" disabled={transcribiendo || !d.transcripcion} onClick={() => hacer(() => api(`/api/motor/proyectos/${p.id}/transcribir`, { method: 'POST' }))}>
                  <Icon name="mic" size={14} />{transcribiendo ? 'Transcribiendo…' : transcrito ? 'Volver a transcribir' : cortes ? 'Transcribir' : 'Partir en frases'}
                </button>
                <button className="btn btn-sec" disabled={transcribiendo} onClick={() => cambiar({ bruto: null })}>Cambiar vídeo</button>
              </div>
              {!d.transcripcion && <small className="t-dim">Falta la clave de ElevenLabs (en el VPS: npm run claves).</small>}
              {cortes && p.frases.length > 0 && !p.palabras && <small className="motor-err">Vuelve a transcribirlo: para los cortes hace falta el tiempo de cada palabra.</small>}
            </div>
          </div>
        ) : (
          <Subir etiqueta={cortes ? 'Suelta aquí el vídeo' : 'Suelta aquí el bruto'} onSubidos={([a]) => cambiar({ bruto: a })} />
        )}
        {p.error && <div className="aviso error">{p.error}</div>}
        <Encuadre p={p} d={d} cambiar={cambiar} />
        {!cortes && p.frases.length > 0 && (
          <>
            <div className="label motor-sub">Las frases · toca las que son la llamada a la acción (van siempre al final)</div>
            <div className="motor-frases">
              {p.frases.map((f) => (
                <button key={f.i} type="button" className={`motor-frase${esCta.has(f.i) ? ' cta' : ''}`} onClick={() => toggleCta(f.i)} title={esCta.has(f.i) ? 'Quitar de la llamada a la acción' : 'Marcar como llamada a la acción'}>
                  <i style={{ background: esCta.has(f.i) ? undefined : COLOR(f.i) }} />
                  <span>{f.texto}</span>
                  <small>{mmss(f.inicio)}{esCta.has(f.i) ? ' · CTA' : ''}</small>
                </button>
              ))}
            </div>
          </>
        )}
      </Paso>

      {cortes ? (
        <>
          <Paso
            n="2"
            titulo={p.entero ? `Las versiones${p.clips[0] ? ` (${p.clips[0].titulos.length})` : ''}` : `Los clips${p.clips.length ? ` (${p.clips.length})` : ''}`}
            ayuda={p.entero
              ? (p.apertura
                ? 'Cada versión empieza con un gancho distinto sacado del propio vídeo (2-6 s, que se entienda solo, deje algo abierto y sea concreto), montado como avance, desenlace primero o pregunta con la respuesta diferida. Se quita el arranque de presentación y el vídeo sigue en la primera frase que hace avanzar. Cambian también el título y el gancho del caption.'
                : 'El vídeo sale entero, tal cual, sin cortar. Al transcribirlo, JARVIS te propone títulos distintos; los editas, añades los tuyos y marcas con cuáles quieres vídeo: sale uno por título.')
              : 'JARVIS saca todos los que dé el vídeo: cortes (un tramo seguido) y combos (varios tramos del mismo vídeo), que se entiendan solos, con 3 títulos disruptivos cada uno. Quita silencios, muletillas y repeticiones.'}
          >
            <div className="seg seg-ancho motor-modos">
              <button type="button" className={!p.entero ? 'on' : ''} onClick={() => p.entero && (!p.clips.length || window.confirm('Se quitan los títulos que hay ahora. ¿Seguro?')) && cambiar({ entero: false })}><Icon name="layers" />Clips cortados del vídeo</button>
              <button type="button" className={p.entero ? 'on' : ''} onClick={() => !p.entero && (!p.clips.length || window.confirm('Se quitan los clips que hay ahora. ¿Seguro?')) && cambiar({ entero: true })}><Icon name="play" />El vídeo entero, sin cortar</button>
            </div>
            <div className="motor-fila motor-sacar">
              {p.entero && (
                <label className="motor-cuantas motor-con-apertura" title="Cada versión empieza con un gancho sacado del propio vídeo; se quita la presentación">
                  <input type="checkbox" checked={p.apertura} onChange={(e) => cambiar({ apertura: e.target.checked })} />Gancho del propio vídeo en cada versión
                </label>
              )}
              {p.entero && (
                <label className="motor-cuantas">Títulos que propone
                  <input className="campo" type="number" min={2} max={10} value={p.variantes} onChange={(e) => { const n = Number(e.target.value); if (n >= 2 && n <= 10) cambiar({ variantes: n }); }} />
                </label>
              )}
              <input className="campo" value={indicaciones} maxLength={600} placeholder="Opcional: «céntrate en lo de los precios», «nada de la parte del final»…" onChange={(e) => setIndicaciones(e.target.value)} onBlur={() => indicaciones !== (p.indicaciones || '') && cambiar({ indicaciones })} />
              <button className="btn" disabled={!p.palabras || sacando || !d.jarvis} onClick={() => hacer(() => api(`/api/motor/proyectos/${p.id}/clips`, { method: 'POST' }), p.entero ? 'JARVIS está escribiendo los títulos: tarda un par de minutos.' : 'JARVIS está leyendo la transcripción y eligiendo los clips: tarda un par de minutos.')}>
                <Icon name="sparkle" size={14} />{sacando ? (p.entero ? 'Escribiendo los títulos…' : 'Sacando los clips…') : p.entero ? (p.clips[0]?.titulos.length ? `Proponer ${p.variantes} más` : `Proponer ${p.variantes} títulos`) : p.clips.length ? 'Volver a sacarlos' : 'Sacar los clips con JARVIS'}
              </button>
            </div>
            {p.entero && sacando && <div className="aviso">JARVIS está leyendo la transcripción y escribiendo {p.variantes} títulos distintos…</div>}
            {p.clips.length > 0 ? (p.entero ? <TablaVariantes p={p} cambiar={cambiar} /> : <TablaClips p={p} cambiar={cambiar} />) : <div className="vacio">{p.entero ? (p.palabras ? (sacando ? 'En un momento salen aquí.' : 'Aún no hay títulos: pide que JARVIS los proponga o escríbelos tú.') : 'Transcribe el vídeo y JARVIS te propone los títulos solo (o escríbelos tú abajo).') : p.palabras ? 'Aún no hay clips.' : 'Primero transcribe el vídeo.'}</div>}
            {p.entero && p.bruto && <NuevoTitulo cambiar={cambiar} primero={!p.clips[0]?.titulos.length} />}
            {p.entero && p.clips[0]?.titulos.length > 0 && <small className="t-dim">Marca los títulos con los que quieres vídeo y pulsa «Montar» abajo: sale un vídeo por título. Puedes editar cualquier título antes de montarlo.</small>}
          </Paso>
          <Paso n="3" titulo="El título, los subtítulos y el caption" ayuda="Título: como los textos de Instagram, en negro sobre una caja blanca por línea, arriba (a la altura de la frente). Caption: el gancho con un dato del vídeo, una cita literal y tu cierre.">
            <label className="lab-check motor-subs"><input type="checkbox" checked={p.subtitulos} disabled={!p.palabras} onChange={(e) => cambiar({ subtitulos: e.target.checked })} /><span><b>Subtítulos</b><small className="t-dim">{p.palabras ? 'Lo que dices, en frases cortas, en blanco con borde negro en la parte de abajo. Opcional.' : 'Para ponerlos hace falta transcribir el vídeo.'}</small></span></label>
            <div className="motor-fila">
              <label className="lab-campo motor-altura"><span className="label">Altura del título (px desde arriba)</span>
                <input className="campo" type="number" min={80} max={600} step={10} value={alturaTitulo} onChange={(e) => setAlturaTitulo(e.target.value)} onBlur={() => Number(alturaTitulo) !== p.titulo_y && cambiar({ titulo_y: Number(alturaTitulo) })} />
              </label>
              <small className="t-dim">Por defecto {d.titulo.y}. El bloque nunca baja del {Math.round(d.titulo.limite * 100)} % del alto; si un título no cabe, se hace más pequeño.</small>
            </div>
            <Firma firma={d.firma} hacer={hacer} />
            {!d.firma.cierre && <small className="motor-err">Escribe tu cierre (presentación + «Comenta … 👇») para que vaya en todos los captions.</small>}
          </Paso>
        </>
      ) : (
        <>
          <Paso n="2" titulo="Los cuerpos" ayuda="Los saca el motor solo: el mismo guion montado de 5 maneras. Elige cuáles usar.">
            {!p.cuerposMontados.length ? <div className="vacio">Aparecen al partir el bruto en frases.</div> : (
              <div className="motor-cuerpos">
                {p.cuerposMontados.map((c) => {
                  const on = p.cuerpos.includes(c.id) && !c.igualQue;
                  return (
                    <button key={c.id} type="button" className={`motor-cuerpo${on ? ' on' : ''}`} disabled={Boolean(c.igualQue)} onClick={() => toggleCuerpo(c.id)}>
                      <div className="motor-cuerpo-head"><span className="motor-check">{on && <Icon name="check" size={12} />}</span><b>{c.nombre}</b><small>{mmss(c.duracion)}</small></div>
                      <small className="t-dim">{c.igualQue ? `Sale igual que «${d.cuerpos.find((x) => x.id === c.igualQue)?.nombre}» (el guion es corto)` : c.ayuda}</small>
                      <div className="motor-barra">
                        {c.bloques.map((i, k) => {
                          const f = p.frases[i];
                          return <i key={k} style={{ flexGrow: Math.max(0.2, f.fin - f.inicio), background: esCta.has(i) ? 'var(--text)' : COLOR(i) }} title={f.texto} />;
                        })}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </Paso>

          <Paso n="3" titulo="Los hooks" ayuda="Graba 5 hooks por guion (las primeras frases, distintas). Cada uno se pone delante de cada cuerpo. Sin hooks, sale un vídeo por cuerpo.">
            {p.hooks.length > 0 && (
              <div className="motor-hooks">
                {p.hooks.map((h, i) => (
                  <div key={h.path} className="motor-hook">
                    <span className="motor-num">{i + 1}</span>
                    <video src={h.url} poster={urlMiniatura(h) || undefined} preload="none" controls playsInline />
                    <small title={h.nombre}>{h.nombre}</small>
                    <button className="icon-btn" title="Quitar este hook" onClick={() => cambiar({ hooks: p.hooks.filter((_, k) => k !== i) })}><Icon name="x" size={14} /></button>
                  </div>
                ))}
              </div>
            )}
            <Subir etiqueta="Suelta aquí los hooks" multiple onSubidos={(lista) => cambiar({ hooks: [...p.hooks, ...lista] })} />
          </Paso>

          <Paso n="4" titulo="El texto del pie" ayuda="El caption que acompaña a cada versión en Instagram. Luego puedes cambiarlo en cada una desde Contenido.">
            <textarea className="campo" rows={3} value={caption} maxLength={2200} placeholder="Comenta GUÍA y te la paso por privado" onChange={(e) => setCaption(e.target.value)} onBlur={() => caption !== (p.caption || '') && cambiar({ caption })} />
            <label className="lab-check"><input type="checkbox" checked={p.caption_variado} disabled={!d.jarvis} onChange={(e) => cambiar({ caption_variado: e.target.checked })} />Que JARVIS escriba un caption distinto para cada versión (con la misma llamada a la acción)</label>
          </Paso>
        </>
      )}

      <div className="panel panel-pad motor-total">
        <div className="motor-cuenta">
          {cortes ? (
            p.entero
              ? <><div><b>1</b><small>vídeo entero</small></div><span>×</span><div><b>{p.clips[0]?.elegidos?.length || 0}</b><small>títulos marcados</small></div><span>=</span></>
              : <><div><b>{p.clips.length}</b><small>clips</small></div><span>×</span><div><b>3</b><small>títulos</small></div><span>=</span></>
          ) : (
            <><div><b>{Math.max(1, p.hooks.length)}</b><small>{p.hooks.length ? 'hooks' : 'sin hook'}</small></div><span>×</span><div><b>{usables}</b><small>cuerpos</small></div><span>=</span></>
          )}
          <div className="total"><b>{p.total}</b><small>vídeos</small></div>
        </div>
        <button className="btn" disabled={!p.nuevas || creando || !transcrito || (p.encuadre === 'doble' && !p.arriba)} onClick={() => hacer(() => api(`/api/motor/proyectos/${p.id}/versiones`, { method: 'POST' }), 'Montando: van apareciendo abajo según se terminan, ya revisados.')}>
          <Icon name="sparkle" size={14} />{creando ? 'Montando…' : p.nuevas ? `Montar ${p.nuevas} ${p.nuevas === p.total ? '' : 'nuevos '}vídeos` : p.versiones.length ? 'Ya están todos montados' : 'Montar los vídeos'}
        </button>
      </div>

      {p.versiones.length > 0 && (
        <Paso
          n={cortes ? '4' : '5'}
          titulo={`Los vídeos (${p.versiones.length})`}
          ayuda="Cada uno está revisado: que se abre, que dura lo que debe y que el título no tapa la cara. Los que apruebas pasan a la cola; los que descartas se borran."
          extra={porRevisar > 0 && <button className="btn" onClick={() => hacer(() => api(`/api/motor/proyectos/${p.id}/aprobar`, { method: 'POST' }), (r) => `${r.aprobadas} aprobados: ya están en la cola.`)}><Icon name="check" size={14} />Aprobar los {porRevisar}</button>}
        >
          {grupos.map((g) => (
            <div key={g.id} className="motor-grupo">
              {g.titulo && <div className="label motor-sub">{g.titulo}</div>}
              <div className="motor-versiones">
                {g.versiones.map((v) => <Version key={v.id} v={v} hacer={hacer} />)}
              </div>
            </div>
          ))}
        </Paso>
      )}
    </>
  );
}

function Version({ v, hacer }) {
  const r = v.revision;
  const cara = r?.cara ? CARA[r.cara] : null;
  return (
    <div className={`motor-version ${v.estado}`}>
      <div className="motor-video">
        {v.pieza?.archivo ? <video src={v.pieza.archivo.url} poster={urlMiniatura(v.pieza.archivo) || undefined} preload="none" controls playsInline /> : <div className="motor-sin">{v.estado === 'error' ? <Icon name="x" size={20} /> : <span className="motor-spin" />}</div>}
      </div>
      <b>{v.etiqueta}</b>
      <small className={`motor-estado ${v.estado}`}>
        {v.pieza?.fecha && v.estado === 'aprobada' ? `${v.pieza.ig_estado === 'publicado' ? 'Publicado' : 'Programado'} · ${v.pieza.fecha.slice(8)}/${v.pieza.fecha.slice(5, 7)} ${v.pieza.hora || ''}` : ESTADO[v.estado] || v.estado}
      </small>
      {r?.abre && <small className="motor-revision ok" title={`Esperado ${r.esperado} s`}><Icon name="check" size={11} />{r.tamano} · {mmss(r.duracion)}</small>}
      {cara && <small className={`motor-revision ${cara[1]}`} title={r.caraMotivo || ''}>{cara[1] === 'ok' ? <Icon name="check" size={11} /> : cara[1] === 'mal' ? <Icon name="x" size={11} /> : null}{cara[0]}</small>}
      {v.error && <small className="motor-err">{v.error}</small>}
      <div className="motor-fila">
        {v.estado === 'lista' && <button className="btn" onClick={() => hacer(() => api(`/api/motor/versiones/${v.id}/aprobar`, { method: 'POST' }))}>Aprobar</button>}
        {v.estado !== 'montando' && !(v.estado === 'aprobada' && v.pieza?.fecha) && <button className="btn btn-sec" onClick={() => hacer(() => api(`/api/motor/versiones/${v.id}`, { method: 'DELETE' }))}>Descartar</button>}
        {v.pieza?.archivo && <a className="icon-btn" href={v.pieza.archivo.url} download={v.pieza.archivo.nombre} title={`Descargar ${v.pieza.archivo.nombre}`}><Icon name="publish" size={14} style={{ transform: 'rotate(180deg)' }} /></a>}
      </div>
    </div>
  );
}

// ---------- La cola y el calendario ----------
function Calendario({ c }) {
  const [mes, setMes] = useState(c.hoy.slice(0, 7));
  const [a, m] = mes.split('-').map(Number);
  const primero = new Date(Date.UTC(a, m - 1, 1));
  const hueco = (primero.getUTCDay() + 6) % 7; // lunes primero
  const dias = new Date(Date.UTC(a, m, 0)).getUTCDate();
  const mover = (n) => { const x = new Date(Date.UTC(a, m - 1 + n, 1)); setMes(x.toISOString().slice(0, 7)); };
  const t = primero.toLocaleDateString('es-ES', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const titulo = t.charAt(0).toUpperCase() + t.slice(1);
  return (
    <div className="motor-cal">
      <div className="motor-cal-head">
        <button className="icon-btn" onClick={() => mover(-1)} aria-label="Mes anterior"><Icon name="chevron" size={14} style={{ transform: 'rotate(180deg)' }} /></button>
        <b>{titulo}</b>
        <button className="icon-btn" onClick={() => mover(1)} aria-label="Mes siguiente"><Icon name="chevron" size={14} /></button>
      </div>
      <div className="motor-cal-grid">
        {['L', 'M', 'X', 'J', 'V', 'S', 'D'].map((x) => <span key={x} className="motor-cal-dia">{x}</span>)}
        {Array.from({ length: hueco }, (_, i) => <span key={`h${i}`} />)}
        {Array.from({ length: dias }, (_, i) => {
          const f = `${mes}-${String(i + 1).padStart(2, '0')}`;
          const x = c.dias[f];
          return (
            <span key={f} className={`motor-cal-celda${f === c.hoy ? ' hoy' : ''}${x ? ' con' : ''}`} title={x ? `${x.publicadas} publicadas · ${x.programadas} programadas${x.error ? ` · ${x.error} con error` : ''}` : ''}>
              <small>{i + 1}</small>
              {x && <i className="motor-puntos">{Array.from({ length: Math.min(6, x.publicadas) }, (_, k) => <em key={`p${k}`} className="pub" />)}{Array.from({ length: Math.min(6, x.programadas) }, (_, k) => <em key={`g${k}`} />)}{x.error > 0 && <em className="err" />}</i>}
            </span>
          );
        })}
      </div>
      <div className="motor-leyenda"><span><em className="pub" />Publicada</span><span><em />Programada</span><span><em className="err" />Error</span></div>
    </div>
  );
}

function Cola({ c, ig, hacer }) {
  const [f, setF] = useState({ porDia: c.porDia, horas: c.horas.join(', '), prueba: c.prueba, publicar: c.publicar });
  useEffect(() => { setF({ porDia: c.porDia, horas: c.horas.join(', '), prueba: c.prueba, publicar: c.publicar }); }, [c.porDia, c.horas, c.prueba, c.publicar]);
  const cambiado = Number(f.porDia) !== c.porDia || f.horas !== c.horas.join(', ') || f.prueba !== c.prueba || f.publicar !== c.publicar;
  const guardar = () => hacer(() => api('/api/motor/cola', { method: 'PUT', body: { porDia: Number(f.porDia), horas: f.horas.split(/[,\s]+/).filter(Boolean).map((h) => (/^\d:\d\d$/.test(h) ? `0${h}` : h)), prueba: f.prueba, publicar: f.publicar } }), 'Guardado.');
  const programar = async () => {
    if (cambiado && !(await guardar())) return;
    hacer(() => api('/api/motor/cola/programar', { method: 'POST' }), (r) => `${r.programadas} reels en el calendario, del ${r.desde} al ${r.hasta}.${r.errores?.length ? ` Sin publicar solas: ${r.errores.join(' · ')}` : ''}`);
  };
  return (
    <aside className="motor-cola">
      <div className="panel panel-pad">
        <div className="panel-head"><span className="label">Cola y calendario</span></div>
        <div className="motor-stats">
          <div><b>{c.enCola}</b><small>en cola</small></div>
          <div><b>{c.programadas}</b><small>programadas</small></div>
          <div><b>{c.publicadasMes}</b><small>publicadas este mes</small></div>
        </div>
        <p className="ayuda">
          {c.hasta ? <>Tienes reels hasta el <b>{c.hasta.slice(8)}/{c.hasta.slice(5, 7)}</b> ({c.diasCubiertos} días).</> : 'Aún no hay nada programado.'}
          {c.faltan > 0 && <> Para tener 30 días a {c.porDia} al día te faltan <b>{c.faltan}</b> (≈ {Math.ceil(c.faltan / 25)} {Math.ceil(c.faltan / 25) === 1 ? 'grabación' : 'grabaciones'} de 5 hooks).</>}
        </p>
        <Calendario c={c} />

        <div className="motor-ajustes">
          <label className="lab-campo"><span className="label">Al día</span>
            <input className="campo" type="number" min={1} max={50} value={f.porDia} onChange={(e) => setF({ ...f, porDia: e.target.value })} />
          </label>
          <label className="lab-campo"><span className="label">A estas horas</span>
            <input className="campo" value={f.horas} onChange={(e) => setF({ ...f, horas: e.target.value })} placeholder="10:00, 13:00, 17:00" />
          </label>
        </div>
        <div className="motor-pruebas">
          {PRUEBA.map((o) => (
            <button key={String(o.id)} type="button" className={`motor-opcion${f.prueba === o.id ? ' on' : ''}`} onClick={() => setF({ ...f, prueba: o.id })}>
              <b>{o.label}</b><small>{o.ayuda}</small>
            </button>
          ))}
        </div>
        <label className="lab-check"><input type="checkbox" checked={f.publicar} onChange={(e) => setF({ ...f, publicar: e.target.checked })} />Que JARVIS las publique solo en Instagram</label>
        {f.publicar && !ig?.disponible && <small className="t-dim">{ig?.motivo || 'Conecta Instagram en JARVIS para que se publiquen solas.'}</small>}
        <div className="motor-fila">
          {cambiado && <button className="btn btn-sec" onClick={guardar}>Guardar</button>}
          <button className="btn" disabled={!c.enCola} onClick={programar}><Icon name="calendar" size={14} />Programar {c.enCola || ''} en el calendario</button>
        </div>
        {c.conErrores.length > 0 && (
          <div className="aviso error">{c.conErrores.map((x) => <div key={x.id}><b>{x.titulo}</b>: {x.error}</div>)}</div>
        )}
      </div>

      {c.fuera.length > 0 && (
        <div className="panel panel-pad">
          <div className="panel-head"><span className="label">Lo que ya está fuera</span></div>
          <div className="motor-fuera">
            {c.fuera.map((x) => (
              <div key={x.id}>
                <span><b>{x.titulo}</b><small className="t-dim">{x.fecha} {x.hora || ''}{x.prueba ? ' · de prueba' : ''}</small></span>
                {x.enlace && <a className="chip" href={x.enlace} target="_blank" rel="noreferrer"><Icon name="link" />Abrir</a>}
              </div>
            ))}
          </div>
        </div>
      )}
    </aside>
  );
}
