// Testimonios estilo WhatsApp (Laboratorio → Frases): una conversación con la persona (su nombre, su foto o la inicial)
// y tus respuestas, en una imagen 1080×1080. Como las frases, la misma página sirve para la vista previa y para la
// imagen que se publica (el servidor la abre en el navegador y la fotografía).
import { cssFuentes, CARGAR_FUENTES } from './fuentes.js';

export const LADO_CHAT = 1080;
export const CHAT_INICIAL = {
  persona: { nombre: '', foto: null },
  burbujas: [
    { de: 'ellos', texto: '', hora: '18:42', reacciones: '' },
    { de: 'yo', texto: '', hora: '18:52', reacciones: '' },
  ],
};
export const MAX_BURBUJAS = 12;
// Los colores: el de la persona (su círculo y su nombre), el de sus burbujas y el de las tuyas. Por defecto, los de
// WhatsApp con el naranja de la plantilla.
export const COLORES_CHAT = { persona: '#e86a24', suyas: '#ffffff', tuyas: '#d9fdd3' };
export const PALETA_PERSONA = ['#e86a24', '#c3195d', '#1f8a4c', '#2f74c0', '#7b3fb5', '#d93b3b', '#00897b', '#6b7280'];
export const PALETA_BURBUJA = ['#ffffff', '#d9fdd3', '#e7f0ff', '#fde7f1', '#fff4d6', '#f1e8ff', '#202c33', '#005c4b'];
export const esColor = (c) => /^#[0-9a-f]{6}$/i.test(String(c || ''));
// ¿Fondo oscuro? (para poner el texto en blanco)
const oscuro = (c) => { const n = parseInt(c.slice(1), 16); const [r, g, b] = [n >> 16, (n >> 8) & 255, n & 255]; return 0.299 * r + 0.587 * g + 0.114 * b < 140; };

const esc = (t) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// Las reacciones: los emojis que escribes (sin espacios)
export const emojis = (t) => {
  const s = String(t || '').replace(/\s+/g, '');
  if (!s) return [];
  try { return [...new Intl.Segmenter('es', { granularity: 'grapheme' }).segment(s)].map((x) => x.segment).slice(0, 6); } catch { return [...s].slice(0, 6); }
};
export const inicial = (nombre) => ([...String(nombre || '').trim()][0] || '?').toUpperCase();

// El fondo de garabatos de WhatsApp: siempre el mismo (semilla fija), para que todas las imágenes casen
function garabatos() {
  let a = 11;
  const rnd = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const ent = (min, max) => min + Math.floor(rnd() * (max - min + 1));
  const f = [];
  for (let i = 0; i < 95; i++) {
    const x = ent(-40, LADO_CHAT); const y = ent(-40, LADO_CHAT); const r = ent(14, 46);
    const k = ['c', 's', 'r', 'w', 'h', 'd'][ent(0, 5)];
    if (k === 'c') f.push(`<circle cx="${x + r}" cy="${y + r}" r="${r}"/>`);
    else if (k === 'd') f.push(`<circle cx="${x + 4}" cy="${y + 4}" r="4"/>`);
    else if (k === 'r') f.push(`<rect x="${x}" y="${y}" width="${r * 2}" height="${Math.round(r * 1.3)}" rx="10"/>`);
    else if (k === 's') {
      const p = [];
      for (let j = 0; j < 10; j++) { const an = -Math.PI / 2 + (j * Math.PI) / 5; const rr = j % 2 === 0 ? r : r * 0.45; p.push(`${(x + r + rr * Math.cos(an)).toFixed(1)},${(y + r + rr * Math.sin(an)).toFixed(1)}`); }
      f.push(`<polygon points="${p.join(' ')}"/>`);
    } else if (k === 'w') f.push(`<polyline points="${Array.from({ length: 14 }, (_, j) => `${x + j * 6},${(y + Math.sin(j / 2) * 8).toFixed(1)}`).join(' ')}"/>`);
    else f.push(`<path d="M${x},${y + r / 2} A${r / 2},${r / 2} 0 0 1 ${x + r},${y + r / 2} A${r / 2},${r / 2} 0 0 1 ${x + 2 * r},${y + r / 2} L${x + r},${(y + r * 1.6).toFixed(1)} Z"/>`);
  }
  return `<svg class="fondo" width="${LADO_CHAT}" height="${LADO_CHAT}" fill="none" stroke="rgb(222,214,202)" stroke-opacity="0.47" stroke-width="2" stroke-linejoin="round">${f.join('')}</svg>`;
}
const checks = '<svg width="34" height="22" viewBox="0 0 32 21" fill="none" stroke="rgb(83,189,235)" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="2,11 8.5,17.5 21,3.5"/><polyline points="12,15 14.5,17.5 29,3.5"/></svg>';

