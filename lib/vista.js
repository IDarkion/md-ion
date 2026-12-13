// Pestaña de Pulsar con un editor CodeMirror 6 para un archivo .md
const fs = require('fs');
const path = require('path');
const { Emitter, CompositeDisposable, File } = require('atom');
const { EditorState, Compartment, Prec } = require('@codemirror/state');
const { EditorView, keymap, drawSelection, dropCursor, rectangularSelection, highlightSpecialChars } = require('@codemirror/view');
const { defaultKeymap, history, historyKeymap, indentWithTab } = require('@codemirror/commands');
const { markdown, markdownLanguage } = require('@codemirror/lang-markdown');
const { lenguajes } = require('./lenguajes');
const { syntaxHighlighting, indentOnInput } = require('@codemirror/language');
const { searchKeymap, highlightSelectionMatches, openSearchPanel } = require('@codemirror/search');
const { closeBrackets, closeBracketsKeymap } = require('@codemirror/autocomplete');
const { vivo, estiloCodigo, ponerFoco } = require('./vivo');
const pegar = require('./pegar');
const h = require('./herramientas');
const { csvCrudo } = require('./csvcrudo');

// Windows-1252: lo de 0x80-0x9F no coincide con Unicode; el resto de 0x00-0xFF sí. null si hay algo que no se puede escribir
const CP1252 = { 0x20ac: 0x80, 0x201a: 0x82, 0x0192: 0x83, 0x201e: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87, 0x02c6: 0x88,
  0x2030: 0x89, 0x0160: 0x8a, 0x2039: 0x8b, 0x0152: 0x8c, 0x017d: 0x8e, 0x2018: 0x91, 0x2019: 0x92, 0x201c: 0x93, 0x201d: 0x94,
  0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x02dc: 0x98, 0x2122: 0x99, 0x0161: 0x9a, 0x203a: 0x9b, 0x0153: 0x9c, 0x017e: 0x9e, 0x0178: 0x9f };
function aWindows1252(t) {
  const b = Buffer.alloc(t.length);
  for (let i = 0; i < t.length; i++) {
    const c = t.charCodeAt(i);
    if (c < 0x80 || (c >= 0xa0 && c <= 0xff)) b[i] = c;
    else if (CP1252[c] !== undefined) b[i] = CP1252[c];
    else if (c >= 0x80 && c <= 0x9f && !Object.values(CP1252).includes(c)) b[i] = c;  // los 5 huecos (0x81, 0x8D…) vuelven tal cual
    else return null;
  }
  return b;
}

// se cierran solos al escribirlos (las comillas simples no: rompen los apóstrofos del texto)
const CIERRES = ['(', '[', '{', '`', '"'];
// con texto elegido, estas marcas lo envuelven en vez de reemplazarlo (como Obsidian)
const ENVUELVEN = new Set(['*', '_', '=', '~']);
function envolverAlEscribir(view, escrito) {
  if (!ENVUELVEN.has(escrito)) return false;
  const rangos = view.state.selection.ranges;
  let todasConTexto = true;
  for (const r of rangos) if (r.empty) todasConTexto = false;
  if (!todasConTexto) return false;
  h.envolverSiempre(view, escrito);
  return true;
}

class VistaMD {
  constructor(ruta, enlaces) {
    this.ruta = ruta;
    this.enlaces = enlaces;
    this.emitter = new Emitter();
    this.subs = new CompositeDisposable();
    this.compVivo = new Compartment();
    this.modoCodigo = false;
    this.calloutsCambiados = new Set();  // avisos plegables que se abrieron o cerraron con la flecha (solo en esta pestaña)
    this.versionCallouts = 0;

    this.element = document.createElement('div');
    this.element.className = 'md-vivo';
    this.element.tabIndex = -1;
    this.element.vista = this;

    this.element.appendChild(this.crearBarra());

    const cont = document.createElement('div');
    cont.className = 'md-vivo-contenedor';
    this.element.appendChild(cont);

    const texto = this.leerDisco();
    this.guardado = texto;
    this.view = new EditorView({ parent: cont, state: this.crearEstado(texto) });
    this.element.appendChild(this.crearPie());
    this.actualizarEstado();
    this.element.addEventListener('focus', () => this.view.focus());
    // clic en el espacio vacío (márgenes, arriba o debajo del texto): todo renderizado, sin mover el cursor
    cont.addEventListener('mousedown', (e) => {
      if (this.modoCodigo || e.button !== 0) return;
      const sc = this.view.scrollDOM;
      const vacio = e.target === this.view.contentDOM || e.target === sc || e.target === this.view.dom || e.target === cont;
      if (!vacio || (e.target === sc && e.offsetX >= sc.clientWidth)) return; // la barra de desplazamiento sigue normal
      e.preventDefault();
      this.leer();
    }, true);
    this.aplicarAncho();

    this.file = new File(ruta);
    this.subs.add(this.file.onDidChange(() => this.recargarSiCambio()));
    this.subs.add(atom.config.observe('md-ion.maxWidth', () => this.aplicarAncho()));
    this.subs.add(atom.config.observe('md-ion.pageView', (v) => this.element.classList.toggle('hoja', v)));
    this.subs.add(atom.config.observe('md-ion.rainbowCsv', (v) => this.element.classList.toggle('arcoiris', v)));
  }

