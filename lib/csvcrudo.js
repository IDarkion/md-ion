// Bloques ```csv en crudo (cursor dentro o modo código): un color por columna y las filas sin cortar
const { Prec } = require('@codemirror/state');
const { keymap } = require('@codemirror/view');
const { cursorLineStart, cursorLineEnd, selectLineStart, selectLineEnd } = require('@codemirror/commands');
const { EditorView, Decoration, ViewPlugin, WidgetType } = require('@codemirror/view');
const { syntaxTree } = require('@codemirror/language');

const COLS = Array.from({ length: 10 }, (_, i) => Decoration.mark({ class: `mv-k${i}` }));
const SEP = Decoration.mark({ class: 'mv-k-sep' });
// filas del bloque: sin cortar, recortadas al ancho del cuadro; data-csv = dónde empieza el bloque (todas se desplazan juntas)
// las filas cortas llevan margen derecho hasta el largo de la más larga: todas se desplazan juntas (un widget de relleno confundía al cursor)
const fila = (desde, max, largo) => Decoration.line({ class: 'mv-csv-crudo', attributes: { 'data-csv': String(desde), 'data-csv-max': String(max), style: `--mv-csv-extra: ${max - largo}ch` } });

// número de fila al inicio de cada línea (la cabecera lleva #), igual que en la tabla; queda fijo a la izquierda al desplazar
class NumFila extends WidgetType {
  constructor(t) { super(); this.t = t; }
  eq(o) { return o.t === this.t; }
  toDOM() { const e = document.createElement('span'); e.className = 'mv-csv-n'; e.textContent = this.t; return e; }
  ignoreEvent() { return false; }
}

// separador del bloque: tsv = tabulador; csv = el que más se repite igual en las primeras filas
function separador(lineas, tsv) {
  if (tsv) return '\t';
  let mejor = ',', puntos = -1;
  for (const s of [',', ';', '\t', '|']) {
    const n = lineas.slice(0, 20).map((l) => campos(l, s).length - 1);
    if (!n[0]) continue;
    const p = n.filter((x) => x === n[0]).length * 1000 + n[0];
    if (p > puntos) { puntos = p; mejor = s; }
  }
  return mejor;
}

// [inicio, fin) de cada campo de una línea (las comillas protegen el separador)
function campos(linea, sep) {
  const out = [];
  let ini = 0, dentro = false;
  for (let i = 0; i < linea.length; i++) {
    const c = linea[i];
    if (c === '"') dentro = !dentro;
    else if (c === sep && !dentro) { out.push([ini, i]); ini = i + 1; }
  }
  out.push([ini, linea.length]);
  return out;
}

