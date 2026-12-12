import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { closeSync, createReadStream, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, readSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { rutaFfmpeg, lanzarNavegador } from './diseno/motor.js';
import { transcribir as sttTranscribir, sttConfigurado } from './stt.js';
import { ajustes, rows } from './db.js';
import { enMadrid } from './stories-drive.js';
import { horasPruebas, ALTO_TITULO, ANIMACIONES, FUENTES, SUBTITULOS, TITULO, cuadrosSubtitulos, estiloSubs, estiloTitulo, fuenteDe, htmlSubtitulo, htmlTitulo, limpiarTitulo, srcDatos, trozosSubtitulos, restarTramos, huecosGancho, normalPalabra, esMuletilla, huecosLimpieza, LIMPIEZA } from '../web/src/lib/estiloReel.js';

// Motor de reels (Laboratorio → Motor): grabas UNA vez y salen muchas versiones distintas para publicarlas como reels
// de prueba, poco a poco, todo el mes. Dos modos:
//
// «Hooks + cuerpos» (cuando grabas el cuerpo del guion y varios hooks):
// 1. El bruto (el cuerpo) se transcribe (ElevenLabs, con el tiempo de cada palabra) y se parte en frases. La última es
//    la llamada a la acción (se puede cambiar).
// 2. El motor monta el cuerpo de 5 maneras (entero, corto, hasta la mitad, al grano, el resultado primero), siempre con
//    la llamada a la acción al final, y pone cada hook delante de cada cuerpo: 5 hooks × 5 cuerpos = 25 versiones.
//
// «Cortes de un mismo vídeo» (cuando solo hay un vídeo largo hablando a cámara):
// 1. Se transcribe con el tiempo de cada palabra y JARVIS (Claude) saca todos los clips que dé: «corte» (un tramo
//    seguido) o «combo» (varios tramos del mismo vídeo), que se entiendan solos, con 3 títulos disruptivos cada uno, un
//    gancho y una cita literal para el caption.
// 2. Cada clip se limpia por dentro (silencios, muletillas, palabras repetidas) y se monta 3 veces, una por título: el
//    vídeo es idéntico, solo cambia el título (Instrument Serif, letras negras en un solo bloque blanco, a la altura de
//    la frente). Nombres V01-C03-T2.mp4. Cada archivo se revisa: que se abre, que dura lo que debe y que el título no
//    baja a la cara.
//
// En los dos: tipo de edición (talking head, doble pantalla con un vídeo arriba, horizontal), fundido de audio muy
// corto en cada empalme, y todo va a Contenido (carpeta Motor/<nombre>, fase «editar») para aprobarlo o descartarlo.
// La cola reparte las aprobadas en el calendario (cuántas al día y a qué horas) como reels de prueba, y JARVIS las
// publica solo con la conexión de Instagram.
export class MotorError extends Error {
  constructor(m) { super(m); this.publico = true; }
}

export const CUERPOS = [
  { id: 'entero', nombre: 'Entero', ayuda: 'Todo el guion, sin pausas' },
  { id: 'corto', nombre: 'Corto', ayuda: 'El arranque y la conclusión' },
  { id: 'mitad', nombre: 'Hasta la mitad', ayuda: 'La primera mitad del guion' },
  { id: 'grano', nombre: 'Al grano', ayuda: 'Sin la introducción: empieza por lo importante' },
  { id: 'resultado', nombre: 'El resultado primero', ayuda: 'Abre con la conclusión y luego cuenta el resto' },
];
const DURACION_MAX = 15 * 60; // lo que Instagram admite en un reel

// ---------- Frases y cuerpos (sin ffmpeg: se prueban solos) ----------

// palabras: [[inicio, fin, texto], …] → frases { inicio, fin, texto }. Corta en el punto (. ? ! …), en una pausa larga
// y, si la frase se alarga mucho, en la siguiente coma.
export function frases(palabras, { pausa = 0.7, largo = 22 } = {}) {
  const out = [];
  let actual = null;
  const cerrar = () => { if (actual?.palabras.length) out.push({ inicio: actual.inicio, fin: actual.fin, texto: actual.palabras.join(' ') }); actual = null; };
  for (const [ini, fin, t] of palabras || []) {
    const texto = String(t || '').trim();
    if (!texto || !Number.isFinite(ini) || !Number.isFinite(fin)) continue;
    if (actual && ini - actual.fin >= pausa) cerrar();
    if (!actual) actual = { inicio: ini, fin, palabras: [] };
    actual.palabras.push(texto);
    actual.fin = fin;
    if (/[.?!…]["»”)]*$/.test(texto) || (actual.palabras.length >= largo && /[,;:]$/.test(texto))) cerrar();
  }
  cerrar();
  return out.map((f, i) => ({ i, inicio: +f.inicio.toFixed(2), fin: +f.fin.toFixed(2), texto: f.texto }));
}

const duracionDe = (frs, bloques) => bloques.reduce((s, i) => s + (frs[i].fin - frs[i].inicio), 0);

// Hasta dónde llegar para cubrir una parte de la duración (al menos 1 frase)
function hastaParte(frs, ids, parte) {
  const total = duracionDe(frs, ids);
  const out = [];
  let acum = 0;
  for (const i of ids) {
    if (out.length && acum >= total * parte) break;
    out.push(i);
    acum += frs[i].fin - frs[i].inicio;
  }
  return out;
}

// Los 5 montajes del cuerpo. cta: índices de las frases que son la llamada a la acción (van siempre al final).
// Un montaje que sale igual que otro (cuerpos cortos) queda marcado con igualQue y no se usa.
export function montarCuerpos(frs, cta = []) {
  const esCta = new Set((cta || []).map(Number).filter((i) => i >= 0 && i < frs.length));
  const cont = frs.map((f) => f.i).filter((i) => !esCta.has(i));
  const fin = [...esCta].sort((a, b) => a - b);
  const conCta = (ids) => [...ids, ...fin];
  const n = cont.length;
  const ultimo = cont[n - 1];
  const montajes = {
    entero: cont,
    corto: n >= 3 ? [...hastaParte(frs, cont.slice(0, -1), 1 / 3), ultimo] : cont,
    mitad: n >= 2 ? hastaParte(frs, cont, 0.5) : cont,
    grano: n >= 3 ? cont.slice(1) : cont,
    resultado: n >= 2 ? [ultimo, ...cont.slice(0, -1)] : cont,
  };
  const vistos = new Map();
  return CUERPOS.map((c) => {
    const bloques = conCta([...new Set(montajes[c.id])]);
    const clave = bloques.join(',');
    const igualQue = vistos.get(clave) || null;
    if (!igualQue) vistos.set(clave, c.id);
    return { ...c, bloques, duracion: +duracionDe(frs, bloques).toFixed(1), igualQue };
  });
}

// Los trozos del vídeo que hay que coger, con un pelín de margen. Dos frases seguidas van en un solo trozo si entre
// ellas casi no hay pausa; si la hay, se corta (así no quedan silencios).
export function tramos(frs, bloques, { antes = 0.08, despues = 0.15, pausa = 0.3 } = {}) {
  const out = [];
  let prev = null;
  for (const i of bloques) {
    const f = frs[i];
    const ini = Math.max(0, f.inicio - antes);
    const fin = f.fin + despues;
    const ultimo = out[out.length - 1];
    if (ultimo && prev !== null && i === prev + 1 && f.inicio - frs[prev].fin < pausa - 1e-6) ultimo[1] = Math.max(ultimo[1], fin);
    else out.push([ini, fin]);
    prev = i;
  }
  return out.map(([a, b]) => [+a.toFixed(3), +b.toFixed(3)]);
}

// ---------- Cortes de un mismo vídeo: limpiar los tramos ----------

export { normalPalabra, esMuletilla };

// Un tramo (de la palabra a a la b) sin muletillas, sin palabras repetidas seguidas («el el») y sin silencios largos:
// se corta por dentro y salen uno o varios trozos de tiempo [inicio, fin]. El margen nunca se mete en la palabra de al lado.
export function limpiarTramo(palabras, a, b, { pausa = 0.45, antes = 0.06, despues = 0.12 } = {}) {
  const quedan = [];
  for (let i = a; i <= b; i++) {
    const w = palabras[i];
    if (!w) continue;
    const n = normalPalabra(w[2]);
    if (!n || esMuletilla(n)) continue;
    if (i < b && normalPalabra(palabras[i + 1]?.[2]) === n) continue; // tartamudeo: se queda la última
    quedan.push(i);
  }
  const grupos = [];
  for (const i of quedan) {
    const g = grupos[grupos.length - 1];
    if (g && i === g.fin + 1 && palabras[i][0] - palabras[g.fin][1] < pausa) g.fin = i;
    else grupos.push({ ini: i, fin: i });
  }
  return grupos.map(({ ini, fin }) => {
    const prev = palabras[ini - 1];
    const next = palabras[fin + 1];
    let s = palabras[ini][0] - antes;
    if (prev) s = Math.max(s, (prev[1] + palabras[ini][0]) / 2);
    let e = palabras[fin][1] + despues;
    if (next) e = Math.min(e, (palabras[fin][1] + next[0]) / 2);
    return [+Math.max(0, s).toFixed(3), +e.toFixed(3)];
  });
}
export const textoDe = (palabras, a, b) => palabras.slice(a, b + 1).map((w) => w[2]).join(' ').replace(/\s+([,.;:!?…])/g, '$1').trim();
const sinParentesis = (t) => String(t || '').replace(/\s*\([^)]*\)\s*/g, ' ').replace(/[ \t]+/g, ' ').trim();

// Lo que devuelve JARVIS (JSON) → clips validados. Los tramos y la cita van por número de palabra, así la cita es
// siempre literal. Un dato (número) del gancho que no está en el vídeo queda avisado.
export function validarClips(respuesta, palabras) {
  const texto = String(respuesta || '');
  const ini = texto.indexOf('{');
  const fin = texto.lastIndexOf('}');
  let d = null;
  try { d = JSON.parse(texto.slice(ini, fin + 1)); } catch { /* abajo */ }
  if (!Array.isArray(d?.clips)) throw new MotorError('JARVIS no ha devuelto los clips en el formato esperado. Vuelve a probar.');
  const n = palabras.length;
  const numeros = new Set((textoDe(palabras, 0, n - 1).match(/\d+(?:[.,]\d+)?/g) || []).map((x) => x.replace(',', '.')));
  const out = [];
  for (const c of d.clips) {
    const tramos = (Array.isArray(c?.tramos) ? c.tramos : []).map((t) => [Math.round(Number(t?.[0])), Math.round(Number(t?.[1]))])
      .filter(([a, b]) => Number.isInteger(a) && Number.isInteger(b) && a >= 0 && b < n && a <= b);
    const titulos = (Array.isArray(c?.titulos) ? c.titulos : []).map((t) => sinParentesis(String(t || '').replace(/\\n/g, '\n')).slice(0, 90)).filter(Boolean).slice(0, 3);
    if (!tramos.length || titulos.length < 3) continue;
    const trozos = tramos.flatMap(([a, b]) => limpiarTramo(palabras, a, b));
    if (!trozos.length) continue;
    const duracion = +trozos.reduce((s, [a, b]) => s + (b - a), 0).toFixed(1);
    let cita = null;
    const ci = Array.isArray(c?.cita) ? [Math.round(Number(c.cita[0])), Math.round(Number(c.cita[1]))] : null;
    if (ci && ci[0] >= 0 && ci[1] < n && ci[0] <= ci[1] && ci[1] - ci[0] <= 60) cita = textoDe(palabras, ci[0], ci[1]).replace(/^[«"“]+|[»"”]+$/g, '');
    const gancho = sinParentesis(c?.gancho).slice(0, 300);
    const inventados = (gancho.match(/\d+(?:[.,]\d+)?/g) || []).map((x) => x.replace(',', '.')).filter((x) => !numeros.has(x));
    out.push({
      tipo: tramos.length > 1 || c?.tipo === 'combo' ? 'combo' : 'corte',
      idea: sinParentesis(c?.idea).slice(0, 200),
      tramos,
      trozos,
      duracion,
      tiempos: tramos.map(([a, b]) => [palabras[a][0], palabras[b][1]]),
      titulos,
      gancho,
      cita,
      aviso: inventados.length ? `El gancho tiene un dato que no está en el vídeo (${inventados.join(', ')}): revísalo.` : !cita ? 'Falta la cita literal: escríbela en el caption.' : null,
    });
  }
  if (!out.length) throw new MotorError('JARVIS no ha sacado ningún clip válido de este vídeo. Vuelve a probar.');
  return out;
}

export function promptClips({ palabras, quien = '', indicaciones = '' }) {
  const marcado = palabras.map((w, i) => `⟨${i}⟩${w[2]}`).join(' ');
  const persona = quien ? `${quien}` : 'la persona';
  return `Vas a convertir un vídeo largo de ${persona} hablando a cámara en muchos reels cortos, para probar qué títulos funcionan mejor.

Esta es la transcripción completa. Cada palabra lleva delante su número entre ⟨ ⟩ (y tiene su tiempo exacto en el vídeo):

${marcado}

SACA LOS CLIPS: todos los que dé el vídeo (normalmente 6-8, sin límite si da para más).
- «corte»: un tramo seguido del vídeo.
- «combo»: varios tramos del MISMO vídeo pegados (por ejemplo problema + solución).
- Cada clip tiene que entenderse solo, sin depender de otro. Empieza y acaba en frase completa.
- No metas frases repetidas ni arranques en falso: deja fuera esas palabras partiendo el tramo (los silencios y las muletillas «eh», «em», «mmm» se quitan solos).
- Los tramos son pares [primera palabra, última palabra], con los números de arriba.

TRES TÍTULOS POR CLIP (T1, T2, T3). Solo cambia el título; el vídeo es idéntico.
- Disruptivos: un dato, una pregunta, un error común, un resultado o un contraste. Nada genérico ni suave.
- Una o dos líneas, cortas (si son dos, sepáralas con \\n), en español de España.
- Sin textos entre paréntesis.

PARA EL CAPTION de cada clip:
- "gancho": una frase con un dato concreto QUE SE DIGA EN EL VÍDEO. Nunca inventes datos.
- "cita": la frase literal de ${persona} que mejor resuma el clip, como par [primera palabra, última palabra] (máximo 40 palabras).
${indicaciones ? `\nIndicaciones: ${indicaciones}\n` : ''}
Responde SOLO con este JSON, sin nada más:
{"clips":[{"tipo":"corte","idea":"de qué va, en una frase","tramos":[[12,85]],"titulos":["T1","T2","T3"],"gancho":"…","cita":[40,58]}]}`;
}

// El vídeo entero, sin cortar: en cada versión cambian el título de encima y el gancho del caption. Con «inicio
// distinto», además: delante va un fragmento del propio vídeo que hace de gancho (avance, desenlace primero o pregunta
// con la respuesta diferida) y se quita el arranque original («Hola, soy…») hasta la primera frase que hace avanzar.

export const MONTAJES = {
  avance: 'Avance',
  desenlace: 'Desenlace primero',
  pregunta: 'Pregunta y respuesta diferida',
};

// Meta no acepta «tú + condición personal» (salud, físico, dinero, edad, relaciones…) en lo que se publica
const CONDICION = /(sobrepeso|kilos de m[aá]s|gord|obes|ansiedad|depresi|diabet|calv|acn[eé]|celulitis|arrugas|insomnio|enferm|c[aá]ncer|embaraz|deudas?\b|endeudad|arruinad|divorci|solter|ruptura|infertil|adicci|alcoh[oó]lic|m[aá]s de \d+ a[ñn]os|menopausia|impotencia)/i;
const TU = /\b(tienes|tiene|eres|est[aá]s|sufres|padeces|te sobra|te sobran|llevas|has engordado|vives con|tu|tus|te)\b/i;
export const riesgoMeta = (t) => {
  const s = String(t || '');
  return TU.test(s) && CONDICION.test(s) ? 'puede ser «tú + condición personal», que Meta no acepta' : null;
};

// Lo que no puede abrir un gancho porque depende de algo anterior, y las palabras sin peso que se quitan del arranque
// (Sin «el», «lo» ni «así»: sin tilde se confunden con el artículo y abren buenos ganchos, «El problema…», «Lo que nadie…»)
const REFERENCIA = new Set(['esto', 'eso', 'esta', 'este', 'ese', 'esa', 'estos', 'esos', 'estas', 'esas', 'y', 'e', 'pero', 'entonces', 'porque', 'tambien', 'ademas', 'ahi', 'alli', 'ella', 'ellos', 'ellas']);
const SIN_PESO = new Set(['bueno', 'pues', 'vale', 'mira', 'mirad', 'oye', 'venga', 'vamos', 'nada', 'osea', 'eh', 'em', 'ehm', 'mm', 'ah', 'uh']);

export function promptVariantes({ palabras, quien = '', n = 5, indicaciones = '', apertura = false }) {
  const marcado = palabras.map((w, i) => `⟨${i}⟩${w[2]}`).join(' ');
  const persona = quien || 'la persona';
  const conApertura = apertura ? `
- "apertura": el GANCHO de esa versión: un fragmento del PROPIO vídeo que se pone al principio, como par [primera palabra, última palabra]. Tiene que cumplir TODO esto:
  · Se entiende solo, sin haber visto el vídeo. Nunca empieza por «esto», «eso», «y», «pero», «por eso», «entonces» ni se refiere a algo anterior.
  · Dura de 2 a 6 segundos. Si necesita más para entenderse, no es un gancho.
  · Deja algo abierto: una frase incompleta, una contradicción, una pregunta o un resultado sin explicar.
  · Es concreto: tiene un número, una hora, un nombre o una escena.
  · Arranca fuerte: empieza en la primera palabra con peso (nada de «eh», «bueno», «pues»).
  · Sigue siendo verdad fuera de contexto: no cortes matices (si decía «a algunos clientes…», no empieces en «clientes…»).
  · Meta lo acepta: nada de «tú + condición personal» (salud, físico, dinero, edad, relaciones).
  Dónde suelen estar: una afirmación que va contra lo que se suele decir, un resultado con cifra, el principio de una anécdota con hora o lugar, una pregunta al público, un par de opuestos y, sobre todo, el desenlace de una historia (das el resultado primero y el vídeo cuenta cómo se llegó a él).
- "montaje": cómo se monta esa versión:
  · "avance": un fragmento del medio al principio y el vídeo arranca normal.
  · "desenlace": el resultado de una historia al principio y la historia después.
  · "pregunta": al principio una pregunta que se hace en el vídeo; la respuesta se queda en su sitio y el bucle queda abierto hasta que se cierra.
- "quitar": true para quitar el fragmento de su sitio original (no se oye dos veces); false para dejarlo, y que cuando vuelva a salir haga de recompensa («ah, era esto»). En «pregunta», normalmente true.
- "concreto": qué lo hace concreto (el número, la hora, el nombre o la escena).
- "encaje": en una frase, por qué ese gancho casa con lo que viene justo después.
Cada versión con un gancho distinto y del mismo ángulo que su título y su gancho del caption.` : '';
  const inicio = apertura ? `
"empieza_en": en todas las versiones se quita el arranque original («Hola, soy…», saludos, presentaciones, rodeos). Es el número de la primera palabra de la primera frase que hace avanzar lo que se cuenta; el vídeo, después del gancho, empieza ahí. Si el vídeo ya arranca al grano, 0.` : '';
  return `Este vídeo de ${persona} hablando a cámara se va a publicar en ${n} versiones para probar qué funciona mejor. ${apertura ? 'Cada versión empieza con un gancho sacado del propio vídeo y luego va el vídeo (sin su arranque de presentación); cambian también el título de encima y el gancho del caption.' : 'El vídeo es idéntico en todas, ENTERO y sin cortar: solo cambian el título que va encima y el gancho del caption.'}

Transcripción completa (cada palabra lleva delante su número entre ⟨ ⟩):

${marcado}

Escribe ${n} versiones. En cada una:
- "titulo": disruptivo, con un ángulo distinto en cada versión (un dato, una pregunta, un error común, un resultado, un contraste). Nada genérico ni suave. Una o dos líneas cortas (si son dos, sepáralas con \\n), en español de España, sin textos entre paréntesis. Nada de «tú + condición personal» (Meta no lo acepta).
- "gancho": el caption de esa versión: UNA sola frase, con un dato concreto QUE SE DIGA EN EL VÍDEO y con el mismo ángulo que su título. Distinto en cada versión (nunca dos iguales). Nunca inventes datos.${conApertura}
${inicio}
Además, "cita": la frase literal de ${persona} que mejor resuma el vídeo, como par [primera palabra, última palabra] (máximo 40 palabras). Es la misma en todas las versiones.
${indicaciones ? `\nIndicaciones: ${indicaciones}\n` : ''}
Responde SOLO con este JSON, sin nada más:
{"idea":"de qué va el vídeo, en una frase",${apertura ? '"empieza_en":23,' : ''}"variantes":[{"titulo":"…","gancho":"…"${apertura ? ',"apertura":[120,134],"montaje":"desenlace","quitar":false,"concreto":"…","encaje":"…"' : ''}}],"cita":[40,58]}`;
}

// Ganchos × títulos: n frases del propio vídeo para empezar cada versión (además de la versión sin gancho). Frases
// completas, algo largas (4-12 s): luego se acortan o alargan palabra a palabra.
export const GANCHO = { min: 3, max: 12.5, maxAjuste: 25 };
export function promptGanchos({ palabras, quien = '', n = 2, ya = [], indicaciones = '' }) {
  const marcado = palabras.map((w, i) => `⟨${i}⟩${w[2]}`).join(' ');
  const persona = quien || 'la persona';
  return `Este vídeo de ${persona} hablando a cámara se va a publicar en varias versiones. En algunas, el vídeo empieza con un GANCHO: una frase del PROPIO vídeo que se pone al principio y después va el vídeo (sin su arranque de presentación).

Transcripción completa (cada palabra lleva delante su número entre ⟨ ⟩):

${marcado}

Elige ${n} ganchos distintos entre sí${ya.length ? ` y distintos de estos, que ya están: ${ya.map((t) => `«${t}»`).join(' · ')}` : ''}. Cada uno, como par [primera palabra, última palabra]:
- Una frase COMPLETA (o dos seguidas) de 4 a 12 segundos: que se entienda sola, sin haber visto el vídeo. Mejor que sobre un poco a que falte: luego se puede acortar.
- Nunca empieza por «esto», «eso», «y», «pero», «por eso», «entonces» ni se refiere a algo anterior. Empieza en la primera palabra con peso (nada de «eh», «bueno», «pues»).
- Deja algo abierto: una contradicción, una pregunta, un resultado sin explicar o el desenlace de una historia (el resultado primero y el vídeo cuenta cómo se llegó).
- Concreto (un número, un nombre, una escena) y verdad fuera de contexto. Nada de «tú + condición personal» (Meta no lo acepta).
- "montaje": "avance" (un fragmento del medio), "desenlace" (el resultado de una historia) o "pregunta" (una pregunta que se responde después).
- "quitar": true para quitarlo de su sitio original (no se oye dos veces); false para dejarlo.
- "encaje": en una frase, por qué engancha.
Además, "empieza_en": el número de la primera palabra de la primera frase que hace avanzar lo que se cuenta (se quita el arranque «Hola, soy…»). Si ya arranca al grano, 0.
${indicaciones ? `\nIndicaciones: ${indicaciones}\n` : ''}
Responde SOLO con este JSON: {"empieza_en":23,"ganchos":[{"apertura":[120,141],"montaje":"desenlace","quitar":false,"encaje":"…"}]}`;
}
export function validarGanchos(respuesta, palabras, duracion, { inicio: yaInicio = null } = {}) {
  const t = String(respuesta || '');
  let d = null;
  try { d = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)); } catch { /* abajo */ }
  if (!Array.isArray(d?.ganchos)) throw new MotorError('JARVIS no ha devuelto los ganchos en el formato esperado. Vuelve a probar.');
  const inicio = yaInicio || validarInicio(d?.empieza_en, palabras, duracion);
  const base = inicio ? inicio.tiempo : 0;
  const desde = Math.max(base + 3, frases(palabras).find((f) => f.inicio >= base)?.fin || base);
  const ganchos = [];
  const fallos = [];
  for (const g of d.ganchos) {
    const ap = validarApertura(g?.apertura, palabras, { desde, inicio: inicio?.palabra || 0, min: GANCHO.min, max: GANCHO.max });
    if (ap.error) { fallos.push(ap.error); continue; }
    if (ganchos.some((x) => x.tramo[0] <= ap.tramo[1] && ap.tramo[0] <= x.tramo[1])) continue;
    ganchos.push({ ...ap, montaje: MONTAJES[g?.montaje] ? g.montaje : 'avance', quitar: Boolean(g?.quitar), encaje: sinParentesis(g?.encaje).slice(0, 240) || null });
  }
  return { inicio, ganchos, fallos };
}

