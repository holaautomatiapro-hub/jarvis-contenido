import Motor from './laboratorio/Motor.jsx';

// Laboratorio: el Motor de reels («Graba una vez. Publica todo el mes»). Las demás secciones (Diseño, Testimonios,
// Reels y Lead magnets) se han quitado de aquí; su código sigue en views/laboratorio y views/contenido por si se
// vuelven a poner. Los diseños hechos siguen en Contenido y los creativos de anuncios, en Meta Ads.
export default function Laboratorio() {
  return (
    <section className="lab-vista">
      <Motor />
    </section>
  );
}
