import { useEffect, useRef, useState } from 'react';
import Icon from './Icon.jsx';
import Apariencia from './Apariencia.jsx';
import Trabajando from './Trabajando.jsx';
import { api, useRecurso } from '../lib/api.js';
import Actualizar from './Actualizar.jsx';
import ConectarClaudeCode from './ConectarClaudeCode.jsx';
import { Modal } from '../views/contenido/comun.jsx';

// La inicial de quien usa este JARVIS: abre el menú (buscar actualizaciones, conectar Claude Code y, con contraseña,
// cerrar sesión). Un punto avisa si hay una actualización esperando o la última falló.
function Avatar() {
  const [a] = useRecurso('/api/acceso', null);
  const [act] = useRecurso('/api/actualizar', null);
  const [abierto, setAbierto] = useState(false);
  const [viendo, setViendo] = useState(null); // 'actualizar' | 'claude'
  const ref = useRef(null);
  useEffect(() => {
    if (!abierto) return undefined;
    const fuera = (e) => { if (!ref.current?.contains(e.target)) setAbierto(false); };
    const esc = (e) => e.key === 'Escape' && setAbierto(false);
    document.addEventListener('mousedown', fuera);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', fuera); document.removeEventListener('keydown', esc); };
  }, [abierto]);
  const inicial = (a?.nombre || 'J').trim().charAt(0).toUpperCase() || 'J';
  const aviso = Boolean(act?.actualizando || act?.comprobado?.pendientes?.length || act?.ultima?.estado === 'error');
  const salir = async () => {
    if (!window.confirm('¿Cerrar la sesión de JARVIS en este navegador?')) return;
    await api('/api/logout', { method: 'POST' }).catch(() => {});
    window.location.reload();
  };
  const abrir = (que) => { setAbierto(false); setViendo(que); };
  return (
    <div className="menu-jarvis" ref={ref}>
      <button type="button" className="avatar avatar-btn" onClick={() => setAbierto(!abierto)} aria-haspopup="menu" aria-expanded={abierto} title={a?.nombre || 'Menú'}>
        {inicial}{aviso && <span className="avatar-aviso" aria-label="Hay una actualización" />}
      </button>
      {abierto && (
        <div className="menu-jarvis-lista panel" role="menu">
          {a?.nombre && <div className="menu-jarvis-nombre">{a.nombre}</div>}
          <button type="button" role="menuitem" onClick={() => abrir('actualizar')}><Icon name="refresh" size={14} />Buscar actualizaciones{aviso && <span className="tag">nueva</span>}</button>
          <button type="button" role="menuitem" onClick={() => abrir('claude')}><Icon name="claude" size={14} />Conectar Claude Code</button>
          {a?.conClave && <button type="button" role="menuitem" onClick={salir}><Icon name="x" size={14} />Cerrar sesión</button>}
        </div>
      )}
      {viendo === 'actualizar' && <Modal titulo="Actualizar JARVIS" onClose={() => setViendo(null)} ancho={720}><Actualizar /></Modal>}
      {viendo === 'claude' && <Modal titulo="Conectar Claude Code" onClose={() => setViendo(null)} ancho={760}><ConectarClaudeCode fijo /></Modal>}
    </div>
  );
}

export const TABS = [
  { id: 'inicio', label: 'Inicio', icon: 'home', desc: 'Lo imprescindible de hoy, de un vistazo.' },
  { id: 'contenido', label: 'Contenido', icon: 'layers', desc: 'El calendario y la biblioteca.' },
  { id: 'loop', label: 'Loop Engine', icon: 'refresh', desc: 'Tu contenido reciclado en bucle: la publicación diaria y los reels de prueba.' },
  { id: 'estrategia', label: 'Estrategia', icon: 'target', desc: 'Qué publicar cada semana y por qué.' },
  { id: 'laboratorio', label: 'Laboratorio', icon: 'flask', desc: 'El Motor de reels: graba una vez y publica todo el mes.' },
  { id: 'chat', label: 'Chat', icon: 'voice', desc: 'Habla con JARVIS, tu asistente.' },
  { id: 'instagram', label: 'Instagram', icon: 'instagram', desc: 'Cómo va tu cuenta y qué contenido funciona.' },
  { id: 'manychat', label: 'Manychat', icon: 'bolt', desc: 'Conversaciones, contactos y automatizaciones.' },
  { id: 'competencia', label: 'Competencia', icon: 'spy', desc: 'Lo que mejor les funciona a tus competidores.' },
  { id: 'ads', label: 'Meta Ads', icon: 'ads', desc: 'Tus campañas y los anuncios de la competencia.' },
  { id: 'ajustes', label: 'Ajustes', icon: 'settings', desc: 'Tu WhatsApp y el caption de cada cliente.' },
];

function useClock() {
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000 * 15);
    return () => clearInterval(id);
  }, []);
  return now;
}

// El logo: el icono de las capas y «The Content Office» en Sora, como en el logo
export function Logo({ compacto = false }) {
  return (
    <div className={`marca${compacto ? ' compacto' : ''}`}>
      <img src="/marca/icono.png" alt="" className="marca-icono" />
      <div className="marca-texto"><span>The</span><b>Content</b><span>Office</span></div>
    </div>
  );
}

// La barra lateral con las secciones (en el móvil, arriba con un botón que la abre)
export default function Barra({ tab, onTab }) {
  const [abierta, setAbierta] = useState(false);
  const ir = (id) => { setAbierta(false); onTab(id); };
  return (
    <aside className={`barra${abierta ? ' abierta' : ''}`}>
      <div className="barra-cabeza">
        <button type="button" className="barra-logo" onClick={() => ir('inicio')} title="Inicio"><Logo /></button>
        <button type="button" className="icon-btn barra-menu" aria-label={abierta ? 'Cerrar el menú' : 'Abrir el menú'} aria-expanded={abierta} onClick={() => setAbierta(!abierta)}>
          {abierta ? <Icon name="x" /> : <span className="hamburguesa"><i /><i /><i /></span>}
        </button>
      </div>
      <nav className="barra-nav" aria-label="Secciones">
        {TABS.map((t) => (
          <button key={t.id} type="button" className={`barra-item${tab === t.id ? ' activo' : ''}`} onClick={() => ir(t.id)} aria-current={tab === t.id ? 'page' : undefined}>
            <span className="barra-ico"><Icon name={t.icon} size={18} /></span>
            <span>{t.label}</span>
          </button>
        ))}
      </nav>
      <div className="barra-pie">Sistema operativo de IA</div>
    </aside>
  );
}

// La cabecera de cada página: el nombre de la sección con la letra del logo y, a la derecha, lo que hace JARVIS,
// la apariencia, el menú y la hora
export function Cabecera({ tab, onTab }) {
  const t = TABS.find((x) => x.id === tab) || TABS[0];
  const now = useClock();
  const time = now.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
  const date = now.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });
  return (
    <header className="pagina-cab">
      <div className="pagina-tit">
        <h1>{t.label}</h1>
        <p>{t.desc}</p>
      </div>
      <div className="pagina-der">
        <Trabajando onTab={onTab} />
        <Apariencia />
        <Avatar />
        <div className="clock">
          <div className="clock-time">{time}</div>
          <div className="clock-date">{date}</div>
        </div>
      </div>
    </header>
  );
}