// La página. Las burbujas seguidas del mismo lado van juntas: el nombre en la primera, la cola y la foto en la última.
// Si la conversación no cabe, todo se hace más pequeño hasta que cabe.
// fondo: una imagen (url o data URL) que tapa todo el fondo, como el de WhatsApp; sin ella, los garabatos
export function htmlChat({ datos = {}, foto = null, fondo = null, fuentes = {} } = {}) {
  const persona = datos.persona || {};
  const img = foto || persona.foto?.url || null;
  const col = { ...COLORES_CHAT };
  for (const k of Object.keys(col)) if (esColor(datos.colores?.[k])) col[k] = datos.colores[k].toLowerCase();
  const fondoAv = col.persona === COLORES_CHAT.persona ? 'linear-gradient(rgb(255,178,70),rgb(240,128,30))' : `linear-gradient(color-mix(in srgb, ${col.persona} 72%, white), ${col.persona})`;
  const tinta = (c) => (oscuro(c) ? { t: 'rgb(233,237,239)', h: 'rgba(233,237,239,.65)' } : { t: 'rgb(17,27,33)', h: 'rgb(102,119,129)' });
  const [ts, tt] = [tinta(col.suyas), tinta(col.tuyas)];
  const bs = (datos.burbujas || []).filter((b) => String(b.texto || '').trim());
  const grupos = [];
  for (const b of bs) { const g = grupos[grupos.length - 1]; if (g && g.de === b.de) g.l.push(b); else grupos.push({ de: b.de === 'yo' ? 'yo' : 'ellos', l: [b] }); }
  const burbuja = (b, de, primera, ultima) => {
    const re = emojis(b.reacciones);
    const hora = `<span class="hora">${esc(b.hora || '')}${de === 'yo' ? checks : ''}</span>`;
    return `<div class="fila${ultima ? ' ultima' : ''}${re.length ? ' con-re' : ''}"><div class="b ${de}${ultima ? ' cola' : ''}">${de === 'ellos' && primera ? `<div class="nom">${esc(persona.nombre || '')}</div>` : ''}<span class="t">${esc(String(b.texto).trim())}<i class="hueco${de === 'yo' ? ' yo' : ''}"></i></span>${hora}${re.length ? `<div class="re">${re.map((e) => `<span>${esc(e)}</span>`).join('')}${re.length > 1 ? `<b>${re.length}</b>` : ''}</div>` : ''}</div></div>`;
  };
  const html = grupos.map((g) => `<div class="g ${g.de}">${g.de === 'ellos' ? `<div class="av">${img ? `<img src="${esc(img)}" alt="">` : `<span>${esc(inicial(persona.nombre))}</span>`}</div>` : ''}<div class="bs">${g.l.map((b, i) => burbuja(b, g.de, i === 0, i === g.l.length - 1)).join('')}</div></div>`).join('');
  const px = (n) => `calc(${n}px * var(--k))`;
  return `<!doctype html><html><head><meta charset="utf-8"><style>
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:${LADO_CHAT}px;height:${LADO_CHAT}px;overflow:hidden;background:rgb(239,234,226)}
:root{--k:1}
${cssFuentes(fuentes, 'JRoboto')}
body{font-family:'JRoboto',Roboto,'Segoe UI','Helvetica Neue',Arial,sans-serif;-webkit-font-smoothing:antialiased;position:relative}
.fondo{position:absolute;inset:0}
img.fondo{width:100%;height:100%;object-fit:cover;object-position:center}
.conv{position:absolute;left:0;right:0;top:50%;transform:translateY(-50%);display:flex;flex-direction:column;gap:${px(40)};padding:0 ${px(56)}}
.g{display:flex;align-items:flex-end;gap:${px(18)}}
.g.yo{justify-content:flex-end}
.av{width:${px(92)};height:${px(92)};border-radius:50%;flex:none;overflow:hidden;background:${fondoAv};display:grid;place-items:center;margin-bottom:${px(-6)}}
.av img{width:100%;height:100%;object-fit:cover}
.av span{color:#fff;font-weight:600;font-size:${px(42)};line-height:1}
.g.ellos:has(.ultima.con-re) .av{margin-bottom:${px(40)}}
.bs{display:flex;flex-direction:column;gap:${px(12)};min-width:0;max-width:${px(858)}}
.g.yo .bs{align-items:flex-end}
.fila.con-re{padding-bottom:${px(46)}}
.b{position:relative;display:inline-block;max-width:${px(858)};padding:${px(19)} ${px(23)} ${px(26)} ${px(29)};border-radius:${px(24)};background:#fff;box-shadow:0 ${px(3)} ${px(2)} rgba(11,20,26,.13);color:rgb(17,27,33);font-size:${px(46)};line-height:${px(62)};overflow-wrap:break-word}
.b.ellos{background:${col.suyas};color:${ts.t}}
.b.ellos .hora{color:${ts.h}}
.b.yo{background:${col.tuyas};color:${tt.t}}
.b.yo .hora{color:${tt.h}}
.b.cola.ellos{border-bottom-left-radius:0}
.b.cola.yo{border-bottom-right-radius:0}
.b.cola::after{content:'';position:absolute;bottom:0;width:${px(46)};height:${px(26)};background:inherit}
.b.cola.ellos::after{left:${px(-18)};clip-path:polygon(${px(20)} 0,0 100%,100% 100%)}
.b.cola.yo::after{right:${px(-18)};clip-path:polygon(${px(26)} 0,100% 100%,0 100%)}
.nom{color:${oscuro(col.suyas) ? `color-mix(in srgb, ${col.persona} 70%, white)` : col.persona};font-weight:500;font-size:${px(42)};line-height:${px(66)};margin-bottom:${px(4)};white-space:nowrap}
.t{white-space:pre-wrap}
.hueco{display:inline-block;width:${px(112)}}
.hueco.yo{width:${px(168)}}
.b.abajo .hueco{display:none}
.b.abajo{padding-bottom:${px(70)}}
.hora{position:absolute;right:${px(23)};bottom:${px(8)};display:flex;align-items:center;gap:${px(10)};color:rgb(102,119,129);font-size:${px(36)};line-height:${px(49)}}
.hora svg{width:${px(50)};height:${px(33)}}
.re{position:absolute;left:${px(24)};top:calc(100% - ${px(10)});display:flex;align-items:center;gap:${px(4)};height:${px(52)};padding:0 ${px(16)};border-radius:${px(26)};background:#fff;border:${px(3)} solid rgb(239,234,226);box-shadow:0 ${px(2)} ${px(4)} rgba(0,0,0,.14);font-size:${px(30)};white-space:nowrap}
.re span{font-family:'Segoe UI Emoji','Noto Color Emoji','Apple Color Emoji',sans-serif;line-height:1}
.re b{font-weight:400;color:rgb(102,119,129);margin-left:${px(8)}}
</style></head><body>${fondo ? `<img class="fondo" src="${esc(fondo)}" alt="">` : garabatos()}<div class="conv">${html}</div>
<script>
function ajustar(){
  const cuerpo=(b)=>{const t=b.querySelector('.t');const r=[...t.getClientRects()];return r.length?Math.max(...r.map((x)=>x.right))-t.getBoundingClientRect().left:0;};
  const k=Number(getComputedStyle(document.documentElement).getPropertyValue('--k'))||1;
  for(const b of document.querySelectorAll('.b')){
    b.style.width='';b.classList.remove('abajo');
    const h=b.querySelector('.hueco');const t=b.querySelector('.t');
    // La hora no cabe al final de la última línea: va debajo, en un hueco más bajo que una línea
    if(h.getBoundingClientRect().left-t.getBoundingClientRect().left<2)b.classList.add('abajo');
    const n=b.querySelector('.nom');const w=Math.max(cuerpo(b),n?n.scrollWidth:0);b.style.width=Math.ceil(w+52*k+1)+'px';
  }
}
function encajar(){let k=1;document.documentElement.style.setProperty('--k',k);ajustar();const conv=document.querySelector('.conv');
while(conv.offsetHeight>960&&k>0.5){k=Math.round((k-0.05)*100)/100;document.documentElement.style.setProperty('--k',k);ajustar();}}
encajar();
${CARGAR_FUENTES}.then(()=>document.fonts?.ready).then(()=>{encajar();return Promise.all([...document.images].map((i)=>i.complete?0:new Promise((ok)=>{i.onload=i.onerror=ok;})));}).then(()=>{window.__listo=true;});
</script></body></html>`;
}