  // barra de herramientas y barra de estado --------------------
  crearBarra() {
    const barra = document.createElement('div');
    barra.className = 'md-vivo-barra';
    const grupo = (...hijos) => { const g = document.createElement('div'); g.className = 'md-vivo-grupo'; g.append(...hijos); barra.appendChild(g); return g; };
    const boton = (contenido, titulo, accion, clase = '') => {
      const b = document.createElement('button');
      b.className = 'md-vivo-boton ' + clase;
      b.title = titulo;
      b.innerHTML = contenido;
      b.addEventListener('mousedown', (e) => e.preventDefault()); // no le quita el foco al editor
      b.addEventListener('click', accion);
      return b;
    };
    const I = h.ICONOS, v = () => this.view;
    this.cajaTipo = document.createElement('div');
    this.cajaTipo.className = 'md-vivo-tipo';
    this.cajaTipo.title = 'Type of the line at the cursor';
    grupo(this.cajaTipo);
    grupo(
      boton('H1', 'Heading 1', () => h.prefijo(v(), 'h1'), 'texto'),
      boton('H2', 'Heading 2', () => h.prefijo(v(), 'h2'), 'texto'),
      boton('H3', 'Heading 3', () => h.prefijo(v(), 'h3'), 'texto'));
    grupo(
      boton(I.negrita, 'Bold (Ctrl+B)', () => h.envolver(v(), '**')),
      boton(I.cursiva, 'Italic (Ctrl+I)', () => h.envolver(v(), '*')),
      boton(I.tachado, 'Strikethrough', () => h.envolver(v(), '~~')),
      boton(I.codigo, 'Inline code (Ctrl+E)', () => h.envolver(v(), '`')),
      boton(I.limpiar, 'Clear formatting', () => h.limpiarFormato(v())));
    grupo(
      boton(I.enlace, 'Link', () => h.enlace(v(), false)),
      boton(I.wiki, 'Link to a note [[ ]]', () => h.enlace(v(), true)));
    grupo(
      boton(I.vinetas, 'Bullet list', () => h.prefijo(v(), 'vinetas')),
      boton(I.numeros, 'Numbered list', () => h.prefijo(v(), 'numeros')),
      boton(I.tarea, 'Task list', () => h.prefijo(v(), 'tarea')),
      boton(I.cita, 'Quote', () => h.prefijo(v(), 'cita')));
    grupo(
      boton(I.bloque, 'Code block', () => h.bloque(v(), 'bloque')),
      boton(I.tabla, 'Table', () => h.bloque(v(), 'tabla')),
      boton(I.regla, 'Horizontal rule', () => h.bloque(v(), 'regla')),
      boton(I.fecha, 'Insert today\'s date', () => h.insertarFecha(v())));
    const hueco = document.createElement('div'); hueco.className = 'md-vivo-hueco'; barra.appendChild(hueco);
    this.botonLeer = boton(I.ojo, 'Render everything (Esc)', () => this.leer());
    grupo(this.botonLeer, boton(I.lupa, 'Find (Ctrl+F)', () => this.buscar()));
    // Vista | Código, como pestañas
    const modo = document.createElement('div'); modo.className = 'md-vivo-modo';
    this.botonVista = boton('Preview', 'Rendered view (Ctrl+Alt+M)', () => { if (this.modoCodigo) this.alternarCodigo(); }, 'activo');
    this.botonCodigo = boton('&lt;/&gt; Source', 'Markdown source (Ctrl+Alt+M)', () => { if (!this.modoCodigo) this.alternarCodigo(); });
    modo.append(this.botonVista, this.botonCodigo);
    barra.appendChild(modo);
    return barra;
  }

  crearPie() {
    const pie = document.createElement('div');
    pie.className = 'md-vivo-pie';
    this.pieIzq = document.createElement('span');
    this.pieDer = document.createElement('span');
    pie.append(this.pieIzq, this.pieDer);
    return pie;
  }

