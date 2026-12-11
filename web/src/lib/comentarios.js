// Comentarios de Instagram (Laboratorio → Frases): el hilo de comentarios de una publicación, en modo oscuro, con los
// de tus seguidores y tus respuestas (con tu usuario, tu foto y el verificado de tu cabecera). 1080×1350. Como el resto,
// la misma página sirve para la vista previa y para la imagen que se publica.
import { cssFuentes, CARGAR_FUENTES } from './fuentes.js';

export const ANCHO_COMENTARIOS = 1080;
export const ALTO_COMENTARIOS = 1350;
export const MAX_COMENTARIOS = 10;
export const comentariosInicial = () => ({
  comentarios: [
    { usuario: '', texto: '', hace: '2 h', likes: '', rojo: true, tuyo: false, respuestas: '' },
    { usuario: '', texto: '', hace: '1 h', likes: '', rojo: false, tuyo: true, respuestas: '' },
  ],
  caja: true,
});

const esc = (t) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const COLORES = ['#2f74c0', '#1f8a4c', '#c3195d', '#e86a24', '#7b3fb5', '#00897b', '#d93b3b', '#6b7280'];
const colorDe = (u) => { let h = 0; for (const c of String(u || '')) h = (Math.imul(h, 31) + c.charCodeAt(0)) | 0; return COLORES[Math.abs(h) % COLORES.length]; };
const inicial = (u) => ([...String(u || '').replace(/^@/, '').trim()][0] || '?').toUpperCase();
const sinArroba = (u) => String(u || '').trim().replace(/^@/, '');
// Un comentario se ve si tiene texto
export const conTexto = (c) => Boolean(String(c?.texto || '').trim());

const verificado = '<svg class="ver" viewBox="0 0 40 40"><path fill="#0095f6" d="M20 2l4.5 3.3 5.6-.3 2 5.2 5 2.6-.9 5.5 2.8 4.8-3.6 4.2.2 5.6-5.3 1.6-3 4.7-5.5-1-4.6 3.2-4.6-3.2-5.5 1-3-4.7-5.3-1.6.2-5.6L.1 23.3l2.8-4.8L2 13l5-2.6 2-5.2 5.6.3z"/><path d="M12.5 20.5l5 5 10-11" stroke="#fff" stroke-width="3.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const corazon = (rojo) => `<svg viewBox="0 0 24 24"><path d="M12 21s-7.5-4.6-9.6-9.2C.9 8.4 3 4.5 6.7 4.5c2.2 0 3.6 1.2 5.3 3.2 1.7-2 3.1-3.2 5.3-3.2 3.7 0 5.8 3.9 4.3 7.3C19.5 16.4 12 21 12 21z" ${rojo ? 'fill="#ff3040"' : 'fill="none" stroke="#a8a8a8" stroke-width="1.8"'}/></svg>`;

