import { useState } from 'react';
import Icon from '../../components/Icon.jsx';
import { api, useRecurso } from '../../lib/api.js';
import Tarjeta from '../../components/Tarjeta.jsx';

// Panel de control de la rotación: lo que sale cada día en Instagram (lo programe el Engine, Grok o tú), el mes
// frente al objetivo, las reproducciones y qué horas y qué publicaciones funcionan mejor.

const num = (n) => (n == null ? '—' : Number(n).toLocaleString('es-ES'));
const DIAS = ['D', 'L', 'M', 'X', 'J', 'V', 'S'];
const hace = (iso) => {
  if (!iso) return null;
  const min = Math.round((Date.now() - new Date(iso)) / 60000);
  if (min < 1) return 'ahora mismo';
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  return h < 48 ? `hace ${h} h` : `hace ${Math.round(h / 24)} días`;
};

export function Pulso({ datos, porDia }) {
  const [sobre, setSobre] = useState(null);
  const max = Math.max(porDia, ...datos.map((d) => d.publicadas), 1);
  const d = sobre != null ? datos[sobre] : null;
  return (
    <div className="rpan-pulso" onMouseLeave={() => setSobre(null)} role="img" aria-label="Publicaciones por día en los últimos 14 días">
      <div className="rpan-pulso-zona">
        <span className="rpan-meta" style={{ bottom: `${(porDia / max) * 100}%` }} />
        {datos.map((x, i) => {
          const hoy = i === datos.length - 1;
          return (
            <div key={x.fecha} className="rpan-col" onMouseEnter={() => setSobre(i)} onClick={() => setSobre(i)}>
              {x.publicadas > 0 && <i className={`rpan-bar${x.publicadas >= porDia ? ' llena' : ''}${hoy ? ' hoy' : ''}${sobre === i ? ' sobre' : ''}`} style={{ height: `${(x.publicadas / max) * 100}%` }}>{hoy && <em>{x.publicadas}</em>}</i>}
            </div>
          );
        })}
      </div>
      <div className="rpan-dias">
        {datos.map((x, i) => { const f = new Date(`${x.fecha}T12:00:00`); return <span key={x.fecha} className={i === datos.length - 1 ? 'hoy' : ''}>{DIAS[f.getDay()]}{f.getDate()}</span>; })}
      </div>
      <div className="rpan-tip" style={{ visibility: d ? 'visible' : 'hidden', left: d ? `clamp(70px, ${((sobre + 0.5) / datos.length) * 100}%, calc(100% - 70px))` : 0 }}>
        {d && <>
          <b>{new Date(`${d.fecha}T12:00:00`).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'short' })}</b>
          <span>{d.publicadas} publicadas</span>
          <span>{d.media != null ? `${num(d.media)} reproducciones de media` : 'sin reproducciones aún'}</span>
        </>}
      </div>
    </div>
  );
}

export function Lista({ items, vacio }) {
  if (!items.length) return <div className="vacio">{vacio}</div>;
  return (
    <div className="rpan-lista">
      {items.map((x, i) => (
        <a key={x.id} href={x.permalink || undefined} target="_blank" rel="noreferrer" className="rpan-item">
          <span className="rpan-pos">{i + 1}</span>
          <span className="rpan-mini" style={x.miniatura ? { backgroundImage: `url("${x.miniatura}")` } : undefined}>{!x.miniatura && <Icon name="play" size={12} />}</span>
          <span className="rpan-item-txt"><span>{x.caption || 'Sin caption'}</span><small className="t-dim">{new Date(`${x.dia}T12:00:00`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })}{x.alcance ? ` · ${num(x.alcance)} de alcance` : ''}</small></span>
          <b>{num(x.views)}</b>
        </a>
      ))}
    </div>
  );
}

