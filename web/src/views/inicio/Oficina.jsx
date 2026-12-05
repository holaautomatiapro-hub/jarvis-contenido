import { useEffect, useRef, useState } from 'react';
import { useRecurso } from '../../lib/api.js';

// LA OFICINA (The Content Office): cada parte del sistema es un personaje. Cuando trabaja se sienta en su mesa (con la pantalla encendida y
// un bocadillo de lo que hace); cuando no, se va al café o al sofá. Grok entra por la puerta cuando usa tu API.
// Todo sale del estado real (GET /api/oficina), que se mira cada pocos segundos.

// Cómo es cada uno: piel, pelo (color y peinado), ropa y algún detalle
const ROPA = {
  jarvis: { piel: '#f1c7a1', pelo: '#2b2118', peinado: 'corto', camisa: '#f8fafc', chaqueta: '#1e3a8a', pantalon: '#1e293b', corbata: '#2f6bff' },
  publicadora: { piel: '#f6d2b5', pelo: '#7c2d12', peinado: 'largo', camisa: '#ec4899', pantalon: '#312e81', cascos: true },
  rotacion: { piel: '#b77b52', pelo: '#120c08', peinado: 'rizado', camisa: '#16a34a', pantalon: '#27272a' },
  motor: { piel: '#f1c7a1', pelo: '#92400e', peinado: 'gorra', gorra: '#f59e0b', camisa: '#f97316', pantalon: '#334155' },
  creativa: { piel: '#e3a983', pelo: '#3b0764', peinado: 'mono', camisa: '#a855f7', pantalon: '#1e1b4b', pendientes: true },
  analista: { piel: '#7a4a2e', pelo: '#0b0b0b', peinado: 'rapado', camisa: '#0891b2', pantalon: '#1e293b', gafas: true },
  archivista: { piel: '#f1c7a1', pelo: '#a8a29e', peinado: 'calvo', camisa: '#64748b', chaleco: '#78716c', pantalon: '#3f3f46', gafas: true, barba: true },
  grok: { piel: '#d6a27a', pelo: '#0a0a0a', peinado: 'capucha', camisa: '#111111', pantalon: '#262626' },
};
// Dónde está la mesa de cada uno (en % del ancho) y en qué fila
const MESAS = {
  creativa: { x: 27, fila: 0 }, jarvis: { x: 46, fila: 0 }, analista: { x: 65, fila: 0 },
  publicadora: { x: 17, fila: 1 }, rotacion: { x: 36, fila: 1 }, motor: { x: 55, fila: 1 }, archivista: { x: 74, fila: 1 },
};
const FILA_Y = [118, 212]; // la parte de arriba de cada fila de mesas (px)
const DESCANSO = [{ x: 87, y: 106, que: 'cafe' }, { x: 92, y: 168, que: 'cafe' }, { x: 6, y: 196, que: 'sofa' }, { x: 11, y: 196, que: 'sofa' }, { x: 86, y: 232, que: 'planta' }, { x: 3, y: 120, que: 'ventana' }, { x: 93, y: 240, que: 'cafe' }];

