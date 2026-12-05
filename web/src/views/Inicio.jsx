import { useEffect } from 'react';
import Icon from '../components/Icon.jsx';
import { useRecurso } from '../lib/api.js';
import { Lista, Pulso } from './contenido/PanelRotacion.jsx';

// El panel de Inicio: lo imprescindible de todo de un vistazo. Lo que ha salido hoy y este mes, cómo van las
// reproducciones y los seguidores, lo próximo que se publica, Meta Ads y el estado de cada parte del sistema.

const num = (n) => (n == null ? '—' : Number(n).toLocaleString('es-ES'));
const signo = (n) => (n == null ? '' : `${n > 0 ? '+' : ''}${n}%`);
const dinero = (n, moneda = 'EUR') => (n == null ? '—' : Number(n).toLocaleString('es-ES', { style: 'currency', currency: moneda || 'EUR', maximumFractionDigits: n >= 100 ? 0 : 2 }));
const hace = (iso) => {
  if (!iso) return null;
  const min = Math.round((Date.now() - new Date(iso)) / 60000);
  if (min < 1) return 'ahora mismo';
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  return h < 48 ? `hace ${h} h` : `hace ${Math.round(h / 24)} días`;
};
const cuando = (fecha, hora) => {
  const hoy = new Date().toLocaleDateString('sv-SE');
  const manana = new Date(Date.now() + 86400000).toLocaleDateString('sv-SE');
  const dia = fecha === hoy ? 'Hoy' : fecha === manana ? 'Mañana' : new Date(`${fecha}T12:00:00`).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' });
  return { dia, hora };
};

function Tarjeta({ icono, color, titulo, valor, de, sub, barra, marca, ir }) {
  const Tag = ir ? 'a' : 'div';
  return (
    <Tag className="ini-kpi panel" href={ir ? `#${ir}` : undefined} style={{ '--c': color }}>
      <span className="ini-kpi-ico"><Icon name={icono} size={22} /></span>
      <span className="ini-kpi-tit">{titulo}</span>
      <b className="ini-kpi-valor">{valor}{de != null && <small>/{de}</small>}</b>
      {barra != null && (
        <span className="ini-barra"><i style={{ width: `${Math.max(0, Math.min(100, barra * 100))}%` }} />{marca != null && <em style={{ left: `${Math.min(100, marca * 100)}%` }} />}</span>
      )}
      <span className="ini-kpi-sub">{sub}</span>
    </Tag>
  );
}

function Avisos({ d, ads }) {
  const r = d.resumen;
  const lista = [];
  if (d.instagram?.caducada) lista.push({ tono: 'mal', icono: 'instagram', texto: `Meta ha cortado la conexión con Instagram${d.instagram.username ? ` (@${d.instagram.username})` : ''}: no se publica nada hasta que la vuelvas a conectar.`, ir: 'instagram', accion: 'Volver a conectar' });
  else if (d.instagram && !d.instagram.conectado) lista.push({ tono: 'aviso', icono: 'instagram', texto: 'Instagram no está conectado: conéctalo para publicar y ver las métricas.', ir: 'instagram', accion: 'Conectar' });
  if (r?.hoy?.fallidas?.length) lista.push({ tono: 'mal', icono: 'bell', texto: `${r.hoy.fallidas.length} ${r.hoy.fallidas.length === 1 ? 'publicación ha fallado' : 'publicaciones han fallado'} hoy: ${r.hoy.fallidas[0].error || 'sin motivo'}`, ir: 'contenido', accion: 'Ver y reintentar' });
  if (r && r.porDia && r.manana && r.manana.programadas < r.porDia && new Date().getHours() >= 12) lista.push({ tono: 'aviso', icono: 'calendar', texto: `Mañana hay ${r.manana.programadas} de ${r.porDia} publicaciones programadas.`, ir: 'contenido', accion: 'Ir al calendario' });
  if (r?.cupo?.total && r.cupo.usado / r.cupo.total > 0.85) lista.push({ tono: 'aviso', icono: 'bolt', texto: `El cupo de Meta va por ${r.cupo.usado} de ${r.cupo.total} publicaciones en 24 h: casi al límite.` });
  if (d.instagram?.error) lista.push({ tono: 'aviso', icono: 'refresh', texto: `La última sincronización de Instagram falló: ${d.instagram.error}`, ir: 'instagram', accion: 'Ver' });
  if (ads?.error) lista.push({ tono: 'aviso', icono: 'ads', texto: `Meta Ads no responde: ${ads.error}`, ir: 'ads', accion: 'Ver' });
  if (d.publicando) lista.push({ tono: 'info', icono: 'instagram', texto: `Publicando ahora en Instagram «${d.publicando.titulo}».` });
  if (d.actualizando) lista.push({ tono: 'info', icono: 'refresh', texto: 'Actualizando The Content Office: se reiniciará en un momento.' });
  if (!lista.length) return null;
  return (
    <div className="ini-avisos">
      {lista.map((a, i) => (
        <div key={i} className={`ini-aviso t-${a.tono}`}>
          <Icon name={a.icono} size={16} /><span>{a.texto}</span>
          {a.ir && <a className="link-btn" href={`#${a.ir}`}>{a.accion}</a>}
        </div>
      ))}
    </div>
  );
}

