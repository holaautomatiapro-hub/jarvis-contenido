import { useState } from 'react';
import Icon from '../../components/Icon.jsx';
import { api, useRecurso } from '../../lib/api.js';

// Panel de control de la rotación: lo que sale cada día en Instagram (lo programe el Engine, Grok o tú), el mes
// frente al objetivo, las reproducciones y qué horas y qué publicaciones funcionan mejor.

const num = (n) => (n == null ? '—' : Number(n).toLocaleString('es-ES'));
const signo = (n) => (n == null ? '' : `${n > 0 ? '+' : ''}${n}%`);
const DIAS = ['D', 'L', 'M', 'X', 'J', 'V', 'S'];
const hace = (iso) => {
  if (!iso) return null;
  const min = Math.round((Date.now() - new Date(iso)) / 60000);
  if (min < 1) return 'ahora mismo';
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  return h < 48 ? `hace ${h} h` : `hace ${Math.round(h / 24)} días`;
};

function Kpi({ titulo, valor, de, sub, tono, barra, marca }) {
  return (
    <div className={`rpan-kpi${tono ? ` k-${tono}` : ''}`}>
      <span className="rpan-kpi-tit">{titulo}</span>
      <b>{valor}{de != null && <small>/{de}</small>}</b>
      {barra != null && (
        <span className="rpan-barra" title={`${Math.round(barra * 100)}%`}>
          <i style={{ width: `${Math.min(100, barra * 100)}%` }} />
          {marca != null && <em style={{ left: `${Math.min(100, marca * 100)}%` }} />}
        </span>
      )}
      {sub}
    </div>
  );
}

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

