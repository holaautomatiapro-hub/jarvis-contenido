import Icon from './Icon.jsx';

// Las tarjetas grandes de cifras (Inicio y el panel del Engine): icono de color, título, la cifra, barra y una línea
export default function Tarjeta({ icono, color, titulo, valor, de, sub, barra, marca, ir }) {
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