function Proximas({ d }) {
  return (
    <div className="panel panel-pad ini-caja">
      <div className="panel-head"><span className="ini-tit"><Icon name="calendar" size={16} />Lo próximo que sale</span><span className="t-dim">{num(d.programadas)} programadas</span></div>
      {d.proximas.length ? (
        <div className="ini-proximas">
          {d.proximas.map((p) => { const c = cuando(p.fecha, p.hora); return (
            <a key={p.id} href="#contenido" className="ini-prox">
              <span className="ini-prox-hora"><b>{c.hora}</b><small>{c.dia}</small></span>
              <span className="ini-prox-tit">{p.titulo || 'Sin título'}</span>
              {p.formato && <span className="tag">{p.formato}</span>}
            </a>
          ); })}
        </div>
      ) : <div className="vacio">No hay nada programado para Instagram. Ponle día a algo en el calendario.</div>}
    </div>
  );
}

function Ads({ ads }) {
  if (!ads) return null;
  const t = ads.datos?.totales;
  const moneda = ads.datos?.cuenta?.moneda;
  const top = ads.datos?.campanas?.[0];
  return (
    <div className="panel panel-pad ini-caja">
      <div className="panel-head"><span className="ini-tit"><Icon name="ads" size={16} />Meta Ads · 7 días</span><a className="link-btn" href="#ads">Ver todo</a></div>
      {!ads.conectado || !ads.cuenta ? <div className="vacio">Conecta tu cuenta publicitaria en Meta Ads para ver aquí el gasto y los resultados.</div>
        : !t ? <div className="vacio">{ads.error ? 'Meta no ha respondido. Lo vuelvo a intentar en unos minutos.' : 'Cargando…'}</div>
          : (
            <>
              <div className="ini-ads">
                <div><span>Gasto</span><b>{dinero(t.gasto, moneda)}</b></div>
                <div><span>Clics</span><b>{num(t.clics)}</b></div>
                <div><span>CTR</span><b>{num(t.ctr)}%</b></div>
                <div><span>CPC</span><b>{dinero(t.cpc, moneda)}</b></div>
              </div>
              {top && <div className="ini-top-camp"><small className="t-dim">La campaña que más gasta</small><span>{top.nombre}</span><b>{dinero(top.gasto, moneda)}{top.resultados ? ` · ${num(top.resultados)} resultados` : ''}</b></div>}
            </>
          )}
    </div>
  );
}

function Estado({ d }) {
  const filas = [
    { icono: 'instagram', nombre: 'Instagram', ok: d.instagram?.conectado && !d.instagram?.caducada, texto: !d.instagram ? 'Sin datos' : d.instagram.caducada ? 'Conexión caducada' : d.instagram.conectado ? `@${d.instagram.username || 'conectado'}${d.instagram.ultimaSync ? ` · métricas ${hace(d.instagram.ultimaSync)}` : ''}` : 'Sin conectar', ir: 'instagram' },
    { icono: 'bolt', nombre: 'Reel AI Engine', ok: Boolean(d.engine?.activa), texto: !d.engine ? 'No disponible' : d.engine.activa ? `En marcha · hoy ${d.engine.publicadas}/${d.engine.total}${d.engine.proxima ? ` · la próxima a las ${d.engine.proxima}` : ''}` : 'En pausa', ir: 'contenido' },
    { icono: 'link', nombre: 'Grok', ok: Boolean(d.grok?.reciente), texto: d.grok ? `Último acceso ${hace(d.grok.fecha)}${d.grok.estado >= 400 ? ' (con error)' : ''}` : 'Aún no ha entrado' },
    { icono: 'voice', nombre: 'JARVIS', ok: d.trabajos > 0, texto: d.trabajos ? `Trabajando en ${d.trabajos} ${d.trabajos === 1 ? 'cosa' : 'cosas'}` : 'Libre', ir: 'chat' },
  ];
  return (
    <div className="panel panel-pad ini-caja">
      <div className="panel-head"><span className="ini-tit"><Icon name="check" size={16} />Cómo está todo</span></div>
      <div className="ini-estado">
        {filas.map((f) => (
          <a key={f.nombre} href={f.ir ? `#${f.ir}` : undefined} className="ini-estado-fila">
            <span className="ini-estado-ico"><Icon name={f.icono} size={16} /></span>
            <span><b>{f.nombre}</b><small className="t-dim">{f.texto}</small></span>
            <i className={`dot ${f.ok ? 'on' : 'off'}`} />
          </a>
        ))}
      </div>
      {d.recordatorios?.length > 0 && (
        <div className="ini-record">
          <span className="label">Hoy no te olvides</span>
          {d.recordatorios.map((r) => <span key={r.id} className={r.hecho ? 'hecho' : ''}><Icon name={r.hecho ? 'check' : 'clock'} size={13} />{r.hora ? `${r.hora} · ` : ''}{r.texto}</span>)}
        </div>
      )}
    </div>
  );
}

