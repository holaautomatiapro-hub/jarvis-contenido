import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import Icon from '../../components/Icon.jsx';
import { api, useRecurso } from '../../lib/api.js';
import { subirArchivo, urlMiniatura } from '../contenido/comun.jsx';
import { SeccionCaption, SeccionSubtitulos, SeccionTitulos } from './MotorEstilo.jsx';
import { fuenteDe } from '../../lib/estiloReel.js';

const FUENTE_NOMBRE = (id) => fuenteDe(id)?.nombre || id;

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
          <p className="ayuda">Con hooks: cada hook con 5 cuerpos distintos (5 × 5 = 25 reels). Con un solo vídeo: sale entero con un título distinto en cada versión, tus subtítulos y tu caption. Todo se revisa y se reparte en el calendario como reels de prueba.</p>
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

// Los 5 pasos de una grabación van en pestañas: solo se ve el paso abierto, con Anterior / Siguiente al pie
const PasoAbierto = createContext(null);
function Paso({ n, titulo, ayuda, children, extra = null }) {
  const abierto = useContext(PasoAbierto);
  if (abierto && String(abierto.paso) !== String(n)) return null;
  const k = Number(n);
  return (
    <div className="panel panel-pad motor-paso">
      <div className="panel-head">
        <div><span className="label">{n} · {titulo}</span>{ayuda && <p className="ayuda">{ayuda}</p>}</div>
        {extra}
      </div>
      {children}
      {abierto && (
        <div className="motor-paso-pie">
          {k > 1 ? <button type="button" className="btn btn-sec" onClick={() => abierto.ir(k - 1)}><Icon name="chevron" size={14} style={{ transform: 'rotate(180deg)' }} />{abierto.nombres[k - 2]}</button> : <span />}
          {k < abierto.nombres.length && <button type="button" className="btn" onClick={() => abierto.ir(k + 1)}>{abierto.nombres[k]}<Icon name="chevron" size={14} /></button>}
        </div>
      )}
    </div>
  );
}

const leerPaso = (id) => { try { return Number(localStorage.getItem(`motor-paso-${id}`)) || 1; } catch { return 1; } };

function Pasos({ pasos, paso, ir }) {
  return (
    <div className="motor-pasos" role="tablist">
      {pasos.map((x, i) => (
        <button key={i} type="button" role="tab" aria-selected={paso === i + 1} className={`motor-paso-tab${paso === i + 1 ? ' on' : ''}${x.hecho ? ' hecho' : ''}`} onClick={() => ir(i + 1)}>
          <span className="motor-paso-num">{x.hecho && paso !== i + 1 ? <Icon name="check" size={12} /> : i + 1}</span>
          <span className="motor-paso-txt"><b>{x.nombre}</b>{x.dato && <small>{x.dato}</small>}</span>
        </button>
      ))}
    </div>
  );
}

