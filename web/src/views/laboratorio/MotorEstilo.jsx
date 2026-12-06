import { useEffect, useMemo, useRef, useState } from 'react';
import Icon from '../../components/Icon.jsx';
import { api } from '../../lib/api.js';
import { urlMiniatura } from '../contenido/comun.jsx';
import { ALTO_TITULO, ANIMACIONES, FUENTES, cssSubs, cuadrosSubtitulos, estiloSubs, estiloTitulo, fontFace, htmlTitulo, huecosLimpieza, marcadoSubtitulo, srcRuta, trozosSubtitulos } from '../../lib/estiloReel.js';
import { ElegirTramo, VistaPrevia, recetaDeTitulo, usePalabras } from './MotorPiezas.jsx';
import { Transcripcion } from './MotorTexto.jsx';

// Las tres secciones del vídeo entero en el Motor: los títulos (con su estilo y la vista previa de cada uno), los
// subtítulos (estilo, movimiento, posición y 10 s de vista previa) y el caption. Las vistas previas usan las mismas
// páginas con las que el servidor dibuja los textos del vídeo (web/src/lib/estiloReel.js).

const mmss = (s) => { const n = Math.max(0, Math.round(Number(s) || 0)); return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`; };
const MONTAJES = { avance: 'Avance', desenlace: 'Desenlace primero', pregunta: 'Pregunta y respuesta diferida' };

// Las tipografías cargadas en la página (para los botones de fuente y la vista previa de los subtítulos)
export const familia = (id) => `Reel-${id}`;
export function Fuentes() {
  return <style>{FUENTES.map((f) => fontFace(familia(f.id), f, srcRuta(f))).join('\n')}</style>;
}

// Un estilo que se ve al momento y se guarda medio segundo después del último cambio
export function useEstilo(remoto, normalizar, guardar) {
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

export function Color({ etiqueta, valor, onChange }) {
  return (
    <label className="me-color"><input type="color" value={valor} onChange={(ev) => onChange(ev.target.value)} /><span>{etiqueta}</span></label>
  );
}

// El fondo del vídeo horizontal: negro de serie, el color que quieras o tu propio vídeo difuminado
const FONDOS = [{ id: '#000000', nombre: 'Negro' }, { id: '#ffffff', nombre: 'Blanco' }];
export function FondoHorizontal({ valor = '#000000', onChange }) {
  const v = valor || '#000000';
  const otro = v !== 'difuminado' && !FONDOS.some((f) => f.id === v);
  return (
    <div className="me-fila me-fondo">
      {FONDOS.map((f) => <button key={f.id} type="button" className={`chip${v === f.id ? ' on' : ''}`} onClick={() => onChange(f.id)}><i className="me-muestra" style={{ background: f.id }} />{f.nombre}</button>)}
      <label className={`chip me-otro${otro ? ' on' : ''}`} title="Elige cualquier color"><input type="color" value={v === 'difuminado' ? '#000000' : v} onChange={(ev) => onChange(ev.target.value)} />Otro color</label>
      <button type="button" className={`chip${v === 'difuminado' ? ' on' : ''}`} title="Tu propio vídeo, ampliado y desenfocado" onClick={() => onChange('difuminado')}>Difuminado</button>
    </div>
  );
}

export function ElegirFuente({ valor, onChange }) {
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

// Un lienzo 9:16 con el vídeo (o su fotograma) como sale en el reel: a pantalla completa, horizontal (entero sobre un
// fondo difuminado) o en doble pantalla (arriba el otro vídeo). Dentro, todo se mide en px de 1080×1920.
export function Lienzo({ ancho, fondo, video = null, encuadre = 'llenar', relleno = '#000000', arriba = null, children, className = '' }) {
  const s = ancho / 1080;
  return (
    <div className={`me-lienzo encuadre-${encuadre} ${className}`} style={{ width: ancho, height: Math.round(ancho * 16 / 9), '--fondo': fondo ? `url("${fondo}")` : 'none' }}>
      {encuadre === 'ajustar' && (relleno === 'difuminado' ? <div className="me-difuminado" /> : <div className="me-relleno" style={{ background: relleno || '#000000' }} />)}
      {encuadre === 'doble' && <div className="me-arriba" style={arriba ? { backgroundImage: `url("${arriba}")` } : undefined}>{!arriba && <span>El vídeo de arriba</span>}</div>}
      <div className="me-tu">{video || <div className="me-foto" />}</div>
      <div className="me-escala" style={{ transform: `scale(${s})` }}>{children}</div>
    </div>
  );
}

// El título dibujado igual que en el vídeo (un iframe de 1080×1920 escalado)
export function Titulo({ texto, estilo }) {
  const html = useMemo(() => htmlTitulo({ texto, estilo, src: srcRuta(FUENTES.find((f) => f.id === estilo.fuente) || FUENTES[0]) }), [texto, JSON.stringify(estilo)]);
  return <iframe className="me-capa" title="Título" srcDoc={html} tabIndex={-1} />;
}

// Arrastrar con el ratón (o el dedo) dentro de un lienzo: devuelve el desplazamiento en px del vídeo
export function useArrastre({ escala, alSoltar, soloVertical = false }) {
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

const OPCIONES_GANCHOS = [1, 2, 3, 4, 5, 6].map((n) => ({ n, nombre: n === 1 ? 'Sin ganchos: el vídeo tal cual' : `${n - 1} ${n === 2 ? 'gancho' : 'ganchos'} + el vídeo tal cual` }));

export function SeccionTitulos({ p, d, cambiar, hacer, Paso }) {
  const c = p.clips[0] || null;
  const listas = c?.listas || [];
  const nTitulos = listas.reduce((n, l) => n + l.length, 0);
  const [actual, setActual] = useState(null);
  const [e, poner] = useEstilo(p.titulo_estilo, estiloTitulo, (cambios) => cambiar({ tituloEstilo: cambios }));
  const sacando = p.estado === 'sacando';
  const fondo = urlMiniatura(p.bruto);
  const ANCHO = 280;
  const [arr, propsArr] = useArrastre({ escala: ANCHO / 1080, alSoltar: (m) => poner({ x: e.x + m.x, y: e.y + m.y }, { ya: true }) });
  const muestra = actual || listas.flat()[0]?.t || 'Así queda\ntu título';
  const generar = () => {
    if (nTitulos && !window.confirm('Se sustituyen los títulos y los ganchos de ahora por unos nuevos. Los vídeos sin validar de esta grabación se borran. ¿Seguro?')) return;
    hacer(() => api(`/api/motor/proyectos/${p.id}/clips`, { method: 'POST' }), 'JARVIS está escribiendo los títulos: tarda un par de minutos.');
  };

  return (
    <Paso n="2" titulo={`Los títulos${nTitulos ? ` (${nTitulos})` : ''}`} ayuda="Elige cuántos títulos quieres y si llevan ganchos; JARVIS los escribe y tú los cambias, añades o quitas. Cada título es un vídeo. Elige cómo se ven y arrastra el título en la vista previa para moverlo.">
      <Fuentes />
      <div className="me-config">
        <label className="mp-campo"><span className="label">¿Cuántos títulos?</span>
          <select className="campo" value={p.n_titulos} onChange={(ev) => cambiar({ nTitulos: Number(ev.target.value) })}>
            {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n} {n === 1 ? 'título' : 'títulos'}{p.n_ganchos > 1 ? ' por gancho' : ''}</option>)}
          </select>
        </label>
        <label className="mp-campo"><span className="label">¿Empezar con ganchos?</span>
          <select className="campo" value={p.n_ganchos} onChange={(ev) => cambiar({ nGanchos: Number(ev.target.value) })}>
            {OPCIONES_GANCHOS.map((o) => <option key={o.n} value={o.n}>{o.nombre}</option>)}
          </select>
        </label>
        {p.n_ganchos > 1 && (
          <div className="mp-campo"><span className="label">Los títulos de cada gancho</span>
            <div className="seg">
              <button type="button" className={p.titulos_mismos ? 'on' : ''} onClick={() => cambiar({ titulosMismos: true })}>Los mismos en todos</button>
              <button type="button" className={!p.titulos_mismos ? 'on' : ''} onClick={() => cambiar({ titulosMismos: false })}>Distintos en cada gancho</button>
            </div>
          </div>
        )}
        <button className="btn" disabled={!p.palabras || sacando || !d.jarvis} title={!p.palabras ? 'Primero transcribe el vídeo' : ''} onClick={generar}>
          <Icon name="sparkle" size={14} />{sacando ? 'Escribiendo…' : nTitulos ? 'Generar de nuevo' : 'Generar los títulos'}
        </button>
      </div>
      <small className="t-dim me-config-ayuda">
        {p.n_ganchos > 1
          ? <>Salen {p.n_ganchos} arranques: el vídeo tal cual y {p.n_ganchos - 1} con un gancho (una frase de tu vídeo puesta al principio). {p.n_titulos} {p.n_titulos === 1 ? 'título' : 'títulos'} en cada uno{p.titulos_mismos ? ', los mismos' : ', pensados para cada gancho'}: {p.n_ganchos * p.n_titulos} vídeos.</>
          : <>Sale el vídeo tal cual con {p.n_titulos} {p.n_titulos === 1 ? 'título' : 'títulos distintos'}: {p.n_titulos} {p.n_titulos === 1 ? 'vídeo' : 'vídeos'}.</>}
      </small>
      {sacando && <div className="aviso">JARVIS está leyendo la transcripción y escribiendo los títulos{p.n_ganchos > 1 ? ' y los ganchos' : ''}…</div>}
      {c?.aviso && <small className="motor-err">{c.aviso}</small>}

      <div className="me-editor">
        <div className="me-vista">
          <Lienzo ancho={ANCHO} fondo={fondo} encuadre={p.encuadre} relleno={p.fondo} arriba={urlMiniatura(p.arriba)}>
            <div className="me-mover" style={arr ? { transform: `translate(${arr.x}px, ${arr.y}px)` } : undefined}>
              <Titulo texto={muestra} estilo={e} />
            </div>
            <div className="me-agarre" {...propsArr} title="Arrastra para mover el título" />
          </Lienzo>
          <small className="t-dim">Arrastra el título para moverlo</small>
        </div>
        <div className="me-controles">
          <span className="label">Tipografía</span>
          <ElegirFuente valor={e.fuente} onChange={(fuente) => poner({ fuente }, { ya: true })} />
          <span className="label">Colores</span>
          <div className="me-fila">
            <Color etiqueta="Letra" valor={e.color} onChange={(color) => poner({ color })} />
            <label className="lab-check me-check"><input type="checkbox" checked={e.caja} onChange={(ev) => poner({ caja: ev.target.checked }, { ya: true })} />Caja detrás</label>
            {e.caja && <Color etiqueta="Caja" valor={e.fondo} onChange={(fondo) => poner({ fondo })} />}
            <button type="button" className="chip" title="Letra negra sobre una caja blanca, como los textos que pones en Instagram" onClick={() => poner({ color: '#000000', fondo: '#ffffff', caja: true }, { ya: true })}>Negro sobre blanco</button>
          </div>
          {p.encuadre === 'ajustar' && (<><span className="label">Fondo del vídeo horizontal</span><FondoHorizontal valor={p.fondo} onChange={(fondo) => cambiar({ fondo })} /></>)}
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

      {p.bruto && p.palabras > 0 && <Entradas p={p} d={d} c={c} cambiar={cambiar} hacer={hacer} alVer={setActual} />}
      {p.bruto && !p.palabras && <div className="vacio">Transcribe el vídeo (paso 1) y aquí eliges cuántos títulos quieres.</div>}
    </Paso>
  );
}

// Los arranques (el primero, siempre el vídeo tal cual) y los títulos de cada uno: cada título es un vídeo
function Entradas({ p, d, c, cambiar, hacer, alVer }) {
  const ganchos = (c?.ganchosVid || []).slice(0, p.n_ganchos - 1);
  const faltan = Math.max(0, p.n_ganchos - 1 - ganchos.length);
  const [eligiendo, setEligiendo] = useState(null); // g del gancho que se elige en la transcripción
  const [viendo, setViendo] = useState(null); // receta en vista previa
  const entradas = [{ g: 0, nombre: p.n_ganchos > 1 ? 'Sin gancho' : 'Tus títulos', ayuda: p.n_ganchos > 1 ? 'El vídeo tal cual, desde el principio' : null }, ...ganchos.map((a, i) => ({ g: i + 1, nombre: `Gancho ${i + 1}`, a }))];
  const total = entradas.reduce((n, x) => n + (c?.listas?.[x.g]?.length || 0), 0);
  const ia = (g) => hacer(() => api(`/api/motor/proyectos/${p.id}/ganchos`, { method: 'POST', body: g ? { g } : {} }), g ? 'JARVIS está buscando otro gancho en tu vídeo…' : 'JARVIS está buscando los ganchos en tu vídeo: tarda un par de minutos.');
  return (
    <div className="me-ganchos">
      {eligiendo !== null && (
        <ElegirTramo
          p={p}
          titulo={eligiendo <= ganchos.length ? `Gancho ${eligiendo}: alárgalo, acórtalo o elige otro` : 'Elige el gancho en la transcripción'}
          inicial={ganchos[eligiendo - 1] ? ganchos[eligiendo - 1].tramos || [ganchos[eligiendo - 1].tramo] : null}
          quitarInicial={ganchos[eligiendo - 1]?.quitar ?? true}
          cerrar={() => setEligiendo(null)}
          onElegir={async (tramos, quitar) => { if (await cambiar({ cambiarGancho: { g: eligiendo, tramos, quitar } })) setEligiendo(null); }}
        />
      )}
      {viendo && <VistaPrevia p={p} receta={viendo.receta} titulo={viendo.titulo} cerrar={() => setViendo(null)} />}
      <div className="me-ganchos-head">
        <div><span className="label">Los vídeos que salen · {total}</span><small className="t-dim">Cada título es un vídeo. Cámbialo, añade los tuyos o quítalo{p.n_ganchos > 1 ? '; en cada gancho, «Cambiar» abre tu transcripción para elegir otro trozo, alargarlo o acortarlo' : ''}.</small></div>
        {faltan > 0 && ganchos.length > 0 && <button className="btn btn-sec" disabled={p.buscandoGanchos || !d.jarvis} onClick={() => ia(0)}><Icon name="sparkle" size={14} />{p.buscandoGanchos ? 'Buscando…' : `Buscar ${faltan} ${faltan === 1 ? 'gancho' : 'ganchos'} con IA`}</button>}
      </div>
      {c?.inicio && ganchos.length > 0 && <div className="motor-quitado"><span>En los vídeos con gancho se quita tu presentación: <s>«{c.inicio.quitado}»</s> y el vídeo sigue en «{c.inicio.empieza}…»</span><button className="chip" onClick={() => cambiar({ clips: [{ ...c, inicio: null }] })}>Mantenerla</button></div>}
      <div className="me-entradas">
        {entradas.map((x) => {
          const lista = c?.listas?.[x.g] || [];
          return (
            <div key={x.g} className="me-entrada">
              <div className="me-entrada-head">
                <b>{x.nombre}</b>
                {x.a?.montaje && <em className={`motor-montaje ${x.a.montaje}`}>{MONTAJES[x.a.montaje]}</em>}
                <small className="t-dim">{x.a ? `${mmss(x.a.tiempos[0])} · ${x.a.duracion.toFixed(1)} s` : x.ayuda}</small>
                {x.a && <button className="icon-btn motor-quitar-titulo" title="Quitar este gancho" onClick={() => window.confirm(`¿Quitar el gancho «${x.a.texto}»? Sus vídeos sin validar se borran.`) && cambiar({ quitarGancho: x.g })}><Icon name="trash" size={14} /></button>}
              </div>
              {x.a && (
                <>
                  <p className="me-frase-texto">«{x.a.texto}»</p>
                  {x.a.aviso && <small className="motor-err">{x.a.aviso}</small>}
                  <div className="motor-fila">
                    <button type="button" className="chip" onClick={() => setEligiendo(x.g)}><Icon name="pen" />Cambiar en la transcripción</button>
                    <button type="button" className="chip" disabled={p.buscandoGanchos || !d.jarvis} onClick={() => ia(x.g)}><Icon name="sparkle" />{p.buscandoGanchos ? 'Buscando…' : 'Otro con IA'}</button>
                    <label className="lab-check me-check"><input type="checkbox" checked={x.a.quitar} onChange={(ev) => cambiar({ cambiarGancho: { g: x.g, quitar: ev.target.checked } })} />Quitarlo de su sitio</label>
                  </div>
                </>
              )}
              <div className="me-lista">
                {lista.map((it, k) => <FilaTitulo key={`${k}-${it.t}`} it={it} k={k} g={x.g} cambiar={cambiar} alVer={() => { alVer(it.t); setViendo({ receta: recetaDeTitulo(p, x.g, it.t), titulo: `${x.nombre} · T${k + 1}` }); }} />)}
                {!lista.length && <small className="t-dim">{p.estado === 'sacando' ? 'JARVIS los está escribiendo…' : x.g ? 'Sin títulos: este gancho no saca vídeos. Añade alguno.' : 'Aún no hay títulos: genéralos arriba o escribe los tuyos.'}</small>}
              </div>
              <AnadirTitulo g={x.g} cambiar={cambiar} />
              <small className="t-dim">{lista.length} {lista.length === 1 ? 'vídeo' : 'vídeos'}</small>
            </div>
          );
        })}
        {Array.from({ length: faltan }, (_, i) => (
          <div key={`f${i}`} className="me-entrada me-entrada-falta">
            <b>Gancho {ganchos.length + i + 1}</b>
            <small className="t-dim">{p.buscandoGanchos ? 'JARVIS lo está buscando…' : 'Elige tú el trozo de la transcripción o deja que lo busque JARVIS.'}</small>
            <div className="motor-fila">
              <button type="button" className="chip" disabled={!c} onClick={() => setEligiendo(ganchos.length + 1)}><Icon name="pen" />Elegir en la transcripción</button>
              <button type="button" className="chip" disabled={!c || p.buscandoGanchos || !d.jarvis} onClick={() => ia(0)}><Icon name="sparkle" />Buscar con IA</button>
            </div>
            {!c && <small className="t-dim">Primero genera o escribe algún título.</small>}
          </div>
        ))}
      </div>
    </div>
  );
}

function FilaTitulo({ it, k, g, cambiar, alVer }) {
  const [t, setT] = useState(it.t);
  useEffect(() => { setT(it.t); }, [it.t]);
  return (
    <div className="me-fila-titulo">
      <b>T{k + 1}</b>
      <textarea className="campo" rows={Math.min(3, t.split('\n').length)} value={t} maxLength={90} onChange={(ev) => setT(ev.target.value)} onBlur={() => { if (t.trim() && t !== it.t) cambiar({ titulo: { g, k: k + 1, texto: t } }); else if (!t.trim()) setT(it.t); }} />
      {it.hecho && <small className="motor-hecho">montado</small>}
      <button type="button" className="icon-btn" title="Vista previa" onClick={alVer}><Icon name="eye" size={15} /></button>
      <button type="button" className="icon-btn" title={it.hecho ? 'Quitar este título (y su vídeo, si no está validado)' : 'Quitar este título'} onClick={() => cambiar({ quitarTitulo: { g, k: k + 1 } })}><Icon name="trash" size={14} /></button>
    </div>
  );
}

function AnadirTitulo({ g, cambiar }) {
  const [t, setT] = useState('');
  const anadir = async () => { if (t.trim() && await cambiar({ anadirTitulo: { g, texto: t } })) setT(''); };
  return (
    <div className="me-anadir">
      <input className="campo" value={t} maxLength={90} placeholder="Añadir un título…" onChange={(ev) => setT(ev.target.value)} onKeyDown={(ev) => { if (ev.key === 'Enter') anadir(); }} />
      <button type="button" className="btn btn-sec" disabled={!t.trim()} onClick={anadir}><Icon name="plus" size={14} />Añadir</button>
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
  // Toda la transcripción (con lo que has corregido) y lo que has quitado del vídeo: la vista previa se lo salta
  const dp = usePalabras(p.id, p.palabrasClave || p.palabras);
  const todas = dp?.palabras || null;
  const huecos = useMemo(() => (todas ? huecosLimpieza(todas, p.limpieza) : []), [todas, JSON.stringify(p.limpieza)]);
  const vivas = useMemo(() => {
    if (!todas) return p.muestra?.palabras || [];
    const q = new Set(p.limpieza?.quitadas || []);
    return todas.filter((_, i) => !q.has(i));
  }, [todas, p.muestra, JSON.stringify(p.limpieza)]);
  // Los subtítulos al tiempo del vídeo original (t = segundo del original)
  const cuadros = useMemo(() => cuadrosSubtitulos(trozosSubtitulos(vivas, [{ trozos: [[0, 1e6]] }]), e.animacion), [vivas, e.animacion]);
  // Sin reproducir: la primera frase (en su momento más completo) para ver el estilo
  const quieto = cuadros.find((x) => x.ini >= desde - 0.01 && x.escala === 1 && (x.visibles ?? 0) >= (x.palabras?.length || 0)) || cuadros[0] || { palabras: ['Así', 'quedan', 'tus', 'subtítulos'], activa: e.animacion === 'karaoke' ? 1 : -1 };
  const cuadro = sonando ? cuadros.find((x) => t >= x.ini && t < x.fin) : quieto;
  const tramo = useRef(null); // «Escuchar» un trozo de la transcripción: [desde, hasta] del original
  const tituloEstilo = p.titulo_estilo;
  const titulo = p.clips[0]?.listas?.flat()?.[0]?.t;

  useEffect(() => {
    if (!sonando) return undefined;
    let id;
    const paso = () => {
      const v = video.current;
      if (v) {
        let ahora = v.currentTime;
        // Lo quitado no se ve (salvo al escuchar un trozo: ahí lo oyes tal cual para decidir)
        const h = !tramo.current && huecos.find(([x, y]) => ahora >= x && ahora < y - 0.02);
        if (h) {
          if (!Number.isFinite(h[1])) { v.pause(); setSonando(false); return; }
          v.currentTime = h[1];
          ahora = h[1];
        }
        const hasta = tramo.current ? tramo.current[1] : desde + 10;
        if (ahora >= hasta || v.ended) {
          if (tramo.current) { v.pause(); tramo.current = null; setSonando(false); return; }
          v.currentTime = desde;
          ahora = desde;
        }
        setT(ahora);
      }
      id = requestAnimationFrame(paso);
    };
    id = requestAnimationFrame(paso);
    return () => cancelAnimationFrame(id);
  }, [sonando, desde, huecos]);
  const tocar = async () => {
    const v = video.current;
    if (!v) return;
    if (sonando) { v.pause(); setSonando(false); return; }
    tramo.current = null;
    if (v.currentTime < desde || v.currentTime >= desde + 10) v.currentTime = desde;
    try { await v.play(); setSonando(true); } catch { setSonando(false); }
  };
  const escuchar = async (a, b) => {
    const v = video.current;
    if (!v) return;
    tramo.current = [a, b];
    v.currentTime = a;
    try { await v.play(); setSonando(true); } catch { tramo.current = null; setSonando(false); }
  };

  return (
    <Paso n="3" titulo="Los subtítulos" ayuda="Lo que dices, en frases cortas, al tiempo del vídeo. Elige la letra, los colores, cómo se mueven y arrástralos arriba o abajo en la vista previa.">
      <label className="lab-check motor-subs"><input type="checkbox" checked={p.subtitulos} disabled={!p.palabras} onChange={(ev) => cambiar({ subtitulos: ev.target.checked })} /><span><b>Poner subtítulos en los vídeos</b><small className="t-dim">{p.palabras ? 'Opcional: si no lo marcas, los vídeos salen sin subtítulos.' : 'Para ponerlos hace falta transcribir el vídeo.'}</small></span></label>
      <div className={`me-editor${p.subtitulos ? '' : ' me-apagado'}`}>
        <div className="me-vista">
          <Lienzo
            ancho={ANCHO}
            fondo={urlMiniatura(p.bruto)}
            encuadre={p.encuadre}
            relleno={p.fondo}
            arriba={urlMiniatura(p.arriba)}
            video={p.bruto ? <video ref={video} className="me-video" src={p.bruto.url} poster={urlMiniatura(p.bruto) || undefined} preload="metadata" playsInline onPause={() => setSonando(false)} /> : null}
          >
            {titulo && <Titulo texto={titulo} estilo={tituloEstilo} />}
            <style>{cssSubs(e, familia(e.fuente))}</style>
            <div className="me-mover" style={arr ? { transform: `translate(0, ${arr.y}px)` } : undefined} dangerouslySetInnerHTML={{ __html: marcadoSubtitulo(cuadro) }} />
            <div className="me-agarre" {...propsArr} title="Arrastra arriba o abajo para moverlos" />
          </Lienzo>
          <div className="me-play">
            <button className="btn btn-sec" disabled={!p.bruto} onClick={tocar}><Icon name={sonando ? 'pause' : 'play'} size={14} />{sonando ? 'Parar' : 'Ver 10 segundos'}</button>
            <small className="t-dim">{sonando ? (tramo.current ? 'Escuchando el trozo…' : `${Math.max(0, t - desde).toFixed(1)} / 10 s`) : p.muestra?.palabras?.length ? 'Con lo que dices al principio del vídeo' : 'Transcribe el vídeo para verlos con tus palabras'}</small>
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
      {p.palabras > 0 && (
        <div className="mt-bloque">
          <span className="label">La transcripción</span>
          <small className="t-dim">Corrige lo que sale en los subtítulos y quita del vídeo las muletillas, los arranques en falso y los silencios. Vale para todos los vídeos de esta grabación que montes a partir de ahora (los ya montados no cambian).</small>
          <Transcripcion p={p} palabras={todas} cambiar={cambiar} escuchar={escuchar} />
        </div>
      )}
    </Paso>
  );
}

// ---------- El caption ----------

export function SeccionCaption({ p, cambiar, Paso, Firma, d, hacer }) {
  const c = p.clips[0] || null;
  const [abierto, setAbierto] = useState(null);
  const ganchos = (c?.ganchosVid || []).slice(0, p.n_ganchos - 1);
  const entradas = [{ g: 0, nombre: p.n_ganchos > 1 ? 'Sin gancho' : null }, ...ganchos.map((_, i) => ({ g: i + 1, nombre: `Gancho ${i + 1}` }))].filter((x) => c?.listas?.[x.g]?.length);
  const escribir = (items) => hacer(() => api(`/api/motor/proyectos/${p.id}/captions`, { method: 'POST', body: { items } }), items ? 'JARVIS está escribiendo ese caption: tarda un minuto.' : 'JARVIS está escribiendo los captions: tarda un par de minutos.');
  const puede = d.jarvis && p.palabras > 0 && !p.escribiendo;
  const cierre = d.firma?.cierre || '';
  return (
    <Paso
      n="4"
      titulo="El caption"
      ayuda="El texto que acompaña a cada vídeo en Instagram. Escríbelo tú o pide que JARVIS lo escriba a partir de su título y de lo que dices en el vídeo. Al final va siempre tu cierre."
      extra={entradas.length > 0 && <button className="btn" disabled={!puede} onClick={() => escribir(null)} title={!p.palabras ? 'Primero transcribe el vídeo' : ''}><Icon name="sparkle" size={14} />{p.escribiendo ? 'Escribiendo…' : 'Escribir todos con IA'}</button>}
    >
      {p.escribiendo && <div className="aviso">JARVIS está leyendo lo que dices en el vídeo y escribiendo los captions…</div>}
      {entradas.length ? entradas.map((x) => (
        <div key={x.g} className="me-captions-grupo">
          {x.nombre && <span className="label">{x.nombre}</span>}
          <div className="me-captions">
            {c.listas[x.g].map((it, k) => {
              const id = `${x.g}:${k}`;
              return (
                <div key={`${id}-${it.t}-${it.base}`} className="me-caption">
                  <span className="me-caption-t"><b>T{k + 1}</b>{it.t.replace(/\s*\n\s*/g, ' ')}</span>
                  <textarea className="campo" rows={6} defaultValue={it.base} maxLength={2200} placeholder="El caption de este vídeo (sin tu cierre, que se añade solo)" onBlur={(ev) => { if (ev.target.value.trim() !== String(it.base).trim()) cambiar({ captionTitulo: { g: x.g, k: k + 1, texto: ev.target.value } }); }} />
                  <div className="motor-fila">
                    <button className="chip" disabled={!puede} onClick={() => escribir([{ g: x.g, k: k + 1 }])}><Icon name="sparkle" />Escribir con IA</button>
                    <button className="chip motor-ver-caption" onClick={() => setAbierto(abierto === id ? null : id)}><Icon name="doc" />{abierto === id ? 'Ocultar' : 'Ver con el cierre'}</button>
                  </div>
                  {abierto === id && <pre className="motor-caption">{[it.base, cierre].filter(Boolean).join('\n\n')}</pre>}
                </div>
              );
            })}
          </div>
        </div>
      )) : <div className="vacio">Cuando haya títulos, aquí ves y escribes el caption de cada uno.</div>}
      <Firma firma={d.firma} hacer={hacer} />
      {!d.firma.cierre && <small className="motor-err">Escribe tu cierre (presentación + «Comenta … 👇») para que vaya en todos los captions.</small>}
    </Paso>
  );
}
