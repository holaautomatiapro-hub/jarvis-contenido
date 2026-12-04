import { useEffect, useState } from 'react';
import { useRecurso } from '../../lib/api.js';

// LA OFICINA: cada parte de JARVIS es un personaje. Cuando trabaja se sienta en su mesa (con la pantalla encendida y
// un bocadillo de lo que hace); cuando no, se va al café o al sofá. Grok entra por la puerta cuando usa tu API.
// Todo sale del estado real (GET /api/oficina), que se mira cada pocos segundos.

const ROPA = {
  jarvis: { pelo: '#1f2937', piel: '#f2c9a0', camisa: '#2f6bff', pantalon: '#1e293b' },
  publicadora: { pelo: '#7c2d12', piel: '#f5d0b0', camisa: '#ec4899', pantalon: '#312e81' },
  rotacion: { pelo: '#111827', piel: '#c68b59', camisa: '#22c55e', pantalon: '#1f2937' },
  motor: { pelo: '#a16207', piel: '#f2c9a0', camisa: '#f59e0b', pantalon: '#334155' },
  creativa: { pelo: '#581c87', piel: '#e8b48a', camisa: '#a855f7', pantalon: '#1e1b4b' },
  analista: { pelo: '#0f172a', piel: '#8d5a3b', camisa: '#06b6d4', pantalon: '#1e293b' },
  archivista: { pelo: '#9ca3af', piel: '#f2c9a0', camisa: '#64748b', pantalon: '#3f3f46' },
  grok: { pelo: '#0a0a0a', piel: '#d6a27a', camisa: '#0a0a0a', pantalon: '#262626' },
};
// Dónde está la mesa de cada uno (en % del ancho) y en qué fila
const MESAS = {
  creativa: { x: 27, fila: 0 }, jarvis: { x: 46, fila: 0 }, analista: { x: 65, fila: 0 },
  publicadora: { x: 17, fila: 1 }, rotacion: { x: 36, fila: 1 }, motor: { x: 55, fila: 1 }, archivista: { x: 74, fila: 1 },
};
const FILA_Y = [118, 212]; // la parte de arriba de cada fila de mesas (px)
const DESCANSO = [{ x: 87, y: 106, que: 'cafe' }, { x: 92, y: 168, que: 'cafe' }, { x: 6, y: 196, que: 'sofa' }, { x: 11, y: 196, que: 'sofa' }, { x: 86, y: 232, que: 'planta' }, { x: 3, y: 120, que: 'ventana' }, { x: 93, y: 240, que: 'cafe' }];

// Un personaje en pixel art (16 × 22, se ve a ×3)
function Muneco({ ropa, gafas = false }) {
  const R = (x, y, w, h, c, extra = {}) => <rect x={x} y={y} width={w} height={h} fill={c} {...extra} />;
  return (
    <svg className="muneco-svg" viewBox="0 0 16 22" width="48" height="66" shapeRendering="crispEdges" aria-hidden="true">
      {R(4, 0, 8, 2, ropa.pelo)}{R(3, 1, 10, 3, ropa.pelo)}
      {R(4, 3, 8, 5, ropa.piel)}{R(3, 3, 1, 3, ropa.pelo)}{R(12, 3, 1, 3, ropa.pelo)}
      {R(6, 5, 1, 1, '#111')}{R(9, 5, 1, 1, '#111')}{R(7, 7, 2, 1, '#b45555')}
      {gafas && <>{R(5, 4, 3, 2, 'none', { stroke: '#111', strokeWidth: 0.4 })}{R(8, 4, 3, 2, 'none', { stroke: '#111', strokeWidth: 0.4 })}</>}
      {R(4, 8, 8, 7, ropa.camisa)}{R(7, 8, 2, 1, ropa.piel)}
      <g className="brazo-i">{R(2, 9, 2, 5, ropa.camisa)}{R(2, 14, 2, 1, ropa.piel)}</g>
      <g className="brazo-d">{R(12, 9, 2, 5, ropa.camisa)}{R(12, 14, 2, 1, ropa.piel)}</g>
      {R(5, 15, 3, 5, ropa.pantalon)}{R(8, 15, 3, 5, ropa.pantalon)}
      {R(4, 20, 4, 2, '#111')}{R(8, 20, 4, 2, '#111')}
    </svg>
  );
}

function Personaje({ p, pos, sentado, onIr }) {
  const [ver, setVer] = useState(false);
  const bocadillo = (p.estado === 'trabajando' || ver) && p.detalle;
  return (
    <button
      type="button"
      className={`muneco ${p.estado}${sentado ? ' sentado' : ''}${p.celebra ? ' celebra' : ''}${pos.x < 10 ? ' izq' : pos.x > 88 ? ' der' : ''}`}
      style={{ left: `${pos.x}%`, top: `${pos.y}px`, zIndex: Math.round(pos.y) }}
      onMouseEnter={() => setVer(true)} onMouseLeave={() => setVer(false)} onFocus={() => setVer(true)} onBlur={() => setVer(false)}
      onClick={() => onIr(p)}
      aria-label={`${p.nombre}, ${p.puesto}: ${p.detalle}`}
    >
      {bocadillo && <span className="bocadillo">{p.detalle.length > 70 ? `${p.detalle.slice(0, 68)}…` : p.detalle}</span>}
      <Muneco ropa={ROPA[p.id] || ROPA.jarvis} gafas={p.id === 'analista' || p.id === 'archivista'} />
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

export default function Oficina() {
  const [d, recargar] = useRecurso('/api/oficina', null);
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
      <div className="ofi-marco">
        <div className={`ofi-escena${noche ? ' noche' : ''}`}>
          <div className="ofi-pared">
            <span className="ofi-ventana"><i /></span>
            <span className="ofi-cartel">JARVIS</span>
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
            const pos = sentado ? { x: m.x + 1.2, y: FILA_Y[m.fila] } : DESCANSO[(libre++) % DESCANSO.length];
            return <Personaje key={p.id} p={p} pos={pos} sentado={Boolean(sentado)} onIr={ir} />;
          })}
          {d?.visita && <Personaje p={{ ...d.visita, puesto: 'De visita por tu API', estado: 'trabajando' }} pos={{ x: 3.4, y: 52 }} sentado={false} onIr={() => {}} />}
        </div>
      </div>
    </section>
  );
}
