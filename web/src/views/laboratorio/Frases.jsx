import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import Icon from '../../components/Icon.jsx';
import { api, useRecurso } from '../../lib/api.js';
import { Modal, subirArchivo } from '../contenido/comun.jsx';
import { htmlFrase, ANCHO_FRASE, ALTO_FRASE } from '../../lib/frase.js';
import { useFuentes } from '../../lib/fuentes-web.js';
import { htmlChat, LADO_CHAT, CHAT_INICIAL, MAX_BURBUJAS, TEMAS_CHAT, temaChat, PALETA_PERSONA, PALETA_BURBUJA, tipoBurbuja, conContenido } from '../../lib/chat.js';
import { htmlNota, ANCHO_NOTA, ALTO_NOTA, notaInicial, CASILLA } from '../../lib/nota.js';
import { htmlComentarios, comentariosInicial, MAX_COMENTARIOS, conTexto } from '../../lib/comentarios.js';
import { htmlRecordatorios, recordatoriosInicial, COLORES_RECORDATORIOS, tareasRecordatorios } from '../../lib/recordatorios.js';
import { htmlNotion, notionInicial } from '../../lib/notion.js';
import { htmlNotificaciones, notificacionesInicial, notiNueva, APPS_NOTI, MAX_NOTIS, MAX_LAMINAS_NOTIS } from '../../lib/notificaciones.js';
import { FormPruebas, cuerpoPruebas, pruebasInicial } from './MotorPiezas.jsx';

// Laboratorio → Frases: imágenes estilo tweet con tu foto, tu nombre y tu usuario. Las escribes tú o las saca JARVIS de
// un vídeo; las validas (o las editas) y JARVIS hace la imagen, que va a la biblioteca, al Loop Engine o a reel de prueba.
// Con `proyecto`, solo las de ese vídeo (dentro de la grabación del Motor) y el botón para sacarlas.

// La vista previa: la misma página con la que el servidor hace la imagen, a escala
function VistaHtml({ html, w, h, ancho, onClick }) {
  const k = ancho / w;
  return (
    <div className={`fr-vista${onClick ? ' fr-ampliable' : ''}`} style={{ width: ancho, height: h * k }} onClick={onClick} title={onClick ? 'Ver más grande' : undefined}>
      <iframe title="Vista previa" srcDoc={html} style={{ width: w, height: h, transform: `scale(${k})` }} sandbox="allow-scripts" />
    </div>
  );
}
export function VistaFrase({ plantilla, texto, ancho = 270, onClick }) {
  const fuentes = useFuentes();
  const html = useMemo(() => htmlFrase({ plantilla, texto, fuentes }), [plantilla, texto, fuentes]);
  return <VistaHtml html={html} w={ANCHO_FRASE} h={ALTO_FRASE} ancho={ancho} onClick={onClick} />;
}
// El fondo de los chats (la imagen que subes en Mensaje WhatsApp): lo comparten todas las vistas previas
export const FondoChat = createContext(null);
export function VistaChat({ datos, ancho = 270, onClick }) {
  const fuentes = useFuentes();
  const fondos = useContext(FondoChat);
  const f = fondos?.[temaChat(datos)] || null;
  const miFoto = datos?.yo?.foto?.url || fondos?.miFoto || null;
  const html = useMemo(() => htmlChat({ datos, miFoto, fondo: f?.url || null, contraste: f?.contraste, fuentes }), [datos, miFoto, f, fuentes]);
  return <VistaHtml html={html} w={LADO_CHAT} h={LADO_CHAT} ancho={ancho} onClick={onClick} />;
}
export function VistaNota({ datos, ancho = 270, onClick }) {
  const fuentes = useFuentes();
  const html = useMemo(() => htmlNota({ datos, fuentes }), [datos, fuentes]);
  return <VistaHtml html={html} w={ANCHO_NOTA} h={ALTO_NOTA} ancho={ancho} onClick={onClick} />;
}
// Comentarios de Instagram, Recordatorios y Notion: 1080×1350, como los posts
function VistaPagina({ html, ancho, onClick }) { return <VistaHtml html={html} w={ANCHO_FRASE} h={ALTO_FRASE} ancho={ancho} onClick={onClick} />; }
export function VistaComentarios({ datos, plantilla, ancho = 270, onClick }) {
  const fuentes = useFuentes();
  const html = useMemo(() => htmlComentarios({ datos, plantilla, fuentes }), [datos, plantilla, fuentes]);
  return <VistaPagina html={html} ancho={ancho} onClick={onClick} />;
}
export function VistaRecordatorios({ datos, ancho = 270, onClick }) {
  const fuentes = useFuentes();
  const html = useMemo(() => htmlRecordatorios({ datos, fuentes }), [datos, fuentes]);
  return <VistaPagina html={html} ancho={ancho} onClick={onClick} />;
}
export function VistaNotificaciones({ datos, lamina = 0, ancho = 270, onClick }) {
  const fuentes = useFuentes();
  const html = useMemo(() => htmlNotificaciones({ datos, lamina: datos?.laminas?.[lamina] || datos?.laminas?.[0], fuentes }), [datos, lamina, fuentes]);
  return <VistaPagina html={html} ancho={ancho} onClick={onClick} />;
}
export function VistaNotion({ datos, ancho = 270, onClick }) {
  const fuentes = useFuentes();
  const html = useMemo(() => htmlNotion({ datos, fuentes }), [datos, fuentes]);
  return <VistaPagina html={html} ancho={ancho} onClick={onClick} />;
}
// Lo que se ve: la imagen hecha o, si aún no está, la vista previa. En un carrusel, la lámina `n` (por defecto, la
// primera) y cuántas lleva.
function Vista({ f, plantilla, ancho, onClick, n = 0 }) {
  const hechas = f.estado === 'hecha' ? f.imagen?.archivos || (f.imagen?.archivo ? [f.imagen.archivo] : []) : [];
  const laminas = ['carrusel', 'notificaciones'].includes(f.tipo) ? f.datos?.laminas || [] : [];
  const total = hechas.length > 1 ? hechas.length : laminas.length;
  const k = Math.min(n, Math.max(0, total - 1));
  const vista = hechas.length ? <img className="fr-img" src={hechas[Math.min(k, hechas.length - 1)].url} alt="" loading="lazy" style={{ width: ancho }} onClick={onClick} title={onClick ? 'Ver más grande' : undefined} />
    : f.tipo === 'nota' ? <VistaNota datos={f.datos} ancho={ancho} onClick={onClick} />
      : f.tipo === 'chat' ? <VistaChat datos={f.datos} ancho={ancho} onClick={onClick} />
        : f.tipo === 'comentarios' ? <VistaComentarios datos={f.datos} plantilla={plantilla} ancho={ancho} onClick={onClick} />
          : f.tipo === 'recordatorios' ? <VistaRecordatorios datos={f.datos} ancho={ancho} onClick={onClick} />
            : f.tipo === 'notion' ? <VistaNotion datos={f.datos} ancho={ancho} onClick={onClick} />
              : f.tipo === 'notificaciones' ? <VistaNotificaciones datos={f.datos} lamina={k} ancho={ancho} onClick={onClick} />
              : <VistaFrase plantilla={plantilla} texto={f.tipo === 'carrusel' ? laminas[k] || '' : f.texto} ancho={ancho} onClick={onClick} />;
  if (total < 2) return vista;
  return <div className="fr-carrusel">{vista}<span className="fr-laminas">{k + 1}/{total}</span></div>;
}
// Ver una imagen grande (clic fuera o Esc para cerrar; en un carrusel, las flechas pasan de lámina)
function Grande({ f, plantilla, cerrar }) {
  const [n, setN] = useState(0);
  const total = f.tipo === 'carrusel' ? Math.max(f.imagen?.archivos?.length || 0, f.datos?.laminas?.length || 0) : 1;
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') cerrar(); if (e.key === 'ArrowRight') setN((x) => Math.min(total - 1, x + 1)); if (e.key === 'ArrowLeft') setN((x) => Math.max(0, x - 1)); };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [cerrar, total]);
  const [w, h] = f.tipo === 'chat' ? [LADO_CHAT, LADO_CHAT] : [ANCHO_FRASE, ALTO_FRASE];
  const ancho = Math.floor(Math.min(window.innerWidth * 0.92, (window.innerHeight * 0.88 * w) / h, w));
  const paso = (a) => (e) => { e.stopPropagation(); setN((x) => Math.min(total - 1, Math.max(0, x + a))); };
  return (
    <div className="modal-fondo fr-grande" onMouseDown={cerrar} role="dialog" aria-modal="true" aria-label="Imagen">
      {total > 1 && <button type="button" className="icon-btn fr-flecha" disabled={!n} onMouseDown={paso(-1)} title="Lámina anterior">‹</button>}
      <Vista f={f} plantilla={plantilla} ancho={ancho} n={n} />
      {total > 1 && <button type="button" className="icon-btn fr-flecha" disabled={n >= total - 1} onMouseDown={paso(1)} title="Lámina siguiente">›</button>}
    </div>
  );
}

