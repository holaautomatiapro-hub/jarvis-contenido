// Recordatorios de iPhone (Laboratorio → Frases): una lista con su título de color, las tareas (marcadas o no) y, si
// quieres, una nota debajo de cada una. 1080×1350. La misma página sirve para la vista previa y para la imagen.
import { cssFuentes, CARGAR_FUENTES } from './fuentes.js';
import { CASILLA } from './nota.js';

export const ANCHO_RECORDATORIOS = 1080;
export const ALTO_RECORDATORIOS = 1350;
export const COLORES_RECORDATORIOS = ['#ff9f0a', '#0a84ff', '#ff453a', '#30d158', '#bf5af2', '#ff375f', '#64d2ff', '#8e8e93'];
export const recordatoriosInicial = () => ({ titulo: '', cuerpo: '[x] \n[ ] ', color: '#ff9f0a', hora: '9:41' });

const esc = (t) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const esColor = (c) => /^#[0-9a-f]{6}$/i.test(String(c || ''));
// Las tareas: «[x] …» hecha, «[ ] …» por hacer (o cualquier línea, por hacer); una línea que empieza por «— » o «-- » es
// la nota de la tarea de arriba
export function tareasRecordatorios(cuerpo) {
  const out = [];
  for (const l of String(cuerpo || '').replace(/\r/g, '').split('\n')) {
    const t = l.trim();
    if (!t) continue;
    const nota = t.match(/^(?:—|--|–)\s*(.*)$/);
    if (nota && out.length) { out[out.length - 1].nota = [out[out.length - 1].nota, nota[1].trim()].filter(Boolean).join(' · '); continue; }
    const c = t.match(CASILLA);
    if (c && !c[2].trim()) continue;
    out.push(c ? { hecha: /x/i.test(c[1] || ''), texto: c[2].trim(), nota: '' } : { hecha: false, texto: t, nota: '' });
  }
  return out;
}

const barra = '<span class="ic"><svg viewBox="0 0 34 22" width="40"><rect x="0" y="14" width="6" height="8" rx="1.5"/><rect x="9" y="10" width="6" height="12" rx="1.5"/><rect x="18" y="5" width="6" height="17" rx="1.5"/><rect x="27" y="0" width="6" height="22" rx="1.5"/></svg><svg viewBox="0 0 30 24" width="36"><path d="M15 23l4-4.6a6 6 0 0 0-8 0z"/><path d="M15 11.5c3.3 0 6.3 1.3 8.5 3.4l2.3-2.6A15.8 15.8 0 0 0 15 8a15.8 15.8 0 0 0-10.8 4.3l2.3 2.6c2.2-2.1 5.2-3.4 8.5-3.4z"/><path d="M15 4c5.4 0 10.3 2.1 13.9 5.6L30 8.3A21 21 0 0 0 15 1 21 21 0 0 0 0 8.3l1.1 1.3C4.7 6.1 9.6 4 15 4z"/></svg><svg viewBox="0 0 52 24" width="56"><rect x="1" y="1" width="44" height="22" rx="7" fill="none" stroke="#999" stroke-width="2"/><rect x="4.5" y="4.5" width="37" height="15" rx="4"/><rect x="47.5" y="8" width="3" height="8" rx="1.5" fill="#999"/></svg></span>';

export function htmlRecordatorios({ datos = {}, fuentes = {} } = {}) {
  const col = esColor(datos.color) ? datos.color : COLORES_RECORDATORIOS[0];
  const ts = tareasRecordatorios(datos.cuerpo);
  const hechas = ts.filter((t) => t.hecha).length;
  const circulo = (h) => (h ? `<svg viewBox="0 0 40 40" class="ck"><circle cx="20" cy="20" r="18" fill="${col}"/><path d="M11.5 20.5l6 6 11-12" stroke="#fff" stroke-width="3.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`
    : '<svg viewBox="0 0 40 40" class="ck"><circle cx="20" cy="20" r="17" fill="none" stroke="#c7c7cc" stroke-width="2.6"/></svg>');
  const px = (x) => `calc(${x}px * var(--k))`;
  return `<!doctype html><html><head><meta charset="utf-8"><style>
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:${ANCHO_RECORDATORIOS}px;height:${ALTO_RECORDATORIOS}px;overflow:hidden;background:#fff}
:root{--k:1}
${cssFuentes(fuentes, 'JInter')}
body{font-family:'JInter',Inter,'Segoe UI','Helvetica Neue',Arial,sans-serif;color:#000;-webkit-font-smoothing:antialiased;position:relative}
.barra{display:flex;justify-content:space-between;align-items:center;padding:34px 70px 0;font-weight:600;font-size:34px}
.ic{display:flex;gap:12px;align-items:center}.ic svg{fill:#000}
.nav{display:flex;justify-content:space-between;align-items:center;padding:44px 56px 0;color:${col};font-size:38px}
.nav b{font-weight:400;display:flex;align-items:center;gap:8px}.nav svg{width:46px;height:46px}
.todo{padding-bottom:20px}
h1{color:${col};font-size:${px(82)};font-weight:700;padding:${px(38)} 70px ${px(6)};letter-spacing:-1px;line-height:1.12}
.sub{color:#8e8e93;font-size:${px(30)};padding:0 70px ${px(22)}}
.t{display:flex;gap:${px(30)};padding:${px(24)} 70px 0}
.ck{width:${px(52)};height:${px(52)};flex:none;margin-top:${px(2)}}
.tx{flex:1;border-bottom:1px solid #e5e5ea;padding-bottom:${px(24)}}
.tx p{font-size:${px(38)};line-height:1.3;overflow-wrap:break-word}
.tx small{display:block;color:#8e8e93;font-size:${px(28)};margin-top:${px(6)}}
.t.h .tx p{color:#8e8e93}
.nuevo{position:absolute;left:56px;bottom:80px;color:${col};font-size:38px;font-weight:600;display:flex;align-items:center;gap:18px;background:#fff;padding-top:14px}
.nuevo i{width:50px;height:50px;border-radius:50%;background:${col};color:#fff;display:grid;place-items:center;font-style:normal;font-size:44px;font-weight:400}
.home{position:absolute;bottom:22px;left:50%;width:280px;margin-left:-140px;height:10px;border-radius:5px;background:#000}
</style></head><body>
<div class="barra"><span>${esc(datos.hora || '9:41')}</span>${barra}</div>
<div class="nav"><b><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7" stroke="${col}" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>Listas</b><span>•••</span></div>
<div class="todo"><h1>${esc(datos.titulo || 'Recordatorios')}</h1><div class="sub">${ts.length ? `${hechas} de ${ts.length} ${ts.length === 1 ? 'completado' : 'completados'}` : ''}</div>
${ts.map((t) => `<div class="t${t.hecha ? ' h' : ''}">${circulo(t.hecha)}<div class="tx"><p>${esc(t.texto)}</p>${t.nota ? `<small>${esc(t.nota)}</small>` : ''}</div></div>`).join('')}</div>
<div class="nuevo"><i>+</i>Nuevo recordatorio</div><div class="home"></div>
<script>
function encajar(){let k=1;const r=document.documentElement;r.style.setProperty('--k',k);const t=document.querySelector('.todo');
while(t.getBoundingClientRect().bottom>1150&&k>0.45){k=Math.round((k-0.04)*100)/100;r.style.setProperty('--k',k);}}
encajar();
${CARGAR_FUENTES}.then(()=>document.fonts?.ready).then(()=>{encajar();window.__listo=true;});
</script></body></html>`;
}
