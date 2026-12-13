// MD Vivo: abre los .md en una vista CodeMirror 6 con renderizado en vivo
const path = require('path');
const { CompositeDisposable } = require('atom');

const EXT = new Set(['.md', '.markdown', '.mdown']);
let Vista = null;
let enlaces = null;

function cargarVista() {
  if (!Vista) Vista = require('./vista');
  return Vista;
}

module.exports = {
  saltar: new Set(),

  activate() {
    this.subs = new CompositeDisposable();
    this.subs.add(atom.workspace.addOpener((uri) => this.abridor(uri)));
    this.subs.add(atom.commands.add('.md-vivo', {
      'md-ion:toggle-code': (e) => this.vistaDe(e)?.alternarCodigo(),
      'md-ion:find': (e) => this.vistaDe(e)?.buscar(),
      'md-ion:open-as-text': (e) => this.abrirComoTexto(this.vistaDe(e)),
      // menú Edición de Pulsar (el teclado ya va directo a CodeMirror con native!)
      'core:undo': (e) => this.cm(e, (v, c) => c.undo(v)),
      'core:redo': (e) => this.cm(e, (v, c) => c.redo(v)),
      'core:select-all': (e) => this.cm(e, (v, c) => c.selectAll(v)),
      'core:copy': (e) => this.cm(e, (v) => this.copiar(v, false)),
      'core:cut': (e) => this.cm(e, (v) => this.copiar(v, true)),
      'core:paste': (e) => this.cm(e, (v) => { const t = atom.clipboard.read(); v.dispatch(v.state.replaceSelection(t)); v.focus(); }),
    }));
    // formato, párrafo e insertar (clic derecho sobre el texto, como Obsidian)
    const h = require('./herramientas');
    const sobreVista = (accion) => (e) => {
      const view = this.vistaDe(e)?.view;
      if (view) accion(view);
    };
    const comandos = {
      'md-ion:bold': sobreVista((v) => h.envolver(v, '**')),
      'md-ion:italic': sobreVista((v) => h.envolver(v, '*')),
      'md-ion:strikethrough': sobreVista((v) => h.envolver(v, '~~')),
      'md-ion:highlight': sobreVista((v) => h.envolver(v, '==')),
      'md-ion:inline-code': sobreVista((v) => h.envolver(v, '`')),
      'md-ion:comment': sobreVista((v) => h.comentario(v)),
      'md-ion:clear-formatting': sobreVista((v) => h.limpiarFormato(v)),
      'md-ion:bullet-list': sobreVista((v) => h.prefijo(v, 'vinetas')),
      'md-ion:numbered-list': sobreVista((v) => h.prefijo(v, 'numeros')),
      'md-ion:task-list': sobreVista((v) => h.prefijo(v, 'tarea')),
      'md-ion:quote': sobreVista((v) => h.prefijo(v, 'cita')),
      'md-ion:body': sobreVista((v) => h.cuerpo(v)),
      'md-ion:insert-footnote': sobreVista((v) => h.insertarNotaPie(v)),
      'md-ion:insert-table': sobreVista((v) => h.bloque(v, 'tabla')),
      'md-ion:insert-callout': sobreVista((v) => h.insertarCallout(v)),
      'md-ion:insert-horizontal-rule': sobreVista((v) => h.bloque(v, 'regla')),
      'md-ion:insert-code-block': sobreVista((v) => h.bloque(v, 'bloque')),
      'md-ion:insert-date': sobreVista((v) => h.insertarFecha(v)),
    };
    for (let nivel = 1; nivel <= 6; nivel++) comandos[`md-ion:heading-${nivel}`] = sobreVista((v) => h.prefijo(v, `h${nivel}`));
    this.subs.add(atom.commands.add('.md-vivo', comandos));
    const titulos = [];
    for (let nivel = 1; nivel <= 6; nivel++) titulos.push({ label: `Heading ${nivel}`, command: `md-ion:heading-${nivel}` });
    this.subs.add(atom.contextMenu.add({
      '.md-vivo .cm-content': [
        { type: 'separator' },
        { label: 'Format', submenu: [
          { label: 'Bold', command: 'md-ion:bold' },
          { label: 'Italic', command: 'md-ion:italic' },
          { label: 'Strikethrough', command: 'md-ion:strikethrough' },
          { label: 'Highlight', command: 'md-ion:highlight' },
          { type: 'separator' },
          { label: 'Code', command: 'md-ion:inline-code' },
          { label: 'Comment', command: 'md-ion:comment' },
          { type: 'separator' },
          { label: 'Clear formatting', command: 'md-ion:clear-formatting' },
        ] },
        { label: 'Paragraph', submenu: [
          { label: 'Bullet list', command: 'md-ion:bullet-list' },
          { label: 'Numbered list', command: 'md-ion:numbered-list' },
          { label: 'Task list', command: 'md-ion:task-list' },
          { type: 'separator' },
          ...titulos,
          { label: 'Body', command: 'md-ion:body' },
          { type: 'separator' },
          { label: 'Quote', command: 'md-ion:quote' },
        ] },
        { label: 'Insert', submenu: [
          { label: 'Footnote', command: 'md-ion:insert-footnote' },
          { label: 'Table', command: 'md-ion:insert-table' },
          { label: 'Callout', command: 'md-ion:insert-callout' },
          { label: 'Horizontal rule', command: 'md-ion:insert-horizontal-rule' },
          { type: 'separator' },
          { label: 'Code block', command: 'md-ion:insert-code-block' },
          { label: 'Date', command: 'md-ion:insert-date' },
        ] },
        { type: 'separator' },
        { label: 'Cut', command: 'core:cut' },
        { label: 'Copy', command: 'core:copy' },
        { label: 'Paste', command: 'core:paste' },
        { type: 'separator' },
      ],
    }));
    // clic derecho sobre una imagen
    const ruta = (e) => e.currentTarget.dataset.ruta;
    this.subs.add(atom.commands.add('.md-vivo .mv-imagen img', {
      'md-ion:open-image': (e) => atom.workspace.open(ruta(e)),
      'md-ion:open-image-externally': (e) => require('electron').shell.openPath(ruta(e)),
      'md-ion:show-image-in-folder': (e) => require('electron').shell.showItemInFolder(ruta(e)),
      'md-ion:copy-image-path': (e) => atom.clipboard.write(ruta(e)),
    }));
    this.subs.add(atom.contextMenu.add({
      '.md-vivo .mv-imagen img': [
        { label: 'Open image in Pulsar', command: 'md-ion:open-image' },
        { label: 'Open with default app', command: 'md-ion:open-image-externally' },
        { label: 'Show in folder', command: 'md-ion:show-image-in-folder' },
        { label: 'Copy image path', command: 'md-ion:copy-image-path' },
      ],
    }));
    this.subs.add(atom.commands.add('atom-workspace', {
      'md-ion:reindex-links': () => this.enlaces().construir(true),
    }));
  },

  deactivate() {
    this.subs?.dispose();
    if (enlaces) {
      enlaces.destruir();
      enlaces = null;
    } else {
      return;
    }
  },

  enlaces() {
    if (!enlaces) enlaces = new (require('./enlaces'))();
    return enlaces;
  },

  abridor(uri) {
    if (!uri || /^[a-z][a-z0-9+.-]+:\/\//i.test(uri)) return;
    if (!EXT.has(path.extname(uri).toLowerCase())) return;
    const ruta = path.resolve(uri);
    if (this.saltar.delete(ruta)) return;
    return new (cargarVista())(ruta, this.enlaces());
  },

  vistaDe(e) {
    const el = e.currentTarget.closest('.md-vivo');
    return el && el.vista;
  },

  // corre f(view, comandos de CodeMirror) sobre la vista del evento; si no hay vista, deja seguir el comando
  cm(e, f) {
    const v = this.vistaDe(e)?.view;
    if (!v) return e.abortKeyBinding?.();
    f(v, require('@codemirror/commands'));
  },

  copiar(v, cortar) {
    const r = v.state.selection.ranges.filter((x) => !x.empty);
    if (!r.length) return;
    atom.clipboard.write(r.map((x) => v.state.sliceDoc(x.from, x.to)).join('\n'));
    if (cortar) v.dispatch(v.state.replaceSelection(''));
  },

  async abrirComoTexto(vista) {
    if (!vista) return;
    const buffer = await atom.project.bufferForPath(vista.getPath());
    const editor = atom.workspace.buildTextEditor({ buffer, autoHeight: false });
    const pane = atom.workspace.paneForItem(vista) || atom.workspace.getActivePane();
    pane.addItem(editor);
    pane.activateItem(editor);
  },

  deserializarVista(estado) {
    if (!estado || !estado.ruta) return;
    return new (cargarVista())(estado.ruta, this.enlaces());
  },
};
