// Las letras de las imágenes del Laboratorio → Frases, para hacerlas en el servidor (ver web/src/lib/fuentes.js)
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { ARCHIVOS_FUENTES } from '../web/src/lib/fuentes.js';

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'src', 'assets', 'fuentes');
let cache = null;
export function urlsFuentes() {
  if (cache) return cache;
  cache = {};
  for (const pesos of Object.values(ARCHIVOS_FUENTES)) {
    for (const archivo of Object.values(pesos)) {
      const p = path.join(DIR, archivo);
      if (existsSync(p)) cache[archivo] = `data:font/woff2;base64,${readFileSync(p).toString('base64')}`;
    }
  }
  return cache;
}
