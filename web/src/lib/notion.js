// Página de Notion (Laboratorio → Frases): la ruta de arriba, el icono, el título, una propiedad (p. ej. «Estado: En
// marcha») y el texto: encabezados, casillas, viñetas, listas numeradas y citas. 1080×1350, como el resto.
import { cssFuentes, CARGAR_FUENTES } from './fuentes.js';
import { CASILLA } from './nota.js';

export const ANCHO_NOTION = 1080;
export const ALTO_NOTION = 1350;
export const notionInicial = () => ({ ruta: '', icono: '✅', titulo: '', propiedad: 'Estado', valor: 'En marcha', cuerpo: '## Cada día\n[x] \n[ ] ' });

const esc = (t) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// Cada línea: «## …» encabezado, «[ ] …» / «[x] …» casilla, «- …» viñeta, «1. …» numerada, «> …» cita, vacía (espacio)
// o párrafo
export function lineasNotion(cuerpo) {
  return String(cuerpo || '').replace(/\r/g, '').split('\n').map((l) => {
    const t = l.trim();
    if (!t) return { tipo: 'blanco' };
    let m = t.match(/^#{1,3}\s+(.*)$/);
    if (m) return { tipo: 'h', texto: m[1] };
    m = t.match(CASILLA);
    if (m) return m[2].trim() ? { tipo: 'casilla', marcada: /x/i.test(m[1] || ''), texto: m[2].trim() } : { tipo: 'blanco' };
    m = t.match(/^>\s?(.*)$/);
    if (m) return { tipo: 'cita', texto: m[1] };
    m = t.match(/^(\d{1,2})[.)]\s+(.*)$/);
    if (m) return { tipo: 'item', marca: `${m[1]}.`, texto: m[2] };
    m = t.match(/^[-•*]\s+(.*)$/);
    if (m) return { tipo: 'item', marca: '•', texto: m[1] };
    return { tipo: 'texto', texto: t };
  });
}

export function htmlNotion({ datos = {}, fuentes = {} } = {}) {
  const ls = lineasNotion(datos.cuerpo);
  const caja = (h) => (h ? '<span class="cb on"><svg viewBox="0 0 16 16"><path d="M3.5 8.5l3 3 6-7" stroke="#fff" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg></span>' : '<span class="cb"></span>');
  const cuerpo = ls.map((l) => (l.tipo === 'blanco' ? '<div class="bl"></div>'
    : l.tipo === 'h' ? `<h2>${esc(l.texto)}</h2>`
      : l.tipo === 'casilla' ? `<div class="t${l.marcada ? ' h' : ''}">${caja(l.marcada)}<span class="x">${esc(l.texto)}</span></div>`
        : l.tipo === 'cita' ? `<div class="cita">${esc(l.texto)}</div>`
          : l.tipo === 'item' ? `<div class="it"><span class="m">${esc(l.marca)}</span><span>${esc(l.texto)}</span></div>`
            : `<p>${esc(l.texto)}</p>`)).join('');
  const px = (x) => `calc(${x}px * var(--k))`;
  const prop = String(datos.propiedad || '').trim() && String(datos.valor || '').trim();
  return `<!doctype html><html><head><meta charset="utf-8"><style>
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:${ANCHO_NOTION}px;height:${ALTO_NOTION}px;overflow:hidden;background:#fff}
:root{--k:1}
${cssFuentes(fuentes, 'JInter')}
body{font-family:'JInter',Inter,'Segoe UI','Helvetica Neue',Arial,sans-serif;color:#37352f;-webkit-font-smoothing:antialiased;padding:0 96px;display:flex;flex-direction:column;justify-content:center}
.ruta{color:#9b9a97;font-size:${px(24)};margin-bottom:${px(40)}}
.ico{font-size:${px(84)};line-height:1;margin-bottom:${px(18)};font-family:'Segoe UI Emoji','Noto Color Emoji','Apple Color Emoji',sans-serif}
h1{font-size:${px(62)};font-weight:700;line-height:1.15;margin-bottom:${px(18)};letter-spacing:-1px;overflow-wrap:break-word}
.prop{display:flex;gap:${px(40)};color:#9b9a97;font-size:${px(27)};margin-bottom:${px(6)}}
.prop b{color:#37352f;font-weight:400;background:#fbecdd;padding:${px(2)} ${px(12)};border-radius:6px}
hr{border:0;border-top:1px solid #e9e9e7;margin:${px(22)} 0}
h2{font-size:${px(38)};font-weight:600;margin:${px(14)} 0 ${px(8)}}
p{font-size:${px(33)};line-height:1.45;padding:${px(5)} 0}
.t,.it{display:flex;gap:${px(22)};align-items:flex-start;font-size:${px(33)};line-height:1.36;padding:${px(7)} 0}
.it .m{min-width:${px(30)};text-align:right}
.cb{width:${px(34)};height:${px(34)};flex:none;border:2.5px solid #37352f;border-radius:5px;margin-top:${px(6)};display:grid;place-items:center}
.cb.on{background:#2383e2;border-color:#2383e2}
.cb svg{width:${px(26)};height:${px(26)}}
.t.h .x{color:#9b9a97;text-decoration:line-through}
.cita{border-left:5px solid #37352f;padding:${px(4)} 0 ${px(4)} ${px(26)};font-size:${px(32)};line-height:1.4;margin:${px(14)} 0}
.bl{height:${px(18)}}
</style></head><body><div class="todo">
${String(datos.ruta || '').trim() ? `<div class="ruta">${esc(datos.ruta)}</div>` : ''}
${String(datos.icono || '').trim() ? `<div class="ico">${esc(datos.icono)}</div>` : ''}
<h1>${esc(datos.titulo || 'Sin título')}</h1>
${prop ? `<div class="prop"><span>${esc(datos.propiedad)}</span><b>${esc(datos.valor)}</b></div>` : ''}
<hr>${cuerpo}</div>
<script>
function encajar(){let k=1;const r=document.documentElement;r.style.setProperty('--k',k);const t=document.querySelector('.todo');
while(t.offsetHeight>1250&&k>0.45){k=Math.round((k-0.04)*100)/100;r.style.setProperty('--k',k);}}
encajar();
${CARGAR_FUENTES}.then(()=>document.fonts?.ready).then(()=>{encajar();window.__listo=true;});
</script></body></html>`;
}
