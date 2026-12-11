import { useState } from 'react';
import Icon from '../components/Icon.jsx';
import Motor from './laboratorio/Motor.jsx';
import Frases from './laboratorio/Frases.jsx';

// Laboratorio: el Motor de reels («Graba una vez. Publica todo el mes») y las Frases (imágenes estilo tweet). Las demás
// secciones (Diseño, Testimonios, Reels y Lead magnets) se han quitado de aquí; su código sigue en views/laboratorio y
// views/contenido por si se vuelven a poner. Los diseños hechos siguen en Contenido y los creativos de anuncios, en Meta Ads.
const VISTAS = [
  { id: 'motor', label: 'Motor de reels', icon: 'sparkle' },
  { id: 'frases', label: 'Frases', icon: 'doc' },
];
const guardada = () => { try { const v = localStorage.getItem('lab_vista'); return VISTAS.some((x) => x.id === v) ? v : 'motor'; } catch { return 'motor'; } };

export default function Laboratorio() {
  const [vista, setVistaEstado] = useState(guardada);
  const setVista = (v) => { setVistaEstado(v); try { localStorage.setItem('lab_vista', v); } catch { /* sin localStorage */ } };
  return (
    <section className="lab-vista">
      <div className="contenido-barra">
        <div className="seg seg-grande">
          {VISTAS.map((v) => <button key={v.id} className={vista === v.id ? 'on' : ''} onClick={() => setVista(v.id)}><Icon name={v.icon} />{v.label}</button>)}
        </div>
      </div>
      {vista === 'motor' ? <Motor /> : <Frases />}
    </section>
  );
}