// Títulos pensados para cada gancho (cuando no quieres los mismos en todos): n por gancho, que sigan a la frase con
// la que empieza el vídeo
export function promptTitulosGanchos({ palabras, quien = '', n = 3, ganchos = [], indicaciones = '' }) {
  const persona = quien || 'la persona';
  return `Este vídeo de ${persona} hablando a cámara se publica en varias versiones. Cada versión empieza con un GANCHO (una frase del propio vídeo puesta al principio) y lleva encima un TÍTULO. Escribe ${n} ${n === 1 ? 'título' : 'títulos distintos'} para cada gancho, que encajen con la frase con la que empieza ese vídeo.

Lo que se dice en el vídeo:
${palabras.map((w) => w[2]).join(' ').slice(0, 8000)}

Los ganchos:
${ganchos.map((g, i) => `Gancho ${i + 1}: «${g}»`).join('\n')}

Cada título: disruptivo, con un ángulo distinto (un dato, una pregunta, un error común, un resultado, un contraste), que siga lo que abre su gancho sin repetirlo. Una o dos líneas cortas (si son dos, sepáralas con \\n), español de España, sin paréntesis. Nada de «tú + condición personal» (Meta no lo acepta).
Con cada título, "gancho": el caption de ese vídeo: UNA sola frase, con un dato concreto QUE SE DIGA EN EL VÍDEO. Distinto en cada título y en cada gancho (nunca dos iguales ni casi iguales). Nunca inventes datos.
${indicaciones ? `\nIndicaciones: ${indicaciones}\n` : ''}
Responde SOLO con este JSON (${ganchos.length} ${ganchos.length === 1 ? 'grupo' : 'grupos'}, en el orden de los ganchos): {"ganchos":[{"titulos":[{"titulo":"…","gancho":"…"}]}]}`;
}
export function leerTitulosGanchos(respuesta, nGanchos) {
  const t = String(respuesta || '');
  try {
    const d = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1));
    const l = (d.ganchos || []).slice(0, nGanchos).map((g) => (g?.titulos || []).map((x) => ({ t: sinParentesis(String(x?.titulo || '').replace(/\\n/g, '\n')).slice(0, 90).trim(), linea: sinParentesis(x?.gancho).slice(0, 300) })).filter((x) => x.t));
    return l.length === nGanchos && l.every((x) => x.length) ? l : null;
  } catch { return null; }
}

// Dónde empieza el vídeo tras quitar el arranque: en la palabra k (en los primeros 30 s o el primer tercio)
export function validarInicio(k, palabras, duracion) {
  const n = palabras.length;
  const i = Math.round(Number(k));
  if (!Number.isInteger(i) || i <= 0 || i >= n) return null;
  if (palabras[i][0] > Math.min(30, (Number(duracion) || palabras[n - 1][1]) / 3)) return null;
  const tiempo = +Math.max(palabras[i][0] - 0.06, (palabras[i - 1][1] + palabras[i][0]) / 2).toFixed(3);
  return { palabra: i, tiempo, quitado: textoDe(palabras, 0, i - 1), empieza: textoDe(palabras, i, Math.min(n - 1, i + 12)) };
}

// El gancho de una versión: palabras [a, b] del vídeo. Se quitan las palabras sin peso del arranque; se descarta si
// depende de algo anterior, si no dura 2-6 s o si cae en lo primero que se oye (sonaría dos veces seguidas).
export function validarApertura(par, palabras, { desde = 6, inicio = 0, min = 2, max = 6.3, estricto = true } = {}) {
  const n = palabras.length;
  let [a, b] = Array.isArray(par) ? [Math.round(Number(par[0])), Math.round(Number(par[1]))] : [NaN, NaN];
  if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b >= n || a > b) return { error: 'no está en el vídeo' };
  while (estricto && a < b && (SIN_PESO.has(normalPalabra(palabras[a][2])) || esMuletilla(palabras[a][2]))) a++;
  if (estricto && normalPalabra(palabras[a][2]) === 'o' && normalPalabra(palabras[a + 1]?.[2]) === 'sea') a += 2;
  const primera = normalPalabra(palabras[a]?.[2]);
  if (estricto && (REFERENCIA.has(primera) || (primera === 'por' && normalPalabra(palabras[a + 1]?.[2]) === 'eso'))) return { error: `empieza por «${palabras[a][2].replace(/[,.;:]+$/, '')}» y no se entiende solo` };
  const trozos = limpiarTramo(palabras, a, b);
  const dura = trozos.reduce((s, [x, y]) => s + (y - x), 0);
  if (!trozos.length || dura < min) return { error: `dura menos de ${min} segundos` };
  if (dura > max) return { error: `dura ${dura.toFixed(1)} s (${max <= 6.3 ? 'un gancho dura de 2 a 6' : `como mucho ${Math.round(max)}`})` };
  if (estricto && palabras[a][0] < desde) return { error: 'es de lo primero que se oye (sonaría dos veces seguidas)' };
  if (estricto && a < inicio) return { error: 'está en el arranque que se quita' };
  const texto = textoDe(palabras, a, b);
  // Empezar a mitad de frase puede cambiar lo que se dice: queda avisado para comprobarlo
  const previa = palabras[a - 1]?.[2] || '';
  const avisos = [
    a > 0 && !/[.?!…:;,»"]$/.test(previa) && palabras[a][0] - (palabras[a - 1]?.[1] || 0) < 0.3 ? 'empieza a mitad de frase: comprueba que sigue siendo verdad' : null,
    riesgoMeta(texto),
  ].filter(Boolean);
  return { tramo: [a, b], trozos, duracion: +dura.toFixed(2), tiempos: [palabras[a][0], palabras[b][1]], texto, aviso: avisos.join(' · ') || null };
}

// Un gancho hecho con uno o varios trozos de la transcripción (se montan seguidos, en el orden en que se eligen)
export function validarTramos(lista, palabras, { min = 0.5, max = GANCHO.maxAjuste } = {}) {
  const ts = (Array.isArray(lista) ? lista : []).filter((t) => Array.isArray(t)).slice(0, 8);
  if (!ts.length) return { error: 'no está en el vídeo' };
  const partes = [];
  for (const t of ts) {
    const r = validarApertura(t, palabras, { min: 0, max: Infinity, estricto: false });
    if (r.error) return ts.length > 1 ? { error: `tiene un trozo que ${r.error}` } : r;
    partes.push(r);
  }
  for (let i = 0; i < partes.length; i++) for (let j = i + 1; j < partes.length; j++) {
    const [x, y] = [partes[i].tramo, partes[j].tramo];
    if (x[0] <= y[1] && y[0] <= x[1]) return { error: 'tiene trozos que se pisan' };
  }
  const trozos = partes.flatMap((r) => r.trozos);
  const dura = trozos.reduce((s, [x, y]) => s + (y - x), 0);
  if (dura < min) return { error: `dura menos de ${min} segundos` };
  if (dura > max) return { error: `dura ${dura.toFixed(1)} s (como mucho ${Math.round(max)})` };
  const texto = partes.map((r) => r.texto).join(' … ');
  const avisos = [partes[0].aviso && /mitad de frase/.test(partes[0].aviso) ? 'empieza a mitad de frase: comprueba que sigue siendo verdad' : null, riesgoMeta(texto)].filter(Boolean);
  return {
    tramo: [Math.min(...partes.map((r) => r.tramo[0])), Math.max(...partes.map((r) => r.tramo[1]))],
    tramos: partes.map((r) => r.tramo),
    trozos,
    huecos: partes.map((r) => [r.trozos[0][0], r.trozos[r.trozos.length - 1][1]]),
    duracion: +dura.toFixed(2),
    tiempos: [partes[0].tiempos[0], partes[partes.length - 1].tiempos[1]],
    texto,
    aviso: avisos.join(' · ') || null,
  };
}

export function validarVariantes(respuesta, palabras, duracion, { apertura = false, minimo = 2 } = {}) {
  const texto = String(respuesta || '');
  let d = null;
  try { d = JSON.parse(texto.slice(texto.indexOf('{'), texto.lastIndexOf('}') + 1)); } catch { /* abajo */ }
  if (!Array.isArray(d?.variantes)) throw new MotorError('JARVIS no ha devuelto los títulos en el formato esperado. Vuelve a probar.');
  const n = palabras.length;
  const numeros = new Set((textoDe(palabras, 0, n - 1).match(/\d+(?:[.,]\d+)?/g) || []).map((x) => x.replace(',', '.')));
  const inicio = apertura ? validarInicio(d?.empieza_en, palabras, duracion) : null;
  // Un gancho no puede ser de lo primero que se oye después de él (ni del arranque que se quita)
  const frs = frases(palabras).filter((f) => !inicio || f.inicio >= inicio.tiempo);
  const base = inicio ? inicio.tiempo : 0;
  const desde = Math.max(base + 5, frs[0]?.fin || base);
  const variantes = d.variantes.map((v) => {
    let ap = null;
    if (apertura) {
      ap = validarApertura(v?.apertura, palabras, { desde, inicio: inicio?.palabra || 0 });
      if (!ap.error) {
        const montaje = MONTAJES[v?.montaje] ? v.montaje : 'avance';
        ap = { ...ap, montaje, quitar: Boolean(v?.quitar), concreto: sinParentesis(v?.concreto).slice(0, 120) || null, encaje: sinParentesis(v?.encaje).slice(0, 240) || null };
      }
    }
    return { titulo: sinParentesis(String(v?.titulo || '').replace(/\\n/g, '\n')).slice(0, 90), gancho: sinParentesis(v?.gancho).slice(0, 300), apertura: ap };
  }).filter((v) => v.titulo && v.gancho).slice(0, 10);
  if (variantes.length < minimo) throw new MotorError('JARVIS no ha sacado suficientes títulos. Vuelve a probar.');
  const sinApertura = variantes.map((v, i) => (v.apertura?.error ? `T${i + 1}: ${v.apertura.error}` : null)).filter(Boolean);
  const meta = variantes.map((v, i) => (riesgoMeta(v.titulo) || riesgoMeta(v.gancho) ? `T${i + 1}` : null)).filter(Boolean);
  let cita = null;
  const ci = Array.isArray(d?.cita) ? [Math.round(Number(d.cita[0])), Math.round(Number(d.cita[1]))] : null;
  if (ci && ci[0] >= 0 && ci[1] < n && ci[0] <= ci[1] && ci[1] - ci[0] <= 60) cita = textoDe(palabras, ci[0], ci[1]).replace(/^[«"“]+|[»"”]+$/g, '');
  const inventados = [...new Set(variantes.flatMap((v) => (v.gancho.match(/\d+(?:[.,]\d+)?/g) || []).map((x) => x.replace(',', '.'))).filter((x) => !numeros.has(x)))];
  const fin = Number(duracion) || palabras[n - 1]?.[1] || 0;
  return {
    id: 1,
    tipo: 'entero',
    idea: sinParentesis(d?.idea).slice(0, 200),
    tramos: [[0, n - 1]],
    trozos: null,
    duracion: +fin.toFixed(1),
    tiempos: [[0, fin]],
    titulos: variantes.map((v) => v.titulo),
    ganchos: variantes.map((v) => v.gancho),
    gancho: variantes[0].gancho,
    aperturas: apertura ? variantes.map((v) => (v.apertura && !v.apertura.error ? v.apertura : null)) : null,
    elegidos: [], // los títulos que se montan (1, 2…): los marcas tú
    inicio,
    cita,
    aviso: [
      inventados.length ? `Algún gancho tiene un dato que no está en el vídeo (${inventados.join(', ')}): revísalo.` : null,
      !cita ? 'Falta la cita literal: escríbela en el caption.' : null,
      meta.length ? `Revisa ${meta.join(', ')}: puede ser «tú + condición personal», que Meta no acepta.` : null,
      sinApertura.length ? `Sin gancho propio (empiezan directamente en el vídeo): ${sinApertura.join(' · ')}.` : null,
    ].filter(Boolean).join(' ') || null,
  };
}

export function promptCaptions({ base, transcripcion, n }) {
  return `Escribe ${n} captions distintos para ${n} versiones del mismo reel de Instagram (se publican como reels de prueba, cada una a gente distinta).
Parte de este caption y mantén su llamada a la acción tal cual (la palabra que hay que comentar no cambia):

${base}

Lo que se dice en el vídeo:
${transcripcion.slice(0, 6000)}

Cambia el arranque y el enfoque en cada uno (un dato, una pregunta, un error común, un resultado, un contraste). Solo datos que se digan en el vídeo, nada inventado y sin textos entre paréntesis. Español de España, cercano.
Responde SOLO con un JSON: {"captions":["…","…"]}`;
}
// El caption de cada vídeo: UNA frase, como la primera línea de un caption, distinta en cada vídeo y distinta de las que ya
// hay (evitar). El cierre se añade después, igual en todos.
export function promptCaptionTitulos({ titulos, transcripcion, quien = '', evitar = [] }) {
  const n = titulos.length;
  return `Escribe el caption de Instagram de ${n === 1 ? 'un reel' : `${n} versiones del mismo reel`}${quien ? ` de ${quien}` : ''}. El vídeo es el mismo; cada versión lleva encima un título distinto y su caption tiene que ir con ese título.

${titulos.map((t, i) => `Título ${i + 1}: ${String(t).replace(/\s*\n\s*/g, ' ')}`).join('\n')}

Lo que se dice en el vídeo:
${String(transcripcion).slice(0, 8000)}
${evitar.length ? `\nEstos captions ya están en otras versiones: el tuyo no puede parecerse a ninguno (ni en la frase ni en el dato con el que arranca):\n${evitar.slice(0, 40).map((x) => `- ${String(x).replace(/\s+/g, ' ').slice(0, 200)}`).join('\n')}\n` : ''}
Cada caption:
- Es UNA SOLA FRASE (como mucho 25 palabras): la primera línea que engancha, con un dato concreto que se dice en el vídeo y el mismo ángulo que su título, sin repetir el título palabra por palabra.
- ${n > 1 ? 'Todos distintos entre sí: otra idea, otro dato u otro arranque en cada uno. Nunca dos iguales ni casi iguales.' : 'Distinto de los que ya están.'}
- Nada inventado. Español de España, cercano. Sin hashtags, sin emojis al principio, sin textos entre paréntesis, sin llamada a la acción ni despedida (el cierre se añade solo).

Responde SOLO con un JSON: {"captions":["…"]} (${n}, en el mismo orden que los títulos).`;
}
export function leerCaptions(respuesta, n) {
  const t = String(respuesta || '');
  try {
    const d = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1));
    const l = (d.captions || []).map((c) => sinParentesis(String(c || '')).slice(0, 2200)).filter(Boolean);
    return l.length >= n ? l.slice(0, n) : null;
  } catch { return null; }
}

// ---------- El título: una imagen 1080×1920 transparente con el bloque blanco ----------

const DIR_FUENTES = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'fuentes');
export const rutaFuente = (id) => path.join(DIR_FUENTES, fuenteDe(id).archivo);
export { TITULO, SUBTITULOS, trozosSubtitulos };