  programarEstado() {
    if (this.estadoPendiente) return;
    this.estadoPendiente = true;
    requestAnimationFrame(() => { this.estadoPendiente = false; this.actualizarEstado(); });
  }

  actualizarEstado() {
    if (!this.view || !this.pieIzq) return;
    const st = this.view.state;
    this.cajaTipo.textContent = this.modoCodigo ? 'Markdown' : h.tipoDeLinea(st);
    const c = h.contar(st);
    const n = (x) => x.toLocaleString('en');
    this.pieIzq.textContent = (c.seleccion ? 'Selection: ' : '') +
      `${n(c.palabras)} ${c.palabras === 1 ? 'word' : 'words'} · ${n(c.caracteres)} ${c.caracteres === 1 ? 'character' : 'characters'} · ${n(c.lineas)} ${c.lineas === 1 ? 'line' : 'lines'} · ~${c.minutos} min read`;
    const cod = this.codificacion === 'windows1252' ? 'Windows-1252' : (this.bom ? 'UTF-8 with BOM' : 'UTF-8');
    this.pieDer.textContent = `${cod} · ${this.eol === '\r\n' ? 'CRLF' : 'LF'} · ${this.modoCodigo ? 'source' : 'preview'}`;
  }

  // disco ----------------------------------------------------
  // UTF-8 si los bytes lo son; si no, Windows-1252 (notas viejas en Latin-1): así no se pierden las tildes al guardar
  leerDisco() {
    let b;
    try { b = fs.readFileSync(this.ruta); } catch (e) { b = Buffer.alloc(0); }
    let t;
    try { t = new TextDecoder('utf-8', { fatal: true }).decode(b); this.codificacion = 'utf8'; } catch (_) {
      t = new TextDecoder('windows-1252').decode(b); this.codificacion = 'windows1252';
    }
    this.bom = t.charCodeAt(0) === 0xfeff;
    if (this.bom) t = t.slice(1);
    // fin de línea: el que más se repite (si estaban mezclados, al guardar cambios quedan todos iguales)
    const crlf = (t.match(/\r\n/g) || []).length, lf = (t.match(/\n/g) || []).length - crlf;
    this.eol = crlf > lf ? '\r\n' : '\n';
    return t.replace(/\r\n/g, '\n');
  }

  textoParaDisco() {
    let t = this.view.state.doc.toString();
    if (this.eol === '\r\n') t = t.replace(/\n/g, '\r\n');
    t = (this.bom ? '﻿' : '') + t;
    if (this.codificacion !== 'windows1252') return Buffer.from(t, 'utf8');
    const b = aWindows1252(t);
    if (b) return b;
    // tiene caracteres que no existen en Windows-1252 (emojis, etc.): se guarda en UTF-8 y se avisa
    this.codificacion = 'utf8';
    atom.notifications.addInfo(`${path.basename(this.ruta)} was saved as UTF-8`, {
      description: 'It was Windows-1252 (Latin-1), but it now has characters that encoding can\'t hold.',
    });
    return Buffer.from(t, 'utf8');
  }

  crearEstado(texto) {
    const fm = texto.match(/^---\n[\s\S]*?\n(---|\.\.\.)[ \t]*(\n|$)/);
    return EditorState.create({
      doc: texto,
      selection: { anchor: fm ? Math.min(fm[0].length, texto.length) : 0 },
      extensions: [
        highlightSpecialChars(),
        history(),
        drawSelection(),
        dropCursor(),
        rectangularSelection(),
        indentOnInput(),
        highlightSelectionMatches(),
        EditorView.lineWrapping,
        markdown({ base: markdownLanguage, codeLanguages: lenguajes }),
        syntaxHighlighting(estiloCodigo),
        csvCrudo,
        closeBrackets(),
        Prec.highest(EditorState.languageData.of(() => [{ closeBrackets: { brackets: CIERRES }, commentTokens: { block: { open: '%%', close: '%%' } } }])),
        Prec.high(EditorView.inputHandler.of((view, desde, hasta, escrito) => envolverAlEscribir(view, escrito))),
        Prec.high(keymap.of([
          { key: 'Mod-b', run: (v) => (h.envolver(v, '**'), true) },
          { key: 'Mod-i', run: (v) => (h.envolver(v, '*'), true) },
          { key: 'Mod-e', run: (v) => (h.envolver(v, '`'), true) },
          { key: 'Mod-/', run: (v) => (h.comentario(v), true) },
        ])),
        keymap.of([...closeBracketsKeymap, ...defaultKeymap, ...historyKeymap, ...searchKeymap, indentWithTab]),
        this.compVivo.of(vivo(this)),
        EditorView.domEventHandlers({
          paste: (e, view) => pegar.alPegar(e, view, this.ruta),
          drop: (e, view) => pegar.alSoltar(e, view, this.ruta),
        }),
        EditorView.updateListener.of((u) => {
          if (u.docChanged) this.actualizarModificado();
          if (u.docChanged || u.selectionSet) this.programarEstado();
        }),
      ],
    });
  }

