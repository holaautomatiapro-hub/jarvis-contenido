// Notas de iPhone (Laboratorio → Frases): una nota con su título, el texto (con listas numeradas o con viñetas), la
// fecha de arriba y la hora de la barra de estado, en una imagen 1080×1350. Como las frases y los chats, la misma página
// sirve para la vista previa y para la imagen que se publica.
import { cssFuentes, CARGAR_FUENTES } from './fuentes.js';

export const ANCHO_NOTA = 1080;
export const ALTO_NOTA = 1350;
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export const fechaNota = (d = new Date()) => `${d.getDate()} de ${MESES[d.getMonth()]} de ${d.getFullYear()}, ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
export const notaInicial = () => ({ titulo: '', cuerpo: '', fecha: fechaNota(), hora: '9:41' });

const esc = (t) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// Las casillas: «[ ] …» sin marcar y «[x] …» marcada
export const CASILLA = /^\[( |x|X)?\]\s?(.*)$/;
// Cada línea del texto: vacía (un espacio), «[ ] …» / «[x] …» (casilla), «1. …» (numerada), «- …» (viñeta) o un párrafo
// normal
export function lineasNota(cuerpo) {
  return String(cuerpo || '').replace(/\r/g, '').split('\n').map((l) => {
    const t = l.trim();
    if (!t) return { tipo: 'blanco' };
    const c = t.match(CASILLA);
    if (c) return { tipo: 'casilla', marcada: /x/i.test(c[1] || ''), texto: c[2].trim() };
    const n = t.match(/^(\d{1,2})[.)]\s+(.*)$/);
    if (n) return { tipo: 'item', marca: `${n[1]}.`, texto: n[2] };
    const v = t.match(/^[-•*]\s+(.*)$/);
    if (v) return { tipo: 'item', marca: '•', texto: v[1] };
    return { tipo: 'texto', texto: t };
  });
}

const A = 'rgb(230,162,0)';
const INK = 'rgb(20,20,22)';
const GRIS = 'rgb(150,150,150)';
// Los iconos de la pantalla de Notas (barra de estado, arriba y la barra de abajo), dibujados en el lienzo de 1080×1350
const iconos = `<svg class="ic" width="${ANCHO_NOTA}" height="${ALTO_NOTA}" viewBox="0 0 ${ANCHO_NOTA} ${ALTO_NOTA}" fill="none" stroke-linecap="round" stroke-linejoin="round">
${[0, 1, 2, 3].map((i) => `<rect x="${868 + i * 11}" y="${70 - (10 + i * 6)}" width="7" height="${10 + i * 6}" rx="2" fill="${INK}"/>`).join('')}
${[26, 17, 8].map((r) => `<path d="M${(938 - r * 0.7071).toFixed(1)},${(72 - r * 0.7071).toFixed(1)} A${r},${r} 0 0 1 ${(938 + r * 0.7071).toFixed(1)},${(72 - r * 0.7071).toFixed(1)}" stroke="${INK}" stroke-width="5" stroke-linecap="butt"/>`).join('')}
<circle cx="938" cy="69" r="3" fill="${INK}"/>
<rect x="971" y="51" width="44" height="20" rx="6" stroke="${GRIS}" stroke-width="2"/>
<rect x="973" y="53" width="40" height="16" rx="4" fill="${INK}"/>
<rect x="1018" y="57" width="3" height="8" rx="1" fill="${GRIS}"/>
<g stroke="${A}">
<polyline points="78,128 62,146 78,164" stroke-width="6"/>
<polyline points="900,138 900,166 934,166 934,138" stroke-width="4"/>
<line x1="917" y1="118" x2="917" y2="150" stroke-width="4"/>
<polyline points="907,128 917,118 927,128" stroke-width="4"/>
<circle cx="1000" cy="146" r="22" stroke-width="4"/>
<circle cx="110" cy="1248" r="9" stroke-width="4"/><line x1="128" y1="1248" x2="156" y2="1248" stroke-width="4"/>
<circle cx="110" cy="1276" r="9" stroke-width="4"/><line x1="128" y1="1276" x2="156" y2="1276" stroke-width="4"/>
<path d="M368,1248 A12,12 0 0 1 392,1248 L392,1270 M368,1248 L368,1276 A12,12 0 0 0 392,1276" stroke-width="4"/>
<circle cx="650" cy="1262" r="24" stroke-width="4"/>
<polygon points="642,1274 650,1248 658,1274" stroke-width="4"/>
<polyline points="946,1240 918,1240 918,1284 962,1284 962,1256" stroke-width="4"/>
<line x1="936" y1="1266" x2="964" y2="1238" stroke-width="4"/>
</g>
${[-10, 0, 10].map((dx) => `<circle cx="${1000 + dx}" cy="146" r="3" fill="${A}"/>`).join('')}
<rect x="470" y="1322" width="140" height="10" rx="5" fill="${INK}"/>
</svg>`;

export function htmlNota({ datos = {}, fuentes = {} } = {}) {
  const ls = lineasNota(datos.cuerpo);
  const px = (n) => `calc(${n}px * var(--k))`;
  const cuerpo = ls.map((l) => (l.tipo === 'blanco' ? '<div class="bl"></div>'
    : l.tipo === 'casilla' ? `<div class="ca${l.marcada ? ' si' : ''}"><span class="o">${l.marcada ? '<svg viewBox="0 0 24 24"><polyline points="6.5,12.5 10.5,16.5 17.5,8.5" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>' : ''}</span>${esc(l.texto)}</div>`
    : l.tipo === 'item' ? `<div class="it"><span class="m">${esc(l.marca)}</span>${esc(l.texto)}</div>`
      : `<div class="tx">${esc(l.texto)}</div>`)).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><style>
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:${ANCHO_NOTA}px;height:${ALTO_NOTA}px;overflow:hidden;background:#fff}
:root{--k:1}
${cssFuentes(fuentes, 'JInter')}
body{font-family:'JInter',Inter,'Segoe UI','Helvetica Neue',Arial,sans-serif;-webkit-font-smoothing:antialiased;position:relative;color:${INK}}
.ic{position:absolute;inset:0}
.hora{position:absolute;left:80px;top:30px;font-weight:600;font-size:36px;line-height:48px}
.atras{position:absolute;left:92px;top:118px;font-size:40px;line-height:53px;color:${A}}
.fecha{position:absolute;left:0;right:0;top:210px;text-align:center;font-size:28px;line-height:37px;color:rgb(142,142,147)}
.nota{position:absolute;left:70px;right:70px;top:270px}
h1{font-weight:700;font-size:${px(56)};line-height:${px(70)};margin-bottom:${px(20)};overflow-wrap:break-word}
.ca{position:relative;padding-left:${px(68)};font-size:${px(44)};line-height:${px(60)};overflow-wrap:break-word;margin:${px(4)} 0}
.ca .o{position:absolute;left:0;top:${px(7)};width:${px(46)};height:${px(46)};border-radius:50%;border:${px(3)} solid rgb(199,199,204);display:grid;place-items:center}
.ca.si .o{background:${A};border-color:${A}}
.ca .o svg{width:${px(36)};height:${px(36)}}
.tx,.it{font-size:${px(44)};line-height:${px(60)};overflow-wrap:break-word}
.it{position:relative;padding-left:${px(52)}}
.m{position:absolute;left:0;top:0}
.bl{height:${px(36)}}
</style></head><body>${iconos}
<div class="hora">${esc(datos.hora || '')}</div>
<div class="atras">Notas</div>
<div class="fecha">${esc(datos.fecha || '')}</div>
<div class="nota">${datos.titulo ? `<h1>${esc(datos.titulo)}</h1>` : ''}${cuerpo}</div>
<script>
// Si la nota no cabe encima de la barra de abajo, todo el texto se hace más pequeño hasta que cabe
function encajar(){let k=1;const n=document.querySelector('.nota');document.documentElement.style.setProperty('--k',k);
while(n.offsetTop+n.offsetHeight>1200&&k>0.5){k=Math.round((k-0.05)*100)/100;document.documentElement.style.setProperty('--k',k);}}
encajar();
${CARGAR_FUENTES}.then(()=>document.fonts?.ready).then(()=>{encajar();window.__listo=true;});
</script></body></html>`;
}
