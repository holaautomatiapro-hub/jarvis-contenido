// Notificaciones del móvil (Laboratorio → Frases): la pantalla de bloqueo de un Android con notificaciones apiladas
// (Calendly, WhatsApp, Instagram, el setter u otra app). 1080×1350; una o varias láminas (carrusel). Los iconos y las
// fotos los sube el usuario (no van logos de otras marcas dentro de JARVIS); sin icono sale un círculo con la inicial.
// La misma página sirve para la vista previa y para la imagen.
import { cssFuentes, CARGAR_FUENTES } from './fuentes.js';

export const ANCHO_NOTIS = 1080;
export const ALTO_NOTIS = 1350;
export const MAX_NOTIS = 6;
export const MAX_LAMINAS_NOTIS = 10;
// Lo que se rellena al elegir la app (se puede cambiar todo)
export const APPS_NOTI = {
  calendly: { nombre: 'Calendly', texto: 'Nuevo evento: ', color: '#006bff' },
  whatsapp: { nombre: 'WhatsApp', texto: '', color: '#25d366' },
  instagram: { nombre: 'Instagram', texto: '', color: '#e1306c' },
  setter: { nombre: 'Setter IA', texto: '', color: '#7c3aed' },
  otra: { nombre: '', texto: '', color: '#5f6368' },
};
export const notiNueva = (app = 'calendly') => ({ app, nombre: APPS_NOTI[app]?.nombre || '', cuenta: '', cuando: 'ahora', remitente: '', texto: APPS_NOTI[app]?.texto || '', icono: null, imagen: null });
export const notificacionesInicial = () => ({ hora: '9:41', fecha: '', oscurecer: 35, fondo: null, laminas: [{ titulo: '', notis: [notiNueva('calendly')] }] });

