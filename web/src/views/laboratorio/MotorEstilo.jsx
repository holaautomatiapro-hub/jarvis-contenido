import { useEffect, useMemo, useRef, useState } from 'react';
import Icon from '../../components/Icon.jsx';
import { api } from '../../lib/api.js';
import { urlMiniatura } from '../contenido/comun.jsx';
import { ALTO_TITULO, ANIMACIONES, FUENTES, cssSubs, cuadrosSubtitulos, estiloSubs, estiloTitulo, fontFace, htmlTitulo, marcadoSubtitulo, srcRuta, trozosSubtitulos } from '../../lib/estiloReel.js';

// Las tres secciones del vídeo entero en el Motor: los títulos (con su estilo y la vista previa de cada uno), los
// subtítulos (estilo, movimiento, posición y 10 s de vista previa) y el caption. Las vistas previas usan las mismas
// páginas con las que el servidor dibuja los textos del vídeo (web/src/lib/estiloReel.js).

const mmss = (s) => { const n = Math.max(0, Math.round(Number(s) || 0)); return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`; };
const MONTAJES = { avance: 'Avance', desenlace: 'Desenlace primero', pregunta: 'Pregunta y respuesta diferida' };

// Las tipografías cargadas en la página (para los botones de fuente y la vista previa de los subtítulos)
const familia = (id) => `Reel-${id}`;
function Fuentes() {
  return <style>{FUENTES.map((f) => fontFace(familia(f.id), f, srcRuta(f))).join('\n')}</style>;
}

// Un estilo que se ve al momento y se guarda medio segundo después del último cambio
function useEstilo(remoto, normalizar, guardar) {
  const [e, setE] = useState(remoto);
  const t = useRef(null);
  const pendiente = useRef(null);
  const clave = JSON.stringify(remoto);
  useEffect(() => { if (!pendiente.current) setE(remoto); }, [clave]);
  useEffect(() => () => { if (t.current) { clearTimeout(t.current); if (pendiente.current) guardar(pendiente.current); } }, []);
  const poner = (cambios, { ya = false } = {}) => {
    const n = normalizar({ ...e, ...cambios });
    setE(n);
    pendiente.current = { ...(pendiente.current || {}), ...cambios };
    clearTimeout(t.current);
    const enviar = async () => { const c = pendiente.current; pendiente.current = null; t.current = null; await guardar(c); };
    if (ya) enviar(); else t.current = setTimeout(enviar, 500);
  };
  return [e, poner];
}

function Color({ etiqueta, valor, onChange }) {
  return (
    <label className="me-color"><input type="color" value={valor} onChange={(ev) => onChange(ev.target.value)} /><span>{etiqueta}</span></label>
  );
}

function ElegirFuente({ valor, onChange }) {
  return (
    <div className="me-fuentes">
      {FUENTES.map((f) => (
        <button key={f.id} type="button" className={`me-fuente${valor === f.id ? ' on' : ''}`} style={{ fontFamily: `'${familia(f.id)}', ${f.generica}`, fontWeight: f.peso }} onClick={() => onChange(f.id)} title={f.nombre}>
          Aa<small>{f.nombre}</small>
        </button>
      ))}
    </div>
  );
}

// Un lienzo 9:16 con el fotograma del vídeo detrás; dentro, todo se mide en px de 1080×1920
function Lienzo({ ancho, fondo, video = null, children, className = '' }) {
  const s = ancho / 1080;
  return (
    <div className={`me-lienzo ${className}`} style={{ width: ancho, height: Math.round(ancho * 16 / 9), backgroundImage: !video && fondo ? `url(${fondo})` : undefined }}>
      {video}
      <div className="me-escala" style={{ transform: `scale(${s})` }}>{children}</div>
    </div>
  );
}

// El título dibujado igual que en el vídeo (un iframe de 1080×1920 escalado)
function Titulo({ texto, estilo }) {
  const html = useMemo(() => htmlTitulo({ texto, estilo, src: srcRuta(FUENTES.find((f) => f.id === estilo.fuente) || FUENTES[0]) }), [texto, JSON.stringify(estilo)]);
  return <iframe className="me-capa" title="Título" srcDoc={html} tabIndex={-1} />;
}

// Arrastrar con el ratón (o el dedo) dentro de un lienzo: devuelve el desplazamiento en px del vídeo
function useArrastre({ escala, alSoltar, soloVertical = false }) {
  const [d, setD] = useState(null);
  const ini = useRef(null);
  const props = {
    onPointerDown: (ev) => { ev.preventDefault(); ev.currentTarget.setPointerCapture(ev.pointerId); ini.current = { x: ev.clientX, y: ev.clientY }; setD({ x: 0, y: 0 }); },
    onPointerMove: (ev) => { if (ini.current) setD({ x: soloVertical ? 0 : (ev.clientX - ini.current.x) / escala, y: (ev.clientY - ini.current.y) / escala }); },
    onPointerUp: () => { if (ini.current && d && (Math.abs(d.x) > 2 || Math.abs(d.y) > 2)) alSoltar(d); ini.current = null; setD(null); },
    onPointerCancel: () => { ini.current = null; setD(null); },
  };
  return [d, props];
}

// ---------- Los títulos ----------

export function SeccionTitulos({ p, d, cambiar, hacer, Paso, NuevoTitulo }) {
  const c = p.clips[0] || null;
  const titulos = c?.titulos || [];
  const [actual, setActual] = useState(0);
  const [indicaciones, setIndicaciones] = useState(p.indicaciones || '');
  const [e, poner] = useEstilo(p.titulo_estilo, estiloTitulo, (cambios) => cambiar({ tituloEstilo: cambios }));
  const elegidos = new Set(c?.elegidos || []);
  const hechos = new Set(p.versiones.map((v) => v.titulo));
  const sacando = p.estado === 'sacando';
  const fondo = urlMiniatura(p.bruto);
  const k = Math.min(actual, Math.max(0, titulos.length - 1));
  const ANCHO = 300;
  const [arr, propsArr] = useArrastre({ escala: ANCHO / 1080, alSoltar: (m) => poner({ x: e.x + m.x, y: e.y + m.y }, { ya: true }) });
  const marcar = (n) => cambiar({ elegidos: elegidos.has(n) ? [...elegidos].filter((x) => x !== n) : [...elegidos, n] });
  const guardarTitulo = (i, valor) => { if (valor.trim() && valor.trim() !== titulos[i]) cambiar({ clips: [{ ...c, titulos: titulos.map((x, j) => (j === i ? valor : x)) }] }); };
  const quitar = (i) => window.confirm(`¿Quitar «${titulos[i].replace(/\s*\n\s*/g, ' ')}»?${hechos.has(i + 1) ? ' Su vídeo, si aún no lo has aprobado, se borra también.' : ''}`) && cambiar({ quitarTitulo: i + 1 });

  return (
    <Paso n="2" titulo={`Los títulos${titulos.length ? ` (${titulos.length})` : ''}`} ayuda="Al transcribir el vídeo, JARVIS te propone títulos distintos. Edítalos, escribe los tuyos y marca con cuáles quieres vídeo: sale uno por título. Elige cómo se ven y arrastra el título en la vista previa para moverlo.">
      <Fuentes />
      <div className="motor-fila motor-sacar">
        {p.apertura && (
          <label className="motor-cuantas motor-con-apertura" title="Cada versión empieza con un gancho sacado del propio vídeo; desmárcalo para que salga tal cual">
            <input type="checkbox" checked onChange={() => cambiar({ apertura: false })} />Gancho del propio vídeo en cada versión
          </label>
        )}
        <label className="motor-cuantas" title="Cuántos arranques distintos: uno es siempre el vídeo tal cual, sin gancho">Ganchos de inicio
          <select className="campo" value={p.n_ganchos} onChange={(ev) => cambiar({ nGanchos: Number(ev.target.value) })}>
            {[1, 2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{n === 1 ? '1 · solo sin gancho' : `${n} · sin gancho + ${n - 1}`}</option>)}
          </select>
        </label>
        <label className="motor-cuantas">Títulos que propone
          <input className="campo" type="number" min={2} max={10} value={p.variantes} onChange={(ev) => { const n = Number(ev.target.value); if (n >= 2 && n <= 10) cambiar({ variantes: n }); }} />
        </label>
        <input className="campo" value={indicaciones} maxLength={600} placeholder="Opcional: «céntrate en lo de los precios», «más polémicos»…" onChange={(ev) => setIndicaciones(ev.target.value)} onBlur={() => indicaciones !== (p.indicaciones || '') && cambiar({ indicaciones })} />
        <button className="btn" disabled={!p.palabras || sacando || !d.jarvis} onClick={() => hacer(() => api(`/api/motor/proyectos/${p.id}/clips`, { method: 'POST' }), 'JARVIS está escribiendo los títulos: tarda un par de minutos.')}>
          <Icon name="sparkle" size={14} />{sacando ? 'Escribiendo los títulos…' : titulos.length ? `Proponer ${p.variantes} más` : `Proponer ${p.variantes} títulos`}
        </button>
      </div>
      {sacando && <div className="aviso">JARVIS está leyendo la transcripción y escribiendo {p.variantes} títulos distintos…</div>}
      {c?.aviso && <small className="motor-err">{c.aviso}</small>}
      {p.apertura && c && (c.inicio ? (
        <div className="motor-quitado">
          <span>Se quita el arranque: <s>«{c.inicio.quitado}»</s> · después del gancho, el vídeo empieza en <b>«{c.inicio.empieza}…»</b> ({mmss(c.inicio.tiempo)})</span>
          <button className="chip" onClick={() => cambiar({ clips: [{ ...c, inicio: null }] })}>Mantener el arranque original</button>
        </div>
      ) : c.aperturas && <small className="t-dim">El vídeo empieza desde el principio, sin quitar nada.</small>)}

      <div className="me-editor">
        <div className="me-vista">
          <Lienzo ancho={ANCHO} fondo={fondo}>
            <div className="me-mover" style={arr ? { transform: `translate(${arr.x}px, ${arr.y}px)` } : undefined}>
              <Titulo texto={titulos[k] || 'Escribe o propón\nun título'} estilo={e} />
            </div>
            <div className="me-agarre" {...propsArr} title="Arrastra para mover el título" />
          </Lienzo>
          <small className="t-dim">{titulos.length ? `T${k + 1} · arrastra el título para moverlo` : 'Arrastra el título para moverlo'}</small>
        </div>
        <div className="me-controles">
          <span className="label">Tipografía</span>
          <ElegirFuente valor={e.fuente} onChange={(fuente) => poner({ fuente }, { ya: true })} />
          <span className="label">Colores</span>
          <div className="me-fila">
            <Color etiqueta="Letra" valor={e.color} onChange={(color) => poner({ color })} />
            <label className="lab-check me-check"><input type="checkbox" checked={e.caja} onChange={(ev) => poner({ caja: ev.target.checked }, { ya: true })} />Caja detrás</label>
            {e.caja && <Color etiqueta="Caja" valor={e.fondo} onChange={(fondo) => poner({ fondo })} />}
            <button type="button" className="chip" onClick={() => poner({ color: '#000000', fondo: '#ffffff', caja: true }, { ya: true })}>Como Instagram</button>
          </div>
          <label className="me-rango"><span className="label">Tamaño <b>{e.tamano}</b></span>
            <input type="range" min={36} max={120} value={e.tamano} onChange={(ev) => poner({ tamano: Number(ev.target.value) })} />
          </label>
          <span className="label">Posición</span>
          <div className="me-fila">
            <button type="button" className="chip" onClick={() => poner({ x: 540 }, { ya: true })}>Centrar</button>
            <button type="button" className="chip" onClick={() => poner({ x: 540, y: d.titulo.y }, { ya: true })}>Arriba (a la frente)</button>
            <button type="button" className="chip" onClick={() => poner({ x: 540, y: 1300 }, { ya: true })}>Abajo</button>
            <small className="t-dim">{e.y} px desde arriba{e.x !== 540 ? ` · ${e.x > 540 ? 'a la derecha' : 'a la izquierda'}` : ''}. Si no cabe en {ALTO_TITULO} px de alto, se hace más pequeño.</small>
          </div>
        </div>
      </div>

      {titulos.length > 0 ? (
        <>
          {p.n_ganchos === 1 && <div className="me-marcar-todos">
            <label className="lab-check"><input type="checkbox" checked={elegidos.size === titulos.length} onChange={(ev) => cambiar({ elegidos: ev.target.checked ? titulos.map((_, i) => i + 1) : [] })} />Marcar todos</label>
            <small className="t-dim">{elegidos.size} de {titulos.length} marcados: sale un vídeo por cada título marcado.</small>
          </div>}
          <div className="me-titulos">
            {titulos.map((t, i) => (
              <div key={`${i}-${t}`} className={`me-tarjeta${elegidos.has(i + 1) && p.n_ganchos === 1 ? ' on' : ''}${i === k ? ' actual' : ''}`}>
                <button type="button" className="me-mini" onClick={() => setActual(i)} title="Verlo en grande">
                  <Lienzo ancho={132} fondo={fondo}><Titulo texto={t} estilo={e} /></Lienzo>
                </button>
                <div className="me-tarjeta-cuerpo">
                  <div className="me-tarjeta-head">
                    {p.n_ganchos === 1 ? <label className="lab-check"><input type="checkbox" checked={elegidos.has(i + 1)} onChange={() => marcar(i + 1)} /><b>T{i + 1}</b></label> : <b>T{i + 1}</b>}
                    {hechos.has(i + 1) && <small className="t-dim motor-hecho">montado</small>}
                    <button className="icon-btn motor-quitar-titulo" title="Quitar este título" onClick={() => quitar(i)}><Icon name="trash" size={14} /></button>
                  </div>
                  <textarea className="campo" rows={3} defaultValue={t} maxLength={90} onFocus={() => setActual(i)} onBlur={(ev) => guardarTitulo(i, ev.target.value)} />
                  {p.apertura && <Apertura c={c} k={i} cambiar={cambiar} />}
                </div>
              </div>
            ))}
          </div>
        </>
      ) : <div className="vacio">{p.palabras ? (sacando ? 'En un momento salen aquí.' : 'Aún no hay títulos: pide que JARVIS los proponga o escríbelos tú.') : 'Transcribe el vídeo y JARVIS te propone los títulos solo (o escríbelos tú abajo).'}</div>}
      {p.bruto && <NuevoTitulo cambiar={cambiar} primero={!titulos.length} />}
      {p.n_ganchos > 1 && titulos.length > 0 && <Ganchos p={p} d={d} c={c} cambiar={cambiar} hacer={hacer} />}
    </Paso>
  );
}

// Ganchos × títulos: los arranques (el primero, siempre sin gancho) y con qué títulos sale cada uno
function Ganchos({ p, d, c, cambiar, hacer }) {
  const ganchos = (c.ganchosVid || []).slice(0, p.n_ganchos - 1);
  const faltan = p.n_ganchos - 1 - ganchos.length;
  const hechos = new Set(p.versiones.map((v) => `${v.hook > 0 ? v.hook : 0}:${v.titulo}`));
  const entradas = [{ g: 0, nombre: 'Sin gancho', ayuda: 'El vídeo tal cual, desde el principio' }, ...ganchos.map((a, i) => ({ g: i + 1, nombre: `Gancho ${i + 1}`, a }))];
  const marcados = (g) => new Set(g === 0 ? c.elegidos || [] : c.elegidosG?.[g - 1] || []);
  const poner = (g, ts) => cambiar({ elegidosGancho: { g, titulos: ts } });
  const total = entradas.reduce((n, x) => n + marcados(x.g).size, 0);
  const tramo = (a, da, db) => cambiar({ cambiarGancho: { g: a.g, tramo: [a.a.tramo[0] + da, a.a.tramo[1] + db] } });
  return (
    <div className="me-ganchos">
      <div className="me-ganchos-head">
        <div><span className="label">Los vídeos que salen</span><small className="t-dim">Cada arranque con los títulos que marques: {total} {total === 1 ? 'vídeo' : 'vídeos'}. Después del gancho se quita la presentación{c.inicio ? <> y el vídeo sigue en «{c.inicio.empieza}…»</> : ''}. Alarga o acorta cada gancho palabra a palabra: <b>+</b> añade la palabra de al lado, <b>−</b> quita una.</small></div>
        {faltan > 0 && <button className="btn" disabled={p.buscandoGanchos || !d.jarvis || !p.palabras} onClick={() => hacer(() => api(`/api/motor/proyectos/${p.id}/ganchos`, { method: 'POST' }), 'JARVIS está buscando los ganchos en tu vídeo: tarda un par de minutos.')}><Icon name="sparkle" size={14} />{p.buscandoGanchos ? 'Buscando ganchos…' : `Buscar ${faltan} ${faltan === 1 ? 'gancho' : 'ganchos'}`}</button>}
      </div>
      {c.inicio && <div className="motor-quitado"><span>Se quita el arranque en los vídeos con gancho: <s>«{c.inicio.quitado}»</s></span><button className="chip" onClick={() => cambiar({ clips: [{ ...c, inicio: null }] })}>Mantenerlo</button></div>}
      <div className="me-entradas">
        {entradas.map((x) => {
          const m = marcados(x.g);
          return (
            <div key={x.g} className={`me-entrada${m.size ? ' on' : ''}`}>
              <div className="me-entrada-head">
                <b>{x.nombre}</b>
                {x.a?.montaje && <em className={`motor-montaje ${x.a.montaje}`}>{MONTAJES[x.a.montaje]}</em>}
                <small className="t-dim">{x.a ? `${mmss(x.a.tiempos[0])} · ${x.a.duracion.toFixed(1)} s` : x.ayuda}</small>
                {x.a && <button className="icon-btn motor-quitar-titulo" title="Quitar este gancho" onClick={() => window.confirm(`¿Quitar el gancho «${x.a.texto}»? Sus vídeos sin aprobar se borran.`) && cambiar({ quitarGancho: x.g })}><Icon name="trash" size={14} /></button>}
              </div>
              {x.a && (
                <div className="me-frase">
                  <button type="button" className="me-ajuste" disabled={!x.a.antes} title={x.a.antes ? `Empezar antes: «${x.a.antes}»` : 'Ya empieza al principio'} onClick={() => tramo(x, -1, 0)}>+ {x.a.antes || '·'}</button>
                  <button type="button" className="me-ajuste" disabled={x.a.tramo[1] <= x.a.tramo[0]} title="Empezar una palabra más tarde" onClick={() => tramo(x, 1, 0)}>−</button>
                  <span className="me-frase-texto">«{x.a.texto}»</span>
                  <button type="button" className="me-ajuste" disabled={x.a.tramo[1] <= x.a.tramo[0]} title="Acabar una palabra antes" onClick={() => tramo(x, 0, -1)}>−</button>
                  <button type="button" className="me-ajuste" disabled={!x.a.despues} title={x.a.despues ? `Acabar después: «${x.a.despues}»` : 'Ya acaba al final'} onClick={() => tramo(x, 0, 1)}>{x.a.despues || '·'} +</button>
                </div>
              )}
              {x.a?.aviso && <small className="motor-err">{x.a.aviso}</small>}
              {x.a && <label className="lab-check me-check"><input type="checkbox" checked={x.a.quitar} onChange={(ev) => cambiar({ cambiarGancho: { g: x.g, quitar: ev.target.checked } })} />Quitarlo de su sitio (que no se oiga dos veces)</label>}
              <div className="me-entrada-titulos">
                {c.titulos.map((t, i) => (
                  <label key={i} className={`me-chip-titulo${m.has(i + 1) ? ' on' : ''}`} title={t}>
                    <input type="checkbox" checked={m.has(i + 1)} onChange={() => poner(x.g, m.has(i + 1) ? [...m].filter((y) => y !== i + 1) : [...m, i + 1])} />
                    <b>T{i + 1}</b><span>{t.replace(/\s*\n\s*/g, ' ')}</span>{hechos.has(`${x.g}:${i + 1}`) && <small className="motor-hecho">montado</small>}
                  </label>
                ))}
              </div>
              <div className="motor-fila">
                <button type="button" className="chip" onClick={() => poner(x.g, c.titulos.map((_, i) => i + 1))}>Todos</button>
                <button type="button" className="chip" onClick={() => poner(x.g, [])}>Ninguno</button>
                <small className="t-dim">{m.size} {m.size === 1 ? 'vídeo' : 'vídeos'}</small>
              </div>
            </div>
          );
        })}
        {faltan > 0 && Array.from({ length: faltan }, (_, i) => <div key={`f${i}`} className="me-entrada me-entrada-falta"><b>Gancho {ganchos.length + i + 1}</b><small className="t-dim">{p.buscandoGanchos ? 'JARVIS lo está buscando…' : 'Pulsa «Buscar ganchos» y JARVIS lo saca de tu vídeo.'}</small></div>)}
      </div>
    </div>
  );
}

// El gancho sacado del propio vídeo para la versión k
function Apertura({ c, k, cambiar }) {
  const a = c.aperturas?.[k];
  if (!a) return <small className="t-dim">{c.aperturas ? 'Sin gancho: empieza directamente en el vídeo' : 'Vuelve a proponer títulos para elegir los ganchos'}</small>;
  const poner = (v) => cambiar({ clips: [{ ...c, aperturas: c.aperturas.map((x, i) => (i === k ? v : x)) }] });
  return (
    <div className="motor-apertura">
      {a.montaje && <em className={`motor-montaje ${a.montaje}`}>{MONTAJES[a.montaje]}</em>}
      <span>Empieza con: «{a.texto}»</span>
      <small className="t-dim">{mmss(a.tiempos[0])}–{mmss(a.tiempos[1])} · {a.duracion.toFixed(1)} s · {a.quitar ? 'sale de su sitio' : 'se queda también en su sitio'}</small>
      {a.aviso && <small className="motor-err">{a.aviso}</small>}
      <div className="motor-fila">
        <button className="chip" onClick={() => poner({ quitar: !a.quitar })}>{a.quitar ? 'Dejarlo también en su sitio' : 'Quitarlo de su sitio'}</button>
        <button className="chip" onClick={() => poner(null)}><Icon name="x" />Sin gancho</button>
      </div>
    </div>
  );
}

// ---------- Los subtítulos ----------

const POSICIONES = [{ nombre: 'Arriba', y: 420 }, { nombre: 'Centro', y: 960 }, { nombre: 'Abajo', y: 1240 }, { nombre: 'Muy abajo', y: 1560 }];

export function SeccionSubtitulos({ p, cambiar, Paso }) {
  const [e, poner] = useEstilo(p.sub_estilo, estiloSubs, (cambios) => cambiar({ subEstilo: cambios }));
  const video = useRef(null);
  const [t, setT] = useState(0);
  const [sonando, setSonando] = useState(false);
  const ANCHO = 270;
  const [arr, propsArr] = useArrastre({ escala: ANCHO / 1080, soloVertical: true, alSoltar: (m) => poner({ y: e.y + m.y }, { ya: true }) });
  const desde = p.muestra?.desde || 0;
  const cuadros = useMemo(() => cuadrosSubtitulos(trozosSubtitulos(p.muestra?.palabras || [], [{ trozos: [[desde, desde + 10]] }]), e.animacion), [p.muestra, e.animacion]);
  // Sin reproducir: la primera frase (en su momento más completo) para ver el estilo
  const quieto = cuadros.find((x) => x.escala === 1 && (x.visibles ?? 0) >= (x.palabras?.length || 0)) || cuadros[0] || { palabras: ['Así', 'quedan', 'tus', 'subtítulos'], activa: e.animacion === 'karaoke' ? 1 : -1 };
  const cuadro = sonando ? cuadros.find((x) => t >= x.ini && t < x.fin) : quieto;
  const tituloEstilo = p.titulo_estilo;
  const titulo = p.clips[0]?.titulos?.[0];

  useEffect(() => {
    if (!sonando) return undefined;
    let id;
    const paso = () => {
      const v = video.current;
      if (v) {
        if (v.currentTime >= desde + 10 || v.ended) v.currentTime = desde;
        setT(v.currentTime - desde);
      }
      id = requestAnimationFrame(paso);
    };
    id = requestAnimationFrame(paso);
    return () => cancelAnimationFrame(id);
  }, [sonando, desde]);
  const tocar = async () => {
    const v = video.current;
    if (!v) return;
    if (sonando) { v.pause(); setSonando(false); return; }
    if (v.currentTime < desde || v.currentTime >= desde + 10) v.currentTime = desde;
    try { await v.play(); setSonando(true); } catch { setSonando(false); }
  };

  return (
    <Paso n="3" titulo="Los subtítulos" ayuda="Lo que dices, en frases cortas, al tiempo del vídeo. Elige la letra, los colores, cómo se mueven y arrástralos arriba o abajo en la vista previa.">
      <label className="lab-check motor-subs"><input type="checkbox" checked={p.subtitulos} disabled={!p.palabras} onChange={(ev) => cambiar({ subtitulos: ev.target.checked })} /><span><b>Poner subtítulos en los vídeos</b><small className="t-dim">{p.palabras ? 'Opcional: si no lo marcas, los vídeos salen sin subtítulos.' : 'Para ponerlos hace falta transcribir el vídeo.'}</small></span></label>
      <div className={`me-editor${p.subtitulos ? '' : ' me-apagado'}`}>
        <div className="me-vista">
          <Lienzo
            ancho={ANCHO}
            fondo={urlMiniatura(p.bruto)}
            className={`encuadre-${p.encuadre}`}
            video={p.bruto ? <video ref={video} className="me-video" src={p.bruto.url} poster={urlMiniatura(p.bruto) || undefined} preload="metadata" playsInline onPause={() => setSonando(false)} /> : null}
          >
            {titulo && <Titulo texto={titulo} estilo={tituloEstilo} />}
            <style>{cssSubs(e, familia(e.fuente))}</style>
            <div className="me-mover" style={arr ? { transform: `translate(0, ${arr.y}px)` } : undefined} dangerouslySetInnerHTML={{ __html: marcadoSubtitulo(cuadro) }} />
            <div className="me-agarre" {...propsArr} title="Arrastra arriba o abajo para moverlos" />
          </Lienzo>
          <div className="me-play">
            <button className="btn btn-sec" disabled={!p.bruto} onClick={tocar}><Icon name={sonando ? 'pause' : 'play'} size={14} />{sonando ? 'Parar' : 'Ver 10 segundos'}</button>
            <small className="t-dim">{sonando ? `${t.toFixed(1)} / 10 s` : p.muestra?.palabras?.length ? 'Con lo que dices al principio del vídeo' : 'Transcribe el vídeo para verlos con tus palabras'}</small>
          </div>
        </div>
        <div className="me-controles">
          <span className="label">Tipografía</span>
          <ElegirFuente valor={e.fuente} onChange={(fuente) => poner({ fuente }, { ya: true })} />
          <span className="label">Colores</span>
          <div className="me-fila">
            <Color etiqueta="Letra" valor={e.color} onChange={(color) => poner({ color })} />
            <Color etiqueta="Borde" valor={e.borde} onChange={(borde) => poner({ borde })} />
            {e.animacion === 'karaoke' && <Color etiqueta="Palabra que dices" valor={e.resalte} onChange={(resalte) => poner({ resalte })} />}
            <label className="lab-check me-check"><input type="checkbox" checked={e.mayusculas} onChange={(ev) => poner({ mayusculas: ev.target.checked }, { ya: true })} />MAYÚSCULAS</label>
          </div>
          <span className="label">Movimiento</span>
          <div className="me-animaciones">
            {ANIMACIONES.map((a) => (
              <button key={a.id} type="button" className={`motor-opcion${e.animacion === a.id ? ' on' : ''}`} onClick={() => poner({ animacion: a.id }, { ya: true })}>
                <b>{a.nombre}</b><small>{a.ayuda}</small>
              </button>
            ))}
          </div>
          <label className="me-rango"><span className="label">Tamaño <b>{e.tamano}</b></span>
            <input type="range" min={36} max={120} value={e.tamano} onChange={(ev) => poner({ tamano: Number(ev.target.value) })} />
          </label>
          <label className="me-rango"><span className="label">Altura <b>{e.y} px</b></span>
            <input type="range" min={200} max={1780} step={10} value={e.y} onChange={(ev) => poner({ y: Number(ev.target.value) })} />
          </label>
          <div className="me-fila">{POSICIONES.map((x) => <button key={x.y} type="button" className={`chip${e.y === x.y ? ' on' : ''}`} onClick={() => poner({ y: x.y }, { ya: true })}>{x.nombre}</button>)}</div>
        </div>
      </div>
    </Paso>
  );
}

// ---------- El caption ----------

export function SeccionCaption({ p, cambiar, Paso, Firma, d, hacer }) {
  const c = p.clips[0] || null;
  const [abierto, setAbierto] = useState(null);
  const base = (k) => (String(c.textos?.[k] || '').trim() ? c.textos[k] : [c.ganchos?.[k], c.cita ? `«${c.cita}»` : ''].filter(Boolean).join('\n\n'));
  const guardar = (k, valor) => {
    if (valor.trim() === base(k).trim()) return;
    cambiar({ clips: [{ ...c, textos: c.titulos.map((_, i) => (i === k ? valor : c.textos?.[i] || '')) }] });
  };
  const escribir = (titulos) => hacer(() => api(`/api/motor/proyectos/${p.id}/captions`, { method: 'POST', body: { titulos } }), titulos ? 'JARVIS está escribiendo ese caption: tarda un minuto.' : 'JARVIS está escribiendo los captions: tarda un par de minutos.');
  const puede = d.jarvis && p.palabras > 0 && !p.escribiendo;
  return (
    <Paso
      n="4"
      titulo="El caption"
      ayuda="El texto que acompaña a cada vídeo en Instagram. Escríbelo tú o pide que JARVIS lo escriba a partir de su título y de lo que dices en el vídeo. Al final va siempre tu cierre. Luego puedes cambiarlo en cada uno desde Reel AI Engine."
      extra={c?.titulos?.length > 0 && <button className="btn" disabled={!puede} onClick={() => escribir(null)} title={!p.palabras ? 'Primero transcribe el vídeo' : ''}><Icon name="sparkle" size={14} />{p.escribiendo ? 'Escribiendo…' : 'Escribir todos con IA'}</button>}
    >
      {p.escribiendo && <div className="aviso">JARVIS está leyendo lo que dices en el vídeo y escribiendo los captions…</div>}
      {c?.titulos?.length ? (
        <div className="me-captions">
          {c.titulos.map((t, k) => (
            <div key={`${k}-${t}-${base(k)}`} className="me-caption">
              <span className="me-caption-t"><b>T{k + 1}</b>{t.replace(/\s*\n\s*/g, ' ')}</span>
              <textarea className="campo" rows={6} defaultValue={base(k)} maxLength={2200} placeholder="El caption de esta versión (sin tu cierre, que se añade solo)" onBlur={(ev) => guardar(k, ev.target.value)} />
              <div className="motor-fila">
                <button className="chip" disabled={!puede} onClick={() => escribir([k + 1])}><Icon name="sparkle" />Escribir con IA</button>
                <button className="chip motor-ver-caption" onClick={() => setAbierto(abierto === k ? null : k)}><Icon name="doc" />{abierto === k ? 'Ocultar' : 'Ver con el cierre'}</button>
              </div>
              {abierto === k && <pre className="motor-caption">{c.captions?.[k]}</pre>}
            </div>
          ))}
        </div>
      ) : <div className="vacio">Cuando haya títulos, aquí ves y escribes el caption de cada uno.</div>}
      <Firma firma={d.firma} hacer={hacer} />
      {!d.firma.cierre && <small className="motor-err">Escribe tu cierre (presentación + «Comenta … 👇») para que vaya en todos los captions.</small>}
    </Paso>
  );
}