const MODOS = [
  { id: 'hooks', label: 'Hooks + cuerpos', icon: 'layers', ayuda: 'Grabaste el cuerpo del guion y varios hooks.' },
  { id: 'cortes', label: 'Un vídeo, muchos títulos', icon: 'play', ayuda: 'Un solo vídeo: sale entero, una versión por cada título que marques, con tus subtítulos y tu caption.' },
];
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
      <label className="lab-campo lab-ancho"><span className="label">Cierre del caption (igual en todos)</span>
        <textarea className="campo" rows={3} value={f.cierre} maxLength={1200} placeholder={'Soy … y creamos … para …\nComenta PALABRA y te cuento cómo funciona 👇'} onChange={(e) => setF({ ...f, cierre: e.target.value })} />
      </label>
      {cambiado && <button className="btn btn-sec" onClick={() => hacer(() => api('/api/motor/firma', { method: 'PUT', body: f }), 'Guardado: se usa en los captions de todos los clips.')}>Guardar</button>}
    </div>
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
  useEffect(() => { setCaption(p.caption || ''); }, [p.caption]);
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
  const [paso, setPaso] = useState(() => leerPaso(p.id));
  useEffect(() => { setPaso(leerPaso(p.id)); }, [p.id]);
  const ir = (n) => {
    setPaso(n);
    try { localStorage.setItem(`motor-paso-${p.id}`, String(n)); } catch { /* sin almacenamiento: no pasa nada */ }
    window.scrollTo?.({ top: 0, behavior: 'smooth' });
  };
  const c0 = p.clips?.[0];
  const pasos = cortes
    ? [
        { nombre: 'El vídeo', hecho: transcrito, dato: p.bruto ? (transcrito ? 'Transcrito' : 'Sin transcribir') : 'Sin vídeo' },
        { nombre: 'Los títulos', hecho: Boolean(c0?.titulos?.length), dato: c0?.titulos?.length ? `${c0.titulos.length} títulos${p.n_ganchos > 1 ? ` · ${p.n_ganchos} arranques` : ''}` : sacando ? 'Proponiendo…' : '' },
        { nombre: 'Los subtítulos', hecho: transcrito, dato: p.sub_estilo ? `${FUENTE_NOMBRE(p.sub_estilo.fuente)} · ${p.sub_estilo.animacion}` : '' },
        { nombre: 'El caption', hecho: Boolean(c0?.textos?.some(Boolean)), dato: p.escribiendo ? 'Escribiendo…' : '' },
        { nombre: 'Los vídeos', hecho: p.versiones.length > 0, dato: p.versiones.length ? `${p.versiones.length} montados${porRevisar ? ` · ${porRevisar} por revisar` : ''}` : `${p.total} por montar` },
      ]
    : [
        { nombre: 'El bruto', hecho: transcrito, dato: p.frases.length ? `${p.frases.length} frases` : p.bruto ? 'Sin partir' : 'Sin vídeo' },
        { nombre: 'Los cuerpos', hecho: usables > 0, dato: usables ? `${usables} elegidos` : '' },
        { nombre: 'Los hooks', hecho: p.hooks.length > 0, dato: p.hooks.length ? `${p.hooks.length} hooks` : 'Sin hooks' },
        { nombre: 'El texto del pie', hecho: Boolean(p.caption), dato: '' },
        { nombre: 'Los vídeos', hecho: p.versiones.length > 0, dato: p.versiones.length ? `${p.versiones.length} montados${porRevisar ? ` · ${porRevisar} por revisar` : ''}` : `${p.total} por montar` },
      ];
  const abierto = { paso: Math.min(Math.max(1, paso), 5), ir, nombres: pasos.map((x) => x.nombre) };

  return (
    <PasoAbierto.Provider value={abierto}>
      <Pasos pasos={pasos} paso={abierto.paso} ir={ir} />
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
        p.entero ? (
          <>
            <SeccionTitulos p={p} d={d} cambiar={cambiar} hacer={hacer} Paso={Paso} NuevoTitulo={NuevoTitulo} />
            <SeccionSubtitulos p={p} cambiar={cambiar} Paso={Paso} />
            <SeccionCaption p={p} d={d} cambiar={cambiar} hacer={hacer} Paso={Paso} Firma={Firma} />
          </>
        ) : abierto.paso > 1 && abierto.paso < 5 && (
          <div className="panel panel-pad aviso">
            Esta grabación es de la versión anterior (clips cortados del vídeo). Ahora el Motor monta el vídeo entero con distintos títulos.
            <button className="btn" onClick={() => window.confirm('Se quitan los clips que hay ahora (los vídeos ya montados se quedan). ¿Seguro?') && cambiar({ entero: true })}>Pasar al vídeo entero</button>
          </div>
        )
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

      {(
        <Paso
          n="5"
          titulo={p.versiones.length ? `Los vídeos (${p.versiones.length})` : 'Los vídeos'}
          ayuda="Cada uno está revisado: que se abre, que dura lo que debe y que el título no tapa la cara. Los que apruebas pasan a la cola; los que descartas se borran."
          extra={porRevisar > 0 && <button className="btn" onClick={() => hacer(() => api(`/api/motor/proyectos/${p.id}/aprobar`, { method: 'POST' }), (r) => `${r.aprobadas} aprobados: ya están en la cola.`)}><Icon name="check" size={14} />Aprobar los {porRevisar}</button>}
        >
          <div className="motor-total">
            <div className="motor-cuenta">
              {cortes ? (
                p.entero
                  ? p.n_ganchos > 1
                    ? <><div><b>{p.n_ganchos}</b><small>arranques</small></div><span>·</span><div><b>{(c0?.titulos || []).length}</b><small>títulos</small></div><span>=</span></>
                    : <><div><b>1</b><small>vídeo entero</small></div><span>×</span><div><b>{c0?.elegidos?.length || 0}</b><small>títulos marcados</small></div><span>=</span></>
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
          {!p.versiones.length && <div className="vacio">Cuando montes los vídeos aparecen aquí, revisados, para aprobarlos o descartarlos.</div>}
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
    </PasoAbierto.Provider>
  );
}

function Version({ v, hacer }) {
  const r = v.revision;
  const cara = r?.cara ? CARA[r.cara] : null;
  const [grande, setGrande] = useState(false);
  return (
    <div className={`motor-version ${v.estado}`}>
      {grande && <Grande v={v} cerrar={() => setGrande(false)} hacer={hacer} />}
      <div className="motor-video">
        {v.pieza?.archivo ? (
          <>
            <video src={v.pieza.archivo.url} poster={urlMiniatura(v.pieza.archivo) || undefined} preload="none" controls playsInline />
            <button type="button" className="motor-grande-btn" title="Verlo en grande" onClick={() => setGrande(true)}><Icon name="eye" size={14} />En grande</button>
          </>
        ) : <div className="motor-sin">{v.estado === 'error' ? <Icon name="x" size={20} /> : <span className="motor-spin" />}</div>}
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

// El vídeo montado a pantalla casi completa (Esc o clic fuera para cerrar)
function Grande({ v, cerrar, hacer }) {
  useEffect(() => {
    const tecla = (e) => { if (e.key === 'Escape') cerrar(); };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, []);
  return (
    <div className="motor-grande" onClick={cerrar} role="dialog" aria-label={`Vídeo ${v.etiqueta}`}>
      <div className="motor-grande-caja" onClick={(e) => e.stopPropagation()}>
        <video src={v.pieza.archivo.url} poster={urlMiniatura(v.pieza.archivo) || undefined} controls autoPlay playsInline />
        <div className="motor-grande-pie">
          <b>{v.etiqueta}</b>
          {v.estado === 'lista' && <button className="btn" onClick={async () => { if (await hacer(() => api(`/api/motor/versiones/${v.id}/aprobar`, { method: 'POST' }))) cerrar(); }}>Aprobar</button>}
          <button className="btn btn-sec" onClick={cerrar}><Icon name="x" size={14} />Cerrar</button>
        </div>
        {v.caption && <pre className="motor-caption">{v.caption}</pre>}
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