export default function Inicio() {
  const [d, recargar, error] = useRecurso('/api/inicio/panel', null);
  const [ads, recargarAds] = useRecurso('/api/inicio/ads', null);
  useEffect(() => {
    const id = setInterval(() => { recargar(); recargarAds(); }, 60000);
    return () => clearInterval(id);
  }, [recargar, recargarAds]);
  if (!d) return <div className="panel panel-pad vacio">{error ? `No se ha podido cargar el panel: ${error}` : 'Cargando…'}</div>;
  const r = d.resumen;
  const hoy = r?.hoy;
  const mes = r?.mes;
  const vistas = r?.vistas;
  return (
    <section className="ini">
      <Avisos d={d} ads={ads} />
      <div className="ini-kpis">
        <Tarjeta icono="instagram" color="var(--marca-azul)" titulo="Publicadas hoy" ir="contenido"
          valor={num(hoy?.publicadas)} de={r?.porDia || null} barra={hoy && r.porDia ? hoy.publicadas / r.porDia : null}
          sub={!hoy ? 'Sin datos todavía' : hoy.fallidas.length ? <em className="rojo">{hoy.fallidas.length} han fallado</em> : hoy.pendientes ? `${hoy.pendientes} por salir${hoy.proxima ? ` · la próxima a las ${hoy.proxima}` : ''}` : hoy.programadas ? 'Ya ha salido todo lo de hoy' : 'Nada programado para hoy'} />
        <Tarjeta icono="calendar" color="var(--marca-violeta)" titulo="Este mes" ir="contenido"
          valor={num(mes?.publicadas)} de={mes ? num(mes.objetivo) : null} barra={mes?.objetivo ? mes.publicadas / mes.objetivo : null} marca={mes?.objetivo ? mes.esperado / mes.objetivo : null}
          sub={!mes ? 'Sin datos todavía' : <><em className={mes.diferencia >= 0 ? 'verde' : 'rojo'}>{mes.diferencia >= 0 ? `${num(mes.diferencia)} por delante` : `${num(-mes.diferencia)} por detrás`}</em> del ritmo · acabarías en ~{num(mes.proyeccion)}</>} />
        <Tarjeta icono="play" color="var(--marca-rosa)" titulo="Media de reproducciones" ir="instagram"
          valor={num(vistas?.media)}
          sub={vistas?.media == null ? 'Aún no hay reproducciones este mes' : <>{vistas.cambio != null && <em className={vistas.cambio >= 0 ? 'verde' : 'rojo'}>{signo(vistas.cambio)} vs el mes pasado</em>}{vistas.cambio != null ? ' · ' : ''}{num(vistas.total)} en total</>} />
        <Tarjeta icono="users" color="var(--marca-naranja)" titulo="Seguidores" ir="instagram"
          valor={num(r?.seguidores?.total)}
          sub={r?.seguidores?.nuevosMes != null ? <><em className="verde">+{num(r.seguidores.nuevosMes)}</em> este mes</> : 'Llegan con la sincronización'} />
      </div>

      <div className="ini-fila">
        <Proximas d={d} />
        <Estado d={d} />
      </div>

      <div className="ini-fila">
        {r && (
          <div className="panel panel-pad ini-caja">
            <div className="panel-head"><span className="ini-tit"><Icon name="chart" size={16} />Publicaciones · 14 días</span><small className="t-dim">línea = objetivo de {r.porDia}/día</small></div>
            <Pulso datos={r.pulso} porDia={r.porDia} />
          </div>
        )}
        <Ads ads={ads} />
      </div>

      {r && (
        <div className="panel panel-pad ini-caja">
          <div className="panel-head"><span className="ini-tit"><Icon name="heart" size={16} />Lo más visto este mes</span><a className="link-btn" href="#instagram">Ver Instagram</a></div>
          <Lista items={r.mejores.slice(0, 5)} vacio="Aún no hay reproducciones de este mes." />
        </div>
      )}
    </section>
  );
}