function decorar(view) {
  const d = [];
  const b = { add: (a, z, deco) => d.push(deco.range(a, z)) };
  const { state } = view;
  const { from, to } = view.viewport;
  {
    syntaxTree(state).iterate({
      from, to,
      enter(n) {
        if (n.name !== 'FencedCode') return;
        const info = n.node.getChild('CodeInfo');
        const len = info && state.doc.sliceString(info.from, info.to).trim().split(/\s+/)[0].toLowerCase();
        if (len !== 'csv' && len !== 'tsv') return false;
        const a = state.doc.lineAt(n.from).number, z = state.doc.lineAt(n.to).number;
        const fin = /^\s*(`{3,}|~{3,})\s*$/.test(state.doc.line(z).text) && z > a ? z - 1 : z;
        const lineas = [];
        for (let k = a + 1; k <= fin; k++) lineas.push(state.doc.line(k));
        const sep = separador(lineas.map((l) => l.text), len === 'tsv');
        const max = Math.max(...lineas.map((l) => l.length));
        lineas.forEach((l, i) => {
          b.add(l.from, l.from, fila(state.doc.line(a).from, max, l.length));
          b.add(l.from, l.from, Decoration.widget({ widget: new NumFila(i === 0 ? '#' : String(i)), side: -1 }));
          campos(l.text, sep).forEach(([i, j], c) => {
            if (j > i) b.add(l.from + i, l.from + j, COLS[c % 10]);
            if (j < l.text.length) b.add(l.from + j, l.from + j + 1, SEP);
          });
        });
        return false;
      },
    });
  }
  return Decoration.set(d, true);
}

// ----------------------------------------
// desplazamiento horizontal propio de cada bloque: Shift+rueda o touchpad, y sigue al cursor
const csvCrudo = ViewPlugin.fromClass(class {
  constructor(view) { this.view = view; this.decorations = decorar(view); this.desp = new Map(); this.aplicar(); }
  update(u) {
    if (u.docChanged) this.desp = new Map([...this.desp].map(([k, v]) => [u.changes.mapPos(k), v]));
    if (u.docChanged || u.viewportChanged || syntaxTree(u.state) !== syntaxTree(u.startState)) this.decorations = decorar(u.view);
    this.aplicar(u.selectionSet || u.docChanged);
  }
  filas(k) { return this.view.contentDOM.querySelectorAll(`.mv-csv-crudo[data-csv="${k}"]`); }
  maximo(k) { let m = 0; for (const e of this.filas(k)) m = Math.max(m, e.scrollWidth - e.clientWidth); return m; }
  mover(k, x) {
    const v = Math.max(0, Math.min(this.maximo(k), x));
    this.desp.set(k, v);
    for (const e of this.filas(k)) if (e.scrollLeft !== v) e.scrollLeft = v;
  }
  // CodeMirror rehace las líneas a menudo: se vuelve a poner el desplazamiento; con el cursor en una fila, que se vea
  aplicar(seguir) {
    this.view.requestMeasure({
      // el cursor se ubica por su columna (fuente monoespaciada): ancho de letra = ancho del texto / largo de la fila más larga
      read: (view) => {
        if (!seguir) return null;
        const head = view.state.selection.main.head, linea = view.state.doc.lineAt(head);
        const nodo = view.domAtPos(linea.from).node;
        const f = (nodo.nodeType === 1 ? nodo : nodo.parentElement).closest('.mv-csv-crudo');
        if (!f) return null;
        const pi = parseFloat(getComputedStyle(f).paddingLeft) || 0;
        const pd = parseFloat(getComputedStyle(f).paddingRight) || 0;
        const nw = (f.querySelector('.mv-csv-n') || {}).offsetWidth || 0; // ancho del número de fila
        const ch = (f.scrollWidth - pi - pd - nw) / (+f.dataset.csvMax || 1); // texto + relleno ::after = largo de la fila más larga
        return { k: +f.dataset.csv, x: pi + nw + (head - linea.from) * ch, ancho: f.clientWidth, pi: pi + nw };
      },
      write: (c) => {
        for (const [k, v] of this.desp) for (const e of this.filas(k)) if (e.scrollLeft !== v) e.scrollLeft = v;
        if (!c) return;
        const v = this.desp.get(c.k) || 0, borde = 40;
        if (c.x - v > c.ancho - borde) this.mover(c.k, c.x - c.ancho + borde * 2);
        else if (c.x - v < c.pi + borde && v > 0) this.mover(c.k, c.x - c.pi - borde * 2);
      },
    });
  }
}, {
  decorations: (v) => v.decorations,
  eventHandlers: {
    wheel(e) {
      const f = e.target.closest && e.target.closest('.mv-csv-crudo');
      if (!f) return false;
      const d = e.deltaX || (e.shiftKey ? e.deltaY : 0);
      if (!d) return false;
      e.preventDefault();
      const k = +f.dataset.csv;
      this.mover(k, (this.desp.get(k) || 0) + d);
      return true;
    },
  },
});

// Inicio/Fin en una fila csv: al principio y al final del texto (el de CodeMirror va al borde visible, y la fila está recortada)
const enFila = (view) => {
  const n = view.domAtPos(view.state.doc.lineAt(view.state.selection.main.head).from).node;
  return !!(n.nodeType === 1 ? n : n.parentElement).closest('.mv-csv-crudo');
};
const si = (cmd) => (view) => enFila(view) && cmd(view);
const teclasCsv = Prec.high(keymap.of([
  { key: 'Home', run: si(cursorLineStart), shift: si(selectLineStart) },
  { key: 'End', run: si(cursorLineEnd), shift: si(selectLineEnd) },
]));

module.exports = { csvCrudo: [csvCrudo, teclasCsv] };