  actualizarModificado() {
    const mod = this.view.state.doc.toString() !== this.guardado;
    if (mod !== this.modificado) {
      this.modificado = mod;
      this.emitter.emit('did-change-modified', mod);
    }
  }

  recargarSiCambio() {
    const disco = this.leerDisco();
    if (disco === this.guardado) return;
    if (this.modificado) {
      atom.notifications.addWarning(`${path.basename(this.ruta)} changed on disk`, {
        description: 'You have unsaved changes in md-ion, so it wasn\'t reloaded.',
      });
      return;
    }
    const sel = this.view.state.selection.main.head;
    this.guardado = disco;
    this.view.dispatch({
      changes: { from: 0, to: this.view.state.doc.length, insert: disco },
      selection: { anchor: Math.min(sel, disco.length) },
    });
    this.actualizarModificado();
  }

  aplicarAncho() {
    const a = atom.config.get('md-ion.maxWidth');
    this.element.style.setProperty('--md-vivo-ancho', a > 0 ? `${a}px` : 'none');
  }

  // acciones -------------------------------------------------
  alternarCodigo() {
    this.modoCodigo = !this.modoCodigo;
    this.view.dispatch({ effects: this.compVivo.reconfigure(this.modoCodigo ? [] : vivo(this)) });
    this.element.classList.toggle('modo-codigo', this.modoCodigo);
    this.botonVista.classList.toggle('activo', !this.modoCodigo);
    this.botonCodigo.classList.toggle('activo', this.modoCodigo);
    this.botonLeer.style.display = this.modoCodigo ? 'none' : '';
    this.actualizarEstado();
    this.view.focus();
  }

  // avisos plegables: [!tipo]- empieza plegado y [!tipo]+ abierto; la flecha lo invierte sin tocar el archivo
  calloutPlegado(clave, plegadoAlInicio) {
    if (this.calloutsCambiados.has(clave)) return !plegadoAlInicio;
    return plegadoAlInicio;
  }

  alternarCallout(clave) {
    if (this.calloutsCambiados.has(clave)) this.calloutsCambiados.delete(clave);
    else this.calloutsCambiados.add(clave);
    this.versionCallouts++;
  }

  leer() {
    if (this.modoCodigo) return;
    if (!this.view.hasFocus) this.view.focus();
    this.view.dispatch({ effects: ponerFoco.of(false) });
  }

  buscar() {
    openSearchPanel(this.view);
  }

  // API de pestaña de Pulsar ---------------------------------
  getTitle() { return path.basename(this.ruta); }
  getLongTitle() { return `${path.basename(this.ruta)} — ${path.dirname(this.ruta)}`; }
  getPath() { return this.ruta; }
  getURI() { return this.ruta; }
  getIconName() { return 'markdown'; }
  isModified() { return !!this.modificado; }
  shouldPromptToSave() { return this.isModified(); }
  onDidChangeModified(cb) { return this.emitter.on('did-change-modified', cb); }
  onDidChangeTitle(cb) { return this.emitter.on('did-change-title', cb); }
  onDidDestroy(cb) { return this.emitter.on('did-destroy', cb); }
  getAllowedLocations() { return ['center']; }

  save(forzar = false) {
    // Ctrl+S sin cambios no reescribe el archivo (los bytes quedan idénticos)
    if (!forzar && !this.modificado && fs.existsSync(this.ruta)) return;
    fs.writeFileSync(this.ruta, this.textoParaDisco());
    this.guardado = this.view.state.doc.toString();
    this.actualizarModificado();
    this.actualizarEstado();
  }

  saveAs(nueva) {
    this.ruta = nueva;
    this.save(true);
    this.subs.add((this.file = new File(nueva)).onDidChange(() => this.recargarSiCambio()));
    this.emitter.emit('did-change-title', this.getTitle());
  }

  serialize() { return { deserializer: 'MDVivoVista', ruta: this.ruta }; }

  destroy() {
    this.subs.dispose();
    this.view.destroy();
    this.element.remove();
    this.emitter.emit('did-destroy');
    this.emitter.dispose();
  }
}

module.exports = VistaMD;
