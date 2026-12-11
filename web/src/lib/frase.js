// Frases estilo tweet (Laboratorio → Frases): la misma página sirve para la vista previa y para la imagen que se
// publica (el servidor la abre en el navegador y la fotografía), así que sale igual que se ve. 1080×1350 (4:5).
import { cssFuentes, CARGAR_FUENTES } from './fuentes.js';

export const ANCHO_FRASE = 1080;
export const ALTO_FRASE = 1350;
export const PLANTILLA_FRASE = { nombre: 'AutomatIA Pro', usuario: '@automatiapro', avatar: null, verificado: true, icono: true };

const esc = (t) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// Los párrafos: una lista o un texto con líneas en blanco entre párrafos
export const parrafos = (t) => (Array.isArray(t) ? t : String(t || '').split(/\n\s*\n/)).map((x) => String(x).replace(/\s*\n\s*/g, ' ').trim()).filter(Boolean);

// El sello azul de verificado (círculo festoneado con la marca)
function sello(size) {
  const n = 24;
  const pts = [];
  for (let i = 0; i < n * 2; i++) {
    const a = (Math.PI * i) / n;
    const r = i % 2 === 0 ? 50 : 43;
    pts.push(`${(50 + r * Math.cos(a)).toFixed(2)},${(50 + r * Math.sin(a)).toFixed(2)}`);
  }
  return `<svg width="${size}" height="${size}" viewBox="0 0 100 100"><polygon points="${pts.join(' ')}" fill="#0095f6"/><circle cx="50" cy="50" r="42" fill="#0095f6"/><polyline points="29,52 44,66 71,37" fill="none" stroke="#fff" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}
const glifoIg = (size) => `<svg width="${size}" height="${size}" viewBox="0 0 100 100" fill="none" stroke="#fff" stroke-width="8.5"><rect x="4.25" y="4.25" width="91.5" height="91.5" rx="28"/><circle cx="50" cy="50" r="22"/><circle cx="75" cy="25" r="6" fill="#fff" stroke="none"/></svg>`;

// La página: cabecera (foto, nombre, sello, usuario e icono de Instagram) y el texto debajo, centrado en vertical
export function htmlFrase({ plantilla = {}, texto = '', avatar = null, fuentes = {} } = {}) {
  const p = { ...PLANTILLA_FRASE, ...plantilla };
  const foto = avatar || p.avatar?.url || null;
  const ps = parrafos(texto);
  return `<!doctype html><html><head><meta charset="utf-8"><style>
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:${ANCHO_FRASE}px;height:${ALTO_FRASE}px;background:#000;overflow:hidden}
${cssFuentes(fuentes, 'JInter')}
body{font-family:'JInter',Inter,'Segoe UI','Helvetica Neue',Arial,sans-serif;-webkit-font-smoothing:antialiased;display:flex;flex-direction:column;justify-content:center;padding-bottom:20px}
.cab{position:relative;height:92px;margin-left:108px}
.av{position:absolute;left:0;top:0;width:92px;height:92px;border-radius:50%;overflow:hidden;background:#333}
.av img{width:100%;height:100%;object-fit:cover}
.nom{position:absolute;left:118px;top:6px;display:flex;align-items:center;gap:10px;color:#fff;font-weight:700;font-size:34px;line-height:46px;white-space:nowrap}
.nom svg{position:relative;top:2px}
.usu{position:absolute;left:118px;top:52px;color:rgb(139,152,165);font-size:29px;line-height:40px}
.ig{position:absolute;left:822px;top:20px}
.txt{margin:34px 110px 0 226px;color:rgb(231,233,234);font-size:39px;line-height:1.38}
.txt p+p{margin-top:37px}
</style></head><body>
<div class="cab">
  <div class="av">${foto ? `<img src="${esc(foto)}" alt="">` : ''}</div>
  <div class="nom">${esc(p.nombre)}${p.verificado ? sello(30) : ''}</div>
  <div class="usu">${esc(p.usuario)}</div>
  ${p.icono ? `<div class="ig">${glifoIg(40)}</div>` : ''}
</div>
<div class="txt">${ps.map((x) => `<p>${esc(x)}</p>`).join('')}</div>
<script>${CARGAR_FUENTES}.then(()=>document.fonts?.ready).then(()=>Promise.all([...document.images].map((i)=>i.complete?0:new Promise((ok)=>{i.onload=i.onerror=ok;})))).then(()=>{window.__listo=true;});</script>
</body></html>`;
}