const ATADAS = new Set(['el', 'la', 'los', 'las', 'lo', 'un', 'una', 'de', 'del', 'al', 'a', 'en', 'y', 'o', 'que', 'por', 'con', 'para', 'sin', 'tu', 'tus', 'mi', 'mis', 'su', 'sus', 'se', 'te', 'me', 'no', 'es']);
// Una o dos líneas: las que vengan con \n o, si es largo, partido por el espacio más equilibrado
export function lineasTitulo(t, { max = 22 } = {}) {
  const partes = sinParentesis(String(t || '').replace(/\\n/g, '\n')).split(/\s*\n\s*/).map((s) => s.trim()).filter(Boolean);
  if (partes.length >= 2) return [partes[0], partes.slice(1).join(' ')];
  const s = partes[0] || '';
  if (s.length <= max) return [s];
  const pals = s.split(' ');
  let mejor = null;
  for (let k = 1; k < pals.length; k++) {
    const l = [pals.slice(0, k).join(' '), pals.slice(k).join(' ')];
    // Equilibradas, sin dejar al final de la primera una palabra que va con la siguiente («el», «de», «que»…)
    const d = Math.max(l[0].length, l[1].length) + (ATADAS.has(normalPalabra(pals[k - 1])) ? 8 : 0) + (/^[%€$]/.test(pals[k]) ? 8 : 0);
    if (!mejor || d < mejor.d) mejor = { d, l };
  }
  return mejor ? mejor.l : [s];
}

// ---------- Los subtítulos (opcionales): frases cortas de lo que se dice, abajo, en blanco con borde negro ----------

// La lista para ffmpeg (concat): cada frase con su imagen el tiempo que dura y una imagen vacía en los huecos
export function listaSubtitulos(trozos, { vacia, imagenes, total }) {
  const l = ['ffconcat version 1.0'];
  let t = 0;
  const poner = (f, d) => { if (d > 0.001) l.push(`file '${f.replace(/'/g, "'\\''")}'`, `duration ${d.toFixed(3)}`); };
  trozos.forEach((x, i) => {
    if (x.ini > t) poner(vacia, x.ini - t);
    const ini = Math.max(t, x.ini);
    poner(imagenes[i], x.fin - ini);
    t = Math.max(t, x.fin);
  });
  poner(vacia, Math.max(0.5, (Number(total) || t) - t + 0.5));
  l.push(`file '${vacia.replace(/'/g, "'\\''")}'`);
  return `${l.join('\n')}\n`;
}

// Dibuja los títulos y los subtítulos con el navegador que JARVIS ya usa para los diseños (el ffmpeg de JARVIS no trae
// texto). Las páginas son las mismas que enseña la vista previa del dashboard (web/src/lib/estiloReel.js).
export function createTitulador({ lanzar = lanzarNavegador, log = () => {} } = {}) {
  let nav = null;
  const fuentes = new Map();
  const src = (id) => {
    const f = fuenteDe(id);
    if (!fuentes.has(f.id)) fuentes.set(f.id, srcDatos(f, readFileSync(rutaFuente(f.id)).toString('base64')));
    return fuentes.get(f.id);
  };
  const pagina = async () => { nav ||= await lanzar({ log }); return nav.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 }); };
  // estilo: el del proyecto (fuente, colores, caja, posición y tamaño); y: atajo para cambiar solo la altura
  async function dibujar({ texto, estilo = {}, y, salida }) {
    const e = estiloTitulo({ ...estilo, ...(y ? { y } : {}) });
    const pg = await pagina();
    try {
      await pg.setContent(htmlTitulo({ texto: sinParentesis(limpiarTitulo(texto)), estilo: e, src: src(e.fuente) }));
      await pg.waitForFunction(() => window.__titulo, null, { timeout: 20_000 });
      const m = await pg.evaluate(() => window.__titulo);
      await pg.screenshot({ path: salida, omitBackground: true });
      return m;
    } finally { await pg.close().catch(() => {}); }
  }
  // Una imagen por cuadro (y una vacía para los huecos), con la misma página para ir rápido. Si no hay cuadros, una por
  // frase de los trozos.
  async function subtitulos({ cuadros, trozos, estilo = {}, dir }) {
    const e = estiloSubs(estilo);
    const lista = cuadros || cuadrosSubtitulos(trozos || [], 'fija');
    const pg = await pagina();
    try {
      const foto = async (cuadro, salida) => {
        await pg.setContent(htmlSubtitulo({ cuadro, estilo: e, src: src(e.fuente) }));
        await pg.waitForFunction(() => window.__listo, null, { timeout: 20_000 });
        await pg.screenshot({ path: salida, omitBackground: true });
        return salida;
      };
      const vacia = await foto(null, path.join(dir, 'sub-vacia.png'));
      const imagenes = [];
      for (const [i, x] of lista.entries()) imagenes.push(await foto(x, path.join(dir, `sub-${String(i).padStart(4, '0')}.png`)));
      return { vacia, imagenes, cuadros: lista };
    } finally { await pg.close().catch(() => {}); }
  }
  const cerrar = async () => { const n = nav; nav = null; await n?.close().catch(() => {}); };
  return { dibujar, subtitulos, cerrar };
}

// ---------- ffmpeg ----------

export const ENCUADRES = [
  { id: 'llenar', nombre: 'Talking head', ayuda: 'Tú a pantalla completa (si grabaste en horizontal, se recorta al centro).' },
  { id: 'doble', nombre: 'Doble pantalla', ayuda: 'Arriba un vídeo (tu pantalla, un b-roll) y abajo tú.' },
  { id: 'ajustar', nombre: 'Horizontal', ayuda: 'El vídeo entero, sin recortar, sobre un fondo del color que quieras (negro de serie) o difuminado.' },
];
const AUDIO = 'aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo';
const FUNDIDO = 0.012; // fundido de audio muy corto en cada empalme (sin chasquidos)
const fundidos = (d) => (d > FUNDIDO * 3 ? `,afade=t=in:st=0:d=${FUNDIDO},afade=t=out:st=${(d - FUNDIDO).toFixed(3)}:d=${FUNDIDO}` : '');