// plantilla: tu cabecera (nombre, usuario, foto, verificado); avatar: tu foto (url o data URL)
export function htmlComentarios({ datos = {}, plantilla = {}, avatar = null, fuentes = {} } = {}) {
  const yo = sinArroba(plantilla.usuario) || 'tu.cuenta';
  const tuFoto = avatar || plantilla.avatar?.url || null;
  const av = (c, clase = 'av') => {
    if (c.tuyo) return `<div class="${clase}" style="background:linear-gradient(135deg,#7b2ff7,#f107a3,#ff8a00)">${tuFoto ? `<img src="${esc(tuFoto)}" alt="">` : esc(inicial(yo))}</div>`;
    return `<div class="${clase}" style="background:${colorDe(c.usuario)}">${esc(inicial(c.usuario))}</div>`;
  };
  const lista = (datos.comentarios || []).filter(conTexto).slice(0, MAX_COMENTARIOS);
  const html = lista.map((c, i) => {
    // Tu comentario detrás de otro: es tu respuesta (con sangría)
    const resp = c.tuyo && i > 0;
    const u = c.tuyo ? yo : sinArroba(c.usuario) || 'usuario';
    const n = String(c.respuestas || '').trim();
    return `<div class="c${resp ? ' r' : ''}">${av(c)}<div class="cu"><div class="u"><b>${esc(u)}</b>${c.tuyo && plantilla.verificado !== false ? verificado : ''}<span>${esc(c.hace || '')}</span></div><div class="tx">${esc(String(c.texto).trim())}</div><div class="acc">Responder</div></div><div class="me">${corazon(Boolean(c.rojo))}${String(c.likes || '').trim() ? `<span>${esc(String(c.likes).trim())}</span>` : ''}</div></div>${n ? `<div class="mas${resp ? ' r' : ''}">Ver ${esc(n)} ${n === '1' ? 'respuesta más' : 'respuestas más'}</div>` : ''}`;
  }).join('');
  const px = (x) => `calc(${x}px * var(--k))`;
  return `<!doctype html><html><head><meta charset="utf-8"><style>
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:${ANCHO_COMENTARIOS}px;height:${ALTO_COMENTARIOS}px;overflow:hidden;background:#000}
:root{--k:1}
${cssFuentes(fuentes, 'JInter')}
body{font-family:'JInter',Inter,'Segoe UI','Helvetica Neue',Arial,sans-serif;color:#f5f5f5;-webkit-font-smoothing:antialiased;display:flex;flex-direction:column;justify-content:center;padding:0 48px}
.raya{width:90px;height:8px;border-radius:4px;background:#555;margin:0 auto 26px}
.cab{text-align:center;font-weight:700;font-size:40px;margin-bottom:12px}
.c{display:flex;gap:${px(24)};align-items:flex-start;margin:${px(22)} 0}
.c.r{margin-left:${px(108)}}
.av{width:${px(84)};height:${px(84)};border-radius:50%;flex:none;display:grid;place-items:center;font-weight:700;font-size:${px(36)};color:#fff;overflow:hidden}
.av img{width:100%;height:100%;object-fit:cover}
.r .av{width:${px(66)};height:${px(66)};font-size:${px(28)}}
.cu{flex:1;min-width:0}
.u{display:flex;align-items:center;gap:${px(10)};font-size:${px(28)}}
.u b{font-weight:600}
.u span{color:#a8a8a8}
.ver{width:${px(27)};height:${px(27)};flex:none}
.tx{font-size:${px(32)};line-height:1.36;margin-top:${px(4)};white-space:pre-wrap;overflow-wrap:break-word}
.acc{color:#a8a8a8;font-size:${px(26)};margin-top:${px(8)};font-weight:600}
.me{display:flex;flex-direction:column;align-items:center;gap:${px(4)};width:${px(56)};padding-top:${px(26)}}
.me svg{width:${px(36)};height:${px(36)}}
.me span{color:#a8a8a8;font-size:${px(23)}}
.mas{color:#a8a8a8;font-size:${px(27)};font-weight:600;margin:${px(-4)} 0 ${px(6)} ${px(108)};display:flex;align-items:center;gap:${px(20)}}
.mas::before{content:'';width:${px(60)};height:2px;background:#555}
.mas.r{margin-left:${px(216)}}
.caja{margin-top:${px(26)};display:flex;gap:${px(22)};align-items:center;border-top:1px solid #262626;padding-top:${px(28)}}
.caja .av{width:${px(66)};height:${px(66)};font-size:${px(28)}}
.caja .in{flex:1;border:1px solid #363636;border-radius:${px(44)};padding:${px(18)} ${px(28)};color:#a8a8a8;font-size:${px(29)}}
</style></head><body><div class="todo"><div class="raya"></div><div class="cab">Comentarios</div><div class="lista">${html}</div>${datos.caja === false ? '' : `<div class="caja">${av({ tuyo: true })}<div class="in">Añade un comentario para ${esc(yo)}…</div></div>`}</div>
<script>
function encajar(){let k=1;const r=document.documentElement;r.style.setProperty('--k',k);const t=document.querySelector('.todo');
while(t.offsetHeight>1270&&k>0.5){k=Math.round((k-0.04)*100)/100;r.style.setProperty('--k',k);}}
encajar();
${CARGAR_FUENTES}.then(()=>document.fonts?.ready).then(()=>{encajar();return Promise.all([...document.images].map((i)=>i.complete?0:new Promise((ok)=>{i.onload=i.onerror=ok;})));}).then(()=>{window.__listo=true;});
</script></body></html>`;
}