function Franjas({ lista }) {
  const con = lista.filter((f) => f.media != null);
  if (!con.length) return <div className="vacio">Cuando haya reproducciones de los últimos 30 días verás aquí a qué horas funciona mejor.</div>;
  const max = Math.max(...con.map((f) => f.media));
  const mejor = con.reduce((a, f) => (f.media > a.media ? f : a), con[0]);
  return (
    <div className="rpan-franjas">
      {lista.map((f) => (
        <div key={f.desde} className={f === mejor ? 'mejor' : ''} title={`${f.publicaciones} publicaciones`}>
          <span>{String(f.desde).padStart(2, '0')}–{String(f.hasta).padStart(2, '0')} h</span>
          <span className="rpan-franja-bar"><i style={{ width: f.media != null ? `${(f.media / max) * 100}%` : 0 }} /></span>
          <b>{f.media != null ? num(f.media) : '—'}</b>
        </div>
      ))}
      <small className="t-dim">Media de reproducciones por publicación según la hora a la que salió (últimos 30 días).</small>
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
  const { hoy, mes, vistas, manana } = d;
  const faltanManana = Math.max(0, d.porDia - manana.programadas);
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

      <div className="rpan-kpis">
        <Kpi titulo="Publicadas hoy" valor={num(hoy.publicadas)} de={d.porDia} barra={hoy.publicadas / d.porDia}
          tono={hoy.fallidas.length ? 'mal' : hoy.publicadas >= d.porDia ? 'bien' : null}
          sub={<small>{hoy.fallidas.length ? <em className="rojo">{hoy.fallidas.length} han fallado · </em> : null}{hoy.pendientes ? `${hoy.pendientes} por salir${hoy.proxima ? ` · la próxima a las ${hoy.proxima}` : ''}` : hoy.programadas ? 'Ya ha salido todo lo programado' : 'Nada programado para hoy'}</small>} />
        <Kpi titulo="Este mes" valor={num(mes.publicadas)} de={num(mes.objetivo)} barra={mes.publicadas / mes.objetivo} marca={mes.esperado / mes.objetivo}
          tono={mes.diferencia >= 0 ? 'bien' : 'mal'}
          sub={<small><em className={mes.diferencia >= 0 ? 'verde' : 'rojo'}>{mes.diferencia >= 0 ? `${num(mes.diferencia)} por delante del ritmo` : `${num(-mes.diferencia)} por detrás del ritmo`}</em> · siguiendo así acabarías en ~{num(mes.proyeccion)}</small>} />
        <Kpi titulo="Media de reproducciones" valor={num(vistas.media)}
          sub={<small>{vistas.media == null ? 'Aún no hay reproducciones de este mes' : <>{vistas.cambio != null && <em className={vistas.cambio >= 0 ? 'verde' : 'rojo'}>{signo(vistas.cambio)} vs el mes pasado · </em>}últimos 7 días: {num(vistas.media7)}{vistas.cambio7 != null ? ` (${signo(vistas.cambio7)})` : ''}</>}</small>} />
        <Kpi titulo="Reproducciones del mes" valor={num(vistas.total)}
          sub={<small>{vistas.alcance ? `${num(vistas.alcance)} de alcance sumado` : 'Llegan con la sincronización'}{vistas.sinMadurar ? ` · ${vistas.sinMadurar} de las últimas 24 h aún subiendo` : ''}</small>} />
        <Kpi titulo="Mañana" valor={num(manana.programadas)} de={d.porDia} tono={faltanManana ? 'aviso' : 'bien'}
          sub={<small>{faltanManana ? <em className="ambar">Faltan {faltanManana} por programar</em> : 'Mañana está completo'}</small>} />
        <Kpi titulo="Seguidores nuevos (mes)" valor={d.seguidores.nuevosMes != null ? `+${num(d.seguidores.nuevosMes)}` : '—'}
          sub={<small>{d.seguidores.total != null ? `${num(d.seguidores.total)} en total` : 'Sin datos de la cuenta todavía'}</small>} />
        <Kpi titulo="Historias del mes" valor={num(d.historias.mes)} sub={<small>{num(d.historias.hoy)} hoy</small>} />
        {d.cupo?.total
          ? <Kpi titulo="Cupo de Meta (24 h)" valor={num(d.cupo.usado)} de={d.cupo.total} barra={d.cupo.usado / d.cupo.total} tono={d.cupo.usado / d.cupo.total > 0.85 ? 'aviso' : null}
              sub={<small>Publicaciones por la API en las últimas 24 h{d.cupo.usado / d.cupo.total > 0.85 ? ' · casi al límite' : ''}</small>} />
          : <Kpi titulo="Media diaria (mes)" valor={num(mes.mediaDiaria)} de={d.porDia} sub={<small>Publicaciones al día sin contar hoy</small>} />}
      </div>

      <div className="rpan-fila">
        <div className="rpan-caja">
          <div className="panel-head"><span className="label">Pulso diario · 14 días</span><small className="t-dim">línea = objetivo de {d.porDia}/día · verde = cumplido</small></div>
          <Pulso datos={d.pulso} porDia={d.porDia} />
        </div>
        <div className="rpan-caja">
          <div className="panel-head"><span className="label">Las mejores horas</span></div>
          <Franjas lista={d.franjas} />
        </div>
      </div>

      <div className="rpan-fila">
        <div className="rpan-caja">
          <div className="panel-head"><span className="label">Lo que más se ha visto este mes</span></div>
          <Lista items={d.mejores} vacio="Aún no hay reproducciones de este mes." />
        </div>
        <div className="rpan-caja">
          {hoy.fallidas.length > 0 ? (
            <>
              <div className="panel-head"><span className="label rojo">Han fallado hoy ({hoy.fallidas.length})</span><button className="btn" onClick={reintentar}><Icon name="refresh" size={14} />Reintentar</button></div>
              <div className="rpan-fallos">
                {hoy.fallidas.map((f) => <div key={f.id}><b>{f.hora || '—'}</b><span>{f.titulo}</span><small className="rojo">{f.error || 'Sin motivo'}</small></div>)}
              </div>
            </>
          ) : (
            <>
              <div className="panel-head"><span className="label">Las más flojas (ya con 24 h)</span></div>
              <Lista items={d.peores} vacio="Sin datos suficientes todavía." />
              {d.peores.length > 0 && <small className="t-dim">Candidatas a sacar del Engine o a cambiarles el gancho.</small>}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
