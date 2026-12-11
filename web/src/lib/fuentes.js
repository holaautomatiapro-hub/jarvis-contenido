// Las letras de las imágenes del Laboratorio → Frases van dentro de JARVIS (no se usan las del ordenador): así la
// imagen sale igual en cualquier PC. Roboto (la de WhatsApp en Android) para los chats e Inter (la más parecida a la del
// iPhone y X) para los posts estilo tweet y las notas. Las dos son libres (SIL Open Font License; ver
// web/src/assets/fuentes). La página recibe los archivos como data: URL (`urls`: nombre de archivo → data URL), porque
// la vista previa va en un iframe aislado y la imagen se hace en una página sin servidor detrás.
export const ARCHIVOS_FUENTES = {
  JRoboto: { 400: 'roboto-400.woff2', 500: 'roboto-500.woff2' },
  JInter: { 400: 'inter-400.woff2', 600: 'inter-600.woff2', 700: 'inter-700.woff2' },
};
export function cssFuentes(urls = {}, familia) {
  return Object.entries(ARCHIVOS_FUENTES[familia] || {})
    .filter(([, archivo]) => urls[archivo])
    .map(([peso, archivo]) => `@font-face{font-family:'${familia}';font-style:normal;font-weight:${peso};font-display:block;src:url(${urls[archivo]}) format('woff2')}`)
    .join('');
}
// En la página: esperar a que estén cargadas todas las letras declaradas antes de medir y de dar la imagen por lista
export const CARGAR_FUENTES = 'Promise.all([...(document.fonts||[])].map((f)=>f.load().catch(()=>0)))';