const esc = (t) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// Las fotos llegan como URL (vista previa) o como data: URL (imagen del servidor)
const src = (a) => (typeof a === 'string' ? a : a?.datos || a?.url || null);
const fechaHoy = () => {
  try { const t = new Date().toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' }); return t.charAt(0).toUpperCase() + t.slice(1); } catch { return ''; }
};

function tarjeta(n) {
  const app = APPS_NOTI[n.app] || APPS_NOTI.otra;
  const nombre = n.nombre || app.nombre || 'App';
  const ic = src(n.icono);
  const icono = ic ? `<img class="ic" src="${esc(ic)}" alt="">` : `<span class="ic ini" style="background:${app.color}">${esc(nombre.charAt(0).toUpperCase())}</span>`;
  const im = src(n.imagen);
  const cab = [`<b>${esc(nombre)}</b>`, n.cuenta ? `<span class="cu">${esc(n.cuenta)}</span>` : '', n.cuando ? `<span>${esc(n.cuando)}</span>` : ''].filter(Boolean).join('<i>•</i>');
  return `<div class="noti">${icono}<div class="cuerpo"><div class="cab">${cab}<svg class="cam" viewBox="0 0 24 24"><path d="M12 22a2.5 2.5 0 0 0 2.5-2.5h-5A2.5 2.5 0 0 0 12 22zm7-6V11a7 7 0 0 0-5.5-6.8V3.5a1.5 1.5 0 0 0-3 0v.7A7 7 0 0 0 5 11v5l-2 2v1h18v-1z"/></svg></div>`
    + `${n.remitente ? `<div class="rem">${esc(n.remitente)}</div>` : ''}<div class="tx">${esc(n.texto)}</div></div>`
    + `${im ? `<img class="gr" src="${esc(im)}" alt="">` : ''}<span class="flecha"><svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6" stroke="#202124" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg></span></div>`;
}

// Una lámina: `lamina` = { titulo, notis[] }; `datos` = lo común (hora, fecha, fondo, oscurecer)
export function htmlNotificaciones({ datos = {}, lamina = null, fuentes = {} } = {}) {
  const l = lamina || datos.laminas?.[0] || { notis: [] };
  const fondo = src(datos.fondo);
  const oscuro = Math.min(80, Math.max(0, Number(datos.oscurecer ?? 35))) / 100;
  const px = (x) => `calc(${x}px * var(--k))`;
  return `<!doctype html><html><head><meta charset="utf-8"><style>
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:${ANCHO_NOTIS}px;height:${ALTO_NOTIS}px;overflow:hidden}
:root{--k:1}
${cssFuentes(fuentes, 'JRoboto')}
body{font-family:'JRoboto',Roboto,'Segoe UI','Helvetica Neue',Arial,sans-serif;-webkit-font-smoothing:antialiased;position:relative;color:#fff;
background:${fondo ? '#000' : 'radial-gradient(circle at 20% 15%,#3b2a6e 0,transparent 55%),radial-gradient(circle at 85% 80%,#7a2e4f 0,transparent 55%),linear-gradient(160deg,#141026,#0b0b12)'}}
.fondo{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.velo{position:absolute;inset:0;background:rgba(0,0,0,${oscuro})}
.todo{position:relative;padding:0 56px}
.barra{display:flex;justify-content:space-between;align-items:center;padding:30px 10px 0;font-size:32px;opacity:.95}
.barra svg{fill:#fff}
.reloj{font-size:${px(190)};font-weight:400;letter-spacing:-4px;line-height:1;margin-top:${px(70)};text-align:center}
.fecha{text-align:center;font-size:${px(36)};margin-top:${px(16)};opacity:.92}
h2{font-size:${px(58)};font-weight:500;line-height:1.2;margin:${px(64)} 8px ${px(10)};text-shadow:0 2px 12px rgba(0,0,0,.35)}
.notis{display:flex;flex-direction:column;gap:${px(14)};margin-top:${px(56)}}
h2+.notis{margin-top:${px(30)}}
.noti{background:rgba(242,242,247,.96);color:#202124;border-radius:${px(54)};padding:${px(34)} ${px(30)} ${px(34)} ${px(34)};display:flex;align-items:center;gap:${px(26)};box-shadow:0 6px 24px rgba(0,0,0,.18)}
.ic{width:${px(66)};height:${px(66)};border-radius:50%;flex:none;object-fit:cover;align-self:flex-start;margin-top:${px(4)}}
.ini{display:grid;place-items:center;color:#fff;font-weight:500;font-size:${px(34)}}
.cuerpo{flex:1;min-width:0}
.cab{display:flex;align-items:center;gap:${px(10)};font-size:${px(33)};color:#5f6368;white-space:nowrap;overflow:hidden}
.cab b{color:#202124;font-weight:500;font-size:${px(37)}}
.cab .cu{overflow:hidden;text-overflow:ellipsis;max-width:${px(260)}}
.cab i{font-style:normal;font-size:${px(22)}}
.cam{width:${px(30)};height:${px(30)};fill:#5f6368;flex:none;margin-left:${px(4)}}
.rem{font-size:${px(36)};font-weight:500;color:#202124;margin-top:${px(8)};white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tx{font-size:${px(35)};color:#3c4043;margin-top:${px(6)};line-height:1.3;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}
.gr{width:${px(132)};height:${px(132)};border-radius:50%;object-fit:cover;flex:none}
.flecha{width:${px(64)};height:${px(64)};border-radius:50%;background:#dadce0;display:grid;place-items:center;flex:none}
.flecha svg{width:${px(38)};height:${px(38)}}
</style></head><body>
${fondo ? `<img class="fondo" src="${esc(fondo)}" alt="">` : ''}<div class="velo"></div>
<div class="todo">
<div class="barra"><span></span><svg viewBox="0 0 120 30" width="120"><rect x="0" y="18" width="7" height="10" rx="1.5"/><rect x="10" y="13" width="7" height="15" rx="1.5"/><rect x="20" y="8" width="7" height="20" rx="1.5"/><rect x="30" y="3" width="7" height="25" rx="1.5"/><rect x="62" y="6" width="44" height="20" rx="5" fill="none" stroke="#fff" stroke-width="2.4"/><rect x="66" y="10" width="30" height="12" rx="2"/><rect x="108" y="12" width="4" height="8" rx="1.5"/></svg></div>
<div class="reloj">${esc(datos.hora || '9:41')}</div>
<div class="fecha">${esc(datos.fecha || fechaHoy())}</div>
${l.titulo ? `<h2>${esc(l.titulo)}</h2>` : ''}
<div class="notis">${(l.notis || []).filter((n) => n && (n.texto || n.remitente)).map(tarjeta).join('')}</div>
</div>
<script>
function encajar(){let k=1;const r=document.documentElement;r.style.setProperty('--k',k);const t=document.querySelector('.todo');
while(t.getBoundingClientRect().bottom>1310&&k>0.5){k=Math.round((k-0.03)*100)/100;r.style.setProperty('--k',k);}}
encajar();
Promise.all([${CARGAR_FUENTES},...[...document.images].map((i)=>i.complete?0:new Promise((ok)=>{i.onload=i.onerror=ok;}))]).then(()=>document.fonts?.ready).then(()=>{encajar();window.__listo=true;});
</script></body></html>`;
}
