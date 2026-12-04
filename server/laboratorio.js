import path from 'node:path';
import os from 'node:os';
import { createWriteStream, existsSync, mkdirSync, rmSync, statSync } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { ROOT } from './config.js';
import { nombreSeguro } from './archivos.js';
import { createLeadMagnets } from './leadmagnets.js';
import { createImagenes } from './imagenes.js';

// La carpeta de trabajo del Laboratorio (fuera del vault: lo que hay pesa mucho). En Laboratorio ya solo está el Motor
// de reels (server/motor-reels.js); de aquí siguen usándose, desde otras partes de JARVIS:
//   leadmagnets/        los lead magnets (se publican desde Contenido → Lead magnets)
//   imagenes/           los encargos de imágenes y vídeo (Higgsfield) y _mi-cara/ (las fotos de Fotos IA, en Contenido)
//   .venv/              Python con sus librerías (transcripciones de los captions, recorte de fotos de los diseños);
//                       lo prepara scripts/preparar-laboratorio.sh
// Los clips de testimonios y el editor de reels con el plugin se han quitado.

export class LaboratorioError extends Error {
  constructor(m) { super(m); this.publico = true; }
}

const CARPETAS = ['leadmagnets', 'imagenes/_referencias', 'imagenes/_mi-cara'];
const VIDEO = /\.(mp4|mov|m4v|mkv|webm)$/i;
const IMAGEN = /\.(jpe?g|png|webp)$/i;
const MIME = { mp4: 'video/mp4', mov: 'video/quicktime', m4v: 'video/x-m4v', mkv: 'video/x-matroska', webm: 'video/webm', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', md: 'text/markdown; charset=utf-8', json: 'application/json', html: 'text/html; charset=utf-8' };
const MAX_SUBIDA = 8 * 1024 ** 3;
// Lo que se puede abrir desde el navegador
const VISIBLES = ['leadmagnets', 'imagenes'];

export function createLaboratorio({ dir, jarvis, vaultPath = null, env = process.env, leadmagnetsOpc = {}, imagenesOpc = {}, log = () => {} }) {
  const base = path.resolve(dir);
  const leadmagnets = createLeadMagnets({ base, vaultPath, jarvis, env, log, ...leadmagnetsOpc });
  const imagenes = createImagenes({ base, jarvis, env, ...imagenesOpc });
  const venv = path.join(base, '.venv');
  const binVenv = path.join(venv, process.platform === 'win32' ? 'Scripts' : 'bin');
  const python = () => (env.LABORATORIO_PYTHON || (existsSync(path.join(binVenv, process.platform === 'win32' ? 'python.exe' : 'python')) ? path.join(binVenv, process.platform === 'win32' ? 'python.exe' : 'python') : null));

  function iniciar() {
    for (const c of CARPETAS) mkdirSync(path.join(base, ...c.split('/')), { recursive: true });
  }

  // Ruta segura dentro de la carpeta de trabajo
  function ruta(rel, { visibles = true } = {}) {
    const limpio = String(rel || '').replace(/\\/g, '/').replace(/^\/+/, '');
    const abs = path.resolve(base, limpio);
    if (!abs.startsWith(base + path.sep)) throw new LaboratorioError('Ruta fuera del Laboratorio');
    if (limpio.split('/').some((p) => p.startsWith('.') || p === '')) throw new LaboratorioError('Ruta no permitida');
    if (visibles && !VISIBLES.includes(limpio.split('/')[0])) throw new LaboratorioError('Ruta no permitida');
    return abs;
  }

  const estado = () => ({ carpeta: base, python: Boolean(python()) });

  // ---------- Subir: fotos de tu cara (Fotos IA) e imágenes de referencia ----------
  async function subir(stream, { tipo, nombre }) {
    iniciar();
    const n = nombreSeguro(nombre);
    let carpeta;
    if (tipo === 'referencia') {
      if (!IMAGEN.test(n) && !VIDEO.test(n)) throw new LaboratorioError('Sube una imagen (jpg, png, webp) o un vídeo');
      carpeta = 'imagenes/_referencias';
    } else if (tipo === 'cara') {
      if (!IMAGEN.test(n)) throw new LaboratorioError('Sube fotos (jpg, png o webp)');
      carpeta = 'imagenes/_mi-cara';
    } else throw new LaboratorioError('Tipo de archivo no válido');
    mkdirSync(path.join(base, carpeta), { recursive: true });
    // Sin pisar otro con el mismo nombre
    let final = n;
    for (let i = 2; existsSync(path.join(base, carpeta, final)); i++) final = n.replace(/(\.[^.]+)$/, `-${i}$1`);
    const destino = path.join(base, carpeta, final);
    let tamano = 0;
    try {
      await pipeline(stream, async function* (fuente) {
        for await (const trozo of fuente) {
          tamano += trozo.length;
          if (tamano > MAX_SUBIDA) throw new LaboratorioError('El archivo pesa más de 8 GB');
          yield trozo;
        }
      }, createWriteStream(destino));
    } catch (e) {
      rmSync(destino, { force: true });
      throw e instanceof LaboratorioError ? e : new LaboratorioError(`No se pudo guardar «${nombre}»`);
    }
    if (!tamano) { rmSync(destino, { force: true }); throw new LaboratorioError('El archivo está vacío'); }
    const rel = `${carpeta}/${final}`;
    return { ruta: rel, nombre: path.basename(rel), tamano };
  }

  function archivo(rel) {
    const abs = ruta(rel);
    if (!existsSync(abs) || !statSync(abs).isFile()) throw new LaboratorioError('Ese archivo ya no está');
    return { abs, mime: MIME[path.extname(abs).slice(1).toLowerCase()] || 'application/octet-stream' };
  }

  function borrar(rel) {
    const abs = ruta(rel);
    if (String(rel).split('/')[0] !== 'imagenes') throw new LaboratorioError('Eso no se puede borrar desde aquí');
    rmSync(abs, { recursive: true, force: true });
    return { ok: true };
  }

  // ---------- Claude para los lead magnets y las imágenes ----------
  // Permisos de Bash: solo lo que hace falta (comprobar una página en móvil, bajar lo generado). Sin npm ni mv.
  const BASH = ['python', 'python3', 'py', 'ffmpeg', 'ffprobe', 'npx', 'node', 'ls', 'cd', 'mkdir', 'cp', 'cat', 'head', 'tail', 'wc', 'echo', 'pwd'].map((c) => `Bash(${c}:*)`);
  // El conector de Higgsfield (si está añadido y con sesión iniciada): imágenes y vídeo con tus créditos
  const MCP_EXTRA = ['mcp__higgsfield'];
  function entorno() {
    const extraPath = [python() ? binVenv : null].filter(Boolean);
    return {
      cwd: base,
      pluginDirs: [],
      herramientasExtra: [...BASH, ...MCP_EXTRA],
      env: {
        PATH: [...extraPath, env.PATH || process.env.PATH || ''].join(path.delimiter),
        PYTHONIOENCODING: 'utf-8',
        BASH_DEFAULT_TIMEOUT_MS: '3600000',
        BASH_MAX_TIMEOUT_MS: '7200000',
      },
      sistema: `Carpeta de trabajo (la actual): ${base}
Python con sus librerías: el comando \`python\` (ya está en el PATH).
Imágenes y vídeo con Higgsfield (herramientas mcp__higgsfield): lo generado se baja a imagenes/<encargo>/ con node "${path.join(ROOT, 'laboratorio', 'higgsfield.mjs')}"; mira siempre el coste antes de generar.
Lead magnets: en leadmagnets/<nombre>/index.html; compruébalos en móvil con node "${path.join(ROOT, 'laboratorio', 'captura.mjs')}" <ruta del html>. Se publican desde Contenido → Lead magnets.${vaultPath ? `
Su vault (memoria de JARVIS): ${path.resolve(vaultPath)} — CLAUDE.md (su negocio), _voz.md (su voz) y _diseno/ (su sistema de diseño: colores, letras, @usuario).` : ''}`,
    };
  }

  return { dir: base, leadmagnets, imagenes, python, iniciar, estado, subir, archivo, borrar, entorno, ruta };
}

export const carpetaPorDefecto = (envObj = process.env) => envObj.LABORATORIO_PATH || path.join(os.homedir(), 'JARVIS-Laboratorio');
