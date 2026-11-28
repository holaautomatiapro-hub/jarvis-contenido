// Token del acceso externo (p. ej. para Grok). Se enseña UNA vez; en el .env solo queda su huella (API_EXTERNA_HASH).
//   npm run token-api              → crea un token nuevo (el anterior deja de valer al momento)
//   npm run token-api -- --revocar → lo anula (el acceso externo queda cerrado)
// JARVIS lo aplica sin reiniciar. Guía: docs/API-EXTERNA.md
import { asegurarEnv, guardarEnv, ENV_PATH } from '../server/env-archivo.js';
import { huella, nuevoToken } from '../server/pasarela.js';

const ruta = asegurarEnv(ENV_PATH);
if (process.argv.includes('--revocar')) {
  guardarEnv({ API_EXTERNA_HASH: '' }, ruta);
  console.log('  ✓ Token revocado: el acceso externo queda cerrado.');
  process.exit(0);
}
const token = nuevoToken();
guardarEnv({ API_EXTERNA_HASH: huella(token) }, ruta);
console.log('\n  Token del acceso externo (cópialo ahora: no se vuelve a enseñar):\n');
console.log(`  ${token}\n`);
console.log('  Pásaselo a tu asistente por un canal privado, como cabecera:  Authorization: Bearer <token>');
console.log('  Para anularlo: npm run token-api -- --revocar\n');
