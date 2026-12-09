// El estilo de los textos de los reels del Motor (el título de arriba y los subtítulos), compartido por la vista previa
// del dashboard y por el montaje (el servidor dibuja las mismas páginas con el navegador y las pone encima con ffmpeg).
// Todo se mide sobre un vídeo de 1080×1920.

// Tipografías libres (SIL OFL) que van en assets/fuentes: las mismas en la vista previa y en el vídeo
export const FUENTES = [
  { id: 'instrument', nombre: 'Instrument Serif', archivo: 'InstrumentSerif-Regular.ttf', formato: 'truetype', peso: 400, generica: 'serif', trazo: 0.034 },
  { id: 'inter', nombre: 'Inter', archivo: 'Inter-ExtraBold.woff2', formato: 'woff2', peso: 800, generica: 'sans-serif' },
  { id: 'montserrat', nombre: 'Montserrat', archivo: 'Montserrat-ExtraBold.woff2', formato: 'woff2', peso: 800, generica: 'sans-serif' },
  { id: 'poppins', nombre: 'Poppins', archivo: 'Poppins-Bold.woff2', formato: 'woff2', peso: 700, generica: 'sans-serif' },
  { id: 'archivo', nombre: 'Archivo Black', archivo: 'ArchivoBlack-Regular.woff2', formato: 'woff2', peso: 400, generica: 'sans-serif' },
  { id: 'anton', nombre: 'Anton', archivo: 'Anton-Regular.woff2', formato: 'woff2', peso: 400, generica: 'sans-serif' },
  { id: 'bebas', nombre: 'Bebas Neue', archivo: 'BebasNeue-Regular.woff2', formato: 'woff2', peso: 400, generica: 'sans-serif' },
  { id: 'oswald', nombre: 'Oswald', archivo: 'Oswald-Bold.woff2', formato: 'woff2', peso: 700, generica: 'sans-serif' },
  { id: 'playfair', nombre: 'Playfair Display', archivo: 'PlayfairDisplay-Bold.woff2', formato: 'woff2', peso: 700, generica: 'serif' },
  { id: 'dmserif', nombre: 'DM Serif Display', archivo: 'DMSerifDisplay-Regular.woff2', formato: 'woff2', peso: 400, generica: 'serif' },
];
export const fuenteDe = (id) => FUENTES.find((f) => f.id === id) || FUENTES[0];

// El título: de serie como los textos de Instagram (letra negra sobre una caja blanca por línea), arriba, a la altura de
// la frente. El bloque nunca pasa de ALTO px de alto: si un título no cabe, se hace más pequeño.
export const TITULO = { y: 290, fs: 64, ancho: 0.86, limite: 0.31 };
// Las horas de los reels de prueba: las de la cola si llegan; si quieres más al día, repartidas por igual entre las 8:00
// y las 23:00 (de 5 en 5 minutos), para no poner dos a la misma hora
export function horasPruebas(n, base = []) {
  const k = Math.max(1, Math.min(50, Math.round(Number(n) || 1)));
  const propias = [...new Set(base)].sort();
  if (propias.length >= k) return propias.slice(0, k);
  const ini = 8 * 60;
  const fin = 23 * 60;
  return Array.from({ length: k }, (_, i) => {
    const m = Math.round((k === 1 ? ini : ini + ((fin - ini) * i) / (k - 1)) / 5) * 5;
    return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  });
}

export const ALTO_TITULO = Math.round(1920 * TITULO.limite - TITULO.y); // 305 px
export const ESTILO_TITULO = { fuente: 'instrument', color: '#000000', fondo: '#ffffff', caja: true, x: 540, y: TITULO.y, tamano: TITULO.fs };

