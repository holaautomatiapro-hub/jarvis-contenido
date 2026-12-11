// Reels de prueba (dentro del Loop Engine): los que tienes en prueba (programados y publicados) con sus métricas, qué
// hacer con cada uno (pasarlo al feed desde Instagram, quitarlo de la programación o borrarlo de Instagram) y el
// contenido que puedes mandar a prueba (vídeos sin publicar ni programar).
const rows = (stmt, ...a) => stmt.all(...a).map((r) => ({ ...r }));

export class PruebasError extends Error {
  constructor(m) { super(m); this.publico = true; }
}

export function createPruebas({ db, jarvis, instagram = null, publicadorIg = null, motor = null, alCambiar = () => {} }) {
  const esVideo = (p) => /^video\//.test(p.archivos?.[0]?.mime || '');
  const metricasDe = (id) => {
    if (!id) return null;
    try { return db.prepare('SELECT alcance, views, likes, comentarios, guardados, compartidos, interacciones, ver_medio_ms, actualizado FROM ig_media WHERE id = ?').get(String(id)) || null; } catch { return null; }
  };
  const versionDe = (piezaId) => { try { return db.prepare('SELECT id, proyecto_id FROM motor_versiones WHERE pieza_id = ?').get(piezaId) || null; } catch { return null; } };
  const enEngine = () => { try { return new Set(rows(db.prepare('SELECT pieza_id FROM rotacion_fondo WHERE pieza_id IS NOT NULL')).map((r) => r.pieza_id)); } catch { return new Set(); } };
  const ficha = (p, engine) => ({
    id: p.id, titulo: p.titulo || 'Sin título', fecha: p.fecha || null, hora: p.hora || null, archivo: p.archivos?.[0] || null,
    prueba: p.ig_prueba || null, ig_estado: p.ig_estado || null, ig_error: p.ig_error || null, enlace: p.ig_permalink || null,
    publicada: p.ig_publicado_en || null, enEngine: engine.has(p.id), laboratorio: Boolean(versionDe(p.id)),
  });

  function listar() {
    const piezas = jarvis.listarPiezas();
    const engine = enEngine();
    const enPrueba = piezas.filter((p) => p.ig_prueba && (p.fecha || p.ig_estado))
      .map((p) => ({ ...ficha(p, engine), metricas: metricasDe(p.ig_media_id) }))
      .sort((a, b) => String(b.publicada || `${b.fecha} ${b.hora}`).localeCompare(String(a.publicada || `${a.fecha} ${a.hora}`)));
    // Lo que puedes mandar a prueba: vídeos sin fecha que aún no han salido (ni son copias del Engine o stories)
    const disponibles = piezas.filter((p) => esVideo(p) && !p.fecha && !['publicado', 'procesando'].includes(p.ig_estado) && p.estado !== 'publicado'
      && !/^(rotacion|story):/.test(String(p.origen_ref || '')))
      .map((p) => ({ ...ficha(p, engine), carpeta: p.carpeta || null, porRevisar: p.estado === 'editar' }))
      .sort((a, b) => b.id - a.id);
    return { enPrueba, disponibles, cola: motor?.cola ? motor.cola() : null, instagram: publicadorIg?.estado ? publicadorIg.estado() : null };
  }

  const pieza = (id) => {
    const p = jarvis.leerPieza(Number(id));
    if (!p) throw new PruebasError('Ese contenido ya no está');
    return p;
  };
  const alaBiblioteca = (p) => {
    const v = versionDe(p.id);
    if (v) db.prepare('UPDATE motor_versiones SET destino = ? WHERE id = ?').run(JSON.stringify({ tipo: 'biblioteca', cuando: new Date().toISOString() }), v.id);
  };

  // Quitar de la programación uno que aún no ha salido: vuelve a la biblioteca, sin fecha
  function quitar(id) {
    const p = pieza(id);
    if (['publicado', 'procesando'].includes(p.ig_estado)) throw new PruebasError('Ya ha salido: para quitarlo, bórralo de Instagram');
    if (publicadorIg) { try { publicadorIg.marcar(p.id, false); } catch { /* ya no estaba marcada */ } }
    jarvis.actualizarPieza(p.id, { fecha: null, hora: null, ig_prueba: null });
    alaBiblioteca(p);
    alCambiar();
    return { ok: true };
  }

  // Borrarlo de Instagram: la pieza vuelve a la biblioteca (sin fecha), por si quieres volver a usar el vídeo
  async function eliminar(id) {
    const p = pieza(id);
    if (p.ig_estado === 'procesando') throw new PruebasError('Se está publicando: espera a que termine');
    if (p.ig_estado !== 'publicado' || !p.ig_media_id) return quitar(id);
    if (!instagram?.borrarMedia) throw new PruebasError('Instagram no está conectado');
    await instagram.borrarMedia(p.ig_media_id);
    db.prepare("UPDATE piezas SET ig_estado = NULL, ig_media_id = NULL, ig_permalink = NULL, ig_publicado_en = NULL, ig_prueba = NULL, publicar_ig = 0, fecha = NULL, hora = NULL, estado = 'listo' WHERE id = ?").run(p.id);
    alaBiblioteca(p);
    alCambiar();
    return { ok: true };
  }

  function programar(opciones = {}) {
    if (!motor?.programarPruebas) throw new PruebasError('El Laboratorio no está disponible');
    return motor.programarPruebas(opciones);
  }

  return { listar, quitar, eliminar, programar };
}
