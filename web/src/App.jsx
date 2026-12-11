import { useCallback, useEffect, useState } from 'react';
import Barra, { Cabecera, TABS } from './components/Barra.jsx';
import Captura from './components/Captura.jsx';
import Inicio from './views/Inicio.jsx';
import Contenido from './views/Contenido.jsx';
import Estrategia from './views/Estrategia.jsx';
import Laboratorio from './views/Laboratorio.jsx';
import Chat from './views/Chat.jsx';
import Instagram from './views/Instagram.jsx';
import Competencia from './views/Competencia.jsx';
import Ads from './views/Ads.jsx';
import Manychat from './views/Manychat.jsx';
import Ajustes from './views/Ajustes.jsx';
import { useRecurso } from './lib/api.js';
import { ponerFases } from './views/contenido/comun.jsx';


const initialTab = () => {
  let h = window.location.hash.slice(1).split('?')[0];
  if (h === 'voz') h = 'chat'; // enlaces antiguos
  if (h === 'publicar') h = 'contenido'; // Publicar está ahora en la ficha de cada pieza
  return TABS.some((t) => t.id === h) ? h : 'inicio';
};

export default function App() {
  const [tab, setTab] = useState(initialTab);
  // Fases del pipeline (configurables): las comparten todas las vistas
  const [fases] = useRecurso('/api/pipeline', null);
  useEffect(() => ponerFases(fases), [fases]);
  const [captura, setCaptura] = useState(null);
  const [pendiente, setPendiente] = useState(null);
  const cerrar = useCallback(() => setCaptura(null), []);

  const go = (id) => { setTab(id); window.location.hash = id; window.scrollTo?.(0, 0); };
  // Atrás/adelante del navegador y enlaces con #pestaña
  useEffect(() => {
    const f = () => setTab(initialTab());
    window.addEventListener('hashchange', f);
    return () => window.removeEventListener('hashchange', f);
  }, []);


  let vista;
  if (tab === 'inicio') vista = <Inicio />;
  else if (tab === 'contenido') vista = <Contenido key="contenido" onCaptura={setCaptura} />;
  else if (tab === 'loop') vista = <Contenido key="loop" modo="loop" onCaptura={setCaptura} />;
  else if (tab === 'estrategia') vista = <Estrategia />;
  else if (tab === 'laboratorio') vista = <Laboratorio />;
  else if (tab === 'chat') vista = <Chat pendiente={pendiente} onConsumido={() => setPendiente(null)} />;
  else if (tab === 'instagram') vista = <Instagram />;
  else if (tab === 'manychat') vista = <Manychat />;
  else if (tab === 'competencia') vista = <Competencia />;
  else if (tab === 'ads') vista = <Ads />;
  else if (tab === 'ajustes') vista = <Ajustes />;
  else vista = <Inicio />;

  return (
    <div className="app">
      <Barra tab={tab} onTab={go} />
      <main className="principal">
        <Cabecera tab={tab} onTab={go} />
        {vista}
      </main>
      {captura && <Captura tipo={captura} onClose={cerrar} />}
    </div>
  );
}
