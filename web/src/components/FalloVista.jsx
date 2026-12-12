import { Component } from 'react';

// Si una pantalla falla al pintarse, se muestra el error en su sitio en vez de dejar JARVIS entero en blanco:
// el menú sigue funcionando y se puede ir a otra sección o recargar.
export default class FalloVista extends Component {
  constructor(props) { super(props); this.state = { error: null }; }
  static getDerivedStateFromError(error) { return { error }; }
  componentDidCatch(error, info) { console.error('Fallo al pintar la sección:', error, info?.componentStack); }
  componentDidUpdate(prev) { if (prev.seccion !== this.props.seccion && this.state.error) this.setState({ error: null }); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="tarjeta" style={{ padding: 24, maxWidth: 720 }}>
        <h3 style={{ marginTop: 0 }}>Esta sección no se ha podido abrir</h3>
        <p>El resto de JARVIS sigue funcionando: puedes ir a otra sección del menú. Si acabas de actualizar, recarga la página.</p>
        <pre style={{ whiteSpace: 'pre-wrap', fontSize: 12, opacity: 0.8 }}>{String(this.state.error?.message || this.state.error)}</pre>
        <button className="btn" onClick={() => window.location.reload()}>Recargar</button>
      </div>
    );
  }
}