// Un personaje dibujado (no pixel art): proporciones de persona, cara, peinado y ropa con sombras
function Pelo({ r }) {
  const c = r.pelo;
  switch (r.peinado) {
    case 'largo': return { atras: <path d="M11.2 13 Q10.6 3.2 20 3 Q29.4 3.2 28.8 13 L29.6 27 Q26 29.5 24.6 23 L15.4 23 Q14 29.5 10.4 27 Z" fill={c} />, delante: <path d="M12.4 12.4 Q12.6 4.4 20 4.3 Q27.6 4.4 27.6 12.4 Q25.6 7.6 21 8.4 Q16 6.8 12.4 12.4 Z" fill={c} /> };
    case 'rizado': return { delante: <g fill={c}>{[[13.5, 8], [17, 5.6], [20.8, 5], [24.4, 6], [27, 8.8], [12.6, 11.4], [27.6, 12]].map(([x, y]) => <circle key={`${x}-${y}`} cx={x} cy={y} r="3.1" />)}</g> };
    case 'gorra': return { delante: <g><path d="M12.4 11.4 Q12.6 4 20 3.8 Q27.4 4 27.6 11.4 Z" fill={r.gorra} /><path d="M20 10.6 Q28 9.6 32 11.6 Q27 12.6 20 12 Z" fill={r.gorra} /><path d="M12.4 11.4 Q20 9.6 27.6 11.4" stroke="#00000033" strokeWidth=".6" fill="none" /><circle cx="20" cy="4.4" r=".9" fill="#00000040" /></g> };
    case 'mono': return { atras: <circle cx="20" cy="3.4" r="3.6" fill={c} />, delante: <path d="M12.3 12.6 Q12.2 4.6 20 4.4 Q27.8 4.6 27.7 12.6 Q24 7.4 20 8 Q16 7.4 12.3 12.6 Z" fill={c} /> };
    case 'rapado': return { delante: <path d="M12.6 11 Q13 4.8 20 4.6 Q27 4.8 27.4 11 Q24 8 20 8 Q16 8 12.6 11 Z" fill={c} opacity=".92" /> };
    case 'calvo': return { delante: <g fill={c}><path d="M12.4 9.8 Q12 13 12.6 15.6 L13.8 15 Q13.4 12 14.2 9.6 Z" /><path d="M27.6 9.8 Q28 13 27.4 15.6 L26.2 15 Q26.6 12 25.8 9.6 Z" /></g> };
    case 'capucha': return { atras: <path d="M10 22 Q9 2.4 20 2.2 Q31 2.4 30 22 Z" fill={r.camisa} />, delante: <path d="M10.6 21 Q10 3.6 20 3.4 Q30 3.6 29.4 21 L27 21 Q28 7 20 7 Q12 7 13 21 Z" fill={r.camisa} /> };
    default: return { delante: <path d="M12.3 12.2 Q11.8 3.8 20 3.8 Q28.2 3.8 27.7 12.2 Q26.4 7.8 22.6 8.2 Q18 6.4 14.6 8.6 Q13 9.8 12.3 12.2 Z" fill={c} /> };
  }
}

