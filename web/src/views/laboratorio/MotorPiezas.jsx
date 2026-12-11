import { useEffect, useMemo, useRef, useState } from 'react';
import Icon from '../../components/Icon.jsx';
import { api } from '../../lib/api.js';
import { urlMiniatura } from '../contenido/comun.jsx';
import { ANIMACIONES, cssSubs, cuadrosSubtitulos, estiloSubs, estiloTitulo, huecosGancho, horasPruebas, huecosLimpieza, marcadoSubtitulo, restarTramos, trozosSubtitulos } from '../../lib/estiloReel.js';
import { Color, ElegirFuente, FondoHorizontal, Fuentes, Lienzo, Titulo, familia } from './MotorEstilo.jsx';

// Las piezas del Motor que van en ventanas: elegir un trozo de la transcripción (los ganchos), ver cómo queda un vídeo
// antes de montarlo, editar un vídeo ya montado y decir qué se hace con él al validarlo.

const mmss = (s) => { const n = Math.max(0, Math.round(Number(s) || 0)); return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`; };
const unaLinea = (t) => String(t || '').replace(/\s*\n\s*/g, ' ');

// La transcripción con el tiempo de cada palabra (se pide una vez por grabación)
const cachePalabras = new Map();
export function usePalabras(pid, version = 0) {
  const clave = `${pid}:${version}`;
  const [d, setD] = useState(() => cachePalabras.get(clave) || null);
  useEffect(() => {
    let vivo = true;
    if (cachePalabras.has(clave)) { setD(cachePalabras.get(clave)); return undefined; }
    api(`/api/motor/proyectos/${pid}/palabras`).then((r) => { cachePalabras.set(clave, r); if (vivo) setD(r); }).catch(() => vivo && setD({ palabras: [], inicio: null }));
    return () => { vivo = false; };
  }, [clave]);
  return d;
}

export function Ventana({ titulo, cerrar, children, ancha = false, pie = null }) {
  useEffect(() => {
    const tecla = (e) => { if (e.key === 'Escape') cerrar(); };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, []);
  return (
    <div className="mp-fondo" onMouseDown={(e) => { if (e.target === e.currentTarget) cerrar(); }}>
      <div className={`mp-ventana${ancha ? ' ancha' : ''}`} role="dialog" aria-label={titulo}>
        <div className="mp-cabeza"><b>{titulo}</b><button className="icon-btn" onClick={cerrar} title="Cerrar"><Icon name="x" size={16} /></button></div>
        <div className="mp-cuerpo">{children}</div>
        {pie && <div className="mp-pie">{pie}</div>}
      </div>
    </div>
  );
}

// ---------- Elegir un trozo de la transcripción ----------

// Toca la primera palabra y luego la última (o arrastra). Con «Añadir otro trozo» el gancho puede llevar varios trozos,
// que se montan seguidos en el orden en que los eliges. Se puede escuchar antes de usarlo.
// inicial: los trozos que ya tiene ([[primera, última]…]); onElegir(trozos, quitar)
export function ElegirTramo({ p, titulo = 'Elige el gancho en la transcripción', inicial = null, quitarInicial = true, conQuitar = true, cerrar, onElegir }) {
  const d = usePalabras(p.id, p.palabrasClave || p.palabras);
  const palabras = d?.palabras || [];
  const previos = (inicial || []).filter((t) => Array.isArray(t));
  const [piezas, setPiezas] = useState(previos.length > 1 ? previos : []);
  const [sel, setSel] = useState(previos.length === 1 ? [previos[0][0], previos[0][1]] : null);
  const [pos, setPos] = useState(null); // dónde va el trozo que estás eligiendo (null: al final)
  const [ancla, setAncla] = useState(null);
  const [quitar, setQuitar] = useState(quitarInicial);
  const [sonando, setSonando] = useState(false);
  const video = useRef(null);
  const lista = useRef(null);
  const arrastrando = useRef(false);
  const [a, b] = sel ? [Math.min(sel[0], sel[1]), Math.max(sel[0], sel[1])] : [null, null];
  const sitio = pos === null ? piezas.length : Math.min(pos, piezas.length);
  const todas = sel ? [...piezas.slice(0, sitio), [a, b], ...piezas.slice(sitio)] : piezas;
  const duraDe = ([x, y]) => (palabras[x] && palabras[y] ? palabras[y][1] - palabras[x][0] : 0);
  const textoDe = ([x, y]) => palabras.slice(x, y + 1).map((w) => w[2]).join(' ');
  const total = todas.reduce((s, t) => s + duraDe(t), 0);
  const pisan = todas.some((x, i) => todas.some((y, j) => j > i && x[0] <= y[1] && y[0] <= x[1]));
  const otros = (p.clips[0]?.ganchosVid || []).flatMap((g) => g.tramos || [g.tramo]).filter(Boolean);

  useEffect(() => { if (previos.length && palabras.length) lista.current?.querySelector('.mp-pal.sel, .mp-pal.pieza')?.scrollIntoView({ block: 'center' }); }, [palabras.length]);
  // Escuchar: todos los trozos seguidos, en su orden
  const cola = useRef({ i: 0, segs: [] });
  useEffect(() => {
    if (!sonando) return undefined;
    let id;
    const paso = () => {
      const v = video.current;
      const q = cola.current;
      if (v && v.currentTime >= q.segs[q.i][1]) {
        q.i += 1;
        if (q.i >= q.segs.length) { v.pause(); setSonando(false); return; }
        v.currentTime = q.segs[q.i][0];
      }
      id = requestAnimationFrame(paso);
    };
    id = requestAnimationFrame(paso);
    return () => cancelAnimationFrame(id);
  }, [sonando]);
  const escuchar = async () => {
    const v = video.current;
    if (!v || !todas.length) return;
    if (sonando) { v.pause(); setSonando(false); return; }
    cola.current = { i: 0, segs: todas.map(([x, y]) => [Math.max(0, palabras[x][0] - 0.05), palabras[y][1]]) };
    v.currentTime = cola.current.segs[0][0];
    try { await v.play(); setSonando(true); } catch { setSonando(false); }
  };
  // Tocar la primera y luego la última, o arrastrar; con Mayúsculas se alarga lo elegido
  const anclaR = useRef(null);
  const movido = useRef(false);
  const bajar = (i, ev) => {
    if (ev.button !== 0) return;
    if (ev.shiftKey && sel) { setSel([a <= i ? a : b, i]); anclaR.current = null; setAncla(null); return; }
    if (anclaR.current !== null && sel && sel[0] === sel[1] && i !== anclaR.current) { setSel([anclaR.current, i]); anclaR.current = null; setAncla(null); return; }
    arrastrando.current = true;
    movido.current = false;
    anclaR.current = i;
    setAncla(i);
    setSel([i, i]);
  };
  const entrar = (i) => { if (arrastrando.current && anclaR.current !== null) { movido.current = true; setSel([anclaR.current, i]); } };
  const soltar = () => { if (arrastrando.current && movido.current) { anclaR.current = null; setAncla(null); } arrastrando.current = false; };
  const enOtro = (i) => otros.some(([x, y]) => i >= x && i <= y);
  const enPieza = (i) => piezas.findIndex(([x, y]) => i >= x && i <= y);
  const anadir = () => { if (!sel) return; setPiezas(todas); setSel(null); setPos(null); anclaR.current = null; setAncla(null); };
  // Tocar un trozo de la lista: vuelve a ser el que estás eligiendo (para alargarlo o acortarlo)
  const retocar = (k) => { const base = todas; const i = sel ? (k >= sitio ? k + 1 : k) : k; const t = base[i]; setPiezas(base.filter((_, j) => j !== i)); setSel([t[0], t[1]]); setPos(i); anclaR.current = null; setAncla(null); };
  const quitarPieza = (k) => { setPiezas(piezas.filter((_, j) => j !== k)); if (pos !== null && k < pos) setPos(pos - 1); };
  const num = (k) => (sel && k >= sitio ? k + 2 : k + 1); // el número de cada trozo en el orden final
  const varios = todas.length > 1;

  return (
    <Ventana
      titulo={titulo}
      cerrar={cerrar}
      ancha
      pie={(
        <>
          <button className="btn btn-sec" onClick={cerrar}>Cancelar</button>
          <button className="btn" disabled={!todas.length || total < 0.5 || pisan} onClick={() => onElegir(todas, quitar)}><Icon name="check" size={14} />{varios ? `Usar estos ${todas.length} trozos` : 'Usar este trozo'}</button>
        </>
      )}
    >
      <div className="mp-tramo">
        <div className="mp-tramo-sel">
          {piezas.length > 0 && (
            <ol className="mp-piezas">
              {piezas.map((t, k) => (
                <li key={`${t[0]}-${t[1]}`}>
                  <button type="button" className="mp-pieza" onClick={() => retocar(k)} title="Tócalo para alargarlo o acortarlo"><b>{num(k)}</b>«{textoDe(t)}»<small>{duraDe(t).toFixed(1)} s</small></button>
                  <button type="button" className="icon-btn" title="Quitar este trozo" onClick={() => quitarPieza(k)}><Icon name="x" size={13} /></button>
                </li>
              ))}
            </ol>
          )}
          {ancla !== null && sel && sel[0] === sel[1] && <small className="mp-paso">Ahora toca la última palabra.</small>}
          {sel
            ? <><span className="mp-cita">{piezas.length > 0 && <b className="mp-num">{sitio + 1}</b>}«{textoDe([a, b])}»</span><small className="t-dim">{mmss(palabras[a]?.[0])} · {duraDe([a, b]).toFixed(1)} s</small></>
            : <span className="t-dim">{piezas.length ? 'Toca otra palabra para elegir otro trozo, o usa los que tienes.' : 'Toca la palabra con la que empieza y luego la última. Puedes arrastrar sobre el texto o, con Mayúsculas, alargar lo elegido.'}</span>}
          {varios && <small className="t-dim">En total {total.toFixed(1)} s · se montan seguidos, en este orden{total > 12.5 ? ' · es largo: un buen gancho suele durar de 4 a 12 s' : ''}</small>}
          {!varios && total > 12.5 && <small className="t-dim">Es largo: un buen gancho suele durar de 4 a 12 s.</small>}
          {pisan && <small className="motor-err">Hay dos trozos que se pisan: quita uno o acórtalo.</small>}
          <div className="motor-fila">
            <button className="btn btn-sec" disabled={!todas.length || !p.bruto} onClick={escuchar}><Icon name={sonando ? 'pause' : 'play'} size={14} />{sonando ? 'Parar' : varios ? 'Escuchar todo' : 'Escuchar'}</button>
            <button className="btn btn-sec" disabled={!sel || piezas.length >= 7} onClick={anadir} title="Guarda este trozo y elige otro para ponerlo detrás"><Icon name="plus" size={14} />Añadir otro trozo</button>
            {conQuitar && <label className="lab-check me-check"><input type="checkbox" checked={quitar} onChange={(ev) => setQuitar(ev.target.checked)} />Quitarlo de su sitio (que no se oiga dos veces)</label>}
          </div>
          {p.bruto && <video ref={video} src={p.bruto.url} preload="metadata" playsInline className="mp-oculto" onPause={() => setSonando(false)} />}
        </div>
        <div className="mp-transcripcion" ref={lista} onPointerUp={soltar} onPointerLeave={soltar}>
          {!d ? <span className="t-dim">Cargando la transcripción…</span> : !palabras.length ? <span className="t-dim">Este vídeo aún no está transcrito.</span> : palabras.map((w, i) => {
            const k = enPieza(i);
            return (
              <span
                key={i}
                className={`mp-pal${sel && i >= a && i <= b ? ' sel' : ''}${k >= 0 ? ' pieza' : ''}${ancla === i ? ' ancla' : ''}${enOtro(i) ? ' otro' : ''}`}
                title={k >= 0 ? `Trozo ${num(k)} · ${mmss(w[0])}` : mmss(w[0])}
                onPointerDown={(ev) => bajar(i, ev)}
                onPointerEnter={() => entrar(i)}
              >{k >= 0 && i === piezas[k][0] && <b className="mp-num">{num(k)}</b>}{w[2]} </span>
            );
          })}
        </div>
        {otros.length > 0 && <small className="t-dim"><span className="mp-muestra otro" /> Lo subrayado ya es otro de tus ganchos.</small>}
      </div>
    </Ventana>
  );
}

// ---------- Vista previa ----------

// Los trozos del vídeo original que se ven, en orden: el gancho (si lo hay) y el vídeo desde donde empieza, sin el
// gancho si se quita de su sitio. Igual que el montaje del servidor.
// limpio: lo que quitaste desde la transcripción (huecosLimpieza), igual que al montar
export function segmentos(r, fin, limpio = []) {
  if (!fin) return [];
  if (!r.gancho?.trozos?.length) return restarTramos([[0, fin]], limpio);
  const desde = r.inicio || 0;
  const resto = r.gancho.quitar ? restarTramos([[desde, fin]], huecosGancho(r.gancho)) : [[desde, fin]];
  return [...restarTramos(r.gancho.trozos, limpio), ...restarTramos(resto, limpio)].map(([x, y]) => [x, Math.min(y, fin)]).filter(([x, y]) => y - x > 0.05);
}

// El reproductor: salta de trozo en trozo sobre el vídeo original, con el título y los subtítulos encima
export function Reproductor({ p, receta, ancho = 300, auto = false }) {
  const d = usePalabras(p.id, p.palabrasClave || p.palabras);
  const video = useRef(null);
  const [fin, setFin] = useState(0);
  const [t, setT] = useState(0);
  const [sonando, setSonando] = useState(false);
  const limpio = useMemo(() => (d?.palabras?.length && fin ? huecosLimpieza(d.palabras, p.limpieza, fin) : []), [d, fin, JSON.stringify(p.limpieza)]);
  const segs = useMemo(() => segmentos(receta, fin, limpio), [JSON.stringify(receta.gancho), receta.inicio, fin, limpio]);
  const total = segs.reduce((s, [x, y]) => s + (y - x), 0);
  const sub = estiloSubs(receta.subEstilo || {});
  const cuadros = useMemo(() => (receta.subtitulos && d?.palabras?.length && segs.length ? cuadrosSubtitulos(trozosSubtitulos(d.palabras, [{ trozos: segs }]), sub.animacion) : []), [d, segs, receta.subtitulos, sub.animacion]);
  const cuadro = cuadros.find((x) => t >= x.ini && t < x.fin) || null;
  const pos = useRef(0); // el trozo que suena

  const irA = (montaje) => {
    const v = video.current;
    if (!v || !segs.length) return;
    let base = 0;
    for (let i = 0; i < segs.length; i++) {
      const [x, y] = segs[i];
      if (montaje < base + (y - x) || i === segs.length - 1) { pos.current = i; v.currentTime = x + Math.max(0, montaje - base); setT(montaje); return; }
      base += y - x;
    }
  };
  useEffect(() => { if (segs.length) irA(0); }, [segs.length, JSON.stringify(segs[0])]);
  useEffect(() => {
    if (!sonando) return undefined;
    let id;
    const paso = () => {
      const v = video.current;
      if (v && segs.length) {
        const i = Math.min(pos.current, segs.length - 1);
        const [x, y] = segs[i];
        if (v.currentTime >= y - 0.02 || v.currentTime < x - 0.3) {
          if (i + 1 < segs.length) { pos.current = i + 1; v.currentTime = segs[i + 1][0]; } else { v.pause(); setSonando(false); irA(0); return; }
        }
        const base = segs.slice(0, pos.current).reduce((s, [a, b]) => s + (b - a), 0);
        setT(base + Math.max(0, v.currentTime - segs[pos.current][0]));
      }
      id = requestAnimationFrame(paso);
    };
    id = requestAnimationFrame(paso);
    return () => cancelAnimationFrame(id);
  }, [sonando, segs]);
  const tocar = async () => {
    const v = video.current;
    if (!v) return;
    if (sonando) { v.pause(); setSonando(false); return; }
    try { await v.play(); setSonando(true); } catch { setSonando(false); }
  };
  useEffect(() => { if (auto && fin) tocar(); }, [fin > 0]);

  return (
    <div className="mp-reproductor">
      <Fuentes />
      <Lienzo
        ancho={ancho}
        fondo={urlMiniatura(p.bruto)}
        encuadre={receta.encuadre || p.encuadre}
        relleno={receta.fondo || p.fondo}
        arriba={urlMiniatura(p.arriba)}
        video={p.bruto ? <video ref={video} className="me-video" src={p.bruto.url} poster={urlMiniatura(p.bruto) || undefined} preload="auto" playsInline onLoadedMetadata={(e) => setFin(e.currentTarget.duration || 0)} onPause={() => setSonando(false)} onClick={tocar} /> : null}
      >
        {receta.titulo && <Titulo texto={receta.titulo} estilo={estiloTitulo(receta.tituloEstilo || {})} />}
        {cuadro && <><style>{cssSubs(sub, familia(sub.fuente))}</style><div className="me-mover" dangerouslySetInnerHTML={{ __html: marcadoSubtitulo(cuadro) }} /></>}
      </Lienzo>
      <div className="mp-controles">
        <button className="btn" disabled={!p.bruto || !fin} onClick={tocar}><Icon name={sonando ? 'pause' : 'play'} size={14} />{sonando ? 'Parar' : 'Reproducir'}</button>
        <button className="btn btn-sec" disabled={!fin} onClick={() => irA(0)} title="Desde el principio"><Icon name="refresh" size={14} /></button>
        <input type="range" min={0} max={Math.max(0.1, total)} step={0.1} value={Math.min(t, total)} onChange={(ev) => irA(Number(ev.target.value))} aria-label="Posición" />
        <small className="t-dim">{mmss(t)} / {mmss(total)}</small>
      </div>
      {receta.gancho && <small className="t-dim mp-nota">Empieza con el gancho «{unaLinea(receta.gancho.texto)}»{receta.inicio ? ` y sigue en el ${mmss(receta.inicio)}` : ''}.</small>}
    </div>
  );
}

export function VistaPrevia({ p, receta, titulo = 'Vista previa', cerrar }) {
  return (
    <Ventana titulo={titulo} cerrar={cerrar}>
      <div className="mp-centro"><Reproductor p={p} receta={receta} ancho={Math.min(340, (typeof window !== 'undefined' ? window.innerWidth : 400) - 64)} auto /></div>
      <small className="t-dim mp-nota">Es una vista previa sobre tu vídeo original: el vídeo montado sale igual, a 1080×1920.</small>
    </Ventana>
  );
}

// La receta de un título antes de montarlo (lo mismo que calcula el servidor)
export function recetaDeTitulo(p, g, texto) {
  const c = p.clips[0] || {};
  const ap = g > 0 ? c.ganchosVid?.[g - 1] : null;
  return {
    titulo: texto,
    gancho: ap ? { tramo: ap.tramo, trozos: ap.trozos, quitar: ap.quitar, texto: ap.texto, duracion: ap.duracion, g } : null,
    inicio: ap ? c.inicio?.tiempo || 0 : 0,
    tituloEstilo: p.titulo_estilo,
    subEstilo: p.sub_estilo,
    subtitulos: p.subtitulos,
    encuadre: p.encuadre,
  };
}

// ---------- Editar un vídeo montado ----------

// Los trozos de un gancho ([[primera, última]…]); los de antes tenían uno solo
const tramosDe = (g) => (g ? g.tramos || (g.tramo ? [g.tramo] : []) : []);

export function EditarVideo({ p, d, v, cerrar, hacer }) {
  const c = p.clips[0] || {};
  const ganchos = c.ganchosVid || [];
  const inicial = v.receta || {};
  const [r, setR] = useState({ ...inicial, tituloEstilo: estiloTitulo(inicial.tituloEstilo || p.titulo_estilo), subEstilo: estiloSubs(inicial.subEstilo || p.sub_estilo) });
  const [eligiendo, setEligiendo] = useState(false);
  const poner = (x) => setR((o) => ({ ...o, ...x }));
  const pt = (x) => setR((o) => ({ ...o, tituloEstilo: estiloTitulo({ ...o.tituloEstilo, ...x }) }));
  const ps = (x) => setR((o) => ({ ...o, subEstilo: estiloSubs({ ...o.subEstilo, ...x }) }));
  const ganchoSel = r.gancho ? (r.gancho.g > 0 && ganchos[r.gancho.g - 1]?.texto === r.gancho.texto ? String(r.gancho.g) : 'otro') : '0';
  const elegirGancho = (val) => {
    if (val === '0') poner({ gancho: null, inicio: 0 });
    else if (val === 'otro') setEligiendo(true);
    else { const a = ganchos[Number(val) - 1]; poner({ gancho: { tramo: a.tramo, tramos: a.tramos || [a.tramo], trozos: a.trozos, huecos: huecosGancho(a), quitar: a.quitar, texto: a.texto, duracion: a.duracion, g: Number(val) }, inicio: c.inicio?.tiempo || 0 }); }
  };
  const cambios = () => {
    const o = {};
    if (r.titulo !== inicial.titulo) o.titulo = r.titulo;
    if (JSON.stringify(tramosDe(r.gancho)) !== JSON.stringify(tramosDe(inicial.gancho))) o.gancho = r.gancho ? (r.gancho.g > 0 && ganchoSel !== 'otro' ? { g: r.gancho.g } : { tramos: tramosDe(r.gancho), quitar: r.gancho.quitar }) : null;
    if (r.gancho && Boolean(r.gancho.quitar) !== Boolean(inicial.gancho?.quitar)) o.quitar = Boolean(r.gancho.quitar);
    if (JSON.stringify(r.tituloEstilo) !== JSON.stringify(estiloTitulo(inicial.tituloEstilo || p.titulo_estilo))) o.tituloEstilo = r.tituloEstilo;
    if (JSON.stringify(r.subEstilo) !== JSON.stringify(estiloSubs(inicial.subEstilo || p.sub_estilo))) o.subEstilo = r.subEstilo;
    if (Boolean(r.subtitulos) !== Boolean(inicial.subtitulos)) o.subtitulos = Boolean(r.subtitulos);
    if ((r.encuadre || p.encuadre) !== (inicial.encuadre || p.encuadre)) o.encuadre = r.encuadre;
    if ((r.fondo || p.fondo) !== (inicial.fondo || p.fondo)) o.fondo = r.fondo;
    if ((r.caption || '') !== (inicial.caption || '')) o.caption = r.caption;
    return o;
  };
  const guardar = async () => {
    const o = cambios();
    if (!Object.keys(o).length) { cerrar(); return; }
    const solo = Object.keys(o).every((k) => k === 'caption');
    if (await hacer(() => api(`/api/motor/versiones/${v.id}`, { method: 'PATCH', body: o }), solo ? 'Caption guardado.' : 'Se está volviendo a montar con los cambios: en un momento lo tienes en «Los vídeos».')) cerrar();
  };
  const n = Object.keys(cambios()).length;

  return (
    <Ventana
      titulo={`Editar ${v.etiqueta}`}
      cerrar={cerrar}
      ancha
      pie={(
        <>
          {v.estado === 'aprobada' && n > 0 && !Object.keys(cambios()).every((k) => k === 'caption') && <small className="t-dim mp-aviso-pie">Ya estaba validado: al volver a montarlo vuelve a «por revisar».</small>}
          <button className="btn btn-sec" onClick={cerrar}>Cancelar</button>
          <button className="btn" disabled={!n || !r.titulo?.trim()} onClick={guardar}><Icon name="check" size={14} />{!n ? 'Sin cambios' : Object.keys(cambios()).every((k) => k === 'caption') ? 'Guardar el caption' : 'Guardar y volver a montar'}</button>
        </>
      )}
    >
      {eligiendo && <ElegirTramo p={p} inicial={r.gancho ? tramosDe(r.gancho) : null} quitarInicial={r.gancho?.quitar ?? true} cerrar={() => setEligiendo(false)} onElegir={(tramos, quitar) => {
        api(`/api/motor/proyectos/${p.id}/palabras`).then(({ palabras }) => {
          const trozos = tramos.map(([x, y]) => [palabras[x][0], palabras[y][1]]);
          poner({ gancho: { tramo: [Math.min(...tramos.map((t) => t[0])), Math.max(...tramos.map((t) => t[1]))], tramos, trozos, huecos: trozos, quitar, texto: tramos.map(([x, y]) => palabras.slice(x, y + 1).map((w) => w[2]).join(' ')).join(' … '), duracion: trozos.reduce((t, [x, y]) => t + (y - x), 0), g: 0 }, inicio: r.gancho ? r.inicio : c.inicio?.tiempo || 0 });
          setEligiendo(false);
        });
      }} />}
      <div className="mp-editar">
        <div className="mp-centro"><Reproductor p={p} receta={r} ancho={260} /></div>
        <div className="mp-form">
          <label className="mp-campo"><span className="label">Título</span>
            <textarea className="campo" rows={2} maxLength={90} value={r.titulo || ''} onChange={(ev) => poner({ titulo: ev.target.value })} />
          </label>
          <div className="mp-campo"><span className="label">Gancho</span>
            <select className="campo" value={ganchoSel} onChange={(ev) => elegirGancho(ev.target.value)}>
              <option value="0">Sin gancho (el vídeo tal cual)</option>
              {ganchos.map((g, i) => <option key={i} value={String(i + 1)}>Gancho {i + 1}: «{unaLinea(g.texto).slice(0, 60)}{g.texto.length > 60 ? '…' : ''}»</option>)}
              <option value="otro">{ganchoSel === 'otro' ? `Otro: «${unaLinea(r.gancho.texto).slice(0, 50)}…»` : 'Elegir otro trozo en la transcripción…'}</option>
            </select>
            {r.gancho && (
              <div className="motor-fila">
                <button type="button" className="chip" onClick={() => setEligiendo(true)}><Icon name="pen" />Alargar, acortar o cambiar</button>
                <label className="lab-check me-check"><input type="checkbox" checked={Boolean(r.gancho.quitar)} onChange={(ev) => poner({ gancho: { ...r.gancho, quitar: ev.target.checked } })} />Quitarlo de su sitio</label>
              </div>
            )}
          </div>
          <div className="mp-campo"><span className="label">Estilo del título</span>
            <ElegirFuente valor={r.tituloEstilo.fuente} onChange={(fuente) => pt({ fuente })} />
            <div className="me-fila">
              <Color etiqueta="Letra" valor={r.tituloEstilo.color} onChange={(color) => pt({ color })} />
              <label className="lab-check me-check"><input type="checkbox" checked={r.tituloEstilo.caja} onChange={(ev) => pt({ caja: ev.target.checked })} />Caja detrás</label>
              {r.tituloEstilo.caja && <Color etiqueta="Caja" valor={r.tituloEstilo.fondo} onChange={(fondo) => pt({ fondo })} />}
            </div>
            <label className="me-rango"><span className="label">Tamaño <b>{r.tituloEstilo.tamano}</b></span><input type="range" min={36} max={120} value={r.tituloEstilo.tamano} onChange={(ev) => pt({ tamano: Number(ev.target.value) })} /></label>
            <label className="me-rango"><span className="label">Altura <b>{r.tituloEstilo.y} px</b></span><input type="range" min={40} max={1700} step={10} value={r.tituloEstilo.y} onChange={(ev) => pt({ y: Number(ev.target.value) })} /></label>
          </div>
          <div className="mp-campo"><span className="label">Subtítulos</span>
            <label className="lab-check me-check"><input type="checkbox" checked={Boolean(r.subtitulos)} onChange={(ev) => poner({ subtitulos: ev.target.checked })} />Con subtítulos</label>
            {r.subtitulos && (
              <>
                <ElegirFuente valor={r.subEstilo.fuente} onChange={(fuente) => ps({ fuente })} />
                <div className="me-fila">
                  <Color etiqueta="Letra" valor={r.subEstilo.color} onChange={(color) => ps({ color })} />
                  <Color etiqueta="Borde" valor={r.subEstilo.borde} onChange={(borde) => ps({ borde })} />
                  {r.subEstilo.animacion === 'karaoke' && <Color etiqueta="Palabra que dices" valor={r.subEstilo.resalte} onChange={(resalte) => ps({ resalte })} />}
                  <label className="lab-check me-check"><input type="checkbox" checked={r.subEstilo.mayusculas} onChange={(ev) => ps({ mayusculas: ev.target.checked })} />MAYÚSCULAS</label>
                </div>
                <div className="me-fila">{ANIMACIONES.map((a) => <button key={a.id} type="button" className={`chip${r.subEstilo.animacion === a.id ? ' on' : ''}`} onClick={() => ps({ animacion: a.id })} title={a.ayuda}>{a.nombre}</button>)}</div>
                <label className="me-rango"><span className="label">Altura <b>{r.subEstilo.y} px</b></span><input type="range" min={200} max={1780} step={10} value={r.subEstilo.y} onChange={(ev) => ps({ y: Number(ev.target.value) })} /></label>
              </>
            )}
          </div>
          <div className="mp-campo"><span className="label">Tipo de edición</span>
            <div className="me-fila">{d.encuadres.map((x) => <button key={x.id} type="button" className={`chip${(r.encuadre || p.encuadre) === x.id ? ' on' : ''}`} disabled={x.id === 'doble' && !p.arriba} title={x.ayuda} onClick={() => poner({ encuadre: x.id })}>{x.nombre}</button>)}</div>
            {(r.encuadre || p.encuadre) === 'ajustar' && <><small className="t-dim">Fondo</small><FondoHorizontal valor={r.fondo || p.fondo} onChange={(fondo) => poner({ fondo })} /></>}
          </div>
          <label className="mp-campo"><span className="label">Caption</span>
            <textarea className="campo" rows={6} maxLength={2200} value={r.caption || ''} onChange={(ev) => poner({ caption: ev.target.value })} />
          </label>
        </div>
      </div>
    </Ventana>
  );
}

// ---------- Validar: qué se hace con el vídeo ----------

const manana = () => { const f = new Date(Date.now() + 86400_000); return f.toLocaleDateString('sv-SE'); };
const hoyLocal = () => new Date().toLocaleDateString('sv-SE');
export const PRUEBAS = [
  { id: 'manual', nombre: 'Reel de prueba · lo paso yo', ayuda: 'Solo lo ven quienes no te siguen; si va bien, lo pasas al feed desde la app.' },
  { id: 'automatica', nombre: 'Reel de prueba · automático', ayuda: 'Instagram lo pasa al feed solo si funciona bien.' },
];

// Cómo y cuándo salen los reels de prueba (el Laboratorio y Loop Engine → Reels de prueba): todos ahora o repartidos
// por días (desde qué día, cuántos al día y a qué horas) y quién los pasa al feed
export const pruebasInicial = (cola) => ({ cuando: 'repartir', fecha: hoyLocal(), porDia: cola?.porDia || 3, horasTxt: null, prueba: 'manual' });
export function cuerpoPruebas(o, cola) {
  if (o.cuando === 'ahora') return { cuando: 'ahora', prueba: o.prueba };
  const horas = (o.horasTxt ?? horasPruebas(o.porDia, cola?.horas || []).join(', ')).split(/[\s,;]+/).filter(Boolean);
  return { cuando: 'repartir', prueba: o.prueba, porDia: o.porDia, desde: o.fecha, horas };
}
export function FormPruebas({ o, setO, cola, ig }) {
  const poner = (c) => setO({ ...o, ...c });
  const horasVer = o.horasTxt ?? horasPruebas(o.porDia, cola?.horas || []).join(', ');
  return (
    <>
      <div className="me-fila">
        {[['repartir', 'Repartidos por días'], ['ahora', 'Todos ahora']].map(([id, nombre]) => <button key={id} type="button" className={`chip${o.cuando === id ? ' on' : ''}`} onClick={() => poner({ cuando: id })}>{nombre}</button>)}
      </div>
      {o.cuando === 'ahora' ? <small className="t-dim">Se publican ya, uno detrás de otro (Instagram los procesa de uno en uno: tardan unos minutos cada uno). Instagram deja publicar 50 al día por la API.</small> : <>
        <div className="me-fila mp-cuando">
          <label className="mp-campo"><span className="label">Desde el día</span><input className="campo" type="date" value={o.fecha} min={hoyLocal()} onChange={(ev) => poner({ fecha: ev.target.value })} /></label>
          <label className="mp-campo"><span className="label">Cuántos al día</span><input className="campo" type="number" min={1} max={50} value={o.porDia} onChange={(ev) => poner({ porDia: Number(ev.target.value), horasTxt: null })} /></label>
        </div>
        <label className="mp-campo"><span className="label">A qué horas</span><input className="campo" value={horasVer} onChange={(ev) => poner({ horasTxt: ev.target.value })} placeholder="09:00, 13:00, 18:00" /></label>
        <small className="t-dim">{(cola?.horas?.length || 0) >= o.porDia ? 'Las horas de la cola del Laboratorio.' : 'Repartidas entre las 8:00 y las 23:00.'} Puedes cambiarlas: una por reel al día, separadas por comas.</small>
      </>}
      <div className="mp-campo">
        <span className="label">Cómo pasan al feed</span>
        <div className="mp-pruebas">{PRUEBAS.map((x) => <label key={x.id} className={`mp-prueba${o.prueba === x.id ? ' on' : ''}`}><input type="radio" checked={o.prueba === x.id} onChange={() => poner({ prueba: x.id })} /><span><b>{x.nombre}</b><small>{x.ayuda}</small></span></label>)}</div>
        {!ig?.disponible && <small className="motor-err">Instagram no está conectado: quedarán en el calendario, pero no se publicarán solos.</small>}
      </div>
    </>
  );
}

// Validar un vídeo (o varios) y decir qué se hace con él. Con `elegibles` (al compartir como reels de prueba), eliges cuáles.
export function Validar({ ids, todos = false, ig, cerrar, hacer, onHecho = () => {}, inicial = 'biblioteca', cola = null, elegibles = null }) {
  const [destino, setDestino] = useState(inicial);
  const [fecha, setFecha] = useState(manana());
  const [hora, setHora] = useState('10:00');
  const [pr, setPr] = useState(() => pruebasInicial(cola)); // reels de prueba (varios)
  const [una, setUna] = useState({ cuando: 'programar', prueba: 'manual' }); // un vídeo como reel de prueba
  const [elegidos, setElegidos] = useState(() => new Set((elegibles || []).map((v) => v.id)));
  const OPCIONES = [
    ...(todos ? [{ id: 'pruebas', icon: 'publish', nombre: 'Compartir como reels de prueba', ayuda: 'Los que elijas, como reels de prueba (solo los ven quienes no te siguen), en el orden de las versiones: repartidos por días o todos ahora. JARVIS los publica solos.' }] : []),
    { id: 'biblioteca', icon: 'folder', nombre: 'Guardarlo en la biblioteca', ayuda: 'Queda listo en Contenido → Biblioteca, sin fecha. Lo publicas cuando quieras.' },
    { id: 'engine', icon: 'refresh', nombre: 'Al Loop Engine', ayuda: 'Entra en la publicación diaria y el Loop Engine lo programa cuando haga falta. Después puedes compartirlo también como reel de prueba.' },
    ...(todos ? [] : [
      { id: 'prueba', icon: 'play', nombre: 'Como reel de prueba', ayuda: 'Solo lo ven quienes no te siguen. Ahora o el día y la hora que elijas.' },
      { id: 'programar', icon: 'calendar', nombre: 'Programarlo yo (en el feed)', ayuda: 'Eliges el día y la hora; JARVIS lo publica solo.' },
      { id: 'ahora', icon: 'publish', nombre: 'Publicarlo ahora (en el feed)', ayuda: 'Sale ya en Instagram.' },
    ]),
  ];
  const conFecha = destino === 'programar' || (destino === 'prueba' && una.cuando === 'programar');
  const enviar = async () => {
    let body;
    if (destino === 'pruebas') body = { destino, ...cuerpoPruebas(pr, cola), ...(elegibles ? { ids: elegibles.filter((v) => elegidos.has(v.id)).map((v) => v.id) } : {}) };
    else if (destino === 'prueba') body = una.cuando === 'ahora' ? { destino: 'ahora', prueba: una.prueba } : { destino: 'programar', fecha, hora, prueba: una.prueba };
    else body = { destino, fecha, hora, prueba: 'feed' };
    const url = todos ? todos : `/api/motor/versiones/${ids[0]}/aprobar`;
    const real = body.destino;
    const r = await hacer(() => api(url, { method: 'POST', body }), (x) => x?.aviso || (real === 'biblioteca' ? `${todos ? `${x.aprobadas} vídeos validados` : 'Validado'}: en la biblioteca.` : real === 'engine' ? `${todos ? `${x.aprobadas} vídeos` : 'Validado'}: ya está en el Loop Engine.` : real === 'programar' ? `Programado el ${fecha.slice(8)}/${fecha.slice(5, 7)} a las ${hora}${body.prueba !== 'feed' ? ' como reel de prueba' : ''}.` : real === 'pruebas' && x.ahora ? `${x.aprobadas} reels de prueba publicándose en Instagram, uno detrás de otro.` : real === 'pruebas' ? `${x.aprobadas} reels de prueba programados${x.desde ? ` del ${x.desde.slice(8)}/${x.desde.slice(5, 7)} al ${x.hasta.slice(8)}/${x.hasta.slice(5, 7)}` : ''}: los verás en el calendario.` : 'Publicándose en Instagram…'));
    if (r) { onHecho(); cerrar(); }
  };
  const nElegidos = elegibles ? elegibles.filter((v) => elegidos.has(v.id)).length : null;
  const marcar = (id) => setElegidos((s0) => { const s1 = new Set(s0); if (s1.has(id)) s1.delete(id); else s1.add(id); return s1; });
  const sinElegir = destino === 'pruebas' && elegibles && !nElegidos;
  return (
    <Ventana
      titulo={todos ? (destino === 'pruebas' ? 'Compartir los vídeos como reels de prueba' : 'Validar todos los vídeos por revisar') : 'Validar el vídeo'}
      cerrar={cerrar}
      pie={(<><button className="btn btn-sec" onClick={cerrar}>Cancelar</button><button className="btn" disabled={(conFecha && (!fecha || !hora)) || sinElegir} onClick={enviar}><Icon name="check" size={14} />{destino === 'ahora' || (destino === 'prueba' && una.cuando === 'ahora') ? 'Validar y publicar' : conFecha ? 'Validar y programar' : destino === 'pruebas' ? (pr.cuando === 'ahora' ? `Publicar ${nElegidos ?? 'todos'} ahora` : `Compartir ${nElegidos ?? ''} como reels de prueba`.replace('  ', ' ')) : 'Validar'}</button></>)}
    >
      {!(todos && inicial === 'pruebas') && (
        <div className="mp-destinos">
          {OPCIONES.map((o) => (
            <button key={o.id} type="button" className={`mp-destino${destino === o.id ? ' on' : ''}`} onClick={() => setDestino(o.id)}>
              <Icon name={o.icon} size={18} /><span><b>{o.nombre}</b><small>{o.ayuda}</small></span>
            </button>
          ))}
        </div>
      )}
      {destino === 'prueba' && (
        <>
          <div className="me-fila">
            {[['programar', 'El día y la hora que elija'], ['ahora', 'Ahora']].map(([id, nombre]) => <button key={id} type="button" className={`chip${una.cuando === id ? ' on' : ''}`} onClick={() => setUna({ ...una, cuando: id })}>{nombre}</button>)}
          </div>
          <div className="mp-campo">
            <span className="label">Cómo pasa al feed</span>
            <div className="mp-pruebas">{PRUEBAS.map((x) => <label key={x.id} className={`mp-prueba${una.prueba === x.id ? ' on' : ''}`}><input type="radio" checked={una.prueba === x.id} onChange={() => setUna({ ...una, prueba: x.id })} /><span><b>{x.nombre}</b><small>{x.ayuda}</small></span></label>)}</div>
          </div>
        </>
      )}
      {conFecha && (
        <div className="me-fila mp-cuando">
          <label className="mp-campo"><span className="label">Día</span><input className="campo" type="date" value={fecha} min={hoyLocal()} onChange={(ev) => setFecha(ev.target.value)} /></label>
          <label className="mp-campo"><span className="label">Hora</span><input className="campo" type="time" value={hora} onChange={(ev) => setHora(ev.target.value)} /></label>
        </div>
      )}
      {(destino === 'ahora' || destino === 'programar' || destino === 'prueba') && !ig?.disponible && <small className="motor-err">Instagram no está conectado: {destino === 'ahora' || una.cuando === 'ahora' ? 'no se puede publicar ahora' : 'quedará en el calendario, pero no se publicará solo'}.</small>}
      {destino === 'pruebas' && (
        <>
          {elegibles && (
            <div className="mp-campo">
              <span className="label">Cuáles ({nElegidos} de {elegibles.length})
                <button type="button" className="link-btn" onClick={() => setElegidos(new Set(nElegidos === elegibles.length ? [] : elegibles.map((v) => v.id)))}>{nElegidos === elegibles.length ? 'Ninguno' : 'Todos'}</button>
              </span>
              <div className="mp-elegir">
                {elegibles.map((v) => (
                  <label key={v.id} className={`mp-elegible${elegidos.has(v.id) ? ' on' : ''}`}>
                    <input type="checkbox" checked={elegidos.has(v.id)} onChange={() => marcar(v.id)} />
                    {urlMiniatura(v.pieza?.archivo) ? <img src={urlMiniatura(v.pieza.archivo)} alt="" loading="lazy" /> : <span className="mp-elegible-sin"><Icon name="play" size={12} /></span>}
                    <span><b>{v.etiqueta}</b><small>{unaLinea(v.receta?.titulo || v.pieza?.titulo || '')}</small></span>
                  </label>
                ))}
              </div>
            </div>
          )}
          <FormPruebas o={pr} setO={setPr} cola={cola} ig={ig} />
        </>
      )}
    </Ventana>
  );
}

// Lo que se ha hecho con un vídeo validado, en una línea
export function textoDestino(v) {
  const z = v.pieza;
  if (z?.ig_estado === 'publicado') return { texto: `Publicado${z.ig_prueba ? ' como reel de prueba' : ' en el feed'}`, enlace: z.ig_permalink };
  if (z?.ig_estado === 'procesando') return { texto: 'Publicándose en Instagram…' };
  if (z?.ig_estado === 'error') return { texto: 'Error al publicar en Instagram', mal: true };
  const d = v.destino;
  if (z?.fecha) return { texto: `Programado ${z.fecha.slice(8)}/${z.fecha.slice(5, 7)}${z.hora ? ` · ${z.hora}` : ''} · ${z.ig_prueba ? 'reel de prueba' : 'feed'}` };
  if (d?.tipo === 'engine') return { texto: 'En el Loop Engine' };
  return { texto: 'En la biblioteca' };
}