// La ventana de crear o editar de los formatos nuevos: los campos a la izquierda y la vista previa a la derecha
function EditorBase({ f, tipo, titulo, d, listo, vista, cerrar, hacer, children }) {
  const [guardando, setGuardando] = useState(false);
  const guardar = async () => {
    setGuardando(true);
    const r = await hacer(() => (f ? api(`/api/frases/${f.id}`, { method: 'PATCH', body: { datos: d } }) : api('/api/frases', { method: 'POST', body: { tipo, datos: d } })), f?.estado === 'hecha' ? 'Editado: valídalo para rehacer la imagen.' : 'Guardado: revísalo y valídalo.');
    setGuardando(false);
    if (r) cerrar();
  };
  return (
    <Modal titulo={titulo} onClose={cerrar} ancho={1040} cerrarFuera={false}>
      <div className="fr-chat">
        <div className="fr-chat-campos">{children}</div>
        <div className="fr-chat-vista">
          {vista}
          <div className="motor-fila">
            <button className="btn btn-sec" onClick={cerrar}>Cancelar</button>
            <button className="btn" disabled={!listo || guardando} onClick={guardar}><Icon name="check" size={14} />Guardar</button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
const copia = (x) => JSON.parse(JSON.stringify(x));
const mover = (l, i, a) => { const j = i + a; if (j < 0 || j >= l.length) return l; const c = [...l]; [c[i], c[j]] = [c[j], c[i]]; return c; };
function Flechas({ i, n, mov, quitar }) {
  return (
    <>
      <button type="button" className="icon-btn" title="Subir" disabled={!i} onClick={() => mov(i, -1)}>↑</button>
      <button type="button" className="icon-btn" title="Bajar" disabled={i === n - 1} onClick={() => mov(i, 1)}>↓</button>
      <button type="button" className="icon-btn" title="Quitar" disabled={n < 2} onClick={() => quitar(i)}><Icon name="trash" size={14} /></button>
    </>
  );
}

// Un carrusel: varias láminas estilo tweet, con tu cabecera
const MAX_LAMINAS = 10;
function EditorCarrusel({ f = null, plantilla, cerrar, hacer }) {
  const [d, setD] = useState(() => (f?.datos ? copia(f.datos) : { laminas: ['', '', ''] }));
  const [ver, setVer] = useState(0);
  const lamina = (i, t) => setD((x) => ({ laminas: x.laminas.map((y, j) => (j === i ? t : y)) }));
  const llenas = d.laminas.filter((t) => t.trim()).length;
  return (
    <EditorBase f={f} tipo="carrusel" titulo={f ? 'Editar el carrusel' : 'Nuevo carrusel'} d={d} listo={llenas >= 2} cerrar={cerrar} hacer={hacer}
      vista={<><VistaFrase plantilla={plantilla} texto={d.laminas[Math.min(ver, d.laminas.length - 1)] || ' '} ancho={380} /><small className="t-dim">Lámina {Math.min(ver, d.laminas.length - 1) + 1} de {d.laminas.length}</small></>}>
      <span className="label">Las láminas</span>
      {d.laminas.map((t, i) => (
        <div key={i} className={`fr-burbuja${ver === i ? ' yo' : ''}`} onFocus={() => setVer(i)}>
          <div className="me-fila"><b>{i === 0 ? '1 · Gancho' : i === d.laminas.length - 1 ? `${i + 1} · Cierre` : `${i + 1}`}</b>
            <Flechas i={i} n={d.laminas.length} mov={(a, b) => { setD((x) => ({ laminas: mover(x.laminas, a, b) })); setVer(a + b); }} quitar={(a) => setD((x) => ({ laminas: x.laminas.filter((_, j) => j !== a) }))} /></div>
          <textarea className="campo" rows={3} value={t} placeholder={i === 0 ? 'La frase que hace parar el scroll' : 'Deja una línea en blanco entre párrafos'} onChange={(e) => lamina(i, e.target.value)} />
        </div>
      ))}
      {d.laminas.length < MAX_LAMINAS && <div className="me-fila"><button type="button" className="btn btn-sec" onClick={() => { setD((x) => ({ laminas: [...x.laminas, ''] })); setVer(d.laminas.length); }}><Icon name="plus" size={14} />Añadir lámina</button></div>}
      <small className="t-dim">De 2 a 10 láminas, con tu cabecera de Post Instagram. Las vacías no salen. En Instagram y en el Loop Engine sale como carrusel; como reel de prueba va como un reel con las láminas seguidas.</small>
    </EditorBase>
  );
}

// Notificaciones del móvil: la pantalla de bloqueo con notificaciones (Calendly, WhatsApp, Instagram, el setter…), en
// una o varias láminas. Los iconos y las fotos los subes tú; JARVIS recuerda el último icono de cada app en este navegador.
const leerIconos = () => { try { return JSON.parse(localStorage.getItem('frases_iconos_noti') || '{}'); } catch { return {}; } };
const guardarIcono = (app, cual, a) => { try { const x = leerIconos(); x[app] = { ...(x[app] || {}), [cual]: a }; localStorage.setItem('frases_iconos_noti', JSON.stringify(x)); } catch { /* sin almacenamiento */ } };
function EditorNotificaciones({ f = null, cerrar, hacer }) {
  const [d, setD] = useState(() => {
    if (f?.datos) return copia(f.datos);
    const x = notificacionesInicial();
    const ic = leerIconos().calendly || {};
    x.laminas[0].notis[0] = { ...x.laminas[0].notis[0], icono: ic.icono || null, imagen: ic.imagen || null };
    try { const fo = JSON.parse(localStorage.getItem('frases_fondo_noti') || 'null'); if (fo) x.fondo = fo; } catch { /* nada */ }
    return x;
  });
  const [ver, setVer] = useState(0);
  const [subiendo, setSubiendo] = useState(null);
  const lam = Math.min(ver, d.laminas.length - 1);
  const ponLamina = (i, c) => setD((x) => ({ ...x, laminas: x.laminas.map((l, j) => (j === i ? { ...l, ...c } : l)) }));
  const ponNoti = (i, k, c) => setD((x) => ({ ...x, laminas: x.laminas.map((l, j) => (j === i ? { ...l, notis: l.notis.map((n, m) => (m === k ? { ...n, ...c } : n)) } : l)) }));
  const nueva = (app) => { const ic = leerIconos()[app] || {}; return { ...notiNueva(app), icono: ic.icono || null, imagen: ic.imagen || null }; };
  const cambiarApp = (i, k, app) => { const ic = leerIconos()[app] || {}; ponNoti(i, k, { app, nombre: APPS_NOTI[app].nombre, texto: d.laminas[i].notis[k].texto || APPS_NOTI[app].texto, icono: ic.icono || null, imagen: ic.imagen || null }); };
  const subir = async (file, donde) => {
    if (!file) return;
    setSubiendo(donde.clave);
    try {
      const a = await subirArchivo(file);
      if (donde.fondo) { setD((x) => ({ ...x, fondo: a })); try { localStorage.setItem('frases_fondo_noti', JSON.stringify(a)); } catch { /* nada */ } }
      else { ponNoti(donde.i, donde.k, { [donde.cual]: a }); guardarIcono(d.laminas[donde.i].notis[donde.k].app, donde.cual, a); }
    } catch (e) { window.alert(e.message); } finally { setSubiendo(null); }
  };
  const Subir = ({ texto, donde, puesto, quitar }) => (
    <span className="me-fila">
      <label className="btn btn-sec" style={{ cursor: 'pointer' }}>{subiendo === donde.clave ? 'Subiendo…' : texto}<input type="file" accept="image/*" hidden onChange={(e) => { subir(e.target.files?.[0], donde); e.target.value = ''; }} /></label>
      {puesto && <button type="button" className="link-btn" onClick={quitar}>Quitar</button>}
    </span>
  );
  const hayNoti = d.laminas.some((l) => l.notis.some((n) => n.texto.trim() || n.remitente.trim()));
  const l = d.laminas[lam];
  return (
    <EditorBase f={f} tipo="notificaciones" titulo={f ? 'Editar las notificaciones' : 'Nuevas notificaciones'} d={d} listo={hayNoti} cerrar={cerrar} hacer={hacer}
      vista={<><VistaNotificaciones datos={d} lamina={lam} ancho={380} /><small className="t-dim">Lámina {lam + 1} de {d.laminas.length}</small></>}>
      <span className="label">La pantalla</span>
      <div className="me-fila">
        <label className="mp-campo"><span className="label">Hora</span><input className="campo" value={d.hora} onChange={(e) => setD((x) => ({ ...x, hora: e.target.value }))} style={{ width: 100 }} /></label>
        <label className="mp-campo" style={{ flex: 1 }}><span className="label">Fecha (vacía: la de hoy)</span><input className="campo" value={d.fecha} placeholder="Sábado, 13 de diciembre" onChange={(e) => setD((x) => ({ ...x, fecha: e.target.value }))} /></label>
      </div>
      <div className="me-fila">
        <Subir texto={d.fondo ? 'Cambiar el fondo' : 'Fondo de pantalla'} donde={{ clave: 'fondo', fondo: true }} puesto={d.fondo} quitar={() => { setD((x) => ({ ...x, fondo: null })); try { localStorage.removeItem('frases_fondo_noti'); } catch { /* nada */ } }} />
        <label className="mp-campo"><span className="label">Oscurecer el fondo: {d.oscurecer}%</span><input type="range" min="0" max="80" value={d.oscurecer} onChange={(e) => setD((x) => ({ ...x, oscurecer: Number(e.target.value) }))} /></label>
      </div>
      <div className="me-fila"><span className="label">Láminas</span>
        <div className="seg">{d.laminas.map((_, i) => <button key={i} type="button" className={lam === i ? 'on' : ''} onClick={() => setVer(i)}>{i + 1}</button>)}</div>
        {d.laminas.length < MAX_LAMINAS_NOTIS && <button type="button" className="btn btn-sec" onClick={() => { setD((x) => ({ ...x, laminas: [...x.laminas, { titulo: '', notis: [nueva('calendly')] }] })); setVer(d.laminas.length); }}><Icon name="plus" size={14} />Añadir lámina</button>}
        {d.laminas.length > 1 && <button type="button" className="link-btn" onClick={() => { setD((x) => ({ ...x, laminas: x.laminas.filter((_, j) => j !== lam) })); setVer(Math.max(0, lam - 1)); }}>Quitar esta lámina</button>}
      </div>
      <label className="mp-campo"><span className="label">Texto encima (opcional)</span><input className="campo" value={l.titulo} placeholder="Esto es lo que me encuentro cada mañana" onChange={(e) => ponLamina(lam, { titulo: e.target.value })} /></label>
      <span className="label">Las notificaciones de la lámina {lam + 1}</span>
      {l.notis.map((n, k) => (
        <div key={k} className="fr-burbuja">
          <div className="me-fila">
            <div className="seg">{Object.keys(APPS_NOTI).map((app) => <button key={app} type="button" className={n.app === app ? 'on' : ''} onClick={() => cambiarApp(lam, k, app)}>{APPS_NOTI[app].nombre || 'Otra'}</button>)}</div>
            <Flechas i={k} n={l.notis.length} mov={(a, b) => ponLamina(lam, { notis: mover(l.notis, a, b) })} quitar={(a) => ponLamina(lam, { notis: l.notis.filter((_, j) => j !== a) })} />
          </div>
          <div className="me-fila">
            <input className="campo" style={{ flex: 1 }} value={n.nombre} placeholder="Nombre de la app" onChange={(e) => ponNoti(lam, k, { nombre: e.target.value })} />
            <input className="campo" style={{ flex: 1 }} value={n.cuenta} placeholder="Cuenta (opcional)" onChange={(e) => ponNoti(lam, k, { cuenta: e.target.value })} />
            <input className="campo" style={{ width: 90 }} value={n.cuando} placeholder="ahora" onChange={(e) => ponNoti(lam, k, { cuando: e.target.value })} />
          </div>
          <input className="campo" value={n.remitente} placeholder="Quién (en negrita, opcional): p. ej. el nombre del lead" onChange={(e) => ponNoti(lam, k, { remitente: e.target.value })} />
          <textarea className="campo" rows={2} value={n.texto} placeholder="Nuevo evento: Marta Navarro — mañana 10:30" onChange={(e) => ponNoti(lam, k, { texto: e.target.value })} />
          <div className="me-fila">
            <Subir texto={n.icono ? 'Cambiar icono' : 'Icono de la app'} donde={{ clave: `i${lam}-${k}`, i: lam, k, cual: 'icono' }} puesto={n.icono} quitar={() => ponNoti(lam, k, { icono: null })} />
            <Subir texto={n.imagen ? 'Cambiar imagen' : 'Imagen de la derecha'} donde={{ clave: `g${lam}-${k}`, i: lam, k, cual: 'imagen' }} puesto={n.imagen} quitar={() => ponNoti(lam, k, { imagen: null })} />
          </div>
        </div>
      ))}
      {l.notis.length < MAX_NOTIS && <div className="me-fila"><button type="button" className="btn btn-sec" onClick={() => ponLamina(lam, { notis: [...l.notis, nueva(l.notis.at(-1)?.app || 'whatsapp')] })}><Icon name="plus" size={14} />Añadir notificación</button></div>}
      <small className="t-dim">Los iconos y las imágenes los subes tú (JARVIS no lleva logos de otras marcas); recuerda el último de cada app. Sin icono sale un círculo con la inicial. Con varias láminas sale como carrusel. Úsalo con avisos que te han llegado de verdad.</small>
    </EditorBase>
  );
}

// Comentarios de Instagram: los de tus seguidores y tus respuestas
function EditorComentarios({ f = null, plantilla, cerrar, hacer }) {
  const [d, setD] = useState(() => (f?.datos ? copia(f.datos) : comentariosInicial()));
  const com = (i, c) => setD((x) => ({ ...x, comentarios: x.comentarios.map((y, j) => (j === i ? { ...y, ...c } : y)) }));
  const anadir = (tuyo) => setD((x) => ({ ...x, comentarios: [...x.comentarios, { usuario: '', texto: '', hace: '1 h', likes: '', rojo: false, tuyo, respuestas: '' }] }));
  return (
    <EditorBase f={f} tipo="comentarios" titulo={f ? 'Editar los comentarios' : 'Nuevos comentarios de Instagram'} d={d} listo={d.comentarios.some(conTexto)} cerrar={cerrar} hacer={hacer}
      vista={<VistaComentarios datos={d} plantilla={plantilla} ancho={380} />}>
      <span className="label">Los comentarios</span>
      {d.comentarios.map((c, i) => (
        <div key={i} className={`fr-burbuja${c.tuyo ? ' yo' : ''}`}>
          <div className="me-fila">
            <div className="seg">
              <button type="button" className={!c.tuyo ? 'on' : ''} onClick={() => com(i, { tuyo: false })}>Suyo</button>
              <button type="button" className={c.tuyo ? 'on' : ''} onClick={() => com(i, { tuyo: true })}>Tuyo</button>
            </div>
            {!c.tuyo && <input className="campo" value={c.usuario} maxLength={30} placeholder="usuario" title="Su usuario de Instagram" onChange={(e) => com(i, { usuario: e.target.value })} />}
            <input className="campo fr-hora" value={c.hace} maxLength={12} placeholder="2 h" title="Hace cuánto" onChange={(e) => com(i, { hace: e.target.value })} />
            <Flechas i={i} n={d.comentarios.length} mov={(a, b) => setD((x) => ({ ...x, comentarios: mover(x.comentarios, a, b) }))} quitar={(a) => setD((x) => ({ ...x, comentarios: x.comentarios.filter((_, j) => j !== a) }))} />
          </div>
          <textarea className="campo" rows={2} value={c.texto} placeholder={c.tuyo ? 'Tu respuesta' : 'Su comentario'} onChange={(e) => com(i, { texto: e.target.value })} />
          <div className="me-fila">
            <input className="campo fr-hora" value={c.likes} maxLength={10} placeholder="Me gusta" title="Cuántos me gusta (opcional)" onChange={(e) => com(i, { likes: e.target.value })} />
            <input className="campo fr-hora" value={c.respuestas} maxLength={6} placeholder="Respuestas" title="«Ver N respuestas más» (opcional)" onChange={(e) => com(i, { respuestas: e.target.value })} />
            <label className="lab-check"><input type="checkbox" checked={c.rojo} onChange={(e) => com(i, { rojo: e.target.checked })} /><span>Le has dado me gusta</span></label>
          </div>
        </div>
      ))}
      {d.comentarios.length < MAX_COMENTARIOS && (
        <div className="me-fila">
          <button type="button" className="btn btn-sec" onClick={() => anadir(false)}><Icon name="plus" size={14} />Comentario suyo</button>
          <button type="button" className="btn btn-sec" onClick={() => anadir(true)}><Icon name="plus" size={14} />Respuesta tuya</button>
        </div>
      )}
      <label className="lab-check"><input type="checkbox" checked={d.caja !== false} onChange={(e) => setD((x) => ({ ...x, caja: e.target.checked }))} /><span>La caja de «Añade un comentario» abajo</span></label>
      <small className="t-dim">Tus comentarios salen con tu usuario, tu foto y tu verificado de Post Instagram; detrás de otro, como respuesta. Usa comentarios reales de tus publicaciones.</small>
    </EditorBase>
  );
}

// Recordatorios de iPhone: una lista con su color, las tareas marcadas o no y, si quieres, una nota debajo
function EditorRecordatorios({ f = null, cerrar, hacer }) {
  const [d, setD] = useState(() => (f?.datos ? copia(f.datos) : recordatoriosInicial()));
  const campo = (c) => setD((x) => ({ ...x, ...c }));
  const lineas = d.cuerpo.split('\n');
  const casillas = lineas.map((l, i) => ({ i, m: l.trim().match(CASILLA) })).filter((x) => x.m && x.m[2].trim());
  const marcar = (i) => setD((x) => { const ls = x.cuerpo.split('\n'); const m = ls[i].trim().match(CASILLA); if (m) ls[i] = `${/x/i.test(m[1] || '') ? '[ ]' : '[x]'} ${m[2].trim()}`; return { ...x, cuerpo: ls.join('\n') }; });
  return (
    <EditorBase f={f} tipo="recordatorios" titulo={f ? 'Editar los recordatorios' : 'Nuevos recordatorios'} d={d} listo={tareasRecordatorios(d.cuerpo).length > 0} cerrar={cerrar} hacer={hacer}
      vista={<VistaRecordatorios datos={d} ancho={380} />}>
      <label className="mp-campo"><span className="label">Título de la lista</span><input className="campo" value={d.titulo} maxLength={60} placeholder="Mi setter hoy" onChange={(e) => campo({ titulo: e.target.value })} /></label>
      <label className="mp-campo"><span className="label">Los recordatorios</span><textarea className="campo" rows={10} value={d.cuerpo} placeholder={'[x] 100 bienvenidas\n— antes de las 12:00\n[ ] Seguimiento a los «me lo pienso»'} onChange={(e) => campo({ cuerpo: e.target.value })} /></label>
      <div className="me-fila"><button type="button" className="btn btn-sec" onClick={() => campo({ cuerpo: `${d.cuerpo}${d.cuerpo && !d.cuerpo.endsWith('\n') ? '\n' : ''}[ ] ` })}><Icon name="plus" size={14} />Añadir recordatorio</button></div>
      {casillas.length > 0 && <div className="fr-casillas"><span className="label">Marcar como hechos</span>{casillas.map(({ i, m }) => <label key={i} className="lab-check"><input type="checkbox" checked={/x/i.test(m[1] || '')} onChange={() => marcar(i)} /><span>{m[2].trim()}</span></label>)}</div>}
      <small className="t-dim">Una línea por recordatorio: «[ ] » por hacer, «[x] » hecho. Una línea que empieza por «— » es la nota del de arriba.</small>
      <Color nombre="Color de la lista" valor={d.color} paleta={COLORES_RECORDATORIOS} poner={(c) => campo({ color: c })} />
      <label className="mp-campo"><span className="label">Hora del móvil</span><input className="campo fr-hora" value={d.hora} maxLength={8} onChange={(e) => campo({ hora: e.target.value })} /></label>
    </EditorBase>
  );
}

// Una página de Notion: ruta, icono, título, una propiedad y el texto
function EditorNotion({ f = null, cerrar, hacer }) {
  const [d, setD] = useState(() => (f?.datos ? copia(f.datos) : notionInicial()));
  const campo = (c) => setD((x) => ({ ...x, ...c }));
  return (
    <EditorBase f={f} tipo="notion" titulo={f ? 'Editar la página de Notion' : 'Nueva página de Notion'} d={d} listo={Boolean(d.titulo.trim() || d.cuerpo.trim())} cerrar={cerrar} hacer={hacer}
      vista={<VistaNotion datos={d} ancho={380} />}>
      <div className="me-fila">
        <label className="mp-campo"><span className="label">Icono</span><input className="campo fr-hora" value={d.icono} maxLength={8} onChange={(e) => campo({ icono: e.target.value })} /></label>
        <label className="mp-campo"><span className="label">Ruta (arriba, opcional)</span><input className="campo" value={d.ruta} maxLength={80} placeholder="Setter IA / Playbooks" onChange={(e) => campo({ ruta: e.target.value })} /></label>
      </div>
      <label className="mp-campo"><span className="label">Título</span><input className="campo" value={d.titulo} maxLength={140} placeholder="Playbook del setter" onChange={(e) => campo({ titulo: e.target.value })} /></label>
      <div className="me-fila">
        <label className="mp-campo"><span className="label">Propiedad</span><input className="campo" value={d.propiedad} maxLength={30} onChange={(e) => campo({ propiedad: e.target.value })} /></label>
        <label className="mp-campo"><span className="label">Valor</span><input className="campo" value={d.valor} maxLength={30} onChange={(e) => campo({ valor: e.target.value })} /></label>
      </div>
      <label className="mp-campo"><span className="label">Texto</span><textarea className="campo" rows={12} value={d.cuerpo} onChange={(e) => campo({ cuerpo: e.target.value })} /></label>
      <small className="t-dim">«## » encabezado, «[ ] » / «[x] » casilla, «- » viñeta, «1. » lista numerada, «> » cita. Una línea vacía deja un espacio. Deja la propiedad vacía para quitarla.</small>
    </EditorBase>
  );
}

// Crear o editar una nota de iPhone: título, texto (listas con «1. » o «- »), la fecha de arriba y la hora
function EditorNota({ f = null, cerrar, hacer }) {
  const [d, setD] = useState(() => (f?.datos ? { ...f.datos } : notaInicial()));
  const [guardando, setGuardando] = useState(false);
  const campo = (c) => setD((x) => ({ ...x, ...c }));
  const texto = useRef(null);
  // Añadir una casilla en una línea nueva donde está el cursor (o al final)
  const anadirCasilla = () => setD((x) => {
    const t = texto.current;
    const pos = t && document.activeElement === t ? t.selectionEnd : x.cuerpo.length;
    const fin = x.cuerpo.indexOf('\n', pos);
    const corte = fin === -1 ? x.cuerpo.length : fin;
    const antes = x.cuerpo.slice(0, corte);
    return { ...x, cuerpo: `${antes}${antes && !antes.endsWith('\n') ? '\n' : ''}[ ] ${x.cuerpo.slice(corte)}` };
  });
  const lineas = d.cuerpo.split('\n');
  const casillas = lineas.map((l, i) => ({ i, m: l.trim().match(CASILLA) })).filter((x) => x.m);
  const marcar = (i) => setD((x) => {
    const ls = x.cuerpo.split('\n');
    const m = ls[i].trim().match(CASILLA);
    if (m) ls[i] = `${/x/i.test(m[1] || '') ? '[ ]' : '[x]'} ${m[2].trim()}`;
    return { ...x, cuerpo: ls.join('\n') };
  });
  const guardar = async () => {
    setGuardando(true);
    const r = await hacer(() => (f ? api(`/api/frases/${f.id}`, { method: 'PATCH', body: { datos: d } }) : api('/api/frases', { method: 'POST', body: { tipo: 'nota', datos: d } })), f?.estado === 'hecha' ? 'Nota editada: valídala para rehacer la imagen.' : 'Nota guardada: revísala y valídala.');
    setGuardando(false);
    if (r) cerrar();
  };
  return (
    <Modal titulo={f ? 'Editar la nota' : 'Nueva nota de iPhone'} onClose={cerrar} ancho={1040} cerrarFuera={false}>
      <div className="fr-chat">
        <div className="fr-chat-campos">
          <label className="mp-campo"><span className="label">Título</span><input className="campo" value={d.titulo} maxLength={140} placeholder="Si empezara hoy a settear haría esto:" onChange={(e) => campo({ titulo: e.target.value })} /></label>
          <label className="mp-campo"><span className="label">Texto</span><textarea ref={texto} className="campo" rows={12} value={d.cuerpo} placeholder={'1. Daría al menos 100 bienvenidas al día\n2. Tardaría menos de 5 minutos en responder\n\nNo te falta tiempo. Te sobran tareas que no deberías hacer tú.'} onChange={(e) => campo({ cuerpo: e.target.value })} /></label>
          <div className="me-fila"><button type="button" className="btn btn-sec" onClick={anadirCasilla}><Icon name="check" size={14} />Añadir casilla</button></div>
          {casillas.length > 0 && (
            <div className="fr-casillas">
              <span className="label">Marcar las casillas</span>
              {casillas.map(({ i, m }) => <label key={i} className="lab-check"><input type="checkbox" checked={/x/i.test(m[1] || '')} onChange={() => marcar(i)} /><span>{m[2].trim() || '(vacía)'}</span></label>)}
            </div>
          )}
          <small className="t-dim">Empieza una línea con «1. » para una lista numerada, con «- » para viñetas o con «[ ] » para una casilla («[x] », marcada). Una línea vacía deja un espacio. Si no cabe, el texto se hace más pequeño.</small>
          <div className="me-fila">
            <label className="mp-campo"><span className="label">Fecha de la nota</span><input className="campo" value={d.fecha} maxLength={60} onChange={(e) => campo({ fecha: e.target.value })} /></label>
            <label className="mp-campo"><span className="label">Hora del móvil</span><input className="campo fr-hora" value={d.hora} maxLength={8} onChange={(e) => campo({ hora: e.target.value })} /></label>
          </div>
        </div>
        <div className="fr-chat-vista">
          <VistaNota datos={d} ancho={380} />
          <div className="motor-fila">
            <button className="btn btn-sec" onClick={cerrar}>Cancelar</button>
            <button className="btn" disabled={!(d.titulo.trim() || d.cuerpo.trim()) || guardando} onClick={guardar}><Icon name="check" size={14} />Guardar</button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

// Un color: las muestras rápidas y el selector para cualquier otro
function Color({ nombre, valor, paleta, poner }) {
  return (
    <div className="fr-color">
      <span className="label">{nombre}</span>
      <div className="fr-muestras">
        {paleta.map((c) => <button key={c} type="button" className={`fr-muestra${valor === c ? ' on' : ''}`} style={{ background: c }} title={c} onClick={() => poner(c)} />)}
        <label className="fr-muestra fr-otro" title="Otro color"><input type="color" value={valor} onChange={(e) => poner(e.target.value)} /></label>
      </div>
    </div>
  );
}

// Crear o editar un chat estilo WhatsApp: la persona (nombre y foto o, sin foto, su inicial) y los mensajes
function EditorChat({ f = null, cerrar, hacer }) {
  const [d, setD] = useState(() => (f?.datos ? JSON.parse(JSON.stringify(f.datos)) : JSON.parse(JSON.stringify(CHAT_INICIAL))));
  const [subiendo, setSubiendo] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const ref = useRef(null);
  const persona = (c) => setD((x) => ({ ...x, persona: { ...x.persona, ...c } }));
  const tema = temaChat(d);
  const base = TEMAS_CHAT[tema];
  const colores = { ...base, ...(d.colores || {}) };
  const color = (c) => setD((x) => ({ ...x, colores: { ...TEMAS_CHAT[temaChat(x)], ...(x.colores || {}), ...c } }));
  // Al cambiar de modo, las burbujas toman los colores de WhatsApp de ese modo (el color de la persona se queda)
  const ponerTema = (t) => setD((x) => ({ ...x, tema: t, colores: { ...TEMAS_CHAT[t], persona: x.colores?.persona || TEMAS_CHAT[t].persona } }));
  const burbuja = (i, c) => setD((x) => ({ ...x, burbujas: x.burbujas.map((b, j) => (j === i ? { ...b, ...c } : b)) }));
  const mover = (i, a) => setD((x) => { const l = [...x.burbujas]; const j = i + a; if (j < 0 || j >= l.length) return x; [l[i], l[j]] = [l[j], l[i]]; return { ...x, burbujas: l }; });
  const quitar = (i) => setD((x) => ({ ...x, burbujas: x.burbujas.filter((_, j) => j !== i) }));
  const anadir = (de) => setD((x) => {
    const ult = x.burbujas[x.burbujas.length - 1];
    return { ...x, burbujas: [...x.burbujas, { de, texto: '', hora: ult?.hora || '', reacciones: '' }] };
  });
  const refYo = useRef(null);
  const [subiendoYo, setSubiendoYo] = useState(false);
  const yo = (c) => setD((x) => ({ ...x, yo: { ...(x.yo || {}), ...c } }));
  const subirYo = async (file) => {
    setSubiendoYo(true);
    try { const a = await subirArchivo(file); yo({ foto: a }); } catch (e) { window.alert(e.message); } finally { setSubiendoYo(false); if (refYo.current) refYo.current.value = ''; }
  };
  const subir = async (file) => {
    setSubiendo(true);
    try { const a = await subirArchivo(file); persona({ foto: a }); } catch (e) { window.alert(e.message); } finally { setSubiendo(false); if (ref.current) ref.current.value = ''; }
  };
  const guardar = async () => {
    setGuardando(true);
    const r = await hacer(() => (f ? api(`/api/frases/${f.id}`, { method: 'PATCH', body: { datos: d } }) : api('/api/frases', { method: 'POST', body: { tipo: 'chat', datos: d } })), f?.estado === 'hecha' ? 'Chat editado: valídalo para rehacer la imagen.' : 'Chat guardado: revísalo y valídalo.');
    setGuardando(false);
    if (r) cerrar();
  };
  const listo = d.persona.nombre.trim() && d.burbujas.some(conContenido);
  const [subiendoFoto, setSubiendoFoto] = useState(null);
  const fotoDe = async (i, file) => {
    setSubiendoFoto(i);
    try { const a = await subirArchivo(file); burbuja(i, { foto: a }); } catch (e) { window.alert(e.message); } finally { setSubiendoFoto(null); }
  };
  return (
    <Modal titulo={f ? 'Editar el chat' : 'Nuevo chat'} onClose={cerrar} ancho={1040} cerrarFuera={false}>
      <div className="fr-chat">
        <div className="fr-chat-campos">
          <span className="label">La persona</span>
          <div className="me-fila">
            <button type="button" className="fr-avatar" onClick={() => ref.current?.click()} title="Poner su foto (si no, sale la inicial)">
              {d.persona.foto?.url ? <img src={d.persona.foto.url} alt="" style={d.persona.difuminar ? { filter: 'blur(4px)' } : undefined} /> : <b className="fr-inicial" style={colores.persona !== base.persona ? { background: `linear-gradient(color-mix(in srgb, ${colores.persona} 72%, white), ${colores.persona})` } : undefined}>{(d.persona.nombre.trim()[0] || '?').toUpperCase()}</b>}
              <small>{subiendo ? 'Subiendo…' : 'Foto'}</small>
            </button>
            <input ref={ref} type="file" accept="image/*" hidden onChange={(e) => e.target.files?.[0] && subir(e.target.files[0])} />
            <label className="mp-campo"><span className="label">Nombre</span><input className="campo" value={d.persona.nombre} maxLength={40} placeholder="Agustin coach" onChange={(e) => persona({ nombre: e.target.value })} /></label>
            {d.persona.foto && <label className="lab-check"><input type="checkbox" checked={Boolean(d.persona.difuminar)} onChange={(e) => persona({ difuminar: e.target.checked })} /><span>Difuminar su foto</span></label>}
            {d.persona.foto && <button type="button" className="link-btn" onClick={() => persona({ foto: null, difuminar: false })}>Quitar la foto</button>}
          </div>
          <span className="label">Tú</span>
          <div className="me-fila">
            <button type="button" className="fr-avatar" onClick={() => refYo.current?.click()} title="Tu foto en tus notas de voz (si no, la de tu cabecera de Post Instagram)">
              {d.yo?.foto?.url ? <img src={d.yo.foto.url} alt="" /> : <Icon name="plus" />}
              <small>{subiendoYo ? 'Subiendo…' : 'Tu foto'}</small>
            </button>
            <input ref={refYo} type="file" accept="image/*" hidden onChange={(e) => e.target.files?.[0] && subirYo(e.target.files[0])} />
            {d.yo?.foto
              ? <>
                <button type="button" className="link-btn" onClick={() => setD((x) => { const { yo: _, ...resto } = x; return resto; })}>Quitar la foto</button>
              </>
              : <small className="t-dim">Sale en tus notas de voz. Si no pones una, se usa la de tu cabecera de Post Instagram.</small>}
          </div>
          <span className="label">Modo</span>
          <div className="seg fr-modo">
            <button type="button" className={tema === 'claro' ? 'on' : ''} onClick={() => ponerTema('claro')}><Icon name="sun" size={14} />Claro</button>
            <button type="button" className={tema === 'oscuro' ? 'on' : ''} onClick={() => ponerTema('oscuro')}><Icon name="moon" size={14} />Oscuro</button>
          </div>
          <div className="fr-colores">
            <Color nombre="Su color (círculo y nombre)" valor={colores.persona} paleta={PALETA_PERSONA} poner={(c) => color({ persona: c })} />
            <Color nombre="Sus burbujas" valor={colores.suyas} paleta={PALETA_BURBUJA} poner={(c) => color({ suyas: c })} />
            <Color nombre="Tus burbujas" valor={colores.tuyas} paleta={PALETA_BURBUJA} poner={(c) => color({ tuyas: c })} />
            {JSON.stringify(colores) !== JSON.stringify(base) && <button type="button" className="link-btn" onClick={() => setD((x) => ({ ...x, colores: { ...TEMAS_CHAT[temaChat(x)] } }))}>Colores de WhatsApp</button>}
          </div>
          <span className="label">Los mensajes</span>
          {d.burbujas.map((b, i) => (
            <div key={i} className={`fr-burbuja ${b.de}`}>
              <div className="me-fila">
                <div className="seg">
                  <button type="button" className={b.de === 'ellos' ? 'on' : ''} onClick={() => burbuja(i, { de: 'ellos' })}>Suyo</button>
                  <button type="button" className={b.de === 'yo' ? 'on' : ''} onClick={() => burbuja(i, { de: 'yo' })}>Tuyo</button>
                </div>
                <div className="seg" title="Qué es este mensaje">
                  {[['texto', 'Texto'], ['audio', 'Audio'], ['foto', 'Foto']].map(([t, n]) => <button key={t} type="button" className={tipoBurbuja(b) === t ? 'on' : ''} onClick={() => burbuja(i, { tipo: t, ...(t === 'audio' && !b.duracion ? { duracion: '0:24' } : {}) })}>{n}</button>)}
                </div>
                <input className="campo fr-hora" value={b.hora} maxLength={8} placeholder="18:42" title="Hora" onChange={(e) => burbuja(i, { hora: e.target.value })} />
                <input className="campo fr-re" value={b.reacciones} maxLength={20} placeholder="Reacciones ❤️⚡" title="Reacciones (emojis), opcional" onChange={(e) => burbuja(i, { reacciones: e.target.value })} />
                <button type="button" className="icon-btn" title="Subir" disabled={!i} onClick={() => mover(i, -1)}>↑</button>
                <button type="button" className="icon-btn" title="Bajar" disabled={i === d.burbujas.length - 1} onClick={() => mover(i, 1)}>↓</button>
                <button type="button" className="icon-btn" title="Quitar este mensaje" onClick={() => quitar(i)}><Icon name="trash" size={14} /></button>
              </div>
              {tipoBurbuja(b) === 'audio' && (
                <div className="me-fila">
                  <label className="mp-campo"><span className="label">Duración</span><input className="campo fr-hora" value={b.duracion || ''} maxLength={5} placeholder="0:24" onChange={(e) => burbuja(i, { duracion: e.target.value })} /></label>
                </div>
              )}
              {tipoBurbuja(b) === 'foto' && (
                <div className="me-fila">
                  {b.foto?.url && <img className="fr-ft-mini" src={b.foto.url} alt="" style={b.difuminar ? { filter: 'blur(4px)' } : undefined} />}
                  <label className="btn btn-sec fr-subir">
                    <Icon name="plus" size={14} />{subiendoFoto === i ? 'Subiendo…' : b.foto ? 'Cambiar la foto' : 'Subir la foto'}
                    <input type="file" accept="image/*" hidden onChange={(e) => { if (e.target.files?.[0]) fotoDe(i, e.target.files[0]); e.target.value = ''; }} />
                  </label>
                  <label className="lab-check"><input type="checkbox" checked={Boolean(b.difuminar)} onChange={(e) => burbuja(i, { difuminar: e.target.checked })} /><span>Difuminarla</span></label>
                </div>
              )}
              <textarea className="campo" rows={2} value={b.texto} placeholder={tipoBurbuja(b) === 'audio' ? 'Transcripción (opcional): sale debajo de la nota de voz' : tipoBurbuja(b) === 'foto' ? 'Pie de foto (opcional)' : b.de === 'yo' ? 'Tu mensaje' : 'Su mensaje'} onChange={(e) => burbuja(i, { texto: e.target.value })} />
            </div>
          ))}
          {d.burbujas.length < MAX_BURBUJAS && (
            <div className="me-fila">
              <button type="button" className="btn btn-sec" onClick={() => anadir('ellos')}><Icon name="plus" size={14} />Mensaje suyo</button>
              <button type="button" className="btn btn-sec" onClick={() => anadir('yo')}><Icon name="plus" size={14} />Mensaje tuyo</button>
            </div>
          )}
          <small className="t-dim">Los mensajes de texto vacíos y las fotos sin subir no salen. Si la conversación es larga, todo se hace más pequeño para que quepa.</small>
        </div>
        <div className="fr-chat-vista">
          <VistaChat datos={d} ancho={420} />
          <div className="motor-fila">
            <button className="btn btn-sec" onClick={cerrar}>Cancelar</button>
            <button className="btn" disabled={!listo || guardando} onClick={guardar}><Icon name="check" size={14} />Guardar</button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

function Plantilla({ p, hacer }) {
  const [c, setC] = useState(null);
  const v = c || p;
  const [subiendo, setSubiendo] = useState(false);
  const ref = useRef(null);
  const subir = async (file) => {
    setSubiendo(true);
    try { const a = await subirArchivo(file); await hacer(() => api('/api/frases/plantilla', { method: 'PUT', body: { avatar: a } }), 'Foto cambiada.'); }
    finally { setSubiendo(false); if (ref.current) ref.current.value = ''; }
  };
  const cambiado = c && (c.nombre !== p.nombre || c.usuario !== p.usuario || c.verificado !== p.verificado || c.icono !== p.icono);
  return (
    <div className="panel panel-pad fr-plantilla">
      <div className="fr-plantilla-campos">
        <span className="label">Tu cabecera</span>
        <div className="me-fila">
          <button type="button" className="fr-avatar" onClick={() => ref.current?.click()} title="Cambiar la foto">
            {p.avatar?.url ? <img src={p.avatar.url} alt="" /> : <Icon name="plus" />}
            <small>{subiendo ? 'Subiendo…' : 'Foto'}</small>
          </button>
          <input ref={ref} type="file" accept="image/*" hidden onChange={(e) => e.target.files?.[0] && subir(e.target.files[0])} />
          <label className="mp-campo"><span className="label">Nombre</span><input className="campo" value={v.nombre} maxLength={60} onChange={(e) => setC({ ...v, nombre: e.target.value })} /></label>
          <label className="mp-campo"><span className="label">Usuario</span><input className="campo" value={v.usuario} maxLength={40} onChange={(e) => setC({ ...v, usuario: e.target.value })} /></label>
        </div>
        <div className="me-fila">
          <label className="lab-check"><input type="checkbox" checked={v.verificado} onChange={(e) => setC({ ...v, verificado: e.target.checked })} /><span>Sello de verificado</span></label>
          <label className="lab-check"><input type="checkbox" checked={v.icono} onChange={(e) => setC({ ...v, icono: e.target.checked })} /><span>Icono de Instagram</span></label>
          {cambiado && <button className="btn" onClick={async () => { if (await hacer(() => api('/api/frases/plantilla', { method: 'PUT', body: c }), 'Cabecera guardada.')) setC(null); }}><Icon name="check" size={14} />Guardar</button>}
        </div>
        <small className="t-dim">Vale para todas las imágenes que hagas a partir de ahora. Las ya hechas no cambian: para rehacer una, edítala y vuelve a validarla.</small>
      </div>
      <VistaFrase plantilla={v} texto={'Así queda tu cabecera.\n\nEscribe abajo la frase o sácalas de un vídeo.'} ancho={200} />
    </div>
  );
}

// El fondo de los chats, uno para el modo claro y otro para el oscuro: una imagen tuya (p. ej. el fondo de tu
// WhatsApp) o los garabatos de WhatsApp
function UnFondo({ tema, nombre, fondo, hacer }) {
  const [subiendo, setSubiendo] = useState(false);
  const ref = useRef(null);
  const subir = async (file) => {
    setSubiendo(true);
    try { const a = await subirArchivo(file); await hacer(() => api('/api/frases/fondo-chat', { method: 'PUT', body: { fondo: a, tema } }), 'Fondo cambiado. Las imágenes ya hechas no cambian: edítalas y vuelve a validarlas.'); }
    finally { setSubiendo(false); if (ref.current) ref.current.value = ''; }
  };
  const ejemplo = useMemo(() => ({ tema, persona: { nombre: 'A' }, burbujas: [] }), [tema]);
  return (
    <div className="fr-fondo-uno">
      <span className="label">{nombre}</span>
      {fondo?.url ? <img src={fondo.url} alt="" /> : <VistaChat datos={ejemplo} ancho={96} />}
      <button type="button" className="btn btn-sec" disabled={subiendo} onClick={() => ref.current?.click()}><Icon name="plus" size={14} />{subiendo ? 'Subiendo…' : fondo ? 'Cambiar' : 'Subir imagen'}</button>
      <input ref={ref} type="file" accept="image/*" hidden onChange={(e) => e.target.files?.[0] && subir(e.target.files[0])} />
      {fondo && <Intensidad tema={tema} valor={fondo.contraste || 1} hacer={hacer} />}
      {fondo && <button type="button" className="link-btn" onClick={() => hacer(() => api('/api/frases/fondo-chat', { method: 'PUT', body: { fondo: null, tema } }), 'Vuelven los garabatos.')}>Quitar (garabatos)</button>}
    </div>
  );
}
// Cuánto se marcan los dibujos de tu fondo (las capturas de WhatsApp salen muy suaves)
function Intensidad({ tema, valor, hacer }) {
  const [v, setV] = useState(valor);
  useEffect(() => setV(valor), [valor]);
  return (
    <label className="fr-intensidad" title="Cuánto se marcan los dibujos del fondo">
      <span className="t-dim">Dibujos: {v === 1 ? 'tal cual' : `×${v}`}</span>
      <input type="range" min={1} max={4} step={0.1} value={v} onChange={(e) => setV(Number(e.target.value))} onPointerUp={() => v !== valor && hacer(() => api('/api/frases/fondo-chat', { method: 'PUT', body: { tema, contraste: v } }))} onKeyUp={() => v !== valor && hacer(() => api('/api/frases/fondo-chat', { method: 'PUT', body: { tema, contraste: v } }))} />
    </label>
  );
}
function FondoChatAjuste({ claro, oscuro, hacer }) {
  return (
    <div className="panel panel-pad fr-fondo">
      <span className="label">Fondo del chat</span>
      <UnFondo tema="claro" nombre="Modo claro" fondo={claro} hacer={hacer} />
      <UnFondo tema="oscuro" nombre="Modo oscuro" fondo={oscuro} hacer={hacer} />
      <small className="t-dim">Sin imagen, salen los garabatos de WhatsApp. Tu imagen tapa todo el fondo, recortada al cuadrado desde el centro, y sale tal cual: si se ve apagada, haz la captura con más brillo. Cuanto más grande, más nítida.</small>
    </div>
  );
}

function Frase({ f, plantilla, elegida, marcar, hacer, ampliar, editarChat, whatsapp, aInstagram }) {
  const [texto, setTexto] = useState(null);
  const editando = texto !== null;
  const guardar = async () => { if (await hacer(() => api(`/api/frases/${f.id}`, { method: 'PATCH', body: { texto } }), f.estado === 'hecha' ? 'Editada: valídala para rehacer la imagen.' : 'Guardada.')) setTexto(null); };
  const img = f.imagen;
  const estado = f.estado === 'error' ? <small className="motor-err">{f.error}</small>
    : f.estado === 'hecha' ? <small className="motor-estado aprobada"><Icon name="check" size={11} />{[img?.ig_estado === 'publicado' ? 'Publicada en Instagram' : img?.ig_estado === 'procesando' ? 'Publicándose en Instagram' : img?.fecha ? `En el feed el ${img.fecha.slice(8)}/${img.fecha.slice(5, 7)}${img.hora ? ` a las ${img.hora}` : ''}` : 'Imagen en la biblioteca', f.enEngine && 'en el Loop Engine', f.video && (f.video.ig_estado === 'publicado' ? 'reel de prueba publicado' : f.video.fecha ? `reel de prueba el ${f.video.fecha.slice(8)}/${f.video.fecha.slice(5, 7)}` : null)].filter(Boolean).join(' · ')}</small>
      : <small className="motor-estado lista">Por validar</small>;
  return (
    <div className={`panel fr-item${elegida ? ' on' : ''}`}>
      <label className="fr-marca"><input type="checkbox" checked={elegida} onChange={marcar} /></label>
      {editando ? <VistaFrase plantilla={plantilla} texto={texto} ancho={240} /> : <Vista f={f} plantilla={plantilla} ancho={240} onClick={ampliar} />}
      {editando ? (
        <>
          <textarea className="campo" rows={6} value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Deja una línea en blanco entre párrafos" />
          <div className="motor-fila"><button className="btn" onClick={guardar}><Icon name="check" size={14} />Guardar</button><button className="btn btn-sec" onClick={() => setTexto(null)}>Cancelar</button></div>
        </>
      ) : estado}
      {!editando && (
        <div className="motor-fila">
          {f.estado !== 'hecha' && f.texto !== '(sin frase)' && <button className="btn" onClick={() => hacer(() => api('/api/frases/aprobar', { method: 'POST', body: { ids: [f.id] } }), 'Imagen hecha: está en la biblioteca.')}><Icon name="check" size={14} />Validar</button>}
          {f.texto !== '(sin frase)' && <button className="icon-btn" title={(f.tipo || 'frase') === 'frase' ? 'Editar el texto' : 'Editar'} onClick={() => ((f.tipo || 'frase') !== 'frase' ? editarChat() : setTexto(f.texto))}><Icon name="pen" size={14} /></button>}
          {f.estado === 'hecha' && img?.archivo && <button className="icon-btn" title="Mandármela por WhatsApp" onClick={whatsapp}><Icon name="send" size={14} /></button>}
          {f.estado === 'hecha' && img?.archivo && img.ig_estado !== 'publicado' && <button className="icon-btn" title="Publicarla o programarla en Instagram (en el feed)" onClick={aInstagram}><Icon name="instagram" size={14} /></button>}
          {img?.archivo && <a className="icon-btn" href={img.archivo.url} download={img.archivo.nombre} title="Descargar la imagen"><Icon name="publish" size={14} style={{ transform: 'rotate(180deg)' }} /></a>}
          <button className="icon-btn" title="Eliminarla (lo ya publicado o programado se queda)" onClick={() => window.confirm('¿Eliminar esta frase? Si su imagen no ha salido ni está programada, se borra también.') && hacer(() => api(`/api/frases/${f.id}`, { method: 'DELETE' }), 'Eliminada.')}><Icon name="trash" size={14} /></button>
        </div>
      )}
    </div>
  );
}

// Las tres subsecciones de Frases (dentro de una grabación del Motor solo salen los posts de Instagram)
const SECCIONES = [
  { id: 'frase', nombre: 'Post Instagram', icono: 'instagram', vacio: 'Aún no hay posts.' },
  { id: 'chat', nombre: 'Mensaje WhatsApp', icono: 'send', vacio: 'Aún no hay chats.' },
  { id: 'nota', nombre: 'Notas iPhone', icono: 'notes', vacio: 'Aún no hay notas.' },
  { id: 'carrusel', nombre: 'Carrusel', icono: 'layers', vacio: 'Aún no hay carruseles.', nuevo: 'Nuevo carrusel', ayuda: 'Varias láminas estilo tweet con tu cabecera: gancho, desarrollo y cierre. En Instagram sale como carrusel.' },
  { id: 'comentarios', nombre: 'Comentarios IG', icono: 'heart', vacio: 'Aún no hay comentarios.', nuevo: 'Nuevos comentarios', ayuda: 'Un hilo de comentarios de Instagram con tus respuestas (con tu usuario, tu foto y tu verificado).' },
  { id: 'recordatorios', nombre: 'Recordatorios', icono: 'checkCircle', vacio: 'Aún no hay recordatorios.', nuevo: 'Nuevos recordatorios', ayuda: 'Una lista de Recordatorios de iPhone: las tareas, marcadas o no, con su color.' },
  { id: 'notificaciones', nombre: 'Notificaciones', icono: 'bell', vacio: 'Aún no hay notificaciones.', nuevo: 'Nuevas notificaciones', ayuda: 'La pantalla de bloqueo del móvil con notificaciones de Calendly, WhatsApp, Instagram o el setter. Con varias láminas, carrusel.' },
  { id: 'notion', nombre: 'Notion', icono: 'doc', vacio: 'Aún no hay páginas.', nuevo: 'Nueva página', ayuda: 'Una página de Notion: título, una propiedad y el texto con casillas, listas, encabezados y citas.' },
];
const EDITORES = { notificaciones: EditorNotificaciones, carrusel: EditorCarrusel, comentarios: EditorComentarios, recordatorios: EditorRecordatorios, notion: EditorNotion };
const leerSeccion = () => { try { const v = localStorage.getItem('frases_seccion'); return SECCIONES.some((x) => x.id === v) ? v : 'frase'; } catch { return 'frase'; } };

export default function Frases({ proyecto = null }) {
  const [seccionElegida, setSeccion] = useState(leerSeccion);
  const seccion = proyecto ? 'frase' : seccionElegida;
  const [d, recargar, error] = useRecurso(`/api/frases${proyecto ? `?proyecto=${proyecto}` : ''}`, null);
  const [aviso, setAviso] = useState(null);
  const [nueva, setNueva] = useState('');
  const [elegidas, setElegidas] = useState([]);
  const [aPrueba, setAPrueba] = useState(false);
  const [cuantas, setCuantas] = useState(4);
  // Qué sacar del vídeo
  const [formatos, setFormatos] = useState(['frase', 'carrusel', 'nota', 'recordatorios']);
  const [grande, setGrande] = useState(null);
  const [chat, setChat] = useState(null); // {} para uno nuevo, o la ficha del que se edita
  const [nota, setNota] = useState(null);
  const [editor, setEditor] = useState(null); // { tipo, f } de los formatos nuevos
  const [aIg, setAIg] = useState(null); // ids a publicar o programar en Instagram
  const hacer = async (fn, ok) => {
    setAviso(null);
    try { const r = await fn(); if (ok) setAviso({ tipo: 'ok', texto: typeof ok === 'function' ? ok(r) : ok }); recargar(); return r || true; } catch (e) { setAviso({ tipo: 'error', texto: e.message }); return null; }
  };
  if (!d) return <div className="panel panel-pad vacio">{error ? `No se han podido cargar las frases: ${error}` : 'Cargando…'}</div>;
  const lista = proyecto ? d.frases : d.frases.filter((f) => (f.tipo || 'frase') === seccion);
  const cambiar = (id) => { setSeccion(id); setElegidas([]); setAviso(null); try { localStorage.setItem('frases_seccion', id); } catch { /* sin almacenamiento */ } };
  const cuantasDe = (id) => d.frases.filter((f) => (f.tipo || 'frase') === id).length;
  const sacando = proyecto && d.sacando.includes(Number(proyecto));
  const porValidar = lista.filter((f) => f.estado === 'borrador');
  const sel = lista.filter((f) => elegidas.includes(f.id));
  const selHechas = sel.filter((f) => f.estado === 'hecha');
  const marcar = (id) => setElegidas((l) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id]));
  // Mandarte la imagen por WhatsApp: en el móvil, con el menú de compartir; en el ordenador, la copia y abre tu chat
  // en WhatsApp Web para que la pegues (Ctrl+V) y la envíes. WhatsApp no deja mandarla sola sin su API de empresa.
  const numeroWhatsapp = async (pedir = false) => {
    let n = d.whatsapp;
    if (!n || pedir) {
      const r = window.prompt('¿A qué número de WhatsApp te las mando? Con el prefijo del país (por ejemplo 34 y tu número).', n || '');
      if (r === null) return null;
      const g = await hacer(() => api('/api/frases/whatsapp', { method: 'PUT', body: { numero: r } }), (x) => (x.whatsapp ? `Número guardado: +${x.whatsapp}.` : 'Número quitado.'));
      n = g?.whatsapp || null;
    }
    return n;
  };
  // Con tu WhatsApp conectado (Ajustes), te las manda JARVIS directamente
  const directo = (ids) => hacer(() => api('/api/frases/whatsapp/enviar', { method: 'POST', body: { ids } }), (r) => `${r.enviadas === 1 ? 'Enviada' : `${r.enviadas} enviadas`} a tu WhatsApp${r.fallos ? ` (${r.fallos} sin enviar: ${r.error})` : ''}.`);
  const whatsapp = async (f) => {
    const archivo = f.imagen?.archivo;
    if (!archivo) return;
    if (d.whatsappDirecto) { await directo([f.id]); return; }
    const movil = window.matchMedia?.('(pointer: coarse)').matches;
    if (movil && navigator.canShare) {
      try {
        const blob = await (await fetch(archivo.url)).blob();
        const file = new File([blob], archivo.nombre || 'imagen.png', { type: blob.type || 'image/png' });
        if (navigator.canShare({ files: [file] })) { await navigator.share({ files: [file] }); return; }
      } catch (e) { if (e?.name === 'AbortError') return; }
    }
    const n = await numeroWhatsapp();
    if (!n) return;
    try {
      await navigator.clipboard.write([new window.ClipboardItem({ 'image/png': fetch(archivo.url).then((r) => r.blob()).then((b) => (b.type === 'image/png' ? b : new Blob([b], { type: 'image/png' }))) })]);
      window.open(`https://web.whatsapp.com/send?phone=${n}`, 'jarvis-whatsapp');
      setAviso({ tipo: 'ok', texto: `Imagen copiada. En WhatsApp, pégala en tu chat (Ctrl+V) y envíala.` });
    } catch (e) {
      setAviso({ tipo: 'error', texto: `No he podido copiar la imagen (${e.message}). Descárgala y mándala a mano.` });
    }
  };
  const validar = (ids) => hacer(() => api('/api/frases/aprobar', { method: 'POST', body: { ids } }), (r) => `${r.hechas} ${r.hechas === 1 ? 'imagen hecha' : 'imágenes hechas'}: en la biblioteca${r.fallos ? ` (${r.fallos} con error)` : ''}.`);
  return (
    <FondoChat.Provider value={{ claro: d.fondoChat || null, oscuro: d.fondoChatOscuro || null, miFoto: d.plantilla?.avatar?.url || null }}>
    <div className="fr">
      {!proyecto && (
        <div className="seg fr-secciones">
          {SECCIONES.map((x) => <button key={x.id} type="button" className={seccion === x.id ? 'on' : ''} onClick={() => cambiar(x.id)}><Icon name={x.icono} />{x.nombre}{cuantasDe(x.id) ? ` · ${cuantasDe(x.id)}` : ''}</button>)}
        </div>
      )}
      {!proyecto && ['frase', 'carrusel', 'comentarios'].includes(seccion) && <Plantilla p={d.plantilla} hacer={hacer} />}
      {!proyecto && seccion === 'chat' && <FondoChatAjuste claro={d.fondoChat} oscuro={d.fondoChatOscuro} hacer={hacer} />}
      <div className="panel panel-pad fr-nueva">
        {proyecto ? (() => {
          const opciones = [['frase', 'Posts estilo tweet'], ['carrusel', 'Carrusel resumen'], ['nota', 'Nota iPhone'], ['recordatorios', 'Checklist']];
          const elegidos = formatos.filter((x) => opciones.some(([id]) => id === x));
          const conmutar = (id) => setFormatos((l) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id]));
          const pedir = () => hacer(() => api(`/api/motor/proyectos/${proyecto}/frases`, { method: 'POST', body: { n: cuantas, formatos: elegidos } }), 'JARVIS está sacando las piezas de lo que se dice en el vídeo. Aparecerán aquí, por validar.');
          return (
            <>
              <div className="me-fila">
                {opciones.map(([id, n]) => <label key={id} className="lab-check"><input type="checkbox" checked={formatos.includes(id)} onChange={() => conmutar(id)} /><span>{n}</span></label>)}
                {formatos.includes('frase') && <label className="me-fila fr-cuantas"><span className="t-dim">Posts</span><input className="campo" type="number" min={1} max={12} value={cuantas} onChange={(e) => setCuantas(Number(e.target.value))} /></label>}
              </div>
              <div className="me-fila">
                <button className="btn" disabled={sacando || !elegidos.length} onClick={pedir}><Icon name="sparkle" size={14} />{sacando ? 'Sacando…' : 'Sacar del vídeo'}</button>
                <small className="t-dim">La cabecera (foto, nombre y usuario) se cambia en Laboratorio → Frases.</small>
              </div>
            </>
          );
        })() : seccion === 'chat' ? (
          <div className="me-fila">
            <button className="btn" onClick={() => setChat({})}><Icon name="plus" size={14} />Nuevo chat</button>
            <small className="t-dim">Un testimonio estilo WhatsApp: el nombre y la foto (o la inicial) de la persona, sus mensajes y los tuyos, con su hora.</small>
          </div>
        ) : EDITORES[seccion] ? (
          <div className="me-fila">
            <button className="btn" onClick={() => setEditor({ tipo: seccion, f: null })}><Icon name="plus" size={14} />{SECCIONES.find((x) => x.id === seccion).nuevo}</button>
            <small className="t-dim">{SECCIONES.find((x) => x.id === seccion).ayuda}</small>
          </div>
        ) : seccion === 'nota' ? (
          <div className="me-fila">
            <button className="btn" onClick={() => setNota({})}><Icon name="plus" size={14} />Nueva nota</button>
            <small className="t-dim">Una nota de iPhone: título, texto con listas («1. » o «- »), la fecha y la hora del móvil.</small>
          </div>
        ) : (
          <>
            <textarea className="campo" rows={3} value={nueva} onChange={(e) => setNueva(e.target.value)} placeholder="Escribe una frase. Deja una línea en blanco entre párrafos." />
            <div className="me-fila"><button className="btn" disabled={!nueva.trim()} onClick={async () => { if (await hacer(() => api('/api/frases', { method: 'POST', body: { texto: nueva } }), 'Añadida: revísala y valídala.')) setNueva(''); }}><Icon name="plus" size={14} />Añadir frase</button>
              <small className="t-dim">Para sacarlas de un vídeo: en su grabación del Motor, paso «Los vídeos», «Sacar frases del vídeo».</small></div>
          </>
        )}
      </div>
      {aviso && <div className={`aviso ${aviso.tipo}`}>{aviso.texto}</div>}
      {lista.length > 0 && (
        <div className="me-fila fr-acciones">
          <button type="button" className="link-btn" onClick={() => setElegidas(elegidas.length ? [] : lista.map((f) => f.id))}>{elegidas.length ? 'Ninguna' : 'Elegir todas'}</button>
          {porValidar.length > 1 && <button className="btn btn-sec" onClick={() => validar(porValidar.map((f) => f.id))}><Icon name="check" size={14} />Validar las {porValidar.length}</button>}
          {sel.some((f) => f.estado !== 'hecha') && <button className="btn btn-sec" onClick={() => validar(sel.filter((f) => f.estado !== 'hecha').map((f) => f.id))}><Icon name="check" size={14} />Validar las elegidas</button>}
          <button className="btn btn-sec" disabled={!selHechas.length} title="Las imágenes entran en la publicación diaria" onClick={() => hacer(() => api('/api/frases/engine', { method: 'POST', body: { ids: selHechas.map((f) => f.id) } }), (r) => `${r.anadidas} al Loop Engine.`)}><Icon name="refresh" size={14} />Al Loop Engine{selHechas.length ? ` (${selHechas.length})` : ''}</button>
          <button className="btn btn-sec" disabled={!selHechas.length} title="Publicarlas ya o programarlas en el feed de Instagram" onClick={() => setAIg(selHechas.map((f) => f.id))}><Icon name="instagram" size={14} />A Instagram{selHechas.length ? ` (${selHechas.length})` : ''}</button>
          <button className="btn btn-sec" disabled={!selHechas.length} title="Cada imagen se convierte en un reel corto (los reels de prueba tienen que ser vídeo)" onClick={() => setAPrueba(true)}><Icon name="play" size={14} />Como reels de prueba{selHechas.length ? ` (${selHechas.length})` : ''}</button>
          {d.whatsappDirecto && <button className="btn btn-sec" disabled={!selHechas.length} title="JARVIS te las manda a tu WhatsApp" onClick={() => directo(selHechas.map((f) => f.id))}><Icon name="send" size={14} />A mi WhatsApp{selHechas.length ? ` (${selHechas.length})` : ''}</button>}
          {!proyecto && !d.whatsappDirecto && <button type="button" className="link-btn" title="El número al que te mandas las imágenes por WhatsApp" onClick={() => numeroWhatsapp(true)}>{d.whatsapp ? `WhatsApp: +${d.whatsapp}` : 'Poner tu WhatsApp'}</button>}
        </div>
      )}
      {!lista.length ? <div className="panel panel-pad vacio">{proyecto ? 'Aún no hay piezas de este vídeo.' : SECCIONES.find((x) => x.id === seccion).vacio}</div> : (
        <div className="fr-lista">
          {lista.map((f) => <Frase key={f.id} f={f} plantilla={d.plantilla} elegida={elegidas.includes(f.id)} marcar={() => marcar(f.id)} hacer={hacer} whatsapp={() => whatsapp(f)} aInstagram={() => setAIg([f.id])} ampliar={() => setGrande(f.id)} editarChat={() => (EDITORES[f.tipo] ? setEditor({ tipo: f.tipo, f }) : f.tipo === 'nota' ? setNota(f) : setChat(f))} />)}
        </div>
      )}
      {grande && lista.some((f) => f.id === grande) && <Grande f={lista.find((f) => f.id === grande)} plantilla={d.plantilla} cerrar={() => setGrande(null)} />}
      {editor && (() => { const E = EDITORES[editor.tipo]; return <E f={editor.f} plantilla={d.plantilla} cerrar={() => setEditor(null)} hacer={hacer} />; })()}
      {nota && <EditorNota f={nota.id ? nota : null} cerrar={() => setNota(null)} hacer={hacer} />}
      {chat && <EditorChat f={chat.id ? chat : null} cerrar={() => setChat(null)} hacer={hacer} />}
      {aIg && <AInstagram ids={aIg} lista={d.frases} ig={d.instagram} cerrar={() => setAIg(null)} hacer={hacer} />}
      {aPrueba && <APrueba ids={selHechas.map((f) => f.id)} cerrar={() => setAPrueba(false)} hacer={hacer} />}
    </div>
    </FondoChat.Provider>
  );
}

const manana = () => new Date(Date.now() + 86400_000).toLocaleDateString('sv-SE');
// Publicar ya o programar en el feed de Instagram (la imagen tal cual, no como reel)
function AInstagram({ ids, lista = [], ig, cerrar, hacer }) {
  const [cuando, setCuando] = useState('programar');
  const fichas = ids.map((id) => lista.find((f) => f.id === id)).filter(Boolean);
  const [captions, setCaptions] = useState(() => Object.fromEntries(fichas.map((f) => [f.id, f.imagen?.caption || ''])));
  const largo = Object.values(captions).some((c) => c.length > 2200);
  const [fecha, setFecha] = useState(manana());
  const [hora, setHora] = useState('10:00');
  const [enviando, setEnviando] = useState(false);
  const varias = ids.length > 1;
  const enviar = async () => {
    setEnviando(true);
    const r = await hacer(() => api('/api/frases/instagram', { method: 'POST', body: { ids, cuando, fecha, hora, captions } }), (x) => x?.aviso || (x.ahora ? `${x.n === 1 ? 'Publicándose' : `${x.n} publicándose`} en Instagram…` : `${x.n === 1 ? 'Programada' : `${x.n} programadas`} el ${x.fecha.slice(8)}/${x.fecha.slice(5, 7)} a partir de las ${x.hora}: la verás en el calendario.`));
    setEnviando(false);
    if (r) cerrar();
  };
  return (
    <Modal titulo={varias ? `${ids.length} imágenes a Instagram` : 'A Instagram'} onClose={cerrar} ancho={520}>
      <div className="pr-mandar">
        <div className="me-fila">
          {[['programar', 'Programar'], ['ahora', 'Publicar ahora']].map(([id, n]) => <button key={id} type="button" className={`chip${cuando === id ? ' on' : ''}`} onClick={() => setCuando(id)}>{n}</button>)}
        </div>
        {cuando === 'programar' && (
          <div className="me-fila">
            <label className="mp-campo"><span className="label">Día</span><input className="campo" type="date" value={fecha} min={new Date().toLocaleDateString('sv-SE')} onChange={(e) => setFecha(e.target.value)} /></label>
            <label className="mp-campo"><span className="label">{varias ? 'Desde las' : 'Hora'}</span><input className="campo" type="time" value={hora} onChange={(e) => setHora(e.target.value)} /></label>
          </div>
        )}
        {fichas.map((f, i) => (
          <label key={f.id} className="mp-campo">
            <span className="label">{fichas.length > 1 ? `Caption ${i + 1} · ${(f.texto || f.datos?.titulo || '').slice(0, 40) || 'imagen'}` : 'Caption'} <span className="t-dim">({(captions[f.id] || '').length}/2200)</span></span>
            <textarea className="campo" rows={fichas.length > 1 ? 4 : 8} value={captions[f.id] || ''} onChange={(e) => setCaptions((c) => ({ ...c, [f.id]: e.target.value }))} placeholder="El texto que acompaña a la publicación…" />
          </label>
        ))}
        <small className="t-dim">Sale en el feed como post de imagen, con este caption.{varias && cuando === 'programar' ? ' La primera a esa hora y cada una de las demás una hora después.' : ''} Cuenta en tus publicaciones del día.</small>
        {!ig && <small className="motor-err">Instagram no está conectado: {cuando === 'ahora' ? 'no se puede publicar ahora' : 'quedará en el calendario, pero no se publicará sola'}.</small>}
        <div className="motor-fila">
          <button className="btn btn-sec" onClick={cerrar}>Cancelar</button>
          <button className="btn" disabled={enviando || largo || (cuando === 'programar' && (!fecha || !hora))} onClick={enviar}><Icon name="check" size={14} />{cuando === 'ahora' ? 'Publicar ahora' : 'Programar'}</button>
        </div>
      </div>
    </Modal>
  );
}

function APrueba({ ids, cerrar, hacer }) {
  const [p] = useRecurso('/api/pruebas', null);
  const [o, setO] = useState(() => pruebasInicial(null));
  const [enviando, setEnviando] = useState(false);
  const enviar = async () => {
    setEnviando(true);
    const r = await hacer(() => api('/api/frases/prueba', { method: 'POST', body: { ids, ...cuerpoPruebas(o, p?.cola) } }), (x) => x?.aviso || (x.ahora ? `${x.n} reels de prueba publicándose en Instagram.` : `${x.n} reels de prueba programados${x.desde ? ` del ${x.desde.slice(8)}/${x.desde.slice(5, 7)} al ${x.hasta.slice(8)}/${x.hasta.slice(5, 7)}` : ''}.`));
    setEnviando(false);
    if (r) cerrar();
  };
  return (
    <Modal titulo={`${ids.length} ${ids.length === 1 ? 'frase' : 'frases'} como reels de prueba`} onClose={cerrar} ancho={720}>
      <div className="pr-mandar">
        <small className="t-dim">Instagram solo deja reels de prueba en vídeo: cada imagen se convierte en un reel de unos segundos (la imagen quieta, con un audio del banco del Loop Engine si tienes).</small>
        <FormPruebas o={o} setO={setO} cola={p?.cola} ig={p?.instagram} />
        <div className="motor-fila">
          <button className="btn btn-sec" onClick={cerrar}>Cancelar</button>
          <button className="btn" disabled={enviando} onClick={enviar}><Icon name="check" size={14} />{enviando ? 'Haciendo los reels…' : o.cuando === 'ahora' ? 'Publicar ahora' : 'Programar'}</button>
        </div>
      </div>
    </Modal>
  );
}