function Muneco({ ropa: r }) {
  const pelo = Pelo({ r });
  const top = r.chaqueta || r.chaleco || r.camisa;
  return (
    <svg className="muneco-svg" viewBox="0 0 40 72" width="48" height="86" aria-hidden="true">
      <ellipse cx="20" cy="70" rx="11" ry="2.2" fill="#000" opacity=".22" />
      {/* piernas y zapatos */}
      <path d="M13.4 46 h6 v18.5 h-6 Z" fill={r.pantalon} />
      <path d="M20.6 46 h6 v18.5 h-6 Z" fill={r.pantalon} />
      <path d="M20.6 46 h1.6 v18.5 h-1.6 Z" fill="#000" opacity=".15" />
      <path d="M12.6 64 h7 v3.4 h-8.6 Q10.6 64.6 12.6 64 Z" fill="#1c1917" />
      <path d="M20.4 64 h7 Q29.4 64.6 29 67.4 h-8.6 Z" fill="#1c1917" />
      {/* brazo izquierdo (detrás) */}
      <g className="brazo-i"><path d="M10.4 27.5 Q7 35 8 44" stroke={top} strokeWidth="5" strokeLinecap="round" fill="none" /><circle cx="8.1" cy="45.6" r="2.5" fill={r.piel} /></g>
      {pelo.atras}
      {/* torso */}
      <path d="M10.4 26.4 Q20 22.6 29.6 26.4 L30.6 47.6 Q20 49.6 9.4 47.6 Z" fill={top} />
      {r.chaqueta && <path d="M17 23.8 L20 30 L23 23.8 L22 34 L20 46 L18 34 Z" fill={r.camisa} />}
      {r.chaqueta && <path d="M19.3 25.6 h1.4 l.9 2.6 -1.6 9 -1.6 -9 Z" fill={r.corbata} />}
      {r.chaleco && <path d="M16.4 24 L20 31 L23.6 24 L23 47 L17 47 Z" fill={r.camisa} />}
      {!r.chaqueta && !r.chaleco && <path d="M16.6 24 Q20 27.2 23.4 24" stroke="#00000030" strokeWidth=".8" fill="none" />}
      <path d="M24.6 25.2 Q28 26 29.6 26.4 L30.6 47.6 Q27.4 48.6 25.4 48.8 Z" fill="#000" opacity=".12" />
      {/* cuello y cabeza */}
      <path d="M17.6 19 h4.8 v5.6 Q20 26.4 17.6 24.6 Z" fill={r.piel} />
      <path d="M17.6 21 h4.8 v2 Q20 24 17.6 23 Z" fill="#000" opacity=".1" />
      <ellipse cx="12.7" cy="14.4" rx="1.5" ry="2.1" fill={r.piel} />
      <ellipse cx="27.3" cy="14.4" rx="1.5" ry="2.1" fill={r.piel} />
      <ellipse cx="20" cy="13.4" rx="7.6" ry="8.6" fill={r.piel} />
      <path d="M24 6 Q27.6 9 27.6 13.4 Q27.6 19 24 21.2 Q26 16 25.6 12 Q25.2 8.4 24 6 Z" fill="#000" opacity=".08" />
      {r.barba && <path d="M13 15.4 Q13.6 21.6 20 22.6 Q26.4 21.6 27 15.4 Q25.4 18.6 20 18.8 Q14.6 18.6 13 15.4 Z" fill={r.pelo} />}
      {/* cara */}
      <path d="M15.3 11.3 q1.7 -.9 3.3 -.1" stroke={r.peinado === 'calvo' ? '#78716c' : r.pelo} strokeWidth=".8" strokeLinecap="round" fill="none" />
      <path d="M21.4 11.2 q1.6 -.8 3.3 .1" stroke={r.peinado === 'calvo' ? '#78716c' : r.pelo} strokeWidth=".8" strokeLinecap="round" fill="none" />
      <ellipse cx="17" cy="13.9" rx="1.25" ry="1.45" fill="#fff" />
      <ellipse cx="23" cy="13.9" rx="1.25" ry="1.45" fill="#fff" />
      <circle className="ojo" cx="17.2" cy="14.2" r=".82" fill="#2a1a10" />
      <circle className="ojo" cx="23.2" cy="14.2" r=".82" fill="#2a1a10" />
      <path d="M20.2 15 q.9 1.8 -.5 2.2" stroke="#00000038" strokeWidth=".6" fill="none" strokeLinecap="round" />
      <path d="M18 18.6 q2 1.3 4 0" stroke="#9a4b4b" strokeWidth=".75" strokeLinecap="round" fill="none" />
      <ellipse cx="15.2" cy="16.8" rx="1.2" ry=".6" fill="#ef4444" opacity=".13" />
      <ellipse cx="24.8" cy="16.8" rx="1.2" ry=".6" fill="#ef4444" opacity=".13" />
      {r.gafas && <g stroke="#111" strokeWidth=".55" fill="#ffffff22"><rect x="14.8" y="12.4" width="4.4" height="3.2" rx="1" /><rect x="20.8" y="12.4" width="4.4" height="3.2" rx="1" /><path d="M19.2 13.6 h1.6" /></g>}
      {pelo.delante}
      {r.cascos && <g><path d="M11.6 13.6 Q11.4 3 20 3 Q28.6 3 28.4 13.6" stroke="#111827" strokeWidth="1.3" fill="none" /><rect x="10.2" y="12" width="3" height="5" rx="1.4" fill="#111827" /><rect x="26.8" y="12" width="3" height="5" rx="1.4" fill="#111827" /><path d="M11.8 17 Q13 20.6 16.6 19.8" stroke="#111827" strokeWidth=".7" fill="none" /></g>}
      {r.pendientes && <><circle cx="12.6" cy="16.8" r=".8" fill="#fbbf24" /><circle cx="27.4" cy="16.8" r=".8" fill="#fbbf24" /></>}
      {/* brazo derecho (delante) */}
      <g className="brazo-d"><path d="M29.6 27.5 Q33 35 32 44" stroke={top} strokeWidth="5" strokeLinecap="round" fill="none" /><path d="M30.6 30 Q32.6 36 31.8 42" stroke="#000" strokeWidth="1.4" opacity=".1" fill="none" /><circle cx="31.9" cy="45.6" r="2.5" fill={r.piel} /></g>
    </svg>
  );
}

function Personaje({ p, pos, sentado, onIr }) {
  const [ver, setVer] = useState(false);
  const bocadillo = (p.estado === 'trabajando' || ver) && p.detalle;
  return (
    <button
      type="button"
      className={`muneco ${p.estado}${sentado ? ' sentado' : ''}${p.celebra ? ' celebra' : ''}${p.id === 'grok' ? ' visita' : pos.x < 10 ? ' izq' : pos.x > 88 ? ' der' : ''}`}
      style={{ left: `${pos.x}%`, top: `${pos.y}px`, zIndex: Math.round(pos.y) }}
      onMouseEnter={() => setVer(true)} onMouseLeave={() => setVer(false)} onFocus={() => setVer(true)} onBlur={() => setVer(false)}
      onClick={() => onIr(p)}
      aria-label={`${p.nombre}, ${p.puesto}: ${p.detalle}`}
    >
      {bocadillo && <span className="bocadillo">{p.detalle.length > 70 ? `${p.detalle.slice(0, 68)}…` : p.detalle}</span>}
      <Muneco ropa={ROPA[p.id] || ROPA.jarvis} />
      {!sentado && p.estado === 'descanso' && pos.que === 'cafe' && <span className="taza" aria-hidden="true" />}
      {!sentado && p.estado === 'descanso' && pos.que === 'sofa' && <span className="zzz" aria-hidden="true">z</span>}
      <span className="nombre">{p.nombre}</span>
    </button>
  );
}