// Los subtítulos: de serie en blanco con borde negro, en frases cortas, en el tercio de abajo
export const SUBTITULOS = { y: 1240, fs: 66, maxPalabras: 4, maxLetras: 22 };
export const ESTILO_SUBS = { fuente: 'inter', color: '#ffffff', borde: '#000000', resalte: '#ffd400', animacion: 'fija', y: SUBTITULOS.y, tamano: SUBTITULOS.fs, mayusculas: false };
export const ANIMACIONES = [
  { id: 'fija', nombre: 'Fijos', ayuda: 'La frase sale entera y cambia a la siguiente.' },
  { id: 'pop', nombre: 'Con rebote', ayuda: 'Cada frase entra con un pequeño salto.' },
  { id: 'karaoke', nombre: 'Karaoke', ayuda: 'La palabra que dices se ilumina en tu color.' },
  { id: 'palabra', nombre: 'Palabra a palabra', ayuda: 'Las palabras aparecen según las dices.' },
];

const hex = (v, d) => (/^#[0-9a-f]{6}$/i.test(String(v || '')) ? String(v).toLowerCase() : d);
const entre = (v, a, b, d) => { const n = Math.round(Number(v)); return Number.isFinite(n) && v !== '' && v !== null ? Math.min(b, Math.max(a, n)) : d; };
const fuenteOk = (id, d) => (FUENTES.some((f) => f.id === id) ? id : d);

export function estiloTitulo(e = {}) {
  const d = ESTILO_TITULO;
  return {
    fuente: fuenteOk(e.fuente, d.fuente),
    color: hex(e.color, d.color),
    fondo: hex(e.fondo, d.fondo),
    caja: e.caja === undefined ? d.caja : Boolean(e.caja),
    x: entre(e.x, 160, 920, d.x),
    y: entre(e.y, 40, 1700, d.y),
    tamano: entre(e.tamano, 36, 120, d.tamano),
  };
}
export function estiloSubs(e = {}) {
  const d = ESTILO_SUBS;
  return {
    fuente: fuenteOk(e.fuente, d.fuente),
    color: hex(e.color, d.color),
    borde: hex(e.borde, d.borde),
    resalte: hex(e.resalte, d.resalte),
    animacion: ANIMACIONES.some((a) => a.id === e.animacion) ? e.animacion : d.animacion,
    y: entre(e.y, 200, 1780, d.y),
    tamano: entre(e.tamano, 36, 120, d.tamano),
    mayusculas: Boolean(e.mayusculas),
  };
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// src: lo que va en el src de @font-face: url(data:…) en el servidor o la ruta /api/motor/fuentes/… en el dashboard
export const fontFace = (familia, f, src) => `@font-face { font-family: '${familia}'; src: ${src} format('${f.formato}'); font-weight: ${f.peso}; }`;
export const srcDatos = (f, base64) => `url(data:font/${f.formato === 'truetype' ? 'ttf' : 'woff2'};base64,${base64})`;
export const srcRuta = (f) => `url(/api/motor/fuentes/${f.id})`;

// Los títulos se escriben con \n para partir línea; sin paréntesis de relleno
export const limpiarTitulo = (t) => String(t || '').replace(/\\n/g, '\n').split(/\s*\n\s*/).map((s) => s.trim()).filter(Boolean).join('\n');

// La página del título (1080×1920, transparente): dos capas iguales, las cajas debajo y el texto encima (así una caja no
// tapa las letras de la línea de arriba). Deja en window.__titulo dónde ha quedado.
export function htmlTitulo({ texto, estilo, src }) {
  const e = estiloTitulo(estilo);
  const f = fuenteDe(e.fuente);
  const limpio = limpiarTitulo(texto);
  const ancho = Math.max(320, Math.min(Math.round(1080 * TITULO.ancho), 2 * Math.min(e.x, 1080 - e.x) - 40));
  const trazo = f.trazo ? `-webkit-text-stroke: ${f.trazo}em ${e.color};` : '';
  return `<!doctype html><html><head><meta charset="utf-8"><style>
${fontFace('Titulo', f, src)}
html, body { margin: 0; width: 1080px; height: 1920px; background: transparent; overflow: hidden; }
.b { position: absolute; top: ${e.y}px; left: ${e.x}px; transform: translateX(-50%); width: ${ancho}px; text-align: center; color: ${e.color}; font-family: 'Titulo', ${f.generica}; font-weight: ${f.peso}; font-size: ${e.tamano}px; line-height: 1.1; white-space: pre-line; text-wrap: balance; }
.b span { padding: 0.07em 0.28em 0.08em; border-radius: 0.14em; -webkit-box-decoration-break: clone; box-decoration-break: clone; ${trazo} }
.fondo span { ${e.caja ? `background: ${e.fondo};` : ''} color: transparent; -webkit-text-stroke-color: transparent; }
${e.caja ? '' : '.texto span { text-shadow: 0 3px 14px rgba(0,0,0,.45); }'}
</style></head><body><div class="b fondo"><span>${esc(limpio)}</span></div><div class="b texto"><span>${esc(limpio)}</span></div>
<script>
document.fonts.ready.then(() => {
  const bs = [...document.querySelectorAll('.b')];
  const s = bs[1].querySelector('span');
  const caja = () => {
    const rs = [...s.getClientRects()];
    if (!rs.length) return { x: 0, y: ${e.y}, w: 0, h: 0, lineas: 0, texto: 0 };
    const x0 = Math.min(...rs.map((r) => r.left)), x1 = Math.max(...rs.map((r) => r.right));
    const y0 = Math.min(...rs.map((r) => r.top)), y1 = Math.max(...rs.map((r) => r.bottom));
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0, lineas: rs.length, texto: Math.max(...rs.map((r) => r.width)) };
  };
  let fs = ${e.tamano};
  const tope = Math.min(1900, ${e.y} + ${ALTO_TITULO});
  for (let i = 0; i < 40 && caja().y + caja().h > tope; i++) { fs *= 0.95; for (const b of bs) b.style.fontSize = fs + 'px'; }
  const r = caja();
  window.__titulo = { fs: Math.round(fs), x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h), lineas: r.lineas, texto: Math.round(r.texto) };
});
</script></body></html>`;
}

// ---------- Subtítulos ----------

// Las palabras del vídeo pasadas al tiempo del vídeo montado (partes = trozos del original en orden) y agrupadas en
// frases cortas: como mucho 4 palabras o 22 letras, y se corta en las pausas y en los signos de puntuación.
// Cada frase lleva sus palabras con su tiempo (para el karaoke y el palabra a palabra).
// Quita de unos tramos de tiempo [[a, b]…] los huecos [[x, y]…] (lo que se lleva el gancho de su sitio)
export function restarTramos(tramos, huecos = []) {
  let r = tramos.map(([a, b]) => [a, b]);
  for (const [x, y] of huecos) r = r.flatMap(([a, b]) => (y <= a || x >= b ? [[a, b]] : [[a, Math.max(a, x)], [Math.min(b, y), b]]));
  return r.filter(([a, b]) => b - a > 0.05);
}
// Los huecos que deja un gancho (uno por trozo elegido; los de antes, de un solo trozo, no los guardaban)
export const huecosGancho = (g) => (g?.huecos?.length ? g.huecos : g?.trozos?.length ? [[g.trozos[0][0], g.trozos[g.trozos.length - 1][1]]] : []);

// ---------- Limpiar el vídeo entero desde la transcripción ----------

// Muletillas («eh», «em», «mmm»…) y tartamudeos («el el»: se queda la última)
const MULETILLA = /^(e+h*|e+m+|m+|m+h+|a+h+|u+h+|u+m+|ehm+)$/;
export const normalPalabra = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, '');
export const esMuletilla = (t) => MULETILLA.test(normalPalabra(t));
export function sugerirQuitar(palabras = []) {
  const out = [];
  palabras.forEach((w, i) => {
    const n = normalPalabra(w[2]);
    if (!n) return;
    if (MULETILLA.test(n) || (i + 1 < palabras.length && normalPalabra(palabras[i + 1][2]) === n)) out.push(i);
  });
  return out;
}

// Lo que se quita del vídeo: las palabras que marcas (muletillas, arranques en falso…) y, si quieres, los silencios de
// más de `pausa` segundos. Devuelve los huecos de tiempo [[a, b]…] que se cortan; el margen no se mete en la palabra
// que se queda (un pelín antes de cada una y algo más después, para que no suene cortado).
export const LIMPIEZA = { pausa: 0.6, pausas: [0.3, 0.6, 1, 1.5], antes: 0.06, despues: 0.12 };
export function huecosLimpieza(palabras = [], limpieza = null, fin = Infinity) {
  const q = new Set(limpieza?.quitadas || []);
  const sil = limpieza?.silencios ? Number(limpieza.pausa) || LIMPIEZA.pausa : 0;
  if ((!q.size && !sil) || !palabras.length) return [];
  const { antes, despues } = LIMPIEZA;
  const quedan = [];
  palabras.forEach((_, i) => { if (!q.has(i)) quedan.push(i); });
  if (!quedan.length) return [[0, fin]];
  const huecos = [];
  const hueco = (a, b) => { if (b - a > 0.05) huecos.push([+Math.max(0, a).toFixed(3), Number.isFinite(b) ? +b.toFixed(3) : b]); };
  const primera = palabras[quedan[0]];
  if (quedan[0] > 0 || (sil && primera[0] > sil)) hueco(0, primera[0] - antes);
  for (let j = 0; j + 1 < quedan.length; j++) {
    const i = quedan[j];
    const k = quedan[j + 1];
    const A = palabras[i];
    const B = palabras[k];
    if (k > i + 1) {
      // Palabras quitadas en medio: se corta desde mitad de camino hasta la primera quitada hasta mitad de camino desde la última
      hueco(Math.min(A[1] + despues, (A[1] + palabras[i + 1][0]) / 2), Math.max(B[0] - antes, (palabras[k - 1][1] + B[0]) / 2));
    } else if (sil && B[0] - A[1] > sil) hueco(A[1] + despues, B[0] - antes);
  }
  const ul = quedan[quedan.length - 1];
  const U = palabras[ul];
  if (ul < palabras.length - 1) hueco(Math.min(U[1] + despues, (U[1] + palabras[ul + 1][0]) / 2), fin);
  else if (sil && Number.isFinite(fin) && fin - U[1] > sil + despues) hueco(U[1] + despues, fin);
  return huecos;
}

export function trozosSubtitulos(palabras, partes, { maxPalabras = SUBTITULOS.maxPalabras, maxLetras = SUBTITULOS.maxLetras } = {}) {
  const enVideo = [];
  let base = 0;
  for (const p of partes) {
    for (const [a, b] of (p.trozos || [[0, Number(p.duracion) || Infinity]])) {
      for (const [ini, fin, t] of palabras) {
        const medio = (ini + fin) / 2;
        if (medio < a || medio > b) continue;
        enVideo.push({ ini: base + Math.max(0, ini - a), fin: base + Math.min(b, fin) - a, t: String(t).trim(), hasta: base + (b - a) });
      }
      base += Number.isFinite(b) ? b - a : 0;
    }
  }
  const grupos = [];
  let g = null;
  for (const w of enVideo) {
    if (!w.t) continue;
    const corta = !g || g.palabras.length >= maxPalabras || (g.texto.length + 1 + w.t.length) > maxLetras || w.ini - g.fin > 0.5 || /[.?!…:;,]$/.test(g.ultima) || w.hasta !== g.hasta;
    if (corta) { g = { palabras: [], pals: [], texto: '', ini: w.ini, fin: w.fin, ultima: '', hasta: w.hasta }; grupos.push(g); }
    g.palabras.push(w.t);
    g.pals.push({ t: w.t, ini: +w.ini.toFixed(3), fin: +w.fin.toFixed(3) });
    g.texto = g.palabras.join(' ');
    g.fin = w.fin;
    g.ultima = w.t;
  }
  // Cada frase se ve hasta que empieza la siguiente (si no hay una pausa larga) y nunca después de su trozo
  return grupos.map((x, i) => {
    const sig = grupos[i + 1];
    const fin = Math.min(x.hasta, sig && sig.ini - x.fin < 0.6 ? sig.ini : x.fin + 0.25);
    const pals = x.pals.map((w, k) => (k === x.pals.length - 1 ? { ...w, t: w.t.replace(/[,;:]+$/, '') } : w)).filter((w) => w.t);
    return { ini: +x.ini.toFixed(3), fin: +Math.max(fin, x.ini + 0.2).toFixed(3), texto: x.texto.replace(/[,;:]+$/, ''), pals };
  }).filter((x) => x.texto);
}

// Cada imagen que se pone encima del vídeo, con su tiempo: una por frase (fijos), unas pocas al entrar (rebote) o una
// por palabra (karaoke y palabra a palabra)
const REBOTE = [0.72, 0.9, 1.07, 1.02];
const PASO_REBOTE = 0.04;
export function cuadrosSubtitulos(trozos, animacion = 'fija') {
  const out = [];
  for (const x of trozos) {
    const pals = x.pals?.length ? x.pals : String(x.texto || '').split(/\s+/).filter(Boolean).map((t) => ({ t, ini: x.ini, fin: x.fin }));
    const palabras = pals.map((w) => w.t);
    const n = palabras.length;
    const base = { palabras, activa: -1, visibles: n, escala: 1 };
    if (animacion === 'pop' && x.fin - x.ini > REBOTE.length * PASO_REBOTE + 0.1) {
      REBOTE.forEach((escala, k) => out.push({ ...base, escala, ini: +(x.ini + k * PASO_REBOTE).toFixed(3), fin: +(x.ini + (k + 1) * PASO_REBOTE).toFixed(3) }));
      out.push({ ...base, ini: +(x.ini + REBOTE.length * PASO_REBOTE).toFixed(3), fin: x.fin });
    } else if ((animacion === 'karaoke' || animacion === 'palabra') && n > 1) {
      for (let k = 0; k < n; k++) {
        const ini = k === 0 ? x.ini : Math.max(x.ini, Math.min(x.fin, pals[k].ini));
        const fin = k === n - 1 ? x.fin : Math.max(ini, Math.min(x.fin, pals[k + 1].ini));
        if (fin - ini < 0.001) continue;
        out.push(animacion === 'karaoke' ? { ...base, activa: k, ini, fin } : { ...base, visibles: k + 1, ini, fin });
      }
    } else out.push({ ...base, activa: animacion === 'karaoke' ? 0 : -1, ini: x.ini, fin: x.fin });
  }
  return out;
}

// El estilo de un subtítulo (también lo usa la vista previa, dentro de un lienzo de 1080×1920 escalado)
export function cssSubs(estilo, familia = 'Sub') {
  const e = estiloSubs(estilo);
  const f = fuenteDe(e.fuente);
  return `.rsub { position: absolute; top: ${e.y}px; left: 50%; width: 940px; transform: translate(-50%, -50%); text-align: center; color: ${e.color}; font-family: '${familia}', ${f.generica}; font-weight: ${f.peso}; font-size: ${e.tamano}px; line-height: 1.12; -webkit-text-stroke: ${Math.round(e.tamano * 0.18)}px ${e.borde}; paint-order: stroke fill; text-shadow: 0 4px 14px rgba(0,0,0,.45); text-wrap: balance;${e.mayusculas ? ' text-transform: uppercase;' : ''} }
.rsub .on { color: ${e.resalte}; }
.rsub .no { visibility: hidden; }`;
}
export function marcadoSubtitulo(cuadro) {
  if (!cuadro) return '';
  const palabras = cuadro.palabras || String(cuadro.texto || '').split(/\s+/).filter(Boolean);
  if (!palabras.length) return '';
  const visibles = cuadro.visibles ?? palabras.length;
  const html = palabras.map((w, k) => `<span class="${k === cuadro.activa ? 'on' : k >= visibles ? 'no' : ''}">${esc(w)}</span>`).join(' ');
  const escala = cuadro.escala && cuadro.escala !== 1 ? ` scale(${cuadro.escala})` : '';
  return `<div class="rsub" style="transform: translate(-50%, -50%)${escala}">${html}</div>`;
}
export function htmlSubtitulo({ cuadro, estilo, src }) {
  const f = fuenteDe(estiloSubs(estilo).fuente);
  return `<!doctype html><html><head><meta charset="utf-8"><style>
${fontFace('Sub', f, src)}
html, body { margin: 0; width: 1080px; height: 1920px; background: transparent; overflow: hidden; }
${cssSubs(estilo)}
</style></head><body>${marcadoSubtitulo(cuadro)}<script>document.fonts.ready.then(() => { window.__listo = true; });</script></body></html>`;
}
