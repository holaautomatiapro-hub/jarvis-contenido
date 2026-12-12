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
// Tipos de mensaje: texto; audio (nota de voz con su duración y, si quieres, la transcripción debajo); foto (con pie
// opcional y, si quieres, difuminada)
export const TIPOS_BURBUJA = ['texto', 'audio', 'foto'];
export const tipoBurbuja = (b) => (TIPOS_BURBUJA.includes(b?.tipo) ? b.tipo : 'texto');
// ¿Sale en la imagen? Un texto, si tiene texto; un audio, siempre; una foto, si tiene la foto
export const conContenido = (b) => { const t = tipoBurbuja(b); return t === 'audio' ? true : t === 'foto' ? Boolean(b.foto?.url || b.foto?.datos) : Boolean(String(b?.texto || '').trim()); };
// «42» → «0:42»; «1:5» → «1:05»; lo que no se entiende, «0:15»
export function duracionAudio(d) {
  const t = String(d || '').trim();
  let m = t.match(/^(\d{1,2}):(\d{1,2})$/);
  if (m) return `${Number(m[1])}:${String(Math.min(59, Number(m[2]))).padStart(2, '0')}`;
  m = t.match(/^(\d{1,4})$/);
  if (m) { const n = Number(m[1]); return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`; }
  return '0:15';
}
// La onda de la nota de voz: siempre la misma para el mismo texto (para que la vista previa y la imagen casen)
function onda(semilla, n = 36) {
  let a = 7;
  for (const ch of String(semilla || 'audio')) a = (Math.imul(a, 31) + ch.charCodeAt(0)) | 0;
  const rnd = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return Array.from({ length: n }, (_, i) => { const env = 0.45 + 0.55 * Math.sin((Math.PI * (i + 1)) / (n + 1)); return Math.max(0.14, Math.min(1, env * (0.35 + rnd() * 0.75))); });
}
const mic = '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M12 14.5a3 3 0 0 0 3-3V6a3 3 0 1 0-6 0v5.5a3 3 0 0 0 3 3Zm5.3-3a.8.8 0 0 1 1.6 0 6.9 6.9 0 0 1-6.1 6.8V21h-1.6v-2.7a6.9 6.9 0 0 1-6.1-6.8.8.8 0 0 1 1.6 0 5.3 5.3 0 0 0 10.6 0Z"/></svg>';
const play = '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M8 5.2v13.6c0 .8.9 1.3 1.6.8l10.3-6.8a1 1 0 0 0 0-1.6L9.6 4.4C8.9 3.9 8 4.4 8 5.2Z"/></svg>';
// Los colores: el de la persona (su círculo y su nombre), el de sus burbujas y el de las tuyas. Por defecto, los de
// WhatsApp con el naranja de la plantilla.
export const COLORES_CHAT = { persona: '#e86a24', suyas: '#ffffff', tuyas: '#d9fdd3' };
// Claro (el de siempre) u oscuro (el modo oscuro de WhatsApp): cambia el fondo y los colores de partida de las burbujas
export const TEMAS_CHAT = { claro: COLORES_CHAT, oscuro: { persona: '#e86a24', suyas: '#202c33', tuyas: '#005c4b' } };
export const temaChat = (d) => (d?.tema === 'oscuro' ? 'oscuro' : 'claro');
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
function garabatos(oscuro = false) {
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
  // Más marcados que antes (se veían muy poco): en claro, beige sobre beige; en oscuro, gris sobre casi negro
  const trazo = oscuro ? 'stroke="rgb(134,150,160)" stroke-opacity="0.16"' : 'stroke="rgb(196,184,166)" stroke-opacity="0.8"';
  return `<svg class="fondo" width="${LADO_CHAT}" height="${LADO_CHAT}" fill="none" ${trazo} stroke-width="2.6" stroke-linejoin="round">${f.join('')}</svg>`;
}
const checks = '<svg width="34" height="22" viewBox="0 0 32 21" fill="none" stroke="rgb(83,189,235)" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="2,11 8.5,17.5 21,3.5"/><polyline points="12,15 14.5,17.5 29,3.5"/></svg>';

// La página. Las burbujas seguidas del mismo lado van juntas: el nombre en la primera, la cola y la foto en la última.
// Si la conversación no cabe, todo se hace más pequeño hasta que cabe.
// fondo: una imagen (url o data URL) que tapa todo el fondo, como el de WhatsApp; sin ella, los garabatos
// contraste: cuánto se marcan los dibujos de tu fondo (1 = tal cual; más, más marcados)
export const contrasteFondo = (c) => Math.min(4, Math.max(1, Math.round((Number(c) || 1) * 10) / 10));
// Marcar los dibujos sin cambiar el color de fondo: el contraste de CSS estira desde el gris medio (y el beige se iría a
// blanco), así que se lleva el color de fondo al gris medio, se estira y se devuelve a su sitio
const marcar = (c, oscuroFondo) => { const l = oscuroFondo ? 0.08 : 0.94; const k = (0.5 / l).toFixed(3); return `brightness(${k}) contrast(${c}) brightness(${(l / 0.5).toFixed(3)}) saturate(${(1 / c).toFixed(2)})`; };
// miFoto: tu foto (la de tu cabecera en Post Instagram), para tus notas de voz; sin ella sale el micrófono
export function htmlChat({ datos = {}, foto = null, miFoto: tuya = null, fondo = null, contraste = 1, fuentes = {} } = {}) {
  const miFoto = tuya || datos.yo?.foto?.url || null;
  const persona = datos.persona || {};
  const img = foto || persona.foto?.url || null;
  const os = temaChat(datos) === 'oscuro';
  const col = { ...TEMAS_CHAT[os ? 'oscuro' : 'claro'] };
  const fondoPag = os ? 'rgb(11,20,26)' : 'rgb(239,234,226)';
  for (const k of Object.keys(col)) if (esColor(datos.colores?.[k])) col[k] = datos.colores[k].toLowerCase();
  const fondoAv = col.persona === COLORES_CHAT.persona ? 'linear-gradient(rgb(255,178,70),rgb(240,128,30))' : `linear-gradient(color-mix(in srgb, ${col.persona} 72%, white), ${col.persona})`;
  const tinta = (c) => (oscuro(c) ? { t: 'rgb(233,237,239)', h: 'rgba(233,237,239,.65)' } : { t: 'rgb(17,27,33)', h: 'rgb(102,119,129)' });
  const [ts, tt] = [tinta(col.suyas), tinta(col.tuyas)];
  const bs = (datos.burbujas || []).filter(conContenido);
  const grupos = [];
  for (const b of bs) { const g = grupos[grupos.length - 1]; if (g && g.de === b.de) g.l.push(b); else grupos.push({ de: b.de === 'yo' ? 'yo' : 'ellos', l: [b] }); }
  const avatar = (clase = 'av') => `<div class="${clase}">${img ? `<img src="${esc(img)}" alt="">` : `<span>${esc(inicial(persona.nombre))}</span>`}</div>`;
  const burbuja = (b, de, primera, ultima) => {
    const re = emojis(b.reacciones);
    const tipo = tipoBurbuja(b);
    const texto = String(b.texto || '').trim();
    const hora = `<span class="hora">${esc(b.hora || '')}${de === 'yo' ? checks : ''}</span>`;
    const nom = de === 'ellos' && primera ? `<div class="nom">${esc(persona.nombre || '')}</div>` : '';
    let cuerpo;
    if (tipo === 'audio') {
      const barras = onda(`${texto}|${b.duracion}|${b.hora}`).map((h) => `<i style="height:calc(${Math.round(h * 46)}px * var(--k))"></i>`).join('');
      cuerpo = `${nom}<div class="au">${de === 'yo' ? (miFoto ? `<div class="au-yo"><div class="au-av"><img src="${esc(miFoto)}" alt=""></div><b class="au-mic">${mic}</b></div>` : `<div class="au-yo"><div class="au-av au-tu">${mic}</div></div>`) : ''}<span class="au-play">${play}</span><div class="au-onda"><b class="au-punto"></b>${barras}<span class="au-dur">${esc(duracionAudio(b.duracion))}</span></div>${de === 'ellos' ? `<div class="au-yo">${avatar('au-av')}<b class="au-mic">${mic}</b></div>` : ''}</div>${texto ? `<div class="au-tr">${esc(texto)}</div>` : ''}${hora}`;
    } else if (tipo === 'foto') {
      const src = b.foto?.datos || b.foto?.url || '';
      cuerpo = `${nom}<div class="ft${b.difuminar ? ' borrosa' : ''}"><img src="${esc(src)}" alt="">${texto ? '' : `<span class="hora ft-hora">${esc(b.hora || '')}${de === 'yo' ? checks : ''}</span>`}</div>${texto ? `<div class="ft-pie"><span class="t">${esc(texto)}<i class="hueco${de === 'yo' ? ' yo' : ''}"></i></span></div>${hora}` : ''}`;
    } else cuerpo = `${nom}<span class="t">${esc(texto)}<i class="hueco${de === 'yo' ? ' yo' : ''}"></i></span>${hora}`;
    return `<div class="fila${ultima ? ' ultima' : ''}${re.length ? ' con-re' : ''}"><div class="b ${de}${tipo !== 'texto' ? ` ${tipo}` : ''}${tipo === 'foto' && texto ? ' con-pie' : ''}${ultima ? ' cola' : ''}">${cuerpo}${re.length ? `<div class="re">${re.map((e) => `<span>${esc(e)}</span>`).join('')}${re.length > 1 ? `<b>${re.length}</b>` : ''}</div>` : ''}</div></div>`;
  };
  const html = grupos.map((g) => `<div class="g ${g.de}">${g.de === 'ellos' ? avatar() : ''}<div class="bs">${g.l.map((b, i) => burbuja(b, g.de, i === 0, i === g.l.length - 1)).join('')}</div></div>`).join('');
  const px = (n) => `calc(${n}px * var(--k))`;
  return `<!doctype html><html><head><meta charset="utf-8"><style>
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:${LADO_CHAT}px;height:${LADO_CHAT}px;overflow:hidden;background:${fondoPag}}
:root{--k:1}
${cssFuentes(fuentes, 'JRoboto')}
body{font-family:'JRoboto',Roboto,'Segoe UI','Helvetica Neue',Arial,sans-serif;-webkit-font-smoothing:antialiased;position:relative}
.fondo{position:absolute;inset:0}
img.fondo{width:100%;height:100%;object-fit:cover;object-position:center${contrasteFondo(contraste) > 1 ? `;filter:${marcar(contrasteFondo(contraste), os)}` : ''}}
.conv{position:absolute;left:0;right:0;top:50%;transform:translateY(-50%);display:flex;flex-direction:column;gap:${px(40)};padding:0 ${px(56)}}
.g{display:flex;align-items:flex-end;gap:${px(18)}}
.g.yo{justify-content:flex-end}
.av{width:${px(92)};height:${px(92)};border-radius:50%;flex:none;overflow:hidden;background:${fondoAv};display:grid;place-items:center;margin-bottom:${px(-6)}}
.av img{width:100%;height:100%;object-fit:cover}
${persona.difuminar ? `.av img,.b.ellos .au-av img{filter:blur(${px(9)});transform:scale(1.2)}` : ''}
.av span{color:#fff;font-weight:600;font-size:${px(42)};line-height:1}
.g.ellos:has(.ultima.con-re) .av{margin-bottom:${px(40)}}
.bs{display:flex;flex-direction:column;gap:${px(12)};min-width:0;max-width:${px(858)}}
.g.yo .bs{align-items:flex-end}
.fila.con-re{padding-bottom:${px(46)}}
.b{position:relative;display:inline-block;max-width:${px(858)};padding:${px(19)} ${px(23)} ${px(26)} ${px(29)};border-radius:${px(24)};background:#fff;box-shadow:0 ${px(3)} ${px(2)} rgba(11,20,26,${os ? '.5' : '.13'});color:rgb(17,27,33);font-size:${px(46)};line-height:${px(62)};overflow-wrap:break-word}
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
/* Nota de voz */
.b.audio{width:${px(700)};padding:${px(16)} ${px(22)} ${px(20)} ${px(18)}}
.b.audio .nom{margin-left:${px(6)}}
.au{display:flex;align-items:center;gap:${px(16)};height:${px(104)}}
.au-yo{position:relative;flex:none}
.au-av{width:${px(96)};height:${px(96)};border-radius:50%;overflow:hidden;background:${fondoAv};display:grid;place-items:center}
.au-av img{width:100%;height:100%;object-fit:cover}
.au-av span{color:#fff;font-weight:600;font-size:${px(42)};line-height:1}
.au-tu{background:${os ? 'rgb(55,64,70)' : 'rgb(223,229,231)'};color:rgb(134,150,160)}
.au-tu svg{width:${px(56)};height:${px(56)}}
.b.yo .au-mic{left:auto;right:${px(-6)};color:rgb(83,189,235)}
.au-mic{position:absolute;left:${px(-6)};bottom:${px(-4)};width:${px(40)};height:${px(40)};color:rgb(0,168,132);display:grid;place-items:center}
.au-mic svg{width:100%;height:100%;filter:drop-shadow(0 0 ${px(2)} ${col.suyas}) drop-shadow(0 0 ${px(2)} ${col.suyas})}
.b.yo .au-mic svg{filter:drop-shadow(0 0 ${px(2)} ${col.tuyas}) drop-shadow(0 0 ${px(2)} ${col.tuyas})}
.au-play{flex:none;width:${px(56)};height:${px(56)}}
.au-play svg{width:100%;height:100%}
.au-onda{position:relative;flex:1;min-width:0;display:flex;align-items:center;gap:${px(5)};height:${px(56)}}
.au-onda i{flex:1;min-width:${px(3)};max-width:${px(7)};border-radius:${px(4)}}
.b.ellos .au-onda i{background:${oscuro(col.suyas) ? 'rgba(233,237,239,.45)' : 'rgb(171,183,190)'}}
.b.yo .au-onda i{background:${oscuro(col.tuyas) ? 'rgba(233,237,239,.45)' : 'rgb(150,170,160)'}}
.b.ellos .au-play{color:${ts.h}}
.b.yo .au-play{color:${tt.h}}
.au-punto{position:absolute;left:${px(-6)};top:50%;width:${px(26)};height:${px(26)};margin-top:${px(-13)};border-radius:50%;background:rgb(0,168,132);z-index:1}
.b.yo .au-punto{background:rgb(83,189,235)}
.au-dur{position:absolute;left:0;top:calc(100% + ${px(4)});font-size:${px(34)};line-height:1.2}
.b.ellos .au-dur{color:${ts.h}}
.b.yo .au-dur{color:${tt.h}}
.au-tr{margin-top:${px(40)};font-size:${px(42)};line-height:${px(58)};white-space:pre-wrap;max-width:${px(640)}}
.b.audio .hora{position:static;justify-content:flex-end;margin-top:${px(6)}}
/* Foto */
.b.foto{padding:${px(7)};width:${px(660)}}
.b.foto .nom{padding:0 ${px(16)}}
.ft{position:relative;border-radius:${px(18)};overflow:hidden;line-height:0}
.ft img{width:100%;max-height:${px(760)};object-fit:cover;display:block}
.ft.borrosa img{filter:blur(${px(44)}) saturate(1.1);transform:scale(1.25)}
.ft-hora{position:absolute;right:${px(18)};bottom:${px(12)};color:#fff!important;text-shadow:0 0 ${px(6)} rgba(0,0,0,.55);line-height:${px(49)}}
.ft-hora svg{filter:drop-shadow(0 0 ${px(3)} rgba(0,0,0,.4))}
.ft-pie{padding:${px(12)} ${px(18)} ${px(4)}}
.b.foto.con-pie{padding-bottom:${px(20)}}
.re{position:absolute;left:${px(24)};top:calc(100% - ${px(10)});display:flex;align-items:center;gap:${px(4)};height:${px(52)};padding:0 ${px(16)};border-radius:${px(26)};background:${os ? 'rgb(32,44,51)' : '#fff'};border:${px(3)} solid ${fondoPag};box-shadow:0 ${px(2)} ${px(4)} rgba(0,0,0,${os ? '.4' : '.14'});font-size:${px(30)};white-space:nowrap}
.re span{font-family:'Segoe UI Emoji','Noto Color Emoji','Apple Color Emoji',sans-serif;line-height:1}
.re b{font-weight:400;color:${os ? 'rgb(134,150,160)' : 'rgb(102,119,129)'};margin-left:${px(8)}}
</style></head><body>${fondo ? `<img class="fondo" src="${esc(fondo)}" alt="">` : garabatos(os)}<div class="conv">${html}</div>
<script>
function ajustar(){
  const cuerpo=(b)=>{const t=b.querySelector('.t');const r=[...t.getClientRects()];return r.length?Math.max(...r.map((x)=>x.right))-t.getBoundingClientRect().left:0;};
  const k=Number(getComputedStyle(document.documentElement).getPropertyValue('--k'))||1;
  for(const b of document.querySelectorAll('.b:not(.audio):not(.foto)')){
    b.style.width='';b.classList.remove('abajo');
    const h=b.querySelector('.hueco');const t=b.querySelector('.t');
    // La hora no cabe al final de la última línea: va debajo, en un hueco más bajo que una línea
    if(h.getBoundingClientRect().left-t.getBoundingClientRect().left<2)b.classList.add('abajo');
    const n=b.querySelector('.nom');const w=Math.max(cuerpo(b),n?n.scrollWidth:0);b.style.width=Math.ceil(w+52*k+1)+'px';
  }
  // El pie de una foto: si la hora no cabe al final de la última línea, va debajo
  for(const b of document.querySelectorAll('.b.foto.con-pie')){
    b.classList.remove('abajo');const h=b.querySelector('.hueco');const t=b.querySelector('.t');
    if(h.getBoundingClientRect().left-t.getBoundingClientRect().left<2)b.classList.add('abajo');
  }
}
function encajar(){let k=1;document.documentElement.style.setProperty('--k',k);ajustar();const conv=document.querySelector('.conv');
while(conv.offsetHeight>960&&k>0.5){k=Math.round((k-0.05)*100)/100;document.documentElement.style.setProperty('--k',k);ajustar();}}
encajar();
${CARGAR_FUENTES}.then(()=>document.fonts?.ready).then(()=>{encajar();return Promise.all([...document.images].map((i)=>i.complete?0:new Promise((ok)=>{i.onload=i.onerror=ok;})));}).then(()=>{window.__listo=true;});
</script></body></html>`;
}
