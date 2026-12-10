import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import Icon from '../../components/Icon.jsx';
import { api, useRecurso } from '../../lib/api.js';
import { subirArchivo, urlMiniatura } from '../contenido/comun.jsx';
import ElegirBiblioteca from '../contenido/ElegirBiblioteca.jsx';
import { FondoHorizontal, SeccionCaption, SeccionSubtitulos, SeccionTitulos } from './MotorEstilo.jsx';
import { fuenteDe } from '../../lib/estiloReel.js';
import { EditarVideo, Validar, textoDestino } from './MotorPiezas.jsx';

const FUENTE_NOMBRE = (id) => fuenteDe(id)?.nombre || id;

// Motor de reels: grabas una vez (el cuerpo del guion y varios hooks) y salen muchas versiones para publicarlas como
// reels de prueba todo el mes. Cada grabación se guarda: puedes empezar otra y volver a la anterior cuando quieras.

const mmss = (s) => { const n = Math.max(0, Math.round(Number(s) || 0)); return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`; };
const COLOR = (i) => `hsl(${(250 + i * 37) % 360} 70% 62%)`;
const ESTADO = { pendiente: 'En espera', montando: 'Montando…', lista: 'Por revisar', aprobada: 'Validado', error: 'Error' };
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
      <Grabaciones proyectos={proyectos} actual={p} elegir={setSel} nuevo={nuevo} />
      {aviso && <div className={`aviso ${aviso.tipo}`}>{aviso.texto}</div>}
      {!p ? (
        <div className="panel panel-pad vacio">Empieza con <b>Nueva grabación</b>: sube un vídeo tuyo hablando a cámara y saca de él todos los reels que quieras.</div>
      ) : (
        <div className="lab-col">
          <Proyecto key={p.id} p={p} d={d} cambiar={cambiar} hacer={hacer} onBorrado={() => setSel(null)} />
        </div>
      )}
    </div>
  );
}

// Las grabaciones guardadas: se abre la que quieras y sigues donde la dejaste
function Grabaciones({ proyectos, actual, elegir, nuevo }) {
  const fecha = (x) => { const t = String(x || ''); return t ? `${t.slice(8, 10)}/${t.slice(5, 7)}` : ''; };
  return (
    <div className="panel panel-pad motor-grabaciones">
      <div className="panel-head">
        <div><span className="label">Tus grabaciones</span><p className="ayuda">Cada grabación se guarda con sus títulos, ganchos y vídeos. Empieza otra cuando quieras y vuelve a esta desde aquí.</p></div>
        <button className="btn" onClick={nuevo}><Icon name="plus" size={14} />Nueva grabación</button>
      </div>
      {proyectos.length > 0 && (
        <div className="motor-grab-lista">
          {proyectos.map((x) => {
            const validados = x.versiones.filter((v) => v.estado === 'aprobada').length;
            const porRevisar = x.versiones.filter((v) => v.estado === 'lista').length;
            const mini = x.bruto ? urlMiniatura(x.bruto) : null;
            return (
              <button key={x.id} type="button" className={`motor-grab${actual?.id === x.id ? ' on' : ''}`} onClick={() => elegir(x.id)}>
                <span className="motor-grab-mini">{mini ? <img src={mini} alt="" loading="lazy" /> : <Icon name="play" size={16} />}</span>
                <span className="motor-grab-txt">
                  <b>{x.nombre || 'Sin nombre'}</b>
                  <small>{fecha(x.creado)}{x.versiones.length ? ` · ${x.versiones.length} ${x.versiones.length === 1 ? 'vídeo' : 'vídeos'}` : x.bruto ? ' · sin montar' : ' · sin vídeo'}{validados ? ` · ${validados} ${validados === 1 ? 'validado' : 'validados'}` : ''}{porRevisar ? ` · ${porRevisar} por revisar` : ''}</small>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

const esVideoArchivo = (a) => /^video\//.test(a?.mime || '') || /\.(mp4|mov|m4v|webm)$/i.test(a?.path || a?.nombre || '');
// La biblioteca, solo con lo que tiene vídeo (se carga al abrirla)
function VideosBiblioteca({ onElegir, onClose }) {
  const [data] = useRecurso('/api/contenido', null);
  const piezas = useMemo(() => (data?.piezas || []).filter((p) => (p.archivos || []).some(esVideoArchivo)), [data]);
  // El modal va dentro de la zona de soltar: que los clics no la abran
  return (
    <div onClick={(e) => e.stopPropagation()} onDrop={(e) => e.stopPropagation()} role="presentation">
      {!data ? null : <ElegirBiblioteca piezas={piezas} carpetas={data.carpetas || []} onElegir={onElegir} onClose={onClose} ayuda="Se usa su vídeo tal cual: la pieza se queda en la biblioteca (no la borres mientras trabajas con esta grabación)." />}
    </div>
  );
}

function Subir({ etiqueta, multiple = false, onSubidos, deshabilitado, audio = false }) {
  const ref = useRef(null);
  const [subiendo, setSubiendo] = useState(null);
  const [error, setError] = useState(null);
  const [biblioteca, setBiblioteca] = useState(false);
  // De la biblioteca: se usa el vídeo tal cual (la pieza se queda donde está)
  const deBiblioteca = async (lista) => {
    setBiblioteca(false);
    const videos = lista.flatMap(({ pieza }) => (pieza.archivos || []).filter(esVideoArchivo));
    if (!videos.length) { setError('Esa pieza no tiene ningún vídeo'); return; }
    setError(null);
    try { await onSubidos(multiple ? videos : videos.slice(0, 1)); } catch (e) { setError(e.message); }
  };
  const elegir = async (files) => {
    setError(null);
    const lista = [...files];
    const subidos = [];
    try {
      for (const [i, f] of lista.entries()) {
        setSubiendo(lista.length > 1 ? `Subiendo ${i + 1} de ${lista.length}…` : 'Subiendo…');
        subidos.push(await subirArchivo(f, { audio }));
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
      <div><b>{subiendo || etiqueta}</b><small>{error || 'Arrástralo aquí, haz clic para elegirlo o cógelo de la biblioteca'}</small></div>
      <button type="button" className="btn btn-sec motor-soltar-bib" disabled={deshabilitado || Boolean(subiendo)} onClick={(e) => { e.stopPropagation(); setBiblioteca(true); }}><Icon name="book" size={14} />De la biblioteca</button>
      <input ref={ref} type="file" accept={audio ? 'audio/*,.mp3,.m4a,.wav,video/*,.mp4,.mov' : 'video/*,.mp4,.mov,.m4v'} multiple={multiple} hidden onChange={(e) => e.target.files?.length && elegir(e.target.files)} />
      {biblioteca && <VideosBiblioteca onElegir={deBiblioteca} onClose={() => setBiblioteca(false)} />}
    </div>
  );
}

// Variar cada versión (en pruebas): cada vídeo sale con su zoom, su color, su ritmo y su música, para los reels de
// prueba. Solo afecta a lo que montes a partir de ahora en esta grabación.
function Variar({ p, cambiar }) {
  const pistas = p.musica || [];
  return (
    <div className="motor-variar">
      <label className="lab-check"><input type="checkbox" checked={p.variar} onChange={(e) => cambiar({ variar: e.target.checked })} />
        <span><b>Variar cada versión <span className="chip">en pruebas</span></b>
          <small className="t-dim">El primer vídeo sale tal cual. Los demás, cada uno con otro zoom y encuadre, otro color, un ritmo algo más rápido (2–6 %), los subtítulos un poco más arriba o abajo y, si subes música, una pista de fondo por debajo de tu voz. Para que los reels de prueba no sean el mismo vídeo con otro texto. Solo cambia lo que montes a partir de ahora: para ver el efecto en uno ya montado, elimínalo y vuelve a montarlo.</small>
        </span>
      </label>
      {p.variar && (
        <div className="motor-variar-musica">
          {pistas.map((m, i) => (
            <div key={m.path} className="motor-pista">
              <Icon name="voice" size={14} /><span>{m.nombre}</span>
              <audio src={m.url} controls preload="none" />
              <button className="chip" onClick={() => cambiar({ musica: pistas.filter((_, k) => k !== i) })}><Icon name="x" />Quitar</button>
            </div>
          ))}
          {pistas.length < 10 && <Subir audio multiple etiqueta={pistas.length ? 'Añadir otra pista de música' : 'Música de fondo (opcional): suelta aquí una o varias pistas'} onSubidos={(l) => cambiar({ musica: [...pistas, ...l].slice(0, 10) })} />}
          {pistas.length > 0 && <small className="t-dim">Cada vídeo coge una pista distinta, por turnos, muy bajita por debajo de la voz.</small>}
        </div>
      )}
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
      {p.encuadre === 'ajustar' && <div className="motor-fondo"><small className="t-dim">Color de fondo</small><FondoHorizontal valor={p.fondo} onChange={(fondo) => cambiar({ fondo })} /></div>}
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
  // Los que se pueden compartir como reels de prueba: montados y sin publicar ni programar (por revisar o en la biblioteca)
  const compartibles = p.versiones.filter((v) => v.pieza && !v.pieza.fecha && !['publicado', 'procesando'].includes(v.pieza.ig_estado) && (v.estado === 'lista' || (v.estado === 'aprobada' && ['biblioteca', 'engine'].includes(v.destino?.tipo || 'biblioteca')))).length;
  const transcrito = cortes ? p.palabras > 0 : p.frases.length > 0;
  const borrar = async () => {
    if (!window.confirm(`¿Borrar «${p.nombre}»? Los vídeos sin validar se borran; los validados se quedan en Contenido.`)) return;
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
  const [validarTodos, setValidarTodos] = useState(false);
  useEffect(() => { setPaso(leerPaso(p.id)); }, [p.id]);
  const ir = (n) => {
    setPaso(n);
    try { localStorage.setItem(`motor-paso-${p.id}`, String(n)); } catch { /* sin almacenamiento: no pasa nada */ }
    window.scrollTo?.({ top: 0, behavior: 'smooth' });
  };
  const c0 = p.clips?.[0];
  const listas = c0?.listas || [];
  const nTit = listas.reduce((n, l) => n + l.length, 0);
  const pasos = cortes
    ? [
        { nombre: 'El vídeo', hecho: transcrito, dato: p.bruto ? (transcrito ? 'Transcrito' : 'Sin transcribir') : 'Sin vídeo' },
        { nombre: 'Los títulos', hecho: nTit > 0, dato: nTit ? `${nTit} títulos${(c0.listas?.length || 1) > 1 ? ` · ${c0.listas.length} arranques` : ''}` : sacando ? 'Generando…' : '' },
        { nombre: 'Los subtítulos', hecho: transcrito, dato: p.sub_estilo ? `${FUENTE_NOMBRE(p.sub_estilo.fuente)} · ${p.sub_estilo.animacion}` : '' },
        { nombre: 'El caption', hecho: Boolean(c0?.listas?.some((l) => l.some((it) => it.cap))), dato: p.escribiendo ? 'Escribiendo…' : '' },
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
        <label className="lab-campo motor-nombre"><span className="label">Nombre de la grabación</span>
          <input className="campo" defaultValue={p.nombre} key={p.nombre} maxLength={60} placeholder="Por ejemplo: el tema del guion" onBlur={(e) => { const n = e.target.value.trim(); if (n && n !== p.nombre) cambiar({ nombre: n }); }} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
        </label>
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
            <SeccionTitulos p={p} d={d} cambiar={cambiar} hacer={hacer} Paso={Paso} />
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
          ayuda="Cada uno está revisado: que se abre, que dura lo que debe y que el título no tapa la cara. Puedes verlo, descargarlo, editarlo, eliminarlo o darlo por válido y decidir a dónde va."
          extra={(porRevisar > 1 || compartibles > 0) && (
            <span className="motor-fila">
              {compartibles > 0 && <button className="btn btn-sec" onClick={() => setValidarTodos('pruebas')} title="Programar todos como reels de prueba: solo los ven quienes no te siguen"><Icon name="publish" size={14} />Compartir {compartibles === 1 ? 'como reel' : `los ${compartibles} como reels`} de prueba</button>}
              {porRevisar > 1 && <button className="btn" onClick={() => setValidarTodos('biblioteca')}><Icon name="check" size={14} />Validar los {porRevisar}</button>}
            </span>
          )}
        >
          {validarTodos && <Validar todos={`/api/motor/proyectos/${p.id}/aprobar`} inicial={validarTodos === true ? 'biblioteca' : validarTodos} cola={d.cola} ig={d.instagram} cerrar={() => setValidarTodos(false)} hacer={hacer} />}
          <Variar p={p} cambiar={cambiar} />
          <div className="motor-total">
            <div className="motor-cuenta">
              {cortes ? (
                p.entero
                  ? p.n_ganchos > 1
                    ? <>{listas.map((l, g) => <div key={g}><b>{l.length}</b><small>{g ? `gancho ${g}` : 'sin gancho'}</small></div>).reduce((acc, x, i) => (i ? [...acc, <span key={`m${i}`}>+</span>, x] : [x]), [])}<span>=</span></>
                    : <><div><b>1</b><small>vídeo entero</small></div><span>×</span><div><b>{nTit}</b><small>títulos</small></div><span>=</span></>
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
          {!p.versiones.length && <div className="vacio">Cuando montes los vídeos aparecen aquí, revisados, para validarlos, editarlos o eliminarlos.</div>}
          {grupos.map((g) => (
            <div key={g.id} className="motor-grupo">
              {g.titulo && <div className="label motor-sub">{g.titulo}</div>}
              <div className="motor-versiones">
                {g.versiones.map((v) => <Version key={v.id} p={p} d={d} v={v} hacer={hacer} />)}
              </div>
            </div>
          ))}
        </Paso>
      )}
    </PasoAbierto.Provider>
  );
}

function Version({ p, d, v, hacer }) {
  const r = v.revision;
  const cara = r?.cara ? CARA[r.cara] : null;
  const [ver, setVer] = useState(null); // 'grande' | 'validar' | 'editar'
  const cerrar = () => setVer(null);
  const fuera = v.pieza?.ig_estado === 'publicado' || v.pieza?.ig_estado === 'procesando';
  const dest = v.estado === 'aprobada' ? textoDestino(v) : null;
  const engine = (si) => hacer(() => api(`/api/motor/versiones/${v.id}/engine`, { method: 'POST', body: { si } }), si ? 'En el Reel AI Engine: lo publicará en el feed cuando le toque.' : 'Fuera del Reel AI Engine.');
  const eliminar = () => window.confirm(`¿Eliminar el vídeo ${v.etiqueta}? ${v.estado === 'aprobada' ? 'Se quita también de Contenido.' : ''}`) && hacer(() => api(`/api/motor/versiones/${v.id}`, { method: 'DELETE' }), 'Eliminado.');
  return (
    <div className={`motor-version ${v.estado}`}>
      {ver === 'grande' && <Grande v={v} cerrar={cerrar} validar={() => setVer('validar')} />}
      {ver === 'validar' && <Validar ids={[v.id]} ig={d.instagram} cerrar={cerrar} hacer={hacer} />}
      {ver === 'editar' && <EditarVideo p={p} d={d} v={v} cerrar={cerrar} hacer={hacer} />}
      <div className="motor-video">
        {v.pieza?.archivo ? (
          <>
            <video src={v.pieza.archivo.url} poster={urlMiniatura(v.pieza.archivo) || undefined} preload="none" controls playsInline />
            <button type="button" className="motor-grande-btn" title="Verlo en grande" onClick={() => setVer('grande')}><Icon name="eye" size={14} />En grande</button>
          </>
        ) : <div className="motor-sin">{v.estado === 'error' ? <Icon name="x" size={20} /> : <span className="motor-spin" />}</div>}
      </div>
      <b>{v.etiqueta}</b>
      {v.receta?.titulo && <small className="motor-version-titulo" title={v.receta.titulo}>{v.receta.titulo.replace(/\n/g, ' ')}</small>}
      {dest ? (
        <small className={`motor-estado aprobada${dest.mal ? ' mal' : ''}`}><Icon name="check" size={11} />{dest.enlace ? <a href={dest.enlace} target="_blank" rel="noreferrer">{dest.texto}</a> : dest.texto}</small>
      ) : <small className={`motor-estado ${v.estado}`}>{ESTADO[v.estado] || v.estado}</small>}
      {v.enEngine && v.destino?.tipo !== 'engine' && <small className="motor-estado aprobada"><Icon name="layers" size={11} />También en el Reel AI Engine</small>}
      {r?.abre && <small className="motor-revision ok" title={`Esperado ${r.esperado} s`}><Icon name="check" size={11} />{r.tamano} · {mmss(r.duracion)}</small>}
      {r?.variacion && <small className="motor-revision" title="Variar cada versión (en pruebas)">{r.variacion}</small>}
      {cara && <small className={`motor-revision ${cara[1]}`} title={r.caraMotivo || ''}>{cara[1] === 'ok' ? <Icon name="check" size={11} /> : cara[1] === 'mal' ? <Icon name="x" size={11} /> : null}{cara[0]}</small>}
      {v.error && <small className="motor-err">{v.error}</small>}
      <div className="motor-fila motor-acciones">
        {v.estado === 'lista' && <button className="btn" onClick={() => setVer('validar')}><Icon name="check" size={14} />Validar</button>}
        {v.estado === 'aprobada' && !fuera && <button className="btn btn-sec" onClick={() => setVer('validar')} title="Llevarlo a otro sitio">Cambiar destino</button>}
        {['lista', 'aprobada', 'error'].includes(v.estado) && !fuera && <button className="icon-btn" title="Editarlo (título, gancho, subtítulos, encuadre, caption)" onClick={() => setVer('editar')}><Icon name="pen" size={14} /></button>}
        {v.estado === 'aprobada' && v.pieza && (v.enEngine
          ? <button className="icon-btn" title="Sacarlo del Reel AI Engine (sigue en la biblioteca)" onClick={() => engine(false)}><Icon name="layers" size={14} style={{ opacity: 0.45 }} /></button>
          : <button className="btn btn-sec" title="El Engine publicará su propia copia en el feed cuando le toque, aunque ya haya salido como reel de prueba" onClick={() => engine(true)}><Icon name="layers" size={14} />Al Engine</button>)}
        {v.pieza?.archivo && <a className="icon-btn" href={v.pieza.archivo.url} download={v.pieza.archivo.nombre} title={`Descargar ${v.pieza.archivo.nombre}`}><Icon name="publish" size={14} style={{ transform: 'rotate(180deg)' }} /></a>}
        {v.estado !== 'montando' && !fuera && <button className="icon-btn" title="Eliminarlo" onClick={eliminar}><Icon name="trash" size={14} /></button>}
      </div>
    </div>
  );
}

// El vídeo montado a pantalla casi completa (Esc o clic fuera para cerrar)
function Grande({ v, cerrar, validar }) {
  useEffect(() => {
    const tecla = (e) => { if (e.key === 'Escape') cerrar(); };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, []);
  const caption = v.receta?.caption || v.caption;
  return (
    <div className="motor-grande" onClick={cerrar} role="dialog" aria-label={`Vídeo ${v.etiqueta}`}>
      <div className="motor-grande-caja" onClick={(e) => e.stopPropagation()}>
        <video src={v.pieza.archivo.url} poster={urlMiniatura(v.pieza.archivo) || undefined} controls autoPlay playsInline />
        <div className="motor-grande-pie">
          <b>{v.etiqueta}</b>
          {v.estado === 'lista' && <button className="btn" onClick={validar}><Icon name="check" size={14} />Validar</button>}
          <button className="btn btn-sec" onClick={cerrar}><Icon name="x" size={14} />Cerrar</button>
        </div>
        {caption && <pre className="motor-caption">{caption}</pre>}
      </div>
    </div>
  );
}
