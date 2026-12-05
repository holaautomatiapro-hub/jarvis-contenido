import { useRecurso } from '../lib/api.js';
import Icon from '../components/Icon.jsx';
import Oficina from './inicio/Oficina.jsx';

// La Oficina (la pestaña de inicio): solo la oficina, con el aviso si Meta ha cortado la conexión con Instagram
function AvisoInstagram() {
  const [e] = useRecurso('/api/instagram/estado', null);
  if (!e?.caducada) return null;
  return <div className="aviso error ig-aviso" style={{ marginBottom: 14 }}><Icon name="instagram" size={14} /><span>Meta ha cortado la conexión con Instagram (@{e.username}): no se publica ni se sincroniza nada hasta que la vuelvas a conectar.</span><a className="link-btn" href="#instagram">Volver a conectar</a></div>;
}

export default function Inicio() {
  return (
    <>
      <AvisoInstagram />
      <Oficina />
    </>
  );
}