function Reloj() {
  const [ahora, setAhora] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setAhora(new Date()), 30_000); return () => clearInterval(t); }, []);
  return <span className="ofi-reloj">{ahora.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}</span>;
}

// La escena se dibuja a 1000 × 330 y se escala para llenar el ancho (sin pasar de lo que cabe en la pantalla)
const ANCHO = 1000;
const ALTO = 330;
function useEscala() {
  const ref = useRef(null);
  const [escala, setEscala] = useState(1);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const medir = () => {
      const porAncho = el.clientWidth / ANCHO;
      const porAlto = (window.innerHeight - 190) / ALTO;
      setEscala(Math.max(0.6, Math.min(porAncho, Math.max(1, porAlto))));
    };
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    window.addEventListener('resize', medir);
    return () => { ro.disconnect(); window.removeEventListener('resize', medir); };
  }, []);
  return [ref, escala];
}

export default function Oficina() {
  const [d, recargar] = useRecurso('/api/oficina', null);
  const [marco, escala] = useEscala();
  useEffect(() => { const t = setInterval(recargar, 6000); return () => clearInterval(t); }, [recargar]);
  const hora = new Date().getHours();
  const noche = hora >= 21 || hora < 7;
  const ir = (p) => { if (p.ir?.tab) window.location.hash = p.ir.tab; };
  const personajes = d?.personajes || [];
  let libre = 0;
  const trabajando = personajes.filter((p) => p.estado === 'trabajando').length;

  return (
    <section className="panel panel-pad oficina">
      <div className="panel-head">
        <h2 className="oficina-titulo">LA OFICINA</h2>
        <small className="t-dim">{!d ? 'Abriendo…' : trabajando ? `${trabajando} trabajando ahora` : 'Todo tranquilo'}{d?.visita ? ' · Grok de visita' : ''}</small>
      </div>
      <div className="ofi-marco" ref={marco}>
        <div className="ofi-lienzo" style={{ width: ANCHO * escala, height: ALTO * escala }}>
        <div className={`ofi-escena${noche ? ' noche' : ''}`} style={{ transform: `scale(${escala})` }}>
          <div className="ofi-pared">
            <span className="ofi-ventana"><i /></span>
            <span className="ofi-cartel">THE CONTENT OFFICE</span>
            <Reloj />
            <span className="ofi-puerta"><i /></span>
          </div>
          <div className="ofi-suelo" />
          <span className="ofi-sofa" />
          <span className="ofi-cafetera"><i /></span>
          <span className="ofi-planta" />
          {Object.entries(MESAS).map(([id, m]) => {
            const p = personajes.find((x) => x.id === id);
            return (
              <div key={id} className={`ofi-mesa${p?.estado === 'trabajando' ? ' encendida' : ''}`} style={{ left: `${m.x}%`, top: `${FILA_Y[m.fila] + 40}px`, zIndex: FILA_Y[m.fila] + 41, '--c': ROPA[id].camisa }}>
                <span className="ofi-monitor"><i /></span>
                <span className="ofi-tablero" />
                <span className="ofi-placa">{p ? p.puesto : ''}</span>
              </div>
            );
          })}
          {personajes.map((p) => {
            const m = MESAS[p.id];
            const sentado = p.estado === 'trabajando' && m;
            const d0 = DESCANSO[(libre++) % DESCANSO.length];
            const pos = sentado ? { x: m.x + 1.2, y: FILA_Y[m.fila] - 4 } : { ...d0, y: d0.y - 20 };
            return <Personaje key={p.id} p={p} pos={pos} sentado={Boolean(sentado)} onIr={ir} />;
          })}
          {d?.visita && <Personaje p={{ ...d.visita, puesto: 'De visita por tu API', estado: 'trabajando' }} pos={{ x: 3.6, y: 32 }} sentado={false} onIr={() => {}} />}
        </div>
        </div>
      </div>
    </section>
  );
}