export default function PanelRotacion({ onAviso }) {
  const [d, recargar, error] = useRecurso('/api/rotacion/panel', null);
  const [sincronizando, setSincronizando] = useState(false);
  if (!d) return <div className="panel panel-pad vacio">{error ? `No se ha podido cargar el panel: ${error}` : 'Cargando el panel…'}</div>;
  const { hoy, mes, adelante } = d;
  const fecha = (f) => new Date(`${f}T12:00:00`).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' });
  const sincronizar = async () => {
    setSincronizando(true);
    try { await api('/api/instagram/sincronizar', { method: 'POST' }); onAviso?.({ tipo: 'ok', texto: 'Actualizando las métricas de Instagram: tarda un par de minutos.' }); } catch (e) { onAviso?.({ tipo: 'error', texto: e.message }); }
    setSincronizando(false);
    setTimeout(recargar, 60000);
  };
  const reintentar = async () => {
    try {
      const r = await api('/api/rotacion/reintentar', { method: 'POST', body: { ids: hoy.fallidas.map((f) => f.id) } });
      onAviso?.({ tipo: r.errores.length ? 'error' : 'ok', texto: `${r.reintentadas} vuelven a intentarse.${r.errores.length ? ` ${r.errores.length} no: ${r.errores[0].error}` : ''}` });
      recargar();
    } catch (e) { onAviso?.({ tipo: 'error', texto: e.message }); }
  };

  return (
    <div className="panel panel-pad rpan">
      <div className="panel-head">
        <div className="rpan-titulo">
          <span className="label">Panel de control</span>
          <small className="t-dim">Todo lo que sale en tu Instagram, lo programe el Engine, Grok o tú. Métricas {d.sync.fin ? `de ${hace(d.sync.fin)}` : 'aún sin sincronizar'}{d.sync.error ? ' (la última sincronización falló)' : ''}.</small>
        </div>
        <button className="btn btn-sec" disabled={sincronizando} onClick={sincronizar}><Icon name="refresh" size={14} />{sincronizando ? 'Pidiendo…' : 'Actualizar métricas'}</button>
      </div>

      <div className="ini-kpis rpan-tarjetas">
        <Tarjeta icono="instagram" color="var(--marca-azul)" titulo="Publicadas hoy" valor={num(hoy.publicadas)} de={d.porDia} barra={hoy.publicadas / d.porDia}
          sub={<>{hoy.fallidas.length ? <em className="rojo">{hoy.fallidas.length} han fallado · </em> : null}{hoy.pendientes ? `${hoy.pendientes} por salir${hoy.proxima ? ` · la próxima a las ${hoy.proxima}` : ''}` : hoy.programadas ? 'Ya ha salido todo lo programado' : 'Nada programado para hoy'}</>} />
        <Tarjeta icono="calendar" color="var(--marca-violeta)" titulo="Este mes" valor={num(mes.publicadas)} de={num(mes.objetivo)} barra={mes.publicadas / mes.objetivo} marca={mes.esperado / mes.objetivo}
          sub={<><em className={mes.diferencia >= 0 ? 'verde' : 'rojo'}>{mes.diferencia >= 0 ? `${num(mes.diferencia)} por delante` : `${num(-mes.diferencia)} por detrás`}</em> del ritmo · acabarías en ~{num(mes.proyeccion)}</>} />
        <Tarjeta icono="check" color="var(--marca-rosa)" titulo="Días completos por delante" valor={num(adelante.dias)} de={null}
          sub={adelante.dias
            ? <>Hasta el {fecha(adelante.hasta)} con {d.porDia} al día · el {fecha(adelante.siguiente.fecha)} lleva {adelante.siguiente.programadas}/{d.porDia}</>
            : <em className="ambar">Mañana lleva {adelante.siguiente.programadas} de {d.porDia}</em>} />
        <Tarjeta icono="clock" color="var(--marca-naranja)" titulo="Historias del mes" valor={num(d.historias.mes)} sub={<>{num(d.historias.hoy)} hoy</>} />
      </div>

      {hoy.fallidas.length > 0 && (
        <div className="rpan-caja">
          <div className="panel-head"><span className="label rojo">Han fallado hoy ({hoy.fallidas.length})</span><button className="btn" onClick={reintentar}><Icon name="refresh" size={14} />Reintentar</button></div>
          <div className="rpan-fallos">
            {hoy.fallidas.map((f) => <div key={f.id}><b>{f.hora || '—'}</b><span>{f.titulo}</span><small className="rojo">{f.error || 'Sin motivo'}</small></div>)}
          </div>
        </div>
      )}
    </div>
  );
}