// El fondo del vídeo horizontal: un color (#rrggbb, negro de serie) o 'difuminado' (el propio vídeo desenfocado)
export const FONDO_HORIZONTAL = '#000000';
export const fondoValido = (f) => (f === 'difuminado' || /^#[0-9a-f]{6}$/i.test(String(f || '')) ? (f === 'difuminado' ? f : String(f).toLowerCase()) : null);

// Una entrada al tamaño de su sitio: llenar (recorta), ajustar (entero sobre un fondo de color o difuminado)
function normalizar(e, n, { ancho, alto, modo, fondo = FONDO_HORIZONTAL }) {
  if (modo === 'ajustar' && fondo !== 'difuminado') {
    const color = (fondoValido(fondo) || FONDO_HORIZONTAL).replace('#', '0x');
    return `[${e}:v]scale=${ancho}:${alto}:force_original_aspect_ratio=decrease,pad=${ancho}:${alto}:(ow-iw)/2:(oh-ih)/2:color=${color},setsar=1,fps=30,format=yuv420p`;
  }
  if (modo === 'ajustar') {
    return `[${e}:v]split[${n}f][${n}p];[${n}f]scale=${ancho}:${alto}:force_original_aspect_ratio=increase,crop=${ancho}:${alto},boxblur=20:2[${n}b];`
      + `[${n}p]scale=${ancho}:${alto}:force_original_aspect_ratio=decrease[${n}c];[${n}b][${n}c]overlay=(W-w)/2:(H-h)/2,setsar=1,fps=30,format=yuv420p`;
  }
  return `[${e}:v]scale=${ancho}:${alto}:force_original_aspect_ratio=increase,crop=${ancho}:${alto},setsar=1,fps=30,format=yuv420p`;
}

// Variar cada versión (en pruebas): para los reels de prueba, que cada versión no sea el mismo vídeo con otro texto
// encima. La 1.ª versión (k = 0) sale tal cual; las demás, cada una con su zoom y encuadre, su color, su ritmo, sus
// subtítulos un poco más arriba o abajo y, si subiste pistas, su música de fondo (por debajo de la voz). Los pasos de
// cada lista son primos entre sí, así que las combinaciones no se repiten en mucho tiempo.
const V_ZOOM = [1.06, 1.1, 1.04, 1.08, 1.12];
const V_ENCUADRE = [[0.5, 0.5], [0.25, 0.35], [0.75, 0.4], [0.5, 0.2], [0.35, 0.65], [0.65, 0.6], [0.5, 0.8]];
const V_RITMO = [1.03, 1.05, 1.02, 1.04, 1.06];
const V_COLOR = [
  { brillo: 0.02, contraste: 1.04, saturacion: 1.1, tono: 0 },
  { brillo: -0.015, contraste: 1.07, saturacion: 0.92, tono: 3 },
  { brillo: 0.01, contraste: 0.97, saturacion: 1.14, tono: -3 },
  { brillo: 0.03, contraste: 1.02, saturacion: 1, tono: 2 },
  { brillo: -0.02, contraste: 1.09, saturacion: 1.05, tono: -2 },
];
const V_SUBS = [-70, 50, -35, 80, -100, 25];
export const VOLUMEN_MUSICA = 0.12;
export function variacion(k, { pistas = [] } = {}) {
  if (!(Number(k) > 0)) return null;
  const i = Number(k) - 1;
  const [fx, fy] = V_ENCUADRE[i % V_ENCUADRE.length];
  return {
    zoom: V_ZOOM[i % V_ZOOM.length], fx, fy,
    ...V_COLOR[(i * 3) % V_COLOR.length],
    ritmo: V_RITMO[(i * 2) % V_RITMO.length],
    subY: V_SUBS[i % V_SUBS.length],
    musica: pistas.length ? pistas[i % pistas.length] : null,
  };
}
// «Zoom 108 % · ritmo 1,04× · color 3 · música: pista.mp3»: lo que se ve en cada vídeo para saber qué lleva
export function etiquetaVariacion(x) {
  if (!x) return null;
  const n = (v, d = 2) => String(+v.toFixed(d)).replace('.', ',');
  return [`Zoom ${Math.round(x.zoom * 100)} %`, `ritmo ${n(x.ritmo)}×`, `color ${V_COLOR.findIndex((c) => c.tono === x.tono && c.brillo === x.brillo) + 1}`, x.musica ? `música: ${x.musica.nombre || 'pista'}` : null].filter(Boolean).join(' · ');
}

// partes: [{ ruta, audio, duracion, trozos: [[ini, fin], …] | null (entera) }, …] en orden (el hook, el cuerpo…).
// encuadre: llenar | doble | ajustar; arriba: { ruta } (doble pantalla); titulo: PNG 1080×1920 transparente encima.
// subtitulos: la lista concat de listaSubtitulos (PNG 1080×1920 transparentes con su duración)
// variar: lo de variacion() (zoom, encuadre, color y ritmo van al vídeo antes de los textos, que no se mueven; la música
// va por debajo de la voz). Los subtítulos ya vienen al ritmo nuevo.
export function argsRender({ partes, salida, encuadre = 'llenar', fondo = FONDO_HORIZONTAL, arriba = null, titulo = null, subtitulos = null, variar = null }) {
  if (encuadre === 'doble' && !arriba) throw new MotorError('Para la doble pantalla falta el vídeo de arriba');
  const tam = encuadre === 'doble' ? { ancho: 1080, alto: 960, modo: 'llenar' } : { ancho: 1080, alto: 1920, modo: encuadre, fondo };
  const entradas = [];
  const filtros = [];
  const pegar = [];
  partes.forEach((p, e) => {
    entradas.push('-i', p.ruta);
    if (Array.isArray(p.trozos) && !p.trozos.length) throw new MotorError('Hay un trozo de vídeo vacío');
    const trozos = p.trozos ? p.trozos : null;
    const k = trozos ? trozos.length : 1;
    const salidasV = Array.from({ length: k }, (_, i) => `[p${e}v${i}]`);
    filtros.push(`${normalizar(e, `n${e}`, tam)}${k > 1 ? `,split=${k}${salidasV.join('')}` : salidasV[0]}`);
    if (p.audio) filtros.push(`[${e}:a]${AUDIO}${k > 1 ? `,asplit=${k}${salidasV.map((_, i) => `[p${e}a${i}]`).join('')}` : `[p${e}a0]`}`);
    for (let i = 0; i < k; i++) {
      const [a, b] = trozos ? trozos[i] : [0, Number(p.duracion) || 0];
      const d = b - a;
      filtros.push(trozos ? `[p${e}v${i}]trim=start=${a}:end=${b},setpts=PTS-STARTPTS[v${e}_${i}]` : `[p${e}v${i}]setpts=PTS-STARTPTS[v${e}_${i}]`);
      if (p.audio) filtros.push(`[p${e}a${i}]${trozos ? `atrim=start=${a}:end=${b},` : ''}asetpts=PTS-STARTPTS${d > 0 ? fundidos(d) : ''}[a${e}_${i}]`);
      else filtros.push(`anullsrc=r=48000:cl=stereo,atrim=0:${Math.max(0.05, d || 1).toFixed(3)}[a${e}_${i}]`);
      pegar.push(`[v${e}_${i}][a${e}_${i}]`);
    }
  });
  filtros.push(`${pegar.join('')}concat=n=${pegar.length}:v=1:a=1[vc][a]`);
  let v = '[vc]';
  let e = partes.length;
  if (encuadre === 'doble') {
    entradas.push('-stream_loop', '-1', '-i', arriba.ruta);
    filtros.push(`[${e}:v]scale=1080:960:force_original_aspect_ratio=increase,crop=1080:960,setsar=1,fps=30,format=yuv420p[arr];[arr]${v}vstack=inputs=2:shortest=1[vd]`);
    v = '[vd]';
    e++;
  }
  let a = '[a]';
  if (variar) {
    const par = (x) => Math.round(x / 2) * 2;
    const zw = par(1080 * variar.zoom);
    const zh = par(1920 * variar.zoom);
    const r = Number(variar.ritmo) || 1;
    filtros.push(`${v}scale=${zw}:${zh},crop=1080:1920:${Math.round((zw - 1080) * variar.fx)}:${Math.round((zh - 1920) * variar.fy)},`
      + `eq=brightness=${variar.brillo}:contrast=${variar.contraste}:saturation=${variar.saturacion},hue=h=${variar.tono}`
      + `${r !== 1 ? `,setpts=PTS/${r}` : ''},setsar=1,format=yuv420p[vv]`);
    v = '[vv]';
    if (r !== 1) { filtros.push(`${a}atempo=${r}[ar]`); a = '[ar]'; }
    if (variar.musica) {
      entradas.push('-stream_loop', '-1', '-i', variar.musica.ruta);
      filtros.push(`[${e}:a]${AUDIO},volume=${VOLUMEN_MUSICA}[mus];${a}[mus]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[am]`);
      a = '[am]';
      e++;
    }
  }
  if (subtitulos) {
    entradas.push('-f', 'concat', '-safe', '0', '-i', subtitulos);
    filtros.push(`[${e}:v]fps=30,format=rgba[sub];${v}[sub]overlay=0:0:format=auto:eof_action=pass,format=yuv420p[vs]`);
    v = '[vs]';
    e++;
  }
  if (titulo) {
    entradas.push('-i', titulo);
    filtros.push(`${v}[${e}:v]overlay=0:0:format=auto,format=yuv420p[vt]`);
    v = '[vt]';
  }
  return ['-v', 'error', '-y', ...entradas, '-filter_complex', filtros.join(';'), '-map', v, '-map', a,
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-profile:v', 'high', '-pix_fmt', 'yuv420p', '-r', '30',
    '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', '-shortest', salida];
}

function correr(bin, args, ejecutar, { conSalida = false, limite = 30 * 60_000 } = {}) {
  return new Promise((ok, mal) => {
    const p = ejecutar(bin, args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
    let err = '';
    p.stderr?.on('data', (d) => { if (err.length < 40000) err += d; });
    const t = setTimeout(() => p.kill('SIGKILL'), limite);
    p.on('error', (e) => { clearTimeout(t); mal(new MotorError(e.code === 'ENOENT' ? 'No encuentro ffmpeg: ejecuta  npm install  en la carpeta de JARVIS' : e.message)); });
    p.on('close', (c) => { clearTimeout(t); if (c === 0 || conSalida) ok(err); else mal(new MotorError(`ffmpeg no ha podido montar el vídeo: ${err.trim().split('\n').slice(-2).join(' ').slice(0, 240)}`)); });
  });
}

// ---------- La cola ----------

const sumarDias = (dia, n) => { const d = new Date(`${dia}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export const LIMITE_IG_DIA = 50; // lo que Instagram deja publicar en 24 h por la API
export const HORAS_POR_DEFECTO = ['10:00', '13:00', '17:00', '20:00', '22:00'];

// Reparte las pendientes desde el día `desde`: como mucho porDia al día, en las horas dadas, sin pisar las horas ya
// ocupadas (ocupados: Map fecha → Set de horas)
export function planCola({ pendientes, ocupados = new Map(), desde, porDia, horas }) {
  const slots = [...new Set((horas || []).filter((h) => /^\d{2}:\d{2}$/.test(h)))].sort().slice(0, Math.max(1, porDia));
  if (!slots.length) throw new MotorError('Pon al menos una hora para publicar.');
  const plan = [];
  let dia = desde;
  for (let i = 0, guarda = 0; i < pendientes.length && guarda < 3660; guarda++) {
    const usadas = ocupados.get(dia) || new Set();
    for (const h of slots) {
      if (i >= pendientes.length) break;
      if (usadas.has(h)) continue;
      plan.push({ id: pendientes[i++], fecha: dia, hora: h });
    }
    dia = sumarDias(dia, 1);
  }
  return plan;
}


// ---------- El motor ----------

const COLUMNAS_PROYECTO = ['limpieza TEXT', 'fondo TEXT', 'modo TEXT', 'encuadre TEXT', 'arriba TEXT', 'palabras TEXT', 'clips TEXT', 'numero INTEGER', 'caption_variado INTEGER', 'titulo_y INTEGER', 'indicaciones TEXT', 'entero INTEGER', 'variantes INTEGER', 'apertura INTEGER', 'subtitulos INTEGER', 'titulo_estilo TEXT', 'sub_estilo TEXT', 'n_ganchos INTEGER', 'n_titulos INTEGER', 'titulos_mismos INTEGER', 'variar INTEGER', 'musica TEXT'];
const COLUMNAS_VERSION = ['clip INTEGER', 'titulo INTEGER', 'nombre TEXT', 'caption TEXT', 'revision TEXT', 'receta TEXT', 'destino TEXT', 'variar INTEGER'];

// Lo que se quita del vídeo entero: palabras (por su número) y, si quieres, los silencios de más de `pausa` segundos
export function limpiezaValida(l, nPalabras = Infinity) {
  const o = l && typeof l === 'object' ? l : {};
  const quitadas = [...new Set((Array.isArray(o.quitadas) ? o.quitadas : []).map(Number).filter((i) => Number.isInteger(i) && i >= 0 && i < nPalabras))].sort((a, b) => a - b);
  const pausa = Math.min(3, Math.max(0.2, Number(o.pausa) || LIMPIEZA.pausa));
  return { quitadas, silencios: Boolean(o.silencios), pausa: +pausa.toFixed(2) };
}

export function createMotor({ db, jarvis, archivos, publicadorIg = null, rotacion = null, env = process.env, ff = rutaFfmpeg, ejecutar = spawn, transcribirImpl = sttTranscribir, redactar = null, titulador = null, dirRevision = null, ahora = () => Date.now(), alCambiar = () => {}, log = () => {} }) {
  // Las transcripciones ya hechas, por la huella del vídeo (el mismo vídeo con otro nombre o subido otra vez también vale)
  db.exec(`CREATE TABLE IF NOT EXISTS motor_transcripciones (
    huella TEXT PRIMARY KEY,
    palabras TEXT NOT NULL,
    creado TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  )`);
  db.exec(`CREATE TABLE IF NOT EXISTS motor_proyectos (
    id INTEGER PRIMARY KEY,
    nombre TEXT NOT NULL,
    creado TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    bruto TEXT,
    frases TEXT,
    cta TEXT,
    cuerpos TEXT,
    hooks TEXT,
    caption TEXT,
    estado TEXT NOT NULL DEFAULT 'nuevo',
    error TEXT
  );
  CREATE TABLE IF NOT EXISTS motor_versiones (
    id INTEGER PRIMARY KEY,
    proyecto_id INTEGER NOT NULL,
    hook INTEGER NOT NULL,
    cuerpo TEXT NOT NULL,
    pieza_id INTEGER,
    estado TEXT NOT NULL DEFAULT 'pendiente',
    error TEXT,
    creado TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  )`);
  for (const c of COLUMNAS_PROYECTO) { try { db.exec(`ALTER TABLE motor_proyectos ADD COLUMN ${c}`); } catch { /* ya está */ } }
  for (const c of COLUMNAS_VERSION) { try { db.exec(`ALTER TABLE motor_versiones ADD COLUMN ${c}`); } catch { /* ya está */ } }
  const aj = ajustes(db);
  const tit = titulador || createTitulador({ log });
  const json = (v, d) => { try { return v ? JSON.parse(v) : d; } catch { return d; } };
  const leer = (id) => {
    const p = db.prepare('SELECT * FROM motor_proyectos WHERE id = ?').get(Number(id));
    if (!p) throw new MotorError('Ese proyecto del motor ya no existe');
    return migrarEntero({
      ...p,
      modo: p.modo === 'cortes' ? 'cortes' : 'hooks',
      encuadre: ENCUADRES.some((e) => e.id === p.encuadre) ? p.encuadre : 'llenar',
      fondo: fondoValido(p.fondo) || FONDO_HORIZONTAL,
      arriba: json(p.arriba, null),
      bruto: json(p.bruto, null),
      frases: json(p.frases, []),
      palabras: json(p.palabras, []),
      limpieza: limpiezaValida(json(p.limpieza, null), json(p.palabras, []).length),
      clips: json(p.clips, []),
      cta: json(p.cta, []),
      cuerpos: json(p.cuerpos, CUERPOS.map((c) => c.id)),
      hooks: json(p.hooks, []),
      caption_variado: Boolean(p.caption_variado),
      entero: Boolean(p.entero),
      apertura: Boolean(p.apertura),
      subtitulos: Boolean(p.subtitulos),
      variar: Boolean(p.variar),
      musica: json(p.musica, []),
      variantes: Math.min(10, Math.max(2, Number(p.variantes) || 10)),
      n_ganchos: Math.min(6, Math.max(1, Number(p.n_ganchos) || 1)), // cuántas entradas distintas: la 1.ª siempre sin gancho
      // El estilo del título y de los subtítulos: el del proyecto o, si aún no tiene, el último que usaste
      titulo_estilo: estiloTitulo(json(p.titulo_estilo, null) || { ...aj.leer('motor_estilo_titulo', {}), ...(p.titulo_y ? { y: p.titulo_y } : {}) }),
      sub_estilo: estiloSubs(json(p.sub_estilo, null) || aj.leer('motor_estilo_subs', {})),
      n_titulos: Math.min(10, Math.max(1, Number(p.n_titulos) || 3)), // cuántos títulos escribe JARVIS por gancho
      titulos_mismos: p.titulos_mismos === null || p.titulos_mismos === undefined ? true : Boolean(p.titulos_mismos), // ¿los mismos títulos en cada gancho?
    });
  };
  // El vídeo entero guarda una lista de títulos por cada entrada (0 = sin gancho, 1… cada gancho): cada título de la
  // lista es un vídeo. Las grabaciones de antes (una lista común con casillas) se pasan a este modelo una vez.
  function migrarEntero(p) {
    const c = p.entero ? p.clips[0] : null;
    if (!c || c.tipo !== 'entero' || Array.isArray(c.listas)) return p;
    const titulos = c.titulos || [];
    const item = (k) => ({ t: titulos[k - 1], linea: c.ganchos?.[k - 1] || c.gancho || '', cap: c.textos?.[k - 1] || '' });
    const base = (c.elegidos?.length ? c.elegidos : titulos.map((_, i) => i + 1)).filter((k) => titulos[k - 1]);
    const ordenes = [base, ...(c.ganchosVid || []).map((_, i) => (c.elegidosG?.[i]?.length ? c.elegidosG[i] : base))];
    for (const v of rows(db.prepare('SELECT * FROM motor_versiones WHERE proyecto_id = ? AND clip = ?'), p.id, c.id)) {
      const g = v.hook > 0 ? v.hook : 0;
      if (!ordenes[g]) continue;
      let i = ordenes[g].indexOf(v.titulo);
      if (i < 0 && titulos[v.titulo - 1]) { ordenes[g] = [...ordenes[g], v.titulo]; i = ordenes[g].length - 1; }
      if (i >= 0) db.prepare('UPDATE motor_versiones SET titulo = ?, nombre = ? WHERE id = ?').run(i + 1, nombreCorte(p, { hook: g, titulo: i + 1 }), v.id);
    }
    const { elegidos, elegidosG, textos, ...resto } = c;
    const nc = { ...resto, listas: ordenes.map((o) => o.map(item)) };
    const clips = [nc, ...p.clips.slice(1)];
    guardar(p.id, { clips });
    return { ...p, clips };
  }
  const guardar = (id, campos) => {
    const set = Object.fromEntries(Object.entries(campos).map(([k, v]) => [k, v !== null && typeof v === 'object' ? JSON.stringify(v) : typeof v === 'boolean' ? Number(v) : v]));
    const k = Object.keys(set);
    if (k.length) db.prepare(`UPDATE motor_proyectos SET ${k.map((x) => `${x} = ?`).join(', ')} WHERE id = ?`).run(...k.map((x) => set[x] ?? null), Number(id));
  };
  const piezaDe = (id) => { try { return id ? jarvis.leerPieza(id) : null; } catch { return null; } };
  // Huella de un vídeo: su tamaño y su primer y último mega (no hace falta leerlo entero)
  function huellaDe(a) {
    try {
      const ruta = archivos.ruta(a.path);
      const { size } = statSync(ruta);
      const fd = openSync(ruta, 'r');
      try {
        const n = Math.min(size, 1 << 20);
        const ini = Buffer.alloc(n);
        const fin = Buffer.alloc(n);
        readSync(fd, ini, 0, n, 0);
        readSync(fd, fin, 0, n, Math.max(0, size - n));
        return createHash('sha1').update(String(size)).update(ini).update(fin).digest('hex');
      } finally { closeSync(fd); }
    } catch { return null; }
  }
  function apuntarTranscripcion(a, palabras) {
    const h = huellaDe(a);
    if (h && palabras?.length) db.prepare('INSERT INTO motor_transcripciones (huella, palabras) VALUES (?, ?) ON CONFLICT(huella) DO UPDATE SET palabras = excluded.palabras').run(h, JSON.stringify(palabras));
  }
  // Si ese vídeo ya se transcribió (aquí o en otra grabación), sus palabras con su tiempo
  function transcripcionHecha(a) {
    const h = huellaDe(a);
    if (!h) return null;
    const r = db.prepare('SELECT palabras FROM motor_transcripciones WHERE huella = ?').get(h);
    if (r) return json(r.palabras, null);
    // Las grabaciones de antes de guardarlas aparte
    for (const x of rows(db.prepare("SELECT bruto, palabras FROM motor_proyectos WHERE bruto IS NOT NULL AND palabras IS NOT NULL AND palabras NOT IN ('', '[]')"))) {
      const b = json(x.bruto, null);
      const w = json(x.palabras, null);
      if (!b?.path || !w?.length) continue;
      const hb = b.path === a.path ? h : huellaDe(b);
      if (hb) apuntarTranscripcion(b, w);
      if (hb === h) return w;
    }
    return null;
  }
  const archivoValido = (a, que) => {
    if (!a?.path || !archivos.existe(a.path)) throw new MotorError(`No encuentro ${que}: vuelve a subirlo`);
    if (!/^video\//.test(a.mime || '') && !/\.(mp4|mov|m4v|webm)$/i.test(a.path)) throw new MotorError(`${que[0].toUpperCase()}${que.slice(1)} tiene que ser un vídeo`);
    return { path: a.path, url: a.url, nombre: String(a.nombre || '').slice(0, 200), mime: a.mime || 'video/mp4', tamano: a.tamano || null };
  };

  // La firma del caption de los cortes: quién habla y el cierre (presentación + llamada a la acción). Se pone una vez.
  const firma = () => ({ quien: '', cierre: '', ...aj.leer('motor_firma', {}) });
  function ponerFirma(f = {}) {
    aj.guardar('motor_firma', { quien: String(f.quien ?? firma().quien).trim().slice(0, 60), cierre: String(f.cierre ?? firma().cierre).trim().slice(0, 1200) });
    alCambiar();
    return firma();
  }
  // t: el número de título (en el vídeo entero, cada versión lleva su propio gancho)
  // Con caption escrito (a mano o por JARVIS) para esa versión: ese texto y tu cierre; si no, gancho + cita + cierre
  const captionClip = (c, t = 1) => (String(c.textos?.[t - 1] || '').trim() ? [c.textos[t - 1], firma().cierre] : [c.ganchos?.[t - 1] || c.gancho, c.cita ? `«${c.cita}»` : '', firma().cierre]).map((x) => String(x || '').trim()).filter(Boolean).join('\n\n');

  // El caption de un título de una entrada: el que escribiste (o JARVIS) y tu cierre; si no, su frase + la cita + el cierre
  // El caption de un título del vídeo entero: el que escribiste (o JARVIS) o su frase; tu cierre va después
  const baseCaption = (c, it) => String((String(it?.cap || '').trim() ? it.cap : it?.linea || c.gancho) || '').trim();
  // Los títulos cuyo caption falta o repite el de otro (los que escribiste tú nunca se tocan): esos se reescriben
  const pendientesLinea = (c) => {
    const vistos = new Set();
    const items = (c?.listas || []).flatMap((l, g) => l.map((x, i) => ({ g, k: i + 1, t: x.t, cap: String(x.cap || '').trim(), linea: String(x.linea || '').trim() })));
    for (const x of items) if (x.cap) vistos.add(normalPalabra(x.cap));
    const pend = [];
    for (const x of items) {
      if (x.cap) continue;
      const n = normalPalabra(x.linea);
      if (!n || vistos.has(n)) pend.push(x); else vistos.add(n);
    }
    return { pend, evitar: items.filter((x) => !pend.includes(x)).map((x) => x.cap || x.linea).filter(Boolean) };
  };
  const captionDe = (c, g, k) => [baseCaption(c, c.listas?.[g]?.[k - 1]), firma().cierre].map((x) => String(x || '').trim()).filter(Boolean).join('\n\n');
  const nuevoEntero = (p) => {
    const fin = p.palabras.length ? p.palabras[p.palabras.length - 1][1] : 0;
    return { id: 1, tipo: 'entero', idea: '', tramos: [[0, Math.max(0, p.palabras.length - 1)]], trozos: null, duracion: +fin.toFixed(1), tiempos: [[0, fin]], titulos: [], ganchos: [], gancho: '', listas: [[]], inicio: null, cita: null, aviso: null };
  };
  const textoTitulo = (t) => sinParentesis(String(t || '').replace(/\\n/g, '\n')).slice(0, 90).trim();

  // ---------- Proyectos ----------
  function crear({ nombre, modo } = {}) {
    const n = String(nombre || '').trim().slice(0, 60) || `Grabación ${new Date(ahora()).toLocaleDateString('es-ES')}`;
    const { lastInsertRowid } = db.prepare('INSERT INTO motor_proyectos (nombre, cuerpos, modo, entero) VALUES (?, ?, ?, ?)').run(n, JSON.stringify(CUERPOS.map((c) => c.id)), modo === 'cortes' ? 'cortes' : 'hooks', modo === 'cortes' ? 1 : 0);
    alCambiar();
    return proyecto(lastInsertRowid);
  }
  function actualizar(id, cambios = {}) {
    const p = leer(id);
    const set = {};
    if ('nombre' in cambios) set.nombre = String(cambios.nombre || '').trim().slice(0, 60) || p.nombre;
    if ('modo' in cambios) { set.modo = cambios.modo === 'cortes' ? 'cortes' : 'hooks'; if (set.modo === 'cortes' && !p.entero) Object.assign(set, { entero: true, clips: [] }); }
    if ('encuadre' in cambios) {
      if (!ENCUADRES.some((e) => e.id === cambios.encuadre)) throw new MotorError('Tipo de edición no válido');
      set.encuadre = cambios.encuadre;
    }
    if ('fondo' in cambios) {
      const f = fondoValido(cambios.fondo);
      if (!f) throw new MotorError('Elige un color de fondo');
      set.fondo = f;
    }
    if ('arriba' in cambios) set.arriba = cambios.arriba ? archivoValido(cambios.arriba, 'el vídeo de arriba') : null;
    if ('bruto' in cambios) {
      set.bruto = cambios.bruto ? archivoValido(cambios.bruto, 'el vídeo') : null;
      if (set.bruto?.path !== p.bruto?.path) {
        Object.assign(set, { frases: [], palabras: [], limpieza: null, clips: [], cta: [], estado: 'nuevo', error: null });
        // Ya transcrito antes: se reutiliza (no hace falta volver a transcribirlo)
        const w = set.bruto ? transcripcionHecha(set.bruto) : null;
        const frs = w ? frases(w) : [];
        if (frs.length) Object.assign(set, { frases: frs, palabras: w, cta: [frs.length - 1], estado: 'listo' });
      }
    }
    if ('hooks' in cambios) {
      if (!Array.isArray(cambios.hooks)) throw new MotorError('"hooks" debe ser una lista de vídeos');
      if (cambios.hooks.length > 20) throw new MotorError('Como mucho 20 hooks por grabación');
      set.hooks = cambios.hooks.map((h, i) => archivoValido(h, `el hook ${i + 1}`));
    }
    if ('cta' in cambios) set.cta = [...new Set((cambios.cta || []).map(Number).filter((i) => Number.isInteger(i) && i >= 0 && i < p.frases.length))];
    if ('cuerpos' in cambios) set.cuerpos = CUERPOS.map((c) => c.id).filter((c) => (cambios.cuerpos || []).includes(c));
    if ('caption' in cambios) set.caption = String(cambios.caption || '').slice(0, 2200);
    if ('caption_variado' in cambios) set.caption_variado = Boolean(cambios.caption_variado);
    if ('indicaciones' in cambios) set.indicaciones = String(cambios.indicaciones || '').slice(0, 600);
    // La transcripción: quitar palabras o silencios del vídeo y corregir el texto (sale así en los subtítulos)
    if ('limpieza' in cambios) {
      if (!p.palabras.length) throw new MotorError('Primero transcribe el vídeo');
      set.limpieza = limpiezaValida({ ...p.limpieza, ...(cambios.limpieza || {}) }, p.palabras.length);
    }
    if ('textos' in cambios || cambios.restaurarTextos) {
      if (!p.palabras.length) throw new MotorError('Primero transcribe el vídeo');
      const nuevos = cambios.restaurarTextos ? {} : (cambios.textos && typeof cambios.textos === 'object' ? cambios.textos : {});
      const palabras = p.palabras.map((w, i) => {
        const original = w[3] ?? w[2];
        let t = w[2];
        if (cambios.restaurarTextos) t = original;
        else if (Object.prototype.hasOwnProperty.call(nuevos, i)) t = String(nuevos[i] ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
        return t === original ? [w[0], w[1], t] : [w[0], w[1], t, original];
      });
      set.palabras = palabras;
    }
    // Cortes: clips cortados del vídeo, o el vídeo entero con distintos títulos y ganchos
    if ('entero' in cambios && Boolean(cambios.entero) !== p.entero) Object.assign(set, { entero: Boolean(cambios.entero), clips: [] });
    if ('apertura' in cambios) set.apertura = Boolean(cambios.apertura);
    if ('subtitulos' in cambios) set.subtitulos = Boolean(cambios.subtitulos);
    if ('variar' in cambios) set.variar = Boolean(cambios.variar);
    if ('musica' in cambios) {
      const l = Array.isArray(cambios.musica) ? cambios.musica : [];
      if (l.length > 10) throw new MotorError('Como mucho 10 pistas de música');
      set.musica = l.map((a) => {
        if (!a?.path || !archivos.existe(a.path)) throw new MotorError('No encuentro esa pista de música: vuelve a subirla');
        if (!/^(audio|video)\//.test(a.mime || '') && !/\.(mp3|m4a|aac|wav|ogg|mp4|mov|m4v|webm)$/i.test(a.path)) throw new MotorError('La música tiene que ser un audio (mp3, m4a, wav…) o un vídeo');
        return { path: a.path, url: a.url, nombre: String(a.nombre || '').slice(0, 200), mime: a.mime || '' };
      });
    }
    if ('nGanchos' in cambios) {
      const n = Math.round(Number(cambios.nGanchos));
      if (!(n >= 1 && n <= 6)) throw new MotorError('De 1 a 6 entradas (una siempre sin gancho)');
      set.n_ganchos = n;
      if (n > 1) set.apertura = false; // el modo antiguo (un gancho por título) deja paso a ganchos × títulos
    }
    if ('nTitulos' in cambios) {
      const n = Math.round(Number(cambios.nTitulos));
      if (!(n >= 1 && n <= 10)) throw new MotorError('De 1 a 10 títulos');
      set.n_titulos = n;
    }
    if ('titulosMismos' in cambios) set.titulos_mismos = Boolean(cambios.titulosMismos);
    if ('variantes' in cambios) {
      const n = Math.round(Number(cambios.variantes));
      if (!(n >= 2 && n <= 10)) throw new MotorError('Entre 2 y 10 versiones');
      set.variantes = n;
    }
    if ('titulo_y' in cambios) {
      const y = Math.round(Number(cambios.titulo_y));
      if (!(y >= 40 && y <= 1700)) throw new MotorError('La altura del título va de 40 a 1700 px');
      set.titulo_estilo = estiloTitulo({ ...p.titulo_estilo, y });
    }
    // Los estilos se guardan en el proyecto y quedan como los de serie para las grabaciones nuevas
    if (cambios.tituloEstilo && typeof cambios.tituloEstilo === 'object') {
      set.titulo_estilo = estiloTitulo({ ...p.titulo_estilo, ...cambios.tituloEstilo });
      aj.guardar('motor_estilo_titulo', set.titulo_estilo);
    }
    if (cambios.subEstilo && typeof cambios.subEstilo === 'object') {
      set.sub_estilo = estiloSubs({ ...p.sub_estilo, ...cambios.subEstilo });
      aj.guardar('motor_estilo_subs', set.sub_estilo);
    }
    if (set.titulo_estilo) set.titulo_y = set.titulo_estilo.y;
    // Los clips: solo se pueden cambiar los títulos, el gancho y la cita, o quitar clips (los tramos los pone el motor)
    if ('clips' in cambios) {
      if (!Array.isArray(cambios.clips)) throw new MotorError('"clips" debe ser una lista');
      const porId = new Map(p.clips.map((c) => [c.id, c]));
      set.clips = cambios.clips.map((c) => {
        const o = porId.get(c?.id);
        if (!o) throw new MotorError('Ese clip ya no existe: recarga la página');
        const titulos = (Array.isArray(c.titulos) ? c.titulos : o.titulos).map((t) => sinParentesis(String(t || '')).slice(0, 90));
        if (titulos.length !== o.titulos.length || titulos.some((t) => !t)) throw new MotorError(`Cada clip necesita sus ${o.titulos.length} títulos`);
        const ganchos = o.ganchos ? (Array.isArray(c.ganchos) ? c.ganchos : o.ganchos).map((g) => sinParentesis(g).slice(0, 300)) : undefined;
        if (ganchos && (ganchos.length !== titulos.length || (o.tipo !== 'entero' && ganchos.some((g) => !g)))) throw new MotorError('Cada versión necesita su gancho');
        // Las aperturas solo se pueden quitar (null): las elige JARVIS por número de palabra
        const aperturas = o.aperturas ? o.aperturas.map((a, k) => {
          const nuevo = Array.isArray(c.aperturas) ? c.aperturas[k] : undefined;
          if (nuevo === null || !a) return nuevo === null ? null : a;
          return nuevo && typeof nuevo.quitar === 'boolean' ? { ...a, quitar: nuevo.quitar } : a;
        }) : undefined;
        const inicio = 'inicio' in c && c.inicio === null ? null : o.inicio;
        const textos = Array.isArray(c.textos) ? c.textos.slice(0, titulos.length).map((x) => sinParentesis(String(x || '')).slice(0, 2200)) : o.textos;
        return { ...o, ...(textos ? { textos } : {}), titulos, gancho: ganchos ? ganchos[0] : 'gancho' in c ? sinParentesis(c.gancho).slice(0, 300) : o.gancho, ...(ganchos ? { ganchos } : {}), ...(aperturas ? { aperturas } : {}), ...(o.tipo === 'entero' ? { inicio } : {}), cita: 'cita' in c ? String(c.cita || '').replace(/^[«"“]+|[»"”]+$/g, '').trim().slice(0, 400) || null : o.cita };
      });
    }
    // El vídeo entero: los títulos de cada entrada (0 = sin gancho, 1… cada gancho) se añaden, se cambian y se quitan;
    // cada título de una entrada es un vídeo. Los ganchos se eligen en la transcripción o los saca JARVIS.
    const OPS = ['anadirTitulo', 'titulo', 'captionTitulo', 'quitarTitulo', 'quitarGancho', 'cambiarGancho'];
    if (p.entero && OPS.some((k) => k in cambios)) {
      if (p.modo !== 'cortes') throw new MotorError('Los títulos son del modo «Un vídeo, muchos títulos»');
      let c = (set.clips || p.clips)[0] || null;
      const entradas = () => 1 + (c?.ganchosVid || []).length;
      const conLista = (g, f) => { const l = (c.listas || []).slice(); while (l.length < entradas()) l.push([]); l[g] = f(l[g] || []); c = { ...c, listas: l }; };
      const gk = (o, conK = true) => {
        const g = Math.round(Number(typeof o === 'object' && o ? o.g ?? 0 : 0));
        const k = Math.round(Number(typeof o === 'object' && o ? o.k : o));
        if (!c || !(g >= 0 && g < entradas())) throw new MotorError('Ese gancho ya no existe');
        if (conK && !(k >= 1 && k <= (c.listas?.[g] || []).length)) throw new MotorError('Ese título ya no existe');
        return [g, k];
      };
      const versionesDe = (sql, ...a) => rows(db.prepare(`SELECT * FROM motor_versiones WHERE proyecto_id = ? AND clip = ? AND ${sql}`), p.id, c.id, ...a);
      const hookDe = (g) => (g > 0 ? g : -1);
      if ('anadirTitulo' in cambios) {
        const o = cambios.anadirTitulo;
        const t = textoTitulo(typeof o === 'object' && o ? o.texto : o);
        if (!t) throw new MotorError('Escribe el título');
        if (!p.bruto) throw new MotorError('Primero sube el vídeo');
        c ||= nuevoEntero(p);
        const [g] = gk(o, false);
        if ((c.listas?.[g] || []).length >= 30) throw new MotorError('Como mucho 30 títulos por gancho');
        conLista(g, (l) => [...l, { t, linea: '', cap: '' }]);
      }
      if ('titulo' in cambios) {
        const [g, k] = gk(cambios.titulo);
        const t = textoTitulo(cambios.titulo.texto);
        if (!t) throw new MotorError('El título no puede quedar vacío: quítalo con la papelera');
        conLista(g, (l) => l.map((x, i) => (i === k - 1 ? { ...x, t } : x)));
      }
      if ('captionTitulo' in cambios) {
        const [g, k] = gk(cambios.captionTitulo);
        const cap = sinParentesis(String(cambios.captionTitulo.texto || '')).slice(0, 2200);
        conLista(g, (l) => l.map((x, i) => (i === k - 1 ? { ...x, cap } : x)));
      }
      // Quitar un título: se va con su vídeo si aún no lo has aprobado; los de detrás suben un número
      if ('quitarTitulo' in cambios) {
        const [g, k] = gk(cambios.quitarTitulo);
        if (enMarcha.has(`v${p.id}`)) throw new MotorError('Espera a que terminen de montarse los vídeos');
        const suyas = versionesDe('hook = ? AND titulo = ?', hookDe(g), k);
        if (suyas.some((v) => v.estado === 'aprobada')) throw new MotorError('Ese título ya tiene un vídeo validado: quítalo desde Contenido.');
        for (const v of suyas) { quitarVersion(v); db.prepare('DELETE FROM motor_versiones WHERE id = ?').run(v.id); }
        for (const v of versionesDe('hook = ? AND titulo > ? ORDER BY titulo', hookDe(g), k)) {
          db.prepare('UPDATE motor_versiones SET titulo = ?, nombre = ? WHERE id = ?').run(v.titulo - 1, nombreCorte(p, { ...v, titulo: v.titulo - 1 }), v.id);
        }
        conLista(g, (l) => l.filter((_, i) => i !== k - 1));
      }
      // Cambiar un gancho: elegir otro trozo de la transcripción (tramo = [primera, última palabra]) o quitarlo o no de
      // su sitio. Con g = uno más que los que hay, se añade un gancho nuevo.
      if ('cambiarGancho' in cambios) {
        if (!c) throw new MotorError('Primero escribe o genera los títulos');
        const g = Math.round(Number(cambios.cambiarGancho?.g));
        const n = (c.ganchosVid || []).length;
        if (!(g >= 1 && g <= n + 1)) throw new MotorError('Ese gancho ya no existe');
        if (g > 5) throw new MotorError('Como mucho 5 ganchos');
        let nuevo = g <= n ? { ...c.ganchosVid[g - 1] } : { montaje: 'avance', quitar: true, encaje: null };
        if (typeof cambios.cambiarGancho.quitar === 'boolean') nuevo.quitar = cambios.cambiarGancho.quitar;
        const elegidos = Array.isArray(cambios.cambiarGancho.tramos) ? cambios.cambiarGancho.tramos : Array.isArray(cambios.cambiarGancho.tramo) ? [cambios.cambiarGancho.tramo] : null;
        if (elegidos) {
          const r = validarTramos(elegidos, p.palabras);
          if (r.error) throw new MotorError(`El gancho ${r.error}`);
          nuevo = { ...nuevo, ...r };
        } else if (g > n) throw new MotorError('Elige el trozo de la transcripción');
        // Si ya había vídeos con este gancho, se vuelven a montar con el nuevo (los validados se quedan como están)
        if (g <= n) for (const v of versionesDe("hook = ? AND estado != 'aprobada'", g)) { quitarVersion(v); db.prepare('DELETE FROM motor_versiones WHERE id = ?').run(v.id); }
        const lista = [...(c.ganchosVid || [])];
        lista[g - 1] = nuevo;
        c = { ...c, ganchosVid: lista };
        if (g > n) conLista(g, () => (p.titulos_mismos ? (c.listas?.[0] || []).map((x) => ({ ...x, cap: '' })) : []));
        if (g > n && g > p.n_ganchos - 1) set.n_ganchos = g + 1; // un gancho más de los que pediste: cuenta
      }
      // Quitar un gancho: se va con sus vídeos sin validar; los de detrás suben un número
      if ('quitarGancho' in cambios) {
        const g = Math.round(Number(cambios.quitarGancho));
        if (!c?.ganchosVid?.[g - 1]) throw new MotorError('Ese gancho ya no existe');
        if (enMarcha.has(`v${p.id}`)) throw new MotorError('Espera a que terminen de montarse los vídeos');
        const suyas = versionesDe('hook = ?', g);
        if (suyas.some((v) => v.estado === 'aprobada')) throw new MotorError('Ese gancho ya tiene un vídeo validado: quítalo desde Contenido.');
        for (const v of suyas) { quitarVersion(v); db.prepare('DELETE FROM motor_versiones WHERE id = ?').run(v.id); }
        for (const v of versionesDe('hook > ? ORDER BY hook', g)) {
          db.prepare('UPDATE motor_versiones SET hook = ?, nombre = ? WHERE id = ?').run(v.hook - 1, nombreCorte(p, { ...v, hook: v.hook - 1 }), v.id);
        }
        c = { ...c, ganchosVid: c.ganchosVid.filter((_, i) => i !== g - 1), listas: (c.listas || []).filter((_, i) => i !== g) };
        if (p.n_ganchos > 1 && c.ganchosVid.length < p.n_ganchos - 1) set.n_ganchos = Math.max(1, Math.min(p.n_ganchos, c.ganchosVid.length + 1));
      }
      set.clips = [c];
    }
    guardar(p.id, set);
    alCambiar();
    if (set.clips) repasarLineas(p.id);
    return proyecto(p.id);
  }
  // Que ningún caption se repita ni falte: JARVIS reescribe en segundo plano los que repiten (o faltan), en dos vueltas
  function repasarLineas(id) {
    let p;
    try { p = leer(id); } catch { return; }
    if (!redactar || !p.entero || !p.palabras.length || enMarcha.has(`l${p.id}`) || enMarcha.has(`e${p.id}`)) return;
    if (!pendientesLinea(p.clips[0]).pend.length) return;
    enMarcha.add(`l${p.id}`);
    alCambiar();
    (async () => {
      try {
        for (let vuelta = 0; vuelta < 2; vuelta++) {
          const ahora = leer(p.id);
          const { pend, evitar } = pendientesLinea(ahora.clips[0]);
          if (!pend.length) break;
          const r = await redactar({ prompt: promptCaptionTitulos({ titulos: pend.map((x) => x.t), transcripcion: ahora.palabras.map((w) => w[2]).join(' '), quien: firma().quien, evitar }), limiteMs: 5 * 60_000 });
          const textos = leerCaptions(r, pend.length);
          if (!textos) break;
          const c = leer(p.id).clips[0];
          if (!c) break;
          const listas = (c.listas || []).map((l, g) => l.map((x, i) => {
            const j = pend.findIndex((y) => y.g === g && y.k === i + 1);
            return j >= 0 && pend[j].t === x.t && !String(x.cap || '').trim() ? { ...x, linea: textos[j] } : x;
          }));
          guardar(p.id, { clips: [{ ...c, listas }, ...leer(p.id).clips.slice(1)] });
          alCambiar();
        }
      } catch (e) {
        log(`Motor: los captions repetidos de «${p.nombre}» no se han podido reescribir (${e.message})`);
      } finally { enMarcha.delete(`l${p.id}`); alCambiar(); }
    })();
  }
  function borrar(id) {
    const p = leer(id);
    for (const v of rows(db.prepare("SELECT * FROM motor_versiones WHERE proyecto_id = ? AND estado != 'aprobada'"), p.id)) quitarVersion(v);
    db.prepare('DELETE FROM motor_versiones WHERE proyecto_id = ?').run(p.id);
    db.prepare('DELETE FROM motor_proyectos WHERE id = ?').run(p.id);
    alCambiar();
    return { ok: true };
  }

  // ---------- Transcribir ----------
  const enMarcha = new Set();
  async function info(ruta) {
    const err = await correr(await ff(), ['-hide_banner', '-i', ruta], ejecutar, { conSalida: true, limite: 60_000 }).catch(() => '');
    const m = String(err).match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
    const t = String(err).match(/Stream #.*Video:.*?(\d{2,5})x(\d{2,5})/);
    return { duracion: m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null, audio: /Stream #.*Audio:/.test(err), ancho: t ? Number(t[1]) : null, alto: t ? Number(t[2]) : null };
  }
  function transcribir(id) {
    const p = leer(id);
    if (!p.bruto) throw new MotorError('Primero sube el vídeo');
    if (!sttConfigurado(env)) throw new MotorError('Para transcribir hace falta la clave de ElevenLabs (en el VPS: npm run claves → ElevenLabs).');
    if (enMarcha.has(`t${p.id}`)) throw new MotorError('Ya se está transcribiendo');
    enMarcha.add(`t${p.id}`);
    guardar(p.id, { estado: 'transcribiendo', error: null });
    alCambiar();
    let despues = null;
    (async () => {
      const tmp = mkdtempSync(path.join(os.tmpdir(), 'jarvis-motor-'));
      try {
        const origen = archivos.ruta(p.bruto.path);
        const d = await info(origen);
        if (!d.audio) throw new MotorError('El vídeo no tiene sonido: no se puede transcribir');
        const audio = path.join(tmp, 'audio.mp3');
        await correr(await ff(), ['-v', 'error', '-y', '-i', origen, '-vn', '-ac', '1', '-ar', '16000', '-b:a', '48k', audio], ejecutar);
        let palabras = [];
        await transcribirImpl(readFileSync(audio), { nombre: 'audio.mp3', tipo: 'audio/mpeg', env, alPalabras: (w) => { palabras = w; } });
        palabras = palabras.filter((w) => Number.isFinite(w[0]) && Number.isFinite(w[1]) && String(w[2] || '').trim()).map(([a, b, t]) => [+a.toFixed(3), +b.toFixed(3), String(t).trim()]);
        const frs = frases(palabras);
        if (!frs.length) throw new MotorError('No he entendido ninguna frase en el vídeo');
        guardar(p.id, { frases: frs, palabras, limpieza: null, cta: [frs.length - 1], estado: 'listo', error: null });
        try { apuntarTranscripcion(p.bruto, palabras); } catch { /* solo es para no repetirla */ }
        log(`Motor: «${p.nombre}» transcrito (${frs.length} frases)`);
        // El vídeo entero: los títulos se generan cuando eliges cuántos quieres (paso 2)
      } catch (e) {
        guardar(p.id, { estado: 'nuevo', error: e.publico ? e.message : `No se pudo transcribir: ${e.message}` });
      } finally {
        rmSync(tmp, { recursive: true, force: true });
        enMarcha.delete(`t${p.id}`);
        alCambiar();
      }
      if (despues) { try { despues(); } catch (e) { try { guardar(p.id, { error: e.publico ? e.message : String(e.message) }); alCambiar(); } catch { /* borrado */ } } }
    })();
    return proyecto(p.id);
  }

  // ---------- Cortes: sacar los clips con JARVIS ----------
  function sacarClips(id) {
    const p = leer(id);
    if (!p.palabras.length) throw new MotorError(p.frases.length ? 'Vuelve a transcribir el vídeo (hace falta el tiempo de cada palabra)' : 'Primero transcribe el vídeo');
    if (!redactar) throw new MotorError('JARVIS (Claude Code) no está disponible para elegir los clips');
    if (enMarcha.has(`c${p.id}`)) throw new MotorError('JARVIS ya está sacando los clips');
    enMarcha.add(`c${p.id}`);
    const numero = p.numero || (db.prepare('SELECT MAX(numero) AS n FROM motor_proyectos').get().n || 0) + 1;
    guardar(p.id, { estado: 'sacando', error: null, numero });
    alCambiar();
    (async () => {
      try {
        let clips;
        if (p.entero) {
          // Los títulos de cada entrada: JARVIS escribe los que elegiste y, con ganchos, saca los ganchos del vídeo y los
          // títulos de cada uno (los mismos que sin gancho o unos pensados para cada gancho). Lo de antes se sustituye.
          const r = await redactar({ prompt: promptVariantes({ palabras: p.palabras, quien: firma().quien, n: p.n_titulos, indicaciones: p.indicaciones || '' }), limiteMs: 10 * 60_000 });
          const dur = (await info(archivos.ruta(p.bruto.path))).duracion;
          const v = validarVariantes(r, p.palabras, dur, { minimo: 1 });
          let c = { ...v, aperturas: null, listas: [v.titulos.slice(0, p.n_titulos).map((t, i) => ({ t, linea: v.ganchos[i], cap: '' }))] };
          delete c.elegidos;
          if (p.n_ganchos > 1) {
            try {
              c = await generarGanchos(p, c);
              c = await titulosParaGanchos(p, c, c.ganchosVid.map((_, i) => i + 1));
            } catch (e) { c = { ...c, aviso: [c.aviso, e.publico ? e.message : 'No se han podido sacar los ganchos: pulsa «Buscar ganchos».'].filter(Boolean).join(' ') }; }
          }
          // Los vídeos que había se quitan (los validados se quedan donde están, fuera de esta grabación)
          for (const x of rows(db.prepare("SELECT * FROM motor_versiones WHERE proyecto_id = ? AND clip = 1 AND estado != 'aprobada'"), p.id)) { quitarVersion(x); db.prepare('DELETE FROM motor_versiones WHERE id = ?').run(x.id); }
          db.prepare("UPDATE motor_versiones SET clip = 0 WHERE proyecto_id = ? AND clip = 1 AND estado = 'aprobada'").run(p.id);
          clips = [c];
        } else {
          const r = await redactar({ prompt: promptClips({ palabras: p.palabras, quien: firma().quien, indicaciones: p.indicaciones || '' }), limiteMs: 10 * 60_000 });
          clips = validarClips(r, p.palabras).map((c, i) => ({ id: i + 1, ...c }));
        }
        guardar(p.id, { clips, estado: 'listo', error: null });
        log(`Motor: «${p.nombre}», ${clips.length} clips`);
      } catch (e) {
        guardar(p.id, { estado: 'listo', error: e.publico ? e.message : `JARVIS no ha podido sacar los clips: ${e.message}` });
      } finally { enMarcha.delete(`c${p.id}`); alCambiar(); repasarLineas(p.id); }
    })();
    return proyecto(p.id);
  }

  // Los ganchos del propio vídeo: los que falten hasta las entradas pedidas (menos la de sin gancho). Con reemplazar = g,
  // uno nuevo en lugar del gancho g. Nunca uno que ya está (o que se pisa con uno que ya está).
  async function generarGanchos(p, c, { reemplazar = 0 } = {}) {
    const ya = c.ganchosVid || [];
    const falta = reemplazar ? 1 : p.n_ganchos - 1 - ya.length;
    if (falta <= 0) return c;
    const r = await redactar({ prompt: promptGanchos({ palabras: p.palabras, quien: firma().quien, n: falta, ya: ya.map((g) => g.texto), indicaciones: p.indicaciones || '' }), limiteMs: 8 * 60_000 });
    const { inicio, ganchos: todos, fallos } = validarGanchos(r, p.palabras, (await info(archivos.ruta(p.bruto.path))).duracion, { inicio: c.inicio });
    const ganchos = todos.filter((g) => !ya.some((x, i) => i !== reemplazar - 1 && x.tramo[0] <= g.tramo[1] && g.tramo[0] <= x.tramo[1]) && !(reemplazar && ya[reemplazar - 1]?.texto === g.texto));
    if (!ganchos.length) throw new MotorError(`JARVIS no ha encontrado ganchos que valgan${fallos.length ? ` (${fallos.slice(0, 2).join('; ')})` : ''}. Vuelve a probar.`);
    const lista = reemplazar ? ya.map((x, i) => (i === reemplazar - 1 ? ganchos[0] : x)) : [...ya, ...ganchos.slice(0, falta)];
    return { ...c, inicio: c.inicio || inicio, ganchosVid: lista };
  }
  // Los títulos de las entradas gs (1…): los mismos que sin gancho o, si lo pediste, unos pensados para cada gancho
  async function titulosParaGanchos(p, c, gs) {
    const listas = (c.listas || [[]]).slice();
    while (listas.length < 1 + (c.ganchosVid || []).length) listas.push([]);
    const copia = () => (listas[0] || []).map((x) => ({ ...x, cap: '' }));
    const nuevos = gs.filter((g) => c.ganchosVid?.[g - 1]);
    if (p.titulos_mismos || !nuevos.length) { for (const g of nuevos) listas[g] = copia(); return { ...c, listas }; }
    try {
      const r = await redactar({ prompt: promptTitulosGanchos({ palabras: p.palabras, quien: firma().quien, n: p.n_titulos, ganchos: nuevos.map((g) => c.ganchosVid[g - 1].texto), indicaciones: p.indicaciones || '' }), limiteMs: 8 * 60_000 });
      const porGancho = leerTitulosGanchos(r, nuevos.length);
      if (!porGancho) throw new MotorError('JARVIS no ha devuelto los títulos de cada gancho');
      nuevos.forEach((g, i) => { listas[g] = porGancho[i].slice(0, p.n_titulos).map((x) => ({ ...x, cap: '' })); });
      return { ...c, listas };
    } catch (e) {
      for (const g of nuevos) listas[g] = copia();
      return { ...c, listas, aviso: [c.aviso, `${e.publico ? e.message : 'Los títulos de cada gancho no han salido'}: van los mismos que sin gancho (cámbialos si quieres).`].filter(Boolean).join(' ') };
    }
  }
  // Buscar con JARVIS los ganchos que faltan, o uno nuevo en lugar del gancho g
  function sacarGanchos(id, { g = 0 } = {}) {
    const p = leer(id);
    const c = p.clips[0];
    if (!p.entero || !c) throw new MotorError('Primero escribe o genera los títulos');
    if (!p.palabras.length) throw new MotorError('Primero transcribe el vídeo');
    if (!redactar) throw new MotorError('JARVIS (Claude Code) no está disponible para buscar los ganchos');
    const reemplazar = Math.round(Number(g)) || 0;
    if (reemplazar && !c.ganchosVid?.[reemplazar - 1]) throw new MotorError('Ese gancho ya no existe');
    if (!reemplazar && p.n_ganchos < 2) throw new MotorError('Elige cuántos ganchos quieres (2 o más entradas)');
    if (!reemplazar && (c.ganchosVid || []).length >= p.n_ganchos - 1) throw new MotorError('Ya tienes todos los ganchos: cambia uno o sube cuántos quieres');
    if (enMarcha.has(`g${p.id}`)) throw new MotorError('JARVIS ya está buscando los ganchos');
    enMarcha.add(`g${p.id}`);
    guardar(p.id, { error: null });
    alCambiar();
    (async () => {
      try {
        const antes = (c.ganchosVid || []).length;
        let nuevo = await generarGanchos(p, c, { reemplazar });
        if (!reemplazar) nuevo = await titulosParaGanchos(p, nuevo, nuevo.ganchosVid.map((_, i) => i + 1).slice(antes));
        const ahora = leer(p.id).clips[0];
        if (reemplazar) {
          for (const v of rows(db.prepare("SELECT * FROM motor_versiones WHERE proyecto_id = ? AND clip = ? AND hook = ? AND estado != 'aprobada'"), p.id, ahora.id, reemplazar)) { quitarVersion(v); db.prepare('DELETE FROM motor_versiones WHERE id = ?').run(v.id); }
          guardar(p.id, { clips: [{ ...ahora, inicio: ahora.inicio || nuevo.inicio, ganchosVid: ahora.ganchosVid.map((x, i) => (i === reemplazar - 1 ? nuevo.ganchosVid[i] : x)) }] });
        } else {
          const n = (ahora.ganchosVid || []).length;
          const ganchosVid = [...(ahora.ganchosVid || []), ...nuevo.ganchosVid.slice(n)];
          const listas = (ahora.listas || [[]]).slice(0, 1 + n);
          while (listas.length < 1 + n) listas.push([]);
          guardar(p.id, { clips: [{ ...ahora, inicio: ahora.inicio || nuevo.inicio, ganchosVid, listas: [...listas, ...nuevo.listas.slice(1 + n, 1 + ganchosVid.length)], aviso: nuevo.aviso || ahora.aviso }] });
        }
      } catch (e) {
        guardar(p.id, { error: e.publico ? e.message : `JARVIS no ha podido buscar los ganchos: ${e.message}` });
      } finally { enMarcha.delete(`g${p.id}`); alCambiar(); repasarLineas(p.id); }
    })();
    return proyecto(p.id);
  }

  // El caption de cada vídeo escrito por JARVIS a partir de su título y de lo que se dice en el vídeo (tu cierre se
  // pone después, igual en todos). items: [{ g, k }] (entrada y número de título); sin ellos, todos.
  function escribirCaptions(id, { items } = {}) {
    const p = leer(id);
    const c = p.clips[0];
    const todos = (c?.listas || []).flatMap((l, g) => l.map((_, i) => ({ g, k: i + 1 })));
    if (!p.entero || !todos.length) throw new MotorError('Primero escribe o genera los títulos');
    if (!p.palabras.length) throw new MotorError('Primero transcribe el vídeo');
    if (!redactar) throw new MotorError('JARVIS (Claude Code) no está disponible para escribir los captions');
    if (enMarcha.has(`e${p.id}`) || enMarcha.has(`l${p.id}`)) throw new MotorError('JARVIS ya está escribiendo los captions');
    const pedidos = Array.isArray(items) && items.length ? todos.filter((x) => items.some((y) => Number(y?.g) === x.g && Number(y?.k) === x.k)) : todos;
    if (!pedidos.length) throw new MotorError('Ese título ya no existe');
    enMarcha.add(`e${p.id}`);
    guardar(p.id, { error: null });
    alCambiar();
    (async () => {
      try {
        const lista = pedidos.map(({ g, k }) => c.listas[g][k - 1].t);
        const otros = todos.filter((x) => !pedidos.includes(x)).map(({ g, k }) => baseCaption(c, c.listas[g][k - 1])).filter(Boolean);
        const r = await redactar({ prompt: promptCaptionTitulos({ titulos: lista, transcripcion: p.palabras.map((w) => w[2]).join(' '), quien: firma().quien, evitar: otros }), limiteMs: 6 * 60_000 });
        const textos = leerCaptions(r, pedidos.length);
        if (!textos) throw new MotorError('JARVIS no ha devuelto los captions: vuelve a intentarlo');
        const ahora = leer(p.id).clips[0];
        if (!ahora) return;
        const listas = (ahora.listas || []).map((l, g) => l.map((x, i) => {
          const j = pedidos.findIndex((y) => y.g === g && y.k === i + 1);
          return j >= 0 && lista[j] === x.t ? { ...x, cap: textos[j] } : x;
        }));
        guardar(p.id, { clips: [{ ...ahora, listas }, ...leer(p.id).clips.slice(1)] });
        log(`Motor: «${p.nombre}», ${pedidos.length} captions escritos`);
      } catch (e) {
        guardar(p.id, { error: e.publico ? e.message : `JARVIS no ha podido escribir los captions: ${e.message}` });
      } finally { enMarcha.delete(`e${p.id}`); alCambiar(); }
    })();
    return proyecto(p.id);
  }

  // ---------- Las versiones ----------
  const nombreCuerpo = (id) => CUERPOS.find((c) => c.id === id)?.nombre || id;
  // Los ganchos que cuentan: tantos como entradas haya pedido menos la de sin gancho
  const ganchosEnUso = (p, c) => (p.n_ganchos > 1 ? (c?.ganchosVid || []).slice(0, p.n_ganchos - 1) : []);
  const listasEnUso = (p, c) => Array.from({ length: 1 + ganchosEnUso(p, c).length }, (_, g) => c?.listas?.[g] || []);
  // Lo que lleva un vídeo del vídeo entero: su título, su gancho (o ninguno), los estilos y el caption. Se guarda con el
  // vídeo, así cada uno se puede editar después sin tocar los demás.
  function recetaDe(p, c, hook, k) {
    const g = hook > 0 ? hook : 0;
    const it = c.listas?.[g]?.[k - 1];
    if (!it) throw new MotorError('Ese título ya no existe');
    const ap = g ? c.ganchosVid?.[g - 1] : null;
    if (g && !ap) throw new MotorError('Ese gancho ya no existe');
    return {
      titulo: it.t,
      gancho: ap ? { tramo: ap.tramo, tramos: ap.tramos || [ap.tramo], trozos: ap.trozos, huecos: huecosGancho(ap), quitar: Boolean(ap.quitar), texto: ap.texto, duracion: ap.duracion, g } : null,
      inicio: ap ? c.inicio?.tiempo || 0 : 0,
      caption: captionDe(c, g, k),
      tituloEstilo: p.titulo_estilo,
      subEstilo: p.sub_estilo,
      subtitulos: p.subtitulos,
      encuadre: p.encuadre,
      fondo: p.fondo,
    };
  }
  const carpetaDe = (p) => `Motor/${p.nombre.replace(/\//g, '-')}`;
  const dos = (n) => String(n).padStart(2, '0');
  const nombreCorte = (p, v) => (p.entero ? `V${dos(p.numero || 1)}${v.hook > 0 ? `-G${v.hook}` : ''}-T${v.titulo}` : `V${dos(p.numero || 1)}-C${dos(v.clip)}-T${v.titulo}`);
  const etiquetaDe = (p, v) => `${v.cuerpo === 'clip' ? nombreCorte(p, v) : `${v.hook >= 0 ? `Hook ${v.hook + 1}` : 'Sin hook'} · ${nombreCuerpo(v.cuerpo)}`}${v.variar ? ` · variante ${v.variar}` : ''}`;
  function quitarVersion(v) {
    if (v.pieza_id) {
      try {
        const { pieza } = jarvis.borrarPieza(v.pieza_id);
        for (const a of pieza?.archivos || []) archivos.borrar(a.path);
      } catch { /* ya no estaba */ }
    }
  }
  const combinaciones = (p) => {
    if (p.modo === 'cortes') {
      return p.clips.flatMap((c) => {
        if (c.tipo !== 'entero') return c.titulos.map((_, k) => ({ hook: -1, cuerpo: 'clip', clip: c.id, titulo: k + 1, clave: `c${c.id}:${k + 1}` }));
        // Cada título de cada entrada es un vídeo: sin gancho y, con ganchos, cada gancho con los suyos
        return listasEnUso(p, c).flatMap((l, g) => l.map((_, k) => (g ? { hook: g, cuerpo: 'clip', clip: c.id, titulo: k + 1, clave: `c${c.id}:g${g}:${k + 1}` } : { hook: -1, cuerpo: 'clip', clip: c.id, titulo: k + 1, clave: `c${c.id}:${k + 1}` })));
      });
    }
    const usar = montarCuerpos(p.frases, p.cta).filter((c) => p.cuerpos.includes(c.id) && !c.igualQue && c.bloques.length);
    return (p.hooks.length ? p.hooks.map((_, i) => i) : [-1]).flatMap((h) => usar.map((c) => ({ hook: h, cuerpo: c.id, clip: null, titulo: null, clave: `${h}:${c.id}` })));
  };
  const claveDe = (v) => (v.cuerpo === 'clip' ? (v.hook > 0 ? `c${v.clip}:g${v.hook}:${v.titulo}` : `c${v.clip}:${v.titulo}`) : `${v.hook}:${v.cuerpo}`);

  function crearVersiones(id) {
    const p = leer(id);
    if (!p.bruto) throw new MotorError('Primero sube el vídeo');
    if (p.modo === 'cortes' && !p.clips.length) throw new MotorError(p.entero ? 'Primero escribe o saca los títulos' : 'Primero saca los clips con JARVIS');
    if (p.modo === 'cortes' && p.entero && !combinaciones(p).length) throw new MotorError('Añade al menos un título');
    if (p.modo === 'hooks' && !p.frases.length) throw new MotorError('Primero transcribe el cuerpo (para partirlo en frases)');
    if (p.encuadre === 'doble' && !p.arriba) throw new MotorError('Para la doble pantalla, sube el vídeo de arriba');
    if (enMarcha.has(`v${p.id}`)) throw new MotorError('Ya se están montando las versiones de esta grabación');
    for (const h of p.hooks) archivoValido(h, 'un hook');
    const ya = new Set(rows(db.prepare('SELECT * FROM motor_versiones WHERE proyecto_id = ?'), p.id).map(claveDe));
    const todas = combinaciones(p);
    if (!todas.length) throw new MotorError('Elige al menos un cuerpo');
    const faltan = todas.filter((c) => !ya.has(c.clave));
    if (!faltan.length) throw new MotorError(p.entero ? 'Los vídeos de esos títulos ya están montados: añade otro título u otro gancho.' : 'Esas versiones ya están creadas. Añade otro hook, otro cuerpo u otro clip.');
    const entero = p.clips[0]?.tipo === 'entero' ? p.clips[0] : null;
    const nuevas = faltan.map((c) => {
      const nombre = c.cuerpo === 'clip' ? nombreCorte(p, c) : null;
      const receta = entero && c.clip === entero.id ? JSON.stringify(recetaDe(p, entero, c.hook, c.titulo)) : null;
      return db.prepare('INSERT INTO motor_versiones (proyecto_id, hook, cuerpo, clip, titulo, nombre, receta) VALUES (?, ?, ?, ?, ?, ?, ?)').run(p.id, c.hook, c.cuerpo, c.clip, c.titulo, nombre, receta).lastInsertRowid;
    });
    lanzarMontaje(p.id, nuevas);
    return proyecto(p.id);
  }
  // Versionar: una copia del vídeo con otro zoom y encuadre, otro color, un ritmo algo más rápido y los subtítulos un poco
  // más arriba o abajo (sin música), para que no sea el mismo vídeo. El original se queda como está.
  function versionar(id) {
    const v = version(id);
    if (!['lista', 'aprobada'].includes(v.estado)) throw new MotorError('Ese vídeo aún no está montado');
    const p = leer(v.proyecto_id);
    if (enMarcha.has(`v${p.id}`)) throw new MotorError('Espera a que terminen de montarse los vídeos de esta grabación');
    const k = (db.prepare('SELECT MAX(variar) AS k FROM motor_versiones WHERE proyecto_id = ?').get(p.id)?.k || 0) + 1;
    const nombre = v.nombre ? `${v.nombre}-var${k}` : null;
    const nueva = db.prepare('INSERT INTO motor_versiones (proyecto_id, hook, cuerpo, clip, titulo, nombre, receta, caption, variar) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(p.id, v.hook, v.cuerpo, v.clip, v.titulo, nombre, v.receta, v.caption, k).lastInsertRowid;
    lanzarMontaje(p.id, [nueva]);
    return proyecto(p.id);
  }
  // Monta las versiones (en orden, una detrás de otra) y revisa cada archivo
  function lanzarMontaje(pid, nuevas) {
    const p = leer(pid);
    guardar(p.id, { estado: 'creando', error: null });
    enMarcha.add(`v${p.id}`);
    alCambiar();
    (async () => {
      const cuerpoInfo = await info(archivos.ruta(p.bruto.path));
      const infos = new Map();
      // Un caption distinto para cada versión (hooks + cuerpos), escrito por JARVIS
      if (p.modo === 'hooks' && p.caption_variado && p.caption && redactar) {
        try {
          const r = await redactar({ prompt: promptCaptions({ base: p.caption, transcripcion: p.frases.map((f) => f.texto).join(' '), n: nuevas.length }), limiteMs: 5 * 60_000 });
          const lista = leerCaptions(r, nuevas.length);
          if (!lista) throw new Error('no ha devuelto los captions en el formato esperado');
          nuevas.forEach((vid, i) => db.prepare('UPDATE motor_versiones SET caption = ? WHERE id = ?').run(lista[i], vid));
        } catch (e) { guardar(p.id, { error: `Los captions distintos no han salido (${e.message}): se usa el mismo en todas.` }); }
      }
      const montadas = []; // cortes montados en esta tanda: { vid, clip, ruta, hasta, duracion }
      // Versionar: cada copia variada lleva su número (1, 2…), que decide su zoom, encuadre, color y ritmo (sin música)
      try {
        for (const vid of nuevas) {
          const v = db.prepare('SELECT * FROM motor_versiones WHERE id = ?').get(vid);
          if (!v) continue; // descartada mientras tanto
          const vari = v.variar ? variacion(v.variar) : null;
          const tmp = mkdtempSync(path.join(os.tmpdir(), 'jarvis-motor-'));
          try {
            db.prepare("UPDATE motor_versiones SET estado = 'montando' WHERE id = ?").run(vid);
            alCambiar();
            const cuerpo = { ruta: archivos.ruta(p.bruto.path), audio: cuerpoInfo.audio, duracion: cuerpoInfo.duracion };
            const salida = path.join(tmp, 'version.mp4');
            const arriba = p.encuadre === 'doble' ? { ruta: archivos.ruta(p.arriba.path) } : null;
            const recortar = (tz) => tz.map(([a, b]) => [a, cuerpoInfo.duracion ? Math.min(b, cuerpoInfo.duracion) : b]).filter(([a, b]) => b - a > 0.05);
            let partes;
            let esperado;
            let titulo = null;
            let metrica = null;
            let caption = v.caption || p.caption || null;
            let tituloPieza;
            let rec = null;
            if (v.cuerpo === 'clip') {
              const c = p.clips.find((x) => x.id === v.clip) || (v.receta ? { tipo: 'entero', duracion: cuerpoInfo.duracion } : null);
              if (!c) throw new MotorError('Ese clip ya no existe');
              if (c.tipo === 'entero' || v.receta) {
                // El vídeo tal cual, sin cortar ni limpiar. Con gancho: delante, el gancho (unos segundos del propio
                // vídeo); se quita el arranque original y, si toca, el fragmento de su sitio original
                rec = json(v.receta, null) || recetaDe(p, c, v.hook, v.titulo);
                const ap = rec.gancho;
                const fin = cuerpoInfo.duracion || c.duracion;
                // Lo que quitaste desde la transcripción (muletillas, arranques en falso, silencios largos)
                const limpio = huecosLimpieza(p.palabras, p.limpieza, fin);
                if (!ap && !limpio.length) {
                  partes = [{ ...cuerpo, trozos: null }];
                  esperado = fin || 0;
                } else if (!ap) {
                  const trozos = recortar(restarTramos([[0, fin]], limpio));
                  if (!trozos.length) throw new MotorError('Has quitado todo el vídeo en la transcripción');
                  partes = [{ ...cuerpo, trozos }];
                  esperado = trozos.reduce((s, [a, b]) => s + (b - a), 0);
                } else {
                  const desde = rec.inicio || 0;
                  let resto = [[desde, fin]];
                  if (ap.quitar) resto = restarTramos(resto, huecosGancho(ap));
                  resto = recortar(restarTramos(resto, limpio));
                  if (!resto.length) throw new MotorError('No queda vídeo después del gancho');
                  partes = [{ ...cuerpo, trozos: resto }];
                  esperado = resto.reduce((s, [a, b]) => s + (b - a), 0);
                  const trozosAp = recortar(restarTramos(ap.trozos, limpio));
                  if (!trozosAp.length) throw new MotorError('El gancho elegido queda fuera del vídeo: elige otro');
                  partes.unshift({ ...cuerpo, trozos: trozosAp });
                  esperado += trozosAp.reduce((s, [a, b]) => s + (b - a), 0);
                }
              } else {
                const trozos = recortar(c.trozos);
                if (!trozos.length) throw new MotorError('Ese clip queda fuera del vídeo');
                partes = [{ ...cuerpo, trozos }];
                esperado = trozos.reduce((s, [a, b]) => s + (b - a), 0);
              }
              const textoT = rec ? rec.titulo : c.titulos[v.titulo - 1];
              if (!textoT) throw new MotorError('Ese título ya no existe');
              titulo = path.join(tmp, 'titulo.png');
              metrica = await tit.dibujar({ texto: textoT, estilo: rec?.tituloEstilo || p.titulo_estilo, salida: titulo });
              caption = rec ? rec.caption : captionClip(c, v.titulo);
              tituloPieza = `${v.nombre} · ${textoT.replace(/\s*\n\s*/g, ' ')}`;
            } else {
              const c = montarCuerpos(p.frases, p.cta).find((x) => x.id === v.cuerpo);
              const trozos = recortar(tramos(p.frases, c.bloques));
              partes = [{ ...cuerpo, trozos }];
              esperado = trozos.reduce((s, [a, b]) => s + (b - a), 0);
              if (v.hook >= 0) {
                const h = p.hooks[v.hook];
                if (!infos.has(h.path)) infos.set(h.path, await info(archivos.ruta(h.path)));
                const hi = infos.get(h.path);
                partes.unshift({ ruta: archivos.ruta(h.path), audio: hi.audio, duracion: hi.duracion, trozos: null });
                esperado += hi.duracion || 0;
              }
              tituloPieza = `${p.nombre} · ${etiquetaDe(p, v)}`;
            }
            if (esperado > DURACION_MAX) throw new MotorError('Esta versión pasa de 15 minutos (lo máximo de un reel)');
            if (vari) esperado /= vari.ritmo; // al ritmo nuevo dura un poco menos
            // Subtítulos (opcionales): lo que se dice, en frases cortas, al tiempo del vídeo montado
            let subtitulos = null;
            const subBase = rec?.subEstilo || p.sub_estilo;
            const subEstilo = vari ? { ...subBase, y: Math.min(1780, Math.max(200, subBase.y + vari.subY)) } : subBase;
            if ((rec ? rec.subtitulos : p.subtitulos) && v.cuerpo === 'clip' && p.palabras.length) {
              const trozos = trozosSubtitulos(p.palabras, partes.map((x) => ({ trozos: x.trozos, duracion: x.duracion })));
              if (trozos.length) {
                if (!tit.subtitulos) throw new MotorError('No se pueden dibujar los subtítulos');
                const cuadros = cuadrosSubtitulos(trozos, subEstilo.animacion).map((x) => (vari ? { ...x, ini: +(x.ini / vari.ritmo).toFixed(3), fin: +(x.fin / vari.ritmo).toFixed(3) } : x));
                const { vacia, imagenes } = await tit.subtitulos({ cuadros, estilo: subEstilo, dir: tmp });
                subtitulos = path.join(tmp, 'subtitulos.txt');
                writeFileSync(subtitulos, listaSubtitulos(cuadros, { vacia, imagenes, total: esperado }));
              }
            }
            const encuadre = rec?.encuadre || p.encuadre;
            if (encuadre === 'doble' && !arriba && !p.arriba) throw new MotorError('Para la doble pantalla, sube el vídeo de arriba');
            await correr(await ff(), argsRender({ partes, salida, encuadre, fondo: rec?.fondo || p.fondo, arriba: encuadre === 'doble' ? arriba || { ruta: archivos.ruta(p.arriba.path) } : null, titulo, subtitulos, variar: vari }), ejecutar);
            // Revisión: que se abre, que es 1080×1920, que dura lo que debe y que el título no baja a la cara
            const r = existsSync(salida) && statSync(salida).size ? await info(salida) : null;
            const revision = { abre: Boolean(r?.duracion), tamano: r ? `${r.ancho}x${r.alto}` : null, duracion: r?.duracion ? +r.duracion.toFixed(2) : null, esperado: +esperado.toFixed(2), tituloHasta: metrica ? metrica.y + metrica.h : null, tituloDesde: metrica ? metrica.y : null, variacion: etiquetaVariacion(vari) };
            const fallos = [];
            if (!revision.abre) fallos.push('el archivo no se abre');
            if (revision.abre && revision.tamano !== '1080x1920') fallos.push(`sale a ${revision.tamano}`);
            // Cada corte se ajusta a fotogramas (1/30 s): con muchos cortes se suma algo más de medio segundo sin que
            // falte ni sobre nada del vídeo
            const cortes = (partes || []).reduce((n, x) => n + (x.trozos?.length || 1), 0);
            if (revision.abre && Math.abs(revision.duracion - revision.esperado) > 0.4 + cortes / 30) fallos.push(`dura ${revision.duracion} s y debería durar ${revision.esperado} s`);
            if (metrica && revision.tituloHasta > Math.min(1900, (rec?.tituloEstilo || p.titulo_estilo).y + ALTO_TITULO) + 2) fallos.push('el título no cabe donde lo has puesto');
            if (fallos.length) throw new MotorError(`Revisión: ${fallos.join(', ')}`);
            const base = v.nombre || `${p.nombre}-${v.hook >= 0 ? `h${v.hook + 1}` : 'sinhook'}-${v.cuerpo}`.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
            const a = await archivos.guardar(createReadStream(salida), { nombre: `${base}.mp4`, mime: 'video/mp4' });
            if (!db.prepare('SELECT id FROM motor_versiones WHERE id = ?').get(vid)) { archivos.borrar(a.path); continue; }
            const pieza = jarvis.crearPieza({ titulo: tituloPieza.slice(0, 200), estado: 'editar', formato: 'reel', carpeta: carpetaDe(p), caption, archivos: [a], origen: 'dashboard', registrarActividad: false });
            db.prepare("UPDATE motor_versiones SET estado = 'lista', pieza_id = ?, error = NULL, caption = ?, revision = ?, destino = NULL WHERE id = ?").run(pieza.id, caption, JSON.stringify(revision), vid);
            if (v.cuerpo === 'clip') montadas.push({ vid, clip: v.clip, ruta: archivos.ruta(a.path), hasta: revision.tituloHasta, duracion: revision.duracion });
          } catch (e) {
            db.prepare("UPDATE motor_versiones SET estado = 'error', error = ? WHERE id = ?").run(e.publico ? e.message : `No se pudo montar: ${e.message}`, vid);
          } finally {
            rmSync(tmp, { recursive: true, force: true });
            alCambiar();
          }
        }
        await revisarCaras(p, montadas);
      } finally {
        await tit.cerrar?.();
        enMarcha.delete(`v${p.id}`);
        try { guardar(p.id, { estado: 'listo' }); } catch { /* borrado */ }
        log(`Motor: «${p.nombre}», versiones montadas`);
        alCambiar();
      }
    })().catch((e) => {
      enMarcha.delete(`v${p.id}`);
      try { guardar(p.id, { estado: 'listo', error: e.message }); } catch { /* borrado */ }
      // Que ningún vídeo se quede «en espera» para siempre
      for (const vid of nuevas) db.prepare("UPDATE motor_versiones SET estado = 'error', error = ? WHERE id = ? AND estado IN ('pendiente', 'montando')").run(`No se pudo montar: ${e.message}`, vid);
      alCambiar();
    });
    return proyecto(p.id);
  }
  // Al arrancar: lo que se cortó porque JARVIS se reinició (al actualizar) a mitad de trabajo. Los vídeos que se estaban
  // montando o esperaban turno se vuelven a montar; una transcripción o una búsqueda de clips cortada se deja lista
  // para volver a pulsarla.
  function reanudar() {
    const out = { montajes: 0, cortados: 0 };
    for (const p of rows(db.prepare("SELECT id, estado FROM motor_proyectos WHERE estado IN ('creando', 'transcribiendo', 'sacando')"))) {
      if (enMarcha.has(`v${p.id}`) || enMarcha.has(`t${p.id}`) || enMarcha.has(`c${p.id}`)) continue;
      if (p.estado === 'transcribiendo') { guardar(p.id, { estado: 'nuevo', error: 'La transcripción se cortó al reiniciar JARVIS: vuelve a pulsar «Transcribir».' }); out.cortados++; continue; }
      if (p.estado === 'sacando') { guardar(p.id, { estado: 'listo', error: 'JARVIS se reinició mientras sacaba los clips: vuelve a pulsarlo.' }); out.cortados++; continue; }
      guardar(p.id, { estado: 'listo' });
    }
    // Los vídeos a medias (de cualquier grabación, aunque la grabación ya no diga «montando»)
    // Los que dieron error solo por la revisión de la duración, que era demasiado estricta con muchos cortes: se
    // vuelven a montar una vez
    if (!aj.leer('motor_duracion_v1')) {
      aj.guardar('motor_duracion_v1', true);
      db.prepare("UPDATE motor_versiones SET estado = 'pendiente', error = NULL WHERE estado = 'error' AND error LIKE 'Revisión: dura % s y debería durar % s'").run();
    }
    const porProyecto = new Map();
    for (const v of rows(db.prepare("SELECT id, proyecto_id FROM motor_versiones WHERE estado IN ('montando', 'pendiente') ORDER BY id"))) {
      if (enMarcha.has(`v${v.proyecto_id}`)) continue;
      porProyecto.set(v.proyecto_id, [...(porProyecto.get(v.proyecto_id) || []), v.id]);
    }
    for (const [pid, ids] of porProyecto) {
      db.prepare(`UPDATE motor_versiones SET estado = 'pendiente', error = NULL WHERE id IN (${ids.map(() => '?').join(',')})`).run(...ids);
      try { lanzarMontaje(pid, ids); out.montajes += ids.length; log(`Motor: retomo ${ids.length} vídeos que se quedaron a medias al reiniciar`); }
      catch (e) { db.prepare(`UPDATE motor_versiones SET estado = 'error', error = ? WHERE id IN (${ids.map(() => '?').join(',')})`).run(`Se cortó al reiniciar JARVIS y no se ha podido retomar: ${e.message}`, ...ids); }
    }
    if (out.montajes || out.cortados) alCambiar();
    return out;
  }
  // ¿El título tapa la cara? Por cada clip, 3 fotogramas de la versión con el título más alto; JARVIS (Claude) los mira.
  // Si no se puede comprobar (sin JARVIS), queda «sin comprobar». Lo que tapa queda avisado para moverlo o descartarlo.
  async function revisarCaras(p, montadas) {
    const porClip = new Map();
    for (const m of montadas) porClip.set(m.clip, [...(porClip.get(m.clip) || []), m]);
    for (const [clip, lista] of porClip) {
      const peor = lista.reduce((a, b) => ((b.hasta || 0) > (a.hasta || 0) ? b : a));
      let cara = { estado: 'sin comprobar', motivo: redactar && dirRevision ? null : 'JARVIS no está disponible para mirarlo' };
      if (redactar && dirRevision) {
        const dir = path.join(dirRevision, `p${p.id}-c${clip}-${Date.now()}`);
        try {
          mkdirSync(dir, { recursive: true });
          const fotos = [];
          for (const [k, f] of [0.15, 0.5, 0.85].entries()) {
            const foto = path.join(dir, `fotograma-${k + 1}.jpg`);
            await correr(await ff(), ['-v', 'error', '-y', '-ss', String(((peor.duracion || 1) * f).toFixed(2)), '-i', peor.ruta, '-frames:v', '1', '-vf', 'scale=540:-2', '-q:v', '4', foto], ejecutar, { limite: 60_000 });
            if (existsSync(foto)) fotos.push(foto);
          }
          if (fotos.length) {
            const r = await redactar({ prompt: `Abre con la herramienta Read estas ${fotos.length} imágenes (fotogramas de un reel vertical):\n${fotos.join('\n')}\n\nHay un título encima del vídeo (texto, a veces sobre una caja de color). ¿En alguna de las imágenes ese título tapa los ojos o la boca de la persona? (Tapar la frente o el pelo está bien.)\nResponde SOLO con un JSON: {"tapa": true o false, "motivo": "en una frase"}`, limiteMs: 3 * 60_000 });
            const t = String(r || '');
            const d = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1));
            cara = { estado: d.tapa ? 'tapa' : 'ok', motivo: String(d.motivo || '').slice(0, 200) || null };
          }
        } catch (e) { cara = { estado: 'sin comprobar', motivo: `No se pudo mirar: ${String(e.message).slice(0, 120)}` }; } finally { rmSync(dir, { recursive: true, force: true }); }
      }
      for (const m of lista) {
        const v = db.prepare('SELECT revision FROM motor_versiones WHERE id = ?').get(m.vid);
        if (!v) continue;
        db.prepare('UPDATE motor_versiones SET revision = ? WHERE id = ?').run(JSON.stringify({ ...json(v.revision, {}), cara: cara.estado, caraMotivo: cara.motivo }), m.vid);
      }
      alCambiar();
    }
  }
  const version = (id) => {
    const v = db.prepare('SELECT * FROM motor_versiones WHERE id = ?').get(Number(id));
    if (!v) throw new MotorError('Esa versión ya no existe');
    return v;
  };
  // Editar un vídeo ya montado: su título, su gancho (otro de la grabación, un trozo de la transcripción o ninguno),
  // los estilos, los subtítulos, el tipo de edición y el caption. Se vuelve a montar solo ese vídeo.
  function editarVersion(id, cambios = {}) {
    const v = version(id);
    const p = leer(v.proyecto_id);
    if (v.cuerpo !== 'clip') throw new MotorError('Solo se pueden editar los vídeos de «Un vídeo, muchos títulos»');
    if (v.estado === 'montando' || enMarcha.has(`v${p.id}`)) throw new MotorError('Espera a que terminen de montarse los vídeos');
    const c = p.clips.find((x) => x.id === v.clip);
    let rec = json(v.receta, null) || (c?.tipo === 'entero' ? recetaDe(p, c, v.hook, v.titulo) : null);
    if (!rec) throw new MotorError('Este vídeo es de una versión anterior del Motor y no se puede editar');
    rec = { ...rec };
    if ('titulo' in cambios) {
      const t = textoTitulo(cambios.titulo);
      if (!t) throw new MotorError('Escribe el título');
      rec.titulo = t;
    }
    if ('gancho' in cambios) {
      const g = cambios.gancho;
      if (!g) rec = { ...rec, gancho: null, inicio: 0 };
      else if (Array.isArray(g.tramos) || Array.isArray(g.tramo)) {
        const r = validarTramos(Array.isArray(g.tramos) ? g.tramos : [g.tramo], p.palabras);
        if (r.error) throw new MotorError(`El gancho ${r.error}`);
        rec = { ...rec, gancho: { tramo: r.tramo, tramos: r.tramos, trozos: r.trozos, huecos: r.huecos, quitar: g.quitar ?? rec.gancho?.quitar ?? true, texto: r.texto, duracion: r.duracion, g: 0 }, inicio: rec.gancho ? rec.inicio : c?.inicio?.tiempo || 0 };
      } else if (Number(g.g) >= 1) {
        const ap = c?.ganchosVid?.[Number(g.g) - 1];
        if (!ap) throw new MotorError('Ese gancho ya no existe');
        rec = { ...rec, gancho: { tramo: ap.tramo, tramos: ap.tramos || [ap.tramo], trozos: ap.trozos, huecos: huecosGancho(ap), quitar: Boolean(ap.quitar), texto: ap.texto, duracion: ap.duracion, g: Number(g.g) }, inicio: c?.inicio?.tiempo || 0 };
      }
    }
    if (typeof cambios.quitar === 'boolean' && rec.gancho) rec.gancho = { ...rec.gancho, quitar: cambios.quitar };
    if (typeof cambios.quitarInicio === 'boolean' && rec.gancho) rec.inicio = cambios.quitarInicio ? c?.inicio?.tiempo || rec.inicio || 0 : 0;
    if (cambios.tituloEstilo && typeof cambios.tituloEstilo === 'object') rec.tituloEstilo = estiloTitulo({ ...rec.tituloEstilo, ...cambios.tituloEstilo });
    if (cambios.subEstilo && typeof cambios.subEstilo === 'object') rec.subEstilo = estiloSubs({ ...rec.subEstilo, ...cambios.subEstilo });
    if ('subtitulos' in cambios) rec.subtitulos = Boolean(cambios.subtitulos);
    if ('encuadre' in cambios) {
      if (!ENCUADRES.some((e) => e.id === cambios.encuadre)) throw new MotorError('Tipo de edición no válido');
      if (cambios.encuadre === 'doble' && !p.arriba) throw new MotorError('Para la doble pantalla, sube el vídeo de arriba en el paso 1');
      rec.encuadre = cambios.encuadre;
    }
    if ('fondo' in cambios) {
      const f = fondoValido(cambios.fondo);
      if (!f) throw new MotorError('Elige un color de fondo');
      rec.fondo = f;
    }
    if ('caption' in cambios) rec.caption = sinParentesis(String(cambios.caption || '')).slice(0, 2200).trim() || rec.caption;
    // Solo el caption: no hace falta volver a montar el vídeo
    const soloCaption = Object.keys(cambios).every((k) => k === 'caption');
    if (soloCaption) {
      db.prepare('UPDATE motor_versiones SET receta = ?, caption = ? WHERE id = ?').run(JSON.stringify(rec), rec.caption, v.id);
      if (v.pieza_id) { try { jarvis.actualizarPieza(v.pieza_id, { caption: rec.caption }); } catch { /* ya no está */ } }
      alCambiar();
      return proyecto(p.id);
    }
    quitarVersion(v);
    db.prepare("UPDATE motor_versiones SET receta = ?, estado = 'pendiente', pieza_id = NULL, error = NULL, revision = NULL, destino = NULL, caption = ? WHERE id = ?").run(JSON.stringify(rec), rec.caption, v.id);
    lanzarMontaje(p.id, [v.id]);
    return proyecto(p.id);
  }
  // Validar un vídeo y decir qué se hace con él: se queda en la biblioteca, entra en el Loop Engine (que lo programa
  // cuando haga falta) o lo publicas / programas tú, en el feed o como reel de prueba
  const DESTINOS = ['biblioteca', 'engine', 'programar', 'ahora'];
  const PRUEBAS = { feed: null, manual: 'manual', automatica: 'automatica' };
  function aprobar(id, { destino = 'biblioteca', fecha = null, hora = null, prueba = 'feed' } = {}) {
    const v = version(id);
    if (v.estado !== 'lista' && v.estado !== 'aprobada') throw new MotorError('Ese vídeo aún no está montado');
    if (!DESTINOS.includes(destino)) throw new MotorError('Elige qué hacer con el vídeo');
    if (!(prueba in PRUEBAS)) throw new MotorError('Elige si va al feed o como reel de prueba');
    if (destino === 'programar') {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(fecha || ''))) throw new MotorError('Elige el día');
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(hora || ''))) throw new MotorError('Elige la hora');
    }
    if (destino === 'engine' && !rotacion) throw new MotorError('El Loop Engine no está disponible');
    if ((destino === 'ahora' || destino === 'programar') && !v.pieza_id) throw new MotorError('Ese vídeo no tiene archivo');
    if (v.pieza_id) jarvis.actualizarPieza(v.pieza_id, { estado: 'listo' });
    const dest = { tipo: destino, cuando: new Date(ahora()).toISOString() };
    let aviso = null;
    if (destino === 'engine') rotacion.anadirDeBiblioteca({ piezas: [v.pieza_id] });
    if (destino === 'programar') {
      jarvis.actualizarPieza(v.pieza_id, { fecha, hora, ig_prueba: PRUEBAS[prueba] });
      Object.assign(dest, { fecha, hora, prueba });
      if (publicadorIg) { try { publicadorIg.marcar(v.pieza_id, true); } catch (e) { aviso = `Está en el calendario, pero no se publicará sola: ${e.message}`; } } else aviso = 'Está en el calendario; Instagram no está conectado para publicarla sola.';
    }
    if (destino === 'ahora') {
      if (!publicadorIg) throw new MotorError('Instagram no está conectado');
      jarvis.actualizarPieza(v.pieza_id, { ig_prueba: PRUEBAS[prueba] });
      Object.assign(dest, { prueba });
      publicadorIg.publicarAhora(v.pieza_id);
    }
    db.prepare("UPDATE motor_versiones SET estado = 'aprobada', destino = ? WHERE id = ?").run(JSON.stringify({ ...dest, aviso }), v.id);
    alCambiar();
    return { ok: true, aviso };
  }
  // Compartir los vídeos de una grabación como reels de prueba (solo los ven quienes no te siguen): se validan y se
  // programan todos, en el orden de las versiones (sin gancho · título 1, gancho 1 · título 1…), tantos al día como
  // digas, a las horas de la cola del Laboratorio. Entran los que están por revisar y los validados a la biblioteca
  // que aún no tienen fecha ni han salido.
  function compartirPrueba(proyectoId, { ids = null, ...opciones } = {}) {
    let vs = compartiblesDe(proyectoId);
    if (Array.isArray(ids)) {
      const elegidos = new Set(ids.map(Number));
      vs = vs.filter((v) => elegidos.has(v.id));
      if (!vs.length) throw new MotorError('Elige al menos un vídeo');
    }
    const r = programarPruebas({ ...opciones, piezas: vs.map((v) => v.pieza_id) });
    return { ...r, aprobadas: r.n };
  }
  // Programar como reels de prueba cualquier contenido (vídeos de la biblioteca o del Laboratorio), en el orden dado:
  // repartidos por días (cuántos al día y a qué horas) o todos ahora. Si es un vídeo del Laboratorio, queda validado.
  function programarPruebas({ piezas = [], prueba = 'manual', porDia = null, desde = null, horas = null, cuando = 'repartir' } = {}) {
    if (!['manual', 'automatica'].includes(prueba)) throw new MotorError('Elige cómo pasan al feed los reels de prueba');
    const lista = [...new Set((Array.isArray(piezas) ? piezas : []).map(Number))].map((id) => piezaDe(id)).filter(Boolean);
    if (!lista.length) throw new MotorError('Elige al menos un vídeo');
    const ya = lista.find((pz) => pz.ig_estado === 'publicado' || pz.ig_estado === 'procesando');
    if (ya) throw new MotorError(`«${ya.titulo}» ya está publicado o publicándose`);
    const sinVideo = lista.find((pz) => !/^video\//.test(pz.archivos?.[0]?.mime || ''));
    if (sinVideo) throw new MotorError(`«${sinVideo.titulo}» no es un vídeo: los reels de prueba tienen que serlo`);
    const deVersion = (pid) => db.prepare('SELECT id FROM motor_versiones WHERE pieza_id = ?').get(pid);
    const validar = (pid, destino) => { const v = deVersion(pid); if (v) db.prepare("UPDATE motor_versiones SET estado = 'aprobada', destino = ? WHERE id = ?").run(JSON.stringify(destino), v.id); };
    if (cuando === 'ahora') {
      if (!publicadorIg) throw new MotorError('Instagram no está conectado: no se pueden publicar ahora');
      if (lista.length > LIMITE_IG_DIA) throw new MotorError(`Instagram deja publicar ${LIMITE_IG_DIA} al día por la API: comparte como mucho ${LIMITE_IG_DIA} de golpe o repártelos por días`);
      const fallos = [];
      let n = 0;
      for (const pz of lista) {
        try {
          jarvis.actualizarPieza(pz.id, { estado: 'listo', ig_prueba: prueba });
          publicadorIg.publicarAhora(pz.id);
          validar(pz.id, { tipo: 'ahora', cuando: new Date(ahora()).toISOString(), prueba });
          n++;
        } catch (e) { fallos.push(`${pz.titulo}: ${e.message}`); }
      }
      alCambiar();
      if (!n) throw new MotorError(`No se ha podido publicar ninguno. ${fallos[0] || ''}`.trim());
      return { n, ahora: true, aviso: fallos.length ? `${fallos.length} no se han podido publicar (${fallos[0]})` : null };
    }
    const c = cola();
    const n = Math.round(Number(porDia ?? c.porDia));
    if (!(n >= 1 && n <= 50)) throw new MotorError('Entre 1 y 50 reels de prueba al día');
    // Las horas: las que elijas o, si no, las de la cola (repartidas entre las 8:00 y las 23:00 si no llegan)
    let hs = horasPruebas(n, c.horas);
    if (Array.isArray(horas)) {
      hs = [...new Set(horas.map((h) => String(h).trim()).filter(Boolean))].sort();
      if (hs.some((h) => !/^([01]\d|2[0-3]):[0-5]\d$/.test(h))) throw new MotorError('Escribe las horas así: 09:00, 13:30…');
      if (hs.length < n) throw new MotorError(`Para ${n} al día hacen falta ${n} horas distintas (has puesto ${hs.length})`);
    }
    const hoyD = hoy();
    const dia0 = desde || hoyD;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dia0)) || dia0 < hoyD) throw new MotorError('Elige desde qué día (hoy o más adelante)');
    const mias = new Set(lista.map((pz) => pz.id));
    const ocupados = new Map();
    for (const pz of jarvis.listarPiezas()) if (pz.fecha && pz.hora && !mias.has(pz.id)) { if (!ocupados.has(pz.fecha)) ocupados.set(pz.fecha, new Set()); ocupados.get(pz.fecha).add(pz.hora); }
    // Hoy, solo las horas que aún no han pasado (con 10 minutos de margen)
    if (dia0 === hoyD) {
      const m = enMadrid(ahora() + 10 * 60_000);
      const ya2 = `${m.hora}:${m.minuto}`;
      const u = ocupados.get(hoyD) || new Set();
      for (const h of hs) if (h <= ya2) u.add(h);
      ocupados.set(hoyD, u);
    }
    const plan = planCola({ pendientes: lista.map((pz) => pz.id), ocupados, desde: dia0, porDia: n, horas: hs });
    const avisos = [];
    for (const { id, fecha, hora } of plan) {
      jarvis.actualizarPieza(id, { estado: 'listo', fecha, hora, ig_prueba: prueba });
      let aviso = null;
      if (publicadorIg) { try { publicadorIg.marcar(id, true); } catch (e) { aviso = `Están en el calendario, pero no se publicarán solas: ${e.message}`; } } else aviso = 'Están en el calendario; Instagram no está conectado para publicarlas solas.';
      if (aviso) avisos.push(aviso);
      validar(id, { tipo: 'programar', cuando: new Date(ahora()).toISOString(), fecha, hora, prueba, aviso });
    }
    alCambiar();
    return { n: plan.length, desde: plan[0]?.fecha || null, hasta: plan[plan.length - 1]?.fecha || null, aviso: avisos[0] || null };
  }
  // Los vídeos montados de una grabación que aún no están publicados, publicándose ni programados (también los que están
  // en el Loop Engine: el Engine publica su propia copia en el feed, así que pueden salir además como reel de prueba)
  function compartiblesDe(proyectoId) {
    const vs = rows(db.prepare("SELECT * FROM motor_versiones WHERE proyecto_id = ? AND estado IN ('lista', 'aprobada') ORDER BY titulo, hook, id"), Number(proyectoId))
      .filter((v) => {
        const pz = piezaDe(v.pieza_id);
        if (!pz || pz.fecha || pz.ig_estado === 'publicado' || pz.ig_estado === 'procesando') return false;
        return v.estado === 'lista' || ['biblioteca', 'engine'].includes(json(v.destino, {})?.tipo || 'biblioteca');
      });
    if (!vs.length) throw new MotorError('No hay vídeos montados sin publicar ni programar en esta grabación');
    return vs;
  }
  // Meter un vídeo en el Loop Engine (o sacarlo) sin tocar lo demás: aunque ya haya salido o esté programado como reel
  // de prueba. El Engine publica su propia copia, en el feed, cuando le toque.
  const enEngine = () => { try { return new Set(rows(db.prepare('SELECT pieza_id FROM rotacion_fondo WHERE pieza_id IS NOT NULL')).map((r) => r.pieza_id)); } catch { return new Set(); } };
  function alEngine(id, { si = true } = {}) {
    if (!rotacion) throw new MotorError('El Loop Engine no está disponible');
    const v = version(id);
    if (v.estado !== 'lista' && v.estado !== 'aprobada') throw new MotorError('Ese vídeo aún no está montado');
    if (!v.pieza_id || !piezaDe(v.pieza_id)) throw new MotorError('Ese vídeo no tiene archivo');
    if (si) {
      if (!enEngine().has(v.pieza_id)) rotacion.anadirDeBiblioteca({ piezas: [v.pieza_id] });
      if (v.estado === 'lista') {
        jarvis.actualizarPieza(v.pieza_id, { estado: 'listo' });
        db.prepare("UPDATE motor_versiones SET estado = 'aprobada', destino = ? WHERE id = ?").run(JSON.stringify({ tipo: 'engine', cuando: new Date(ahora()).toISOString() }), v.id);
      }
    } else {
      const f = db.prepare('SELECT id FROM rotacion_fondo WHERE pieza_id = ?').get(v.pieza_id);
      if (f) rotacion.eliminarFondo(f.id);
      if ((json(v.destino, {})?.tipo) === 'engine') db.prepare('UPDATE motor_versiones SET destino = ? WHERE id = ?').run(JSON.stringify({ tipo: 'biblioteca', cuando: new Date(ahora()).toISOString() }), v.id);
    }
    alCambiar();
    return { ok: true, enEngine: si };
  }
  function aprobarTodas(proyectoId, opciones = {}) {
    if (opciones.destino === 'pruebas') return compartirPrueba(proyectoId, opciones);
    const vs = rows(db.prepare("SELECT * FROM motor_versiones WHERE proyecto_id = ? AND estado = 'lista'"), Number(proyectoId));
    if (opciones.destino === 'programar' || opciones.destino === 'ahora') throw new MotorError('Para publicar o programar, hazlo vídeo a vídeo');
    const avisos = [];
    for (const v of vs) { const r = aprobar(v.id, opciones); if (r.aviso) avisos.push(r.aviso); }
    return { aprobadas: vs.length, aviso: avisos[0] || null };
  }
  // La transcripción con el tiempo de cada palabra (para elegir los ganchos y para las vistas previas)
  const palabrasDe = (id) => { const p = leer(id); return { palabras: p.palabras, inicio: p.clips[0]?.inicio || null }; };
  function descartar(id) {
    const v = version(id);
    if (v.estado === 'montando') throw new MotorError('Espera a que termine de montarse');
    quitarVersion(v);
    db.prepare('DELETE FROM motor_versiones WHERE id = ?').run(v.id);
    alCambiar();
    return { ok: true };
  }
  // ---------- La cola y el calendario ----------
  const COLA = { porDia: 3, horas: HORAS_POR_DEFECTO, prueba: 'manual', publicar: true };
  const cola = () => ({ ...COLA, ...aj.leer('motor_cola', {}) });
  function ponerCola(c = {}) {
    const actual = cola();
    const porDia = Math.round(Number(c.porDia ?? actual.porDia));
    if (!(porDia >= 1 && porDia <= 50)) throw new MotorError('Entre 1 y 50 reels al día');
    const horas = Array.isArray(c.horas) ? [...new Set(c.horas.map(String).filter((h) => /^([01]\d|2[0-3]):[0-5]\d$/.test(h)))].sort() : actual.horas;
    if (horas.length < porDia) throw new MotorError(`Para ${porDia} al día hacen falta al menos ${porDia} horas distintas`);
    const prueba = 'prueba' in c ? (['manual', 'automatica'].includes(c.prueba) ? c.prueba : null) : actual.prueba;
    aj.guardar('motor_cola', { porDia, horas, prueba, publicar: 'publicar' in c ? Boolean(c.publicar) : actual.publicar });
    alCambiar();
    return cola();
  }
  const hoy = () => enMadrid(ahora()).dia;
  const versionesConPieza = () => rows(db.prepare("SELECT v.*, p.nombre AS proyecto FROM motor_versiones v JOIN motor_proyectos p ON p.id = v.proyecto_id WHERE v.estado = 'aprobada'"))
    .map((v) => ({ ...v, pieza: piezaDe(v.pieza_id) })).filter((v) => v.pieza);
  function programar() {
    const c = cola();
    const pendientes = versionesConPieza().filter((v) => !v.pieza.fecha && v.pieza.ig_estado !== 'publicado').sort((a, b) => a.id - b.id);
    if (!pendientes.length) throw new MotorError('No hay versiones aprobadas sin fecha');
    const ocupados = new Map();
    for (const p of jarvis.listarPiezas()) if (p.fecha && p.hora) { if (!ocupados.has(p.fecha)) ocupados.set(p.fecha, new Set()); ocupados.get(p.fecha).add(p.hora); }
    const plan = planCola({ pendientes: pendientes.map((v) => v.pieza.id), ocupados, desde: enMadrid(ahora() + 24 * 3600_000).dia, porDia: c.porDia, horas: c.horas });
    const errores = [];
    for (const { id, fecha, hora } of plan) {
      jarvis.actualizarPieza(id, { fecha, hora, ig_prueba: c.prueba });
      if (c.publicar && publicadorIg) {
        try { publicadorIg.marcar(id, true); } catch (e) { errores.push(`#${id}: ${e.message}`); }
      }
    }
    alCambiar();
    return { programadas: plan.length, desde: plan[0]?.fecha || null, hasta: plan[plan.length - 1]?.fecha || null, errores: errores.slice(0, 10) };
  }
  function resumenCola() {
    const c = cola();
    const d = hoy();
    const mes = d.slice(0, 7);
    const vs = versionesConPieza();
    const publicada = (p) => p.ig_estado === 'publicado' || p.estado === 'publicado';
    const enCola = vs.filter((v) => !v.pieza.fecha && !publicada(v.pieza));
    const programadas = vs.filter((v) => v.pieza.fecha && v.pieza.fecha >= d && !publicada(v.pieza));
    const publicadas = vs.filter((v) => publicada(v.pieza));
    const hasta = programadas.reduce((m, v) => (v.pieza.fecha > m ? v.pieza.fecha : m), '');
    const dias = {};
    for (const v of vs) {
      const f = v.pieza.fecha;
      if (!f) continue;
      dias[f] ||= { programadas: 0, publicadas: 0, error: 0 };
      if (publicada(v.pieza)) dias[f].publicadas++;
      else if (v.pieza.ig_estado === 'error') dias[f].error++;
      else dias[f].programadas++;
    }
    const diasCubiertos = hasta ? Math.round((Date.parse(`${hasta}T12:00:00Z`) - Date.parse(`${d}T12:00:00Z`)) / 86400_000) : 0;
    // Para tener el próximo mes cubierto al ritmo elegido
    const faltan = Math.max(0, 30 * c.porDia - programadas.length - enCola.length);
    return {
      ...c,
      hoy: d,
      enCola: enCola.length,
      programadas: programadas.length,
      publicadasMes: publicadas.filter((v) => String(v.pieza.fecha || '').startsWith(mes)).length,
      hasta: hasta || null,
      diasCubiertos,
      faltan,
      dias,
      fuera: publicadas.sort((a, b) => String(b.pieza.fecha || '').localeCompare(String(a.pieza.fecha || '')) || b.id - a.id).slice(0, 20)
        .map((v) => ({ id: v.id, titulo: v.pieza.titulo, fecha: v.pieza.fecha, hora: v.pieza.hora, enlace: v.pieza.ig_permalink || null, prueba: v.pieza.ig_prueba || null })),
      conErrores: vs.filter((v) => v.pieza.ig_estado === 'error').map((v) => ({ id: v.id, titulo: v.pieza.titulo, error: v.pieza.ig_error || 'Error al publicar' })).slice(0, 10),
    };
  }

  // ---------- Lo que ve la página ----------
  function proyecto(id) {
    const p = leer(id);
    const engine = enEngine();
    const versiones = rows(db.prepare('SELECT * FROM motor_versiones WHERE proyecto_id = ? ORDER BY clip, titulo, hook, id'), p.id).map((v) => {
      const pz = piezaDe(v.pieza_id);
      return {
        id: v.id, hook: v.hook, cuerpo: v.cuerpo, clip: v.clip, titulo: v.titulo, nombre: v.nombre, etiqueta: etiquetaDe(p, v), estado: v.estado, error: v.error,
        caption: v.caption || null, revision: json(v.revision, null), receta: json(v.receta, null), destino: json(v.destino, null),
        enEngine: Boolean(v.pieza_id && engine.has(v.pieza_id)),
        variar: v.variar || null,
        pieza: pz ? { id: pz.id, titulo: pz.titulo, fecha: pz.fecha, hora: pz.hora, estado: pz.estado, ig_estado: pz.ig_estado || null, ig_prueba: pz.ig_prueba || null, ig_permalink: pz.ig_permalink || null, archivo: pz.archivos?.[0] || null } : null,
      };
    });
    const cuerpos = p.frases.length ? montarCuerpos(p.frases, p.cta) : [];
    const usables = cuerpos.filter((c) => p.cuerpos.includes(c.id) && !c.igualQue && c.bloques.length).length;
    const hechas = new Set(rows(db.prepare('SELECT * FROM motor_versiones WHERE proyecto_id = ?'), p.id).map(claveDe));
    const todas = p.bruto && (p.modo === 'cortes' ? p.clips.length : p.frases.length) ? combinaciones(p) : [];
    const { palabras, ...resto } = p; // las palabras no viajan a la página (pesan mucho); solo cuántas hay
    // Para la vista previa de los subtítulos: las palabras de los primeros 10 s de lo que se va a ver
    const c0 = p.clips[0];
    const desde = p.entero && p.apertura && c0?.inicio?.tiempo ? c0.inicio.tiempo : 0;
    return {
      ...resto,
      palabras: palabras.length,
      // Cambia cuando corriges el texto: así la página vuelve a pedir las palabras
      palabrasClave: `${palabras.length}-${palabras.reduce((h, w, i) => (w[3] === undefined ? h : (h * 31 + i * 7 + [...w[2]].reduce((x, ch) => x + ch.charCodeAt(0), 0)) % 1e9), 0)}`,
      muestra: { desde, palabras: palabras.filter(([a]) => a >= desde && a < desde + 10) },
      clips: p.clips.map((c) => ({
        ...c,
        // Los ganchos con la palabra de antes y la de después (para alargarlos o acortarlos desde la página)
        ...(c.ganchosVid ? { ganchosVid: c.ganchosVid.map((g) => ({ ...g, antes: palabras[g.tramo[0] - 1]?.[2] || null, despues: palabras[g.tramo[1] + 1]?.[2] || null })) } : {}),
        ...(c.tipo === 'entero' ? { listas: (c.listas || []).map((l, g) => l.map((it, k) => ({ ...it, base: baseCaption(c, it), hecho: hechas.has(g ? `c${c.id}:g${g}:${k + 1}` : `c${c.id}:${k + 1}`) }))) } : {}),
        caption: c.tipo === 'entero' ? null : captionClip(c), captions: c.tipo !== 'entero' && c.ganchos ? c.titulos.map((_, k) => captionClip(c, k + 1)) : null })),
      cuerposMontados: cuerpos,
      total: p.modo === 'cortes' ? (p.bruto && p.clips.length ? combinaciones(p).length : 0) : Math.max(1, p.hooks.length) * usables,
      nuevas: todas.filter((c) => !hechas.has(c.clave)).length,
      versiones,
      trabajando: ['v', 't', 'c'].some((k) => enMarcha.has(`${k}${p.id}`)),
      escribiendo: enMarcha.has(`e${p.id}`) || enMarcha.has(`l${p.id}`),
      buscandoGanchos: enMarcha.has(`g${p.id}`),
    };
  }
  function estado() {
    const proyectos = rows(db.prepare('SELECT id FROM motor_proyectos ORDER BY id DESC')).map((p) => proyecto(p.id));
    return { proyectos, cuerpos: CUERPOS, encuadres: ENCUADRES, titulo: TITULO, fuentes: FUENTES.map(({ id, nombre }) => ({ id, nombre })), animaciones: ANIMACIONES, firma: firma(), cola: resumenCola(), transcripcion: sttConfigurado(env), jarvis: Boolean(redactar), instagram: publicadorIg?.estado?.() || { disponible: false } };
  }

  // Para La Oficina: lo que está en marcha (t = transcribiendo, c = sacando clips, v = montando)
  const actividad = () => [...enMarcha].map((k) => ({ que: { t: 'transcribiendo', c: 'sacando clips', v: 'montando vídeos', e: 'escribiendo captions', l: 'escribiendo captions', g: 'buscando ganchos' }[k[0]], proyecto: (() => { try { return leer(k.slice(1)).nombre; } catch { return null; } })() }));

  return { actividad, estado, crear, actualizar, borrar, transcribir, sacarClips, escribirCaptions, sacarGanchos, crearVersiones, versionar, reanudar, aprobar, aprobarTodas, alEngine, programarPruebas, descartar, editarVersion, palabras: palabrasDe, cola, ponerCola, programar, resumenCola, proyecto, firma, ponerFirma };
}
