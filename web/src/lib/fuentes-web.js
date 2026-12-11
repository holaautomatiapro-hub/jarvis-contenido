// Las letras de las imágenes, para la vista previa del navegador (ver fuentes.js). La vista previa va en un iframe
// aislado que no puede pedir archivos al servidor, así que se descargan aquí una vez y se le pasan como data: URL.
import { useEffect, useState } from 'react';
import roboto400 from '../assets/fuentes/roboto-400.woff2?url';
import roboto500 from '../assets/fuentes/roboto-500.woff2?url';
import inter400 from '../assets/fuentes/inter-400.woff2?url';
import inter600 from '../assets/fuentes/inter-600.woff2?url';
import inter700 from '../assets/fuentes/inter-700.woff2?url';

const ARCHIVOS = {
  'roboto-400.woff2': roboto400, 'roboto-500.woff2': roboto500,
  'inter-400.woff2': inter400, 'inter-600.woff2': inter600, 'inter-700.woff2': inter700,
};
const aDatos = (blob) => new Promise((ok, mal) => { const r = new FileReader(); r.onload = () => ok(String(r.result).replace(/^data:[^;]*;/, 'data:font/woff2;')); r.onerror = mal; r.readAsDataURL(blob); });
let cargadas = null;
let promesa = null;
function cargar() {
  promesa ||= Promise.all(Object.entries(ARCHIVOS).map(async ([nombre, url]) => [nombre, await aDatos(await (await fetch(url)).blob())]))
    .then((l) => { cargadas = Object.fromEntries(l); return cargadas; })
    .catch(() => { promesa = null; return {}; });
  return promesa;
}
// Las letras listas para la página ({} mientras se descargan: entretanto la vista previa usa las del sistema)
export function useFuentes() {
  const [f, setF] = useState(cargadas || {});
  useEffect(() => { if (!cargadas) { let vivo = true; cargar().then((x) => vivo && setF(x)); return () => { vivo = false; }; } return undefined; }, []);
  return f;
}
