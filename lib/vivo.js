// Renderizado en vivo: oculta la sintaxis Markdown salvo en la línea activa
const { StateField, StateEffect, RangeSet, Prec } = require('@codemirror/state');
const { EditorView, Decoration, ViewPlugin, WidgetType, keymap } = require('@codemirror/view');
const { syntaxTree, HighlightStyle } = require('@codemirror/language');
const { searchPanelOpen } = require('@codemirror/search');
const { tags: t } = require('@lezer/highlight');
const path = require('path');

const IMAGEN = /\.(png|jpe?g|gif|webp|svg|bmp)$/i;
const ocultar = Decoration.replace({});

// foco y líneas activas -------------------------------------------------------
const ponerFoco = StateEffect.define();
const campoFoco = StateField.define({
  create: () => false,
  update(v, tr) {
    let efecto = false;
    for (const e of tr.effects) if (e.is(ponerFoco)) { v = e.value; efecto = true; }
    if (!efecto && !v && (tr.docChanged || tr.isUserEvent('select'))) v = true;
    return v;
  },
});

function lineasActivas(state) {
  const s = new Set();
  if (!state.field(campoFoco)) return s;
  for (const r of state.selection.ranges) {
    const a = state.doc.lineAt(r.from).number, b = state.doc.lineAt(r.to).number;
    for (let n = a; n <= b; n++) s.add(n);
  }
  return s;
}

function rangoActivo(state, activas, from, to) {
  const a = state.doc.lineAt(from).number, b = state.doc.lineAt(to).number;
  for (let n = a; n <= b; n++) if (activas.has(n)) return true;
  return false;
}

function frontmatter(doc) {
  if (doc.lines < 2 || doc.line(1).text.trim() !== '---') return null;
  for (let n = 2; n <= Math.min(doc.lines, 400); n++) {
    if (/^(---|\.\.\.)\s*$/.test(doc.line(n).text)) return { from: 0, to: doc.line(n).to, fin: n };
  }
  return null;
}

function esCodigo(state, pos) {
  for (let n = syntaxTree(state).resolveInner(pos, 1); n; n = n.parent) {
    if (/^(InlineCode|FencedCode|CodeBlock|CodeText|HTMLBlock|Comment)$/.test(n.name)) return true;
  }
  return false;
}

// widgets ---------------------------------------------------------------------
class Viñeta extends WidgetType {
  constructor(nivel = 0) { super(); this.nivel = nivel; }
  eq(o) { return o.nivel === this.nivel; }
  toDOM() { const s = document.createElement('span'); s.className = 'mv-vineta mv-vineta' + this.nivel; s.textContent = ['•', '◦', '▪'][this.nivel]; return s; }
}

class Casilla extends WidgetType {
  constructor(hecho, pos) { super(); this.hecho = hecho; this.pos = pos; }
  eq(o) { return o.hecho === this.hecho && o.pos === this.pos; }
  toDOM(view) {
    const c = document.createElement('input');
    c.type = 'checkbox';
    c.className = 'mv-casilla';
    c.checked = this.hecho;
    c.addEventListener('mousedown', (e) => {
      e.preventDefault();
      view.dispatch({ changes: { from: this.pos + 1, to: this.pos + 2, insert: this.hecho ? ' ' : 'x' } });
    });
    return c;
  }
  ignoreEvent() { return true; }
}

class Regla extends WidgetType {
  eq() { return true; }
  toDOM() { const h = document.createElement('hr'); h.className = 'mv-regla'; return h; }
}

// ancho guardado al estilo Obsidian: ![texto|400](ruta) o ![[img.png|400]]
const anchoDe = (alt) => { const m = /\|\s*(\d+)(?:x\d+)?\s*$/.exec(alt || ''); return m ? +m[1] : 0; };

// Escribe el ancho en el texto de la imagen que empieza en pos
function guardarAncho(view, pos, ancho) {
  const l = view.state.doc.lineAt(pos);
  const resto = l.text.slice(pos - l.from);
  let m = /^!\[\[([^\]|]+)(\|[^\]]*)?\]\]/.exec(resto);
  if (m) return view.dispatch({ changes: { from: pos + 3 + m[1].length, to: pos + 3 + m[1].length + (m[2] || '').length, insert: `|${ancho}` } });
  m = /^!\[([^\]]*)\]/.exec(resto);
  if (m) return view.dispatch({ changes: { from: pos + 2, to: pos + 2 + m[1].length, insert: `${m[1].replace(/\s*\|.*$/, '')}|${ancho}` } });
}

function ampliar(src) {
  const velo = document.createElement('div');
  velo.className = 'mv-visor';
  const i = document.createElement('img');
  i.src = src;
  velo.appendChild(i);
  const cerrar = () => { velo.remove(); document.removeEventListener('keydown', tecla, true); };
  const tecla = (e) => { if (e.key === 'Escape') { e.stopPropagation(); cerrar(); } };
  velo.addEventListener('click', (e) => { if (e.target === i) velo.classList.toggle('real'); else cerrar(); });
  document.addEventListener('keydown', tecla, true);
  document.body.appendChild(velo);
}

const boton = (titulo, svg, accion) => {
  const b = document.createElement('button');
  b.className = 'mv-img-boton';
  b.title = titulo;
  b.innerHTML = svg;
  b.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); accion(); });
  return b;
};
const SVG_LUPA = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="6"/><path d="m20 20-4.3-4.3M11 8v6M8 11h6"/></svg>';
const SVG_CODIGO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m8 7-5 5 5 5M16 7l5 5-5 5M14 4l-4 16"/></svg>';

class Imagen extends WidgetType {
  constructor(src, alt, bajoCodigo = false, nombre = '') { super(); this.src = src; this.alt = alt; this.ancho = anchoDe(alt); this.bajoCodigo = bajoCodigo; this.nombre = nombre; }
  eq(o) { return o.src === this.src && o.ancho === this.ancho && o.bajoCodigo === this.bajoCodigo; }
  toDOM(view) {
    const s = document.createElement('span');
    s.className = 'mv-imagen' + (this.bajoCodigo ? ' mv-bajo-codigo' : '');
    if (!this.src) {
      s.classList.add('mv-roto');
      s.textContent = `🖼 ${this.alt.replace(/\|\s*\d+(?:x\d+)?\s*$/, '') || this.nombre || 'image'} (not found)`;
      return s;
    }
    const url = /^https?:/i.test(this.src) ? this.src : require('url').pathToFileURL(this.src).href;  // escapa %, #, espacios…
    const i = document.createElement('img');
    i.src = url;
    i.alt = this.alt;
    i.dataset.ruta = this.src;
    i.draggable = false;
    // clic en la imagen: nunca muestra el código (eso es solo con el botón </>). Si el cursor estaba en la línea de
    // la imagen (recién pegada, o la primera línea al enfocar la pestaña), baja a la línea siguiente
    i.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      const l = view.state.doc.lineAt(view.posAtDOM(s));
      const cur = view.state.doc.lineAt(view.state.selection.main.head);
      if (cur.number === l.number) {
        if (l.number < view.state.doc.lines) view.dispatch({ selection: { anchor: view.state.doc.line(l.number + 1).from } });
        else { view.focus(); view.dispatch({ effects: ponerFoco.of(false) }); return; } // última línea: como Esc, sin tocar el texto
      }
      view.focus();
    });
    // sin ancho guardado: 1 píxel de la imagen = 1 píxel físico (con el escalado de Windows no se estira)
    if (this.ancho) i.style.width = `${this.ancho}px`;
    else i.addEventListener('load', () => { i.style.width = `${i.naturalWidth / (window.devicePixelRatio || 1)}px`; });
    s.appendChild(i);

    const barra = document.createElement('span');
    barra.className = 'mv-img-barra';
    barra.appendChild(boton('Zoom', SVG_LUPA, () => ampliar(url)));
    barra.appendChild(boton('Show the image\'s Markdown', SVG_CODIGO, () => {
      view.dispatch({ selection: { anchor: view.posAtDOM(s) } });
      view.focus();
    }));
    s.appendChild(barra);

    const esquina = document.createElement('span');
    esquina.className = 'mv-img-esquina';
    esquina.title = 'Drag to resize';
    esquina.addEventListener('mousedown', (e) => {
      e.preventDefault(); e.stopPropagation();
      const x0 = e.clientX, w0 = i.getBoundingClientRect().width;
      const maximo = s.parentElement.getBoundingClientRect().width;
      s.classList.add('mv-img-cambiando');
      const mover = (ev) => { i.style.width = `${Math.round(Math.max(60, Math.min(maximo, w0 + ev.clientX - x0)))}px`; };
      const soltar = () => {
        window.removeEventListener('mousemove', mover);
        window.removeEventListener('mouseup', soltar);
        s.classList.remove('mv-img-cambiando');
        const w = Math.round(i.getBoundingClientRect().width);
        if (Math.abs(w - w0) > 2) guardarAncho(view, view.posAtDOM(s), w);
      };
      window.addEventListener('mousemove', mover);
      window.addEventListener('mouseup', soltar);
    });
    s.appendChild(esquina);
    return s;
  }
  ignoreEvent() { return true; }
}

// recuadros de aviso (> [!note] Título) ----------------------------------------
// cada tipo de Obsidian va a uno de 8 colores; un tipo desconocido se ve como note
const COLOR_CALLOUT = {
  note: 'azul', info: 'azul', todo: 'azul',
  abstract: 'cian', summary: 'cian', tldr: 'cian', tip: 'cian', hint: 'cian', important: 'cian',
  success: 'verde', check: 'verde', done: 'verde',
  question: 'amarillo', help: 'amarillo', faq: 'amarillo',
  warning: 'naranja', caution: 'naranja', attention: 'naranja',
  failure: 'rojo', fail: 'rojo', missing: 'rojo', danger: 'rojo', error: 'rojo', bug: 'rojo',
  example: 'morado',
  quote: 'gris', cite: 'gris',
};
const trazo = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const ICONO_CALLOUT = {
  azul: trazo('<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>'),
  cian: trazo('<path d="M12 3c3 4 5.5 6.5 5.5 10.5a5.5 5.5 0 0 1-11 0c0-2.2 1-3.6 2.3-4.8.2 2 1.2 3.3 2.7 3.3 0-3.2-1-5.5.5-9z"/>'),
  verde: trazo('<circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.7 2.7L16 9.8"/>'),
  amarillo: trazo('<circle cx="12" cy="12" r="9"/><path d="M9.6 9.3a2.5 2.5 0 0 1 4.8.9c0 1.7-2.4 2.2-2.4 3.8M12 17.2h.01"/>'),
  naranja: trazo('<path d="M12 3.5 2.5 20h19z"/><path d="M12 10v4.5M12 17.5h.01"/>'),
  rojo: trazo('<circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/>'),
  morado: trazo('<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>'),
  gris: trazo('<path d="M6 17c-1.5-1-2-2.6-2-4.3C4 9.5 6 7.5 9 7M15 17c-1.5-1-2-2.6-2-4.3 0-3.2 2-5.2 5-5.7"/>'),
};
const FLECHA_CALLOUT = trazo('<path d="M9 6l6 6-6 6"/>');
const PRIMERA_CALLOUT = /^(\s*>\s*)\[!([\w-]+)\]([+-]?)[ \t]*(.*)$/;

class IconoCallout extends WidgetType {
  constructor(tipo, color, plegable, plegado, sinTitulo, clave, vista) {
    super();
    this.tipo = tipo; this.color = color; this.plegable = plegable; this.plegado = plegado; this.sinTitulo = sinTitulo; this.clave = clave; this.vista = vista;
  }
  eq(o) { return o.tipo === this.tipo && o.plegable === this.plegable && o.plegado === this.plegado && o.sinTitulo === this.sinTitulo && o.clave === this.clave; }
  toDOM(view) {
    const s = document.createElement('span');
    s.className = 'mv-callout-icono';
    s.innerHTML = ICONO_CALLOUT[this.color];
    if (this.sinTitulo) {
      const nombre = document.createElement('span');
      nombre.className = 'mv-callout-nombre';
      nombre.textContent = this.tipo.charAt(0).toUpperCase() + this.tipo.slice(1);
      s.appendChild(nombre);
    }
    if (this.plegable) {
      const flecha = document.createElement('span');
      flecha.className = 'mv-callout-flecha' + (this.plegado ? '' : ' abierto');
      flecha.title = this.plegado ? 'Expand' : 'Collapse';
      flecha.innerHTML = FLECHA_CALLOUT;
      flecha.addEventListener('mousedown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.vista.alternarCallout(this.clave);
        view.dispatch({});
      });
      s.appendChild(flecha);
    }
    return s;
  }
  ignoreEvent() { return true; }
}

// notas al pie: número de la definición ([^1]: …) cuando no se está editando la línea
class NumeroNota extends WidgetType {
  constructor(id) { super(); this.id = id; }
  eq(o) { return o.id === this.id; }
  toDOM() {
    const s = document.createElement('span');
    s.className = 'mv-nota-num';
    s.dataset.notaDef = this.id;
    s.title = 'Go to the reference';
    s.textContent = this.id;
    return s;
  }
  ignoreEvent(e) { return e.type !== 'mousedown'; }
}

// comentarios %% … %% (en una línea o en varias); los que están en código no cuentan
function rangosComentario(state) {
  const rangos = [];
  const texto = state.doc.toString();
  if (!texto.includes('%%')) return rangos;
  const patron = /%%/g;
  let abierto = -1;
  let m;
  while ((m = patron.exec(texto))) {
    if (esCodigo(state, m.index)) continue;
    if (abierto < 0) {
      abierto = m.index;
    } else {
      rangos.push({ from: abierto, to: m.index + 2 });
      abierto = -1;
    }
  }
  return rangos;
}

function escapar(s) {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

function inlineHTML(s) {
  return escapar(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*]+)\*/g, '$1<em>$2</em>')
    .replace(/~~([^~]+)~~/g, '<s>$1</s>')
    .replace(/!?\[\[([^\]|]+)\|([^\]]+)\]\]/g, '<span class="mv-wiki" data-wiki="$1">$2</span>')
    .replace(/!?\[\[([^\]]+)\]\]/g, '<span class="mv-wiki" data-wiki="$1">$1</span>')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<span class="mv-enlace" data-href="$2">$1</span>');
}

function celdas(linea) {
  let s = linea.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
  return s.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
}

class Tabla extends WidgetType {
  constructor(texto, desde) { super(); this.texto = texto; this.desde = desde; }
  eq(o) { return o.texto === this.texto; }
  toDOM(view) {
    const lineas = this.texto.split('\n').filter((l) => l.trim());
    const div = document.createElement('div');
    div.className = 'mv-tabla';
    const alin = lineas[1] ? celdas(lineas[1]).map((c) => (/^:-+:$/.test(c) ? 'center' : /-+:$/.test(c) ? 'right' : 'left')) : [];
    let h = '<table><thead><tr>';
    celdas(lineas[0]).forEach((c, i) => { h += `<th style="text-align:${alin[i] || 'left'}">${inlineHTML(c)}</th>`; });
    h += '</tr></thead><tbody>';
    for (const l of lineas.slice(2)) {
      h += '<tr>';
      celdas(l).forEach((c, i) => { h += `<td style="text-align:${alin[i] || 'left'}">${inlineHTML(c)}</td>`; });
      h += '</tr>';
    }
    div.innerHTML = h + '</tbody></table>';
    div.addEventListener('mousedown', (e) => {
      if (e.target.closest('.mv-wiki, .mv-enlace')) return;
      e.preventDefault();
      view.focus();
      view.dispatch({ selection: { anchor: this.desde }, effects: ponerFoco.of(true) });
    });
    return div;
  }
  ignoreEvent(e) { return e.type !== 'mousedown'; }
}

class Propiedades extends WidgetType {
  constructor(texto) { super(); this.texto = texto; }
  eq(o) { return o.texto === this.texto; }
  toDOM(view) {
    const div = document.createElement('div');
    div.className = 'mv-propiedades';
    const filas = [];
    let actual = null;
    for (const l of this.texto.split('\n').slice(1, -1)) {
      const m = l.match(/^([\w\-áéíóúñÁÉÍÓÚÑ ]+):\s*(.*)$/);
      if (m) { actual = [m[1].trim(), m[2].trim() ? [m[2].trim()] : []]; filas.push(actual); }
      else if (actual && /^\s*-\s+/.test(l)) actual[1].push(l.replace(/^\s*-\s+/, ''));
    }
    let h = '<div class="mv-prop-titulo">Properties</div><table>';
    for (const [k, vals] of filas) {
      const v = vals.map((x) => `<span class="mv-prop-valor">${inlineHTML(x.replace(/^["']|["']$/g, ''))}</span>`).join(' ');
      h += `<tr><td class="mv-prop-clave">${escapar(k)}</td><td>${v}</td></tr>`;
    }
    div.innerHTML = h + '</table>';
    div.addEventListener('mousedown', (e) => {
      if (e.target.closest('.mv-wiki, .mv-enlace')) return;
      e.preventDefault();
      view.focus();
      view.dispatch({ selection: { anchor: 0 }, effects: ponerFoco.of(true) });
    });
    // caja externa con el espacio de abajo como relleno: CodeMirror no cuenta márgenes y se corrían los números de línea
    const caja = document.createElement('div');
    caja.className = 'mv-propiedades-caja';
    caja.appendChild(div);
    return caja;
  }
  ignoreEvent(e) { return e.type !== 'mousedown'; }
}

const MAX_FILAS_CSV = 500;

class TablaCSV extends WidgetType {
  constructor(texto, desde) { super(); this.texto = texto; this.desde = desde; }
  eq(o) { return o.texto === this.texto; }
  toDOM(view) {
    const csv = require('./csv');
    const filas = csv.parsearTodo(this.texto);
    const div = document.createElement('div');
    div.className = 'mv-tabla mv-tabla-csv';
    if (!filas.length) { div.textContent = 'Empty CSV'; return div; }
    const cuerpo = filas.slice(1, MAX_FILAS_CSV + 1);
    const num = csv.columnasNumericas(cuerpo);
    const cols = Math.max(...filas.map((f) => f.length));
    const al = (c) => ` class="mv-c${c % 10}${num[c] ? ' mv-num' : ''}"`;
    const celda = (x) => escapar(x).replace(/([/\\])(?=[^\d\s])/g, '$1<wbr>'); // las rutas pueden partirse en cada / o \ (no las fechas 18/11)
    let h = '<table><thead><tr><th class="mv-fila-num">#</th>'; // filas numeradas 1, 2, 3… (igual en el código del bloque)
    for (let c = 0; c < cols; c++) h += `<th${al(c)}>${celda(filas[0][c] || '')}</th>`;
    h += '</tr></thead><tbody>';
    cuerpo.forEach((f, i) => {
      h += `<tr><td class="mv-fila-num">${i + 1}</td>`;
      for (let c = 0; c < cols; c++) h += `<td${al(c)}>${celda(f[c] || '')}</td>`;
      h += '</tr>';
    });
    h += '</tbody></table>';
    const resto = filas.length - 1 - cuerpo.length;
    if (resto > 0) h += `<div class="mv-csv-mas">… ${resto.toLocaleString('en')} more rows</div>`;
    div.innerHTML = h;
    div.addEventListener('mousedown', (e) => {
      if (e.target === div && (e.offsetX >= div.clientWidth || e.offsetY >= div.clientHeight)) return;
      e.preventDefault();
      view.focus();
      view.dispatch({ selection: { anchor: this.desde }, effects: ponerFoco.of(true) });
    });
    return div;
  }
  ignoreEvent(e) { return e.type !== 'mousedown'; }
}

function bloqueCSV(state, n) {
  const info = n.node.getChild('CodeInfo');
  if (!info || !/^(csv|tsv)(\s|$)/i.test(state.doc.sliceString(info.from, info.to).trim())) return null; // ```csv o ```csv título
  const a = state.doc.lineAt(n.from), b = state.doc.lineAt(n.to);
  const cierra = b.number > a.number && /^\s*(`{3,}|~{3,})\s*$/.test(b.text);
  const ultima = cierra ? b.number - 1 : b.number;
  if (ultima <= a.number) return null;
  return { desde: a.from, hasta: b.to, texto: state.doc.sliceString(state.doc.line(a.number + 1).from, state.doc.line(ultima).to) };
}

// bloques (frontmatter, tablas y csv) ------------------------------------------
function bloques(state) {
  const activas = lineasActivas(state);
  const decos = [];
  const fm = frontmatter(state.doc);
  if (fm && !rangoActivo(state, activas, fm.from, fm.to)) {
    decos.push(Decoration.replace({ widget: new Propiedades(state.doc.sliceString(fm.from, fm.to)), block: true }).range(fm.from, fm.to));
  }
  syntaxTree(state).iterate({
    enter(n) {
      if (n.name === 'FencedCode') {
        const b = bloqueCSV(state, n);
        if (b && !rangoActivo(state, activas, b.desde, b.hasta)) {
          decos.push(Decoration.replace({ widget: new TablaCSV(b.texto, state.doc.line(state.doc.lineAt(b.desde).number + 1).from), block: true }).range(b.desde, b.hasta));
        }
        return false;
      }
      if (n.name !== 'Table') return;
      if (fm && n.from <= fm.to) return false;
      const desde = state.doc.lineAt(n.from).from, hasta = state.doc.lineAt(n.to).to;
      if (!rangoActivo(state, activas, desde, hasta)) {
        decos.push(Decoration.replace({ widget: new Tabla(state.doc.sliceString(desde, hasta), desde), block: true }).range(desde, hasta));
      }
      return false;
    },
  });
  return Decoration.set(decos, true);
}

const campoBloques = StateField.define({
  create: (s) => bloques(s),
  update(v, tr) {
    if (tr.docChanged || tr.selection || tr.effects.length || syntaxTree(tr.state) !== syntaxTree(tr.startState)) return bloques(tr.state);
    return v;
  },
  provide: (f) => EditorView.decorations.from(f),
});

// decoraciones en línea --------------------------------------------------------
const marca = (cls, attrs) => Decoration.mark({ class: cls, attributes: attrs });
const linea = (cls) => Decoration.line({ class: cls });

function enLinea(view, vista) {
  const { state } = view;
  const activas = lineasActivas(state);
  const fm = frontmatter(state.doc);
  const d = [];
  const activa = (pos) => activas.has(state.doc.lineAt(pos).number);
  const oculta = (a, b) => { if (b > a) d.push(ocultar.range(a, b)); };
  const comentarios = rangosComentario(state);

  for (const { from, to } of view.visibleRanges) {
    syntaxTree(state).iterate({
      from, to,
      enter(n) {
        const nom = n.name;
        if (fm && n.to <= fm.to + 1 && nom !== 'Document') return false;
        if (nom === 'Table') return false;
        let m;
        if ((m = nom.match(/^ATXHeading(\d)$/))) {
          d.push(linea(`mv-h mv-h${m[1]}`).range(state.doc.lineAt(n.from).from));
        } else if ((m = nom.match(/^SetextHeading(\d)$/))) {
          d.push(linea(`mv-h mv-h${m[1]}`).range(state.doc.lineAt(n.from).from));
        } else if (nom === 'HeaderMark') {
          if (!activa(n.from)) {
            const sig = state.doc.sliceString(n.to, n.to + 1);
            if (n.node.parent?.name.startsWith('Setext')) d.push(linea('mv-oculta').range(state.doc.lineAt(n.from).from));
            else oculta(n.from, sig === ' ' ? n.to + 1 : n.to);
          }
        } else if (nom === 'StrongEmphasis') {
          d.push(marca('mv-negrita').range(n.from, n.to));
        } else if (nom === 'Emphasis') {
          d.push(marca('mv-cursiva').range(n.from, n.to));
        } else if (nom === 'Strikethrough') {
          d.push(marca('mv-tachado').range(n.from, n.to));
        } else if (nom === 'EmphasisMark' || nom === 'StrikethroughMark') {
          if (!activa(n.from)) oculta(n.from, n.to);
        } else if (nom === 'InlineCode') {
          d.push(marca('mv-codigo').range(n.from, n.to));
        } else if (nom === 'CodeMark') {
          if (n.node.parent?.name === 'InlineCode' && !activa(n.from)) oculta(n.from, n.to);
        } else if (nom === 'Link') {
          const url = n.node.getChild('URL');
          const href = url ? state.doc.sliceString(url.from, url.to) : '';
          if (!activa(n.from) && href) {
            for (let c = n.node.firstChild; c; c = c.nextSibling) {
              if (c.name === 'LinkMark' || c.name === 'URL' || c.name === 'LinkTitle') oculta(c.from, c.to);
            }
            d.push(marca('mv-enlace', { 'data-href': href }).range(n.from, n.to));
          }
          return false;
        } else if (nom === 'URL' && n.node.parent?.name !== 'Link' && n.node.parent?.name !== 'Image') {
          d.push(marca('mv-enlace', { 'data-href': state.doc.sliceString(n.from, n.to) }).range(n.from, n.to));
        } else if (nom === 'Image') {
          const url = n.node.getChild('URL');
          if (url) {
            // decodeURI lanza con un % suelto (p. ej. "50%.png"): eso tumbaba el plugin y toda la nota quedaba sin dibujar
            const crudo = state.doc.sliceString(url.from, url.to);
            let ruta = crudo;
            try { ruta = decodeURI(crudo); } catch (_) { /* tal cual */ }
            const src = vista.enlaces.rutaRecurso(ruta, vista.getPath());
            const alt = (/^!\[([^\]]*)\]/.exec(state.doc.sliceString(n.from, n.to)) || [])[1] || '';
            // línea activa: el código arriba y la imagen sigue debajo (no salta el documento).
            // Igual si la imagen ocupa varias líneas (salto dentro de ![...]): un reemplazo no puede tapar saltos de línea
            const varias = state.doc.lineAt(n.from).number !== state.doc.lineAt(n.to).number;
            const nombre = ruta.split(/[\\/]/).pop();
            if (activa(n.from) || varias) d.push(Decoration.widget({ widget: new Imagen(src, alt.replace(/\s*\n\s*/g, ' '), true, nombre), side: 1 }).range(n.to));
            else d.push(Decoration.replace({ widget: new Imagen(src, alt, false, nombre) }).range(n.from, n.to));
          }
          return false;
        } else if (nom === 'ListMark') {
          const item = n.node.parent, lista = item?.parent;
          const tarea = item?.getChild('Task');
          if (!activa(n.from)) {
            if (tarea) oculta(n.from, Math.min(n.to + 1, tarea.from));
            else if (lista?.name === 'BulletList') {
              let nivel = 0;
              for (let p = lista.parent; p; p = p.parent) if (p.name === 'BulletList' || p.name === 'OrderedList') nivel++;
              d.push(Decoration.replace({ widget: new Viñeta(nivel % 3) }).range(n.from, n.to));
            }
          }
          if (lista?.name === 'OrderedList') d.push(marca('mv-num-lista').range(n.from, n.to));
        } else if (nom === 'TaskMarker') {
          const hecho = /x/i.test(state.doc.sliceString(n.from, n.to));
          if (hecho) d.push(linea('mv-hecho').range(state.doc.lineAt(n.from).from));
          if (!activa(n.from)) d.push(Decoration.replace({ widget: new Casilla(hecho, n.from) }).range(n.from, n.to));
        } else if (nom === 'Blockquote') {
          const primera = state.doc.lineAt(n.from);
          const aviso = n.node.parent?.name === 'Document' ? PRIMERA_CALLOUT.exec(primera.text) : null;
          if (!aviso) {
            for (let p = n.from; p <= n.to;) {
              const l = state.doc.lineAt(p);
              d.push(linea('mv-cita').range(l.from));
              p = l.to + 1;
            }
          } else {
            // > [!tipo]± Título: recuadro de color con ícono; [!tipo]- empieza plegado (como Obsidian)
            const tipo = aviso[2].toLowerCase();
            const color = COLOR_CALLOUT[tipo] || 'azul';
            const signo = aviso[3];
            const titulo = aviso[4];
            const ultima = state.doc.lineAt(n.to);
            const clave = tipo + '|' + titulo;
            const editando = rangoActivo(state, activas, n.from, n.to);
            const plegado = signo !== '' && vista.calloutPlegado(clave, signo === '-');
            for (let k = primera.number; k <= ultima.number; k++) {
              const l = state.doc.line(k);
              let cls = `mv-callout mv-co-${color}`;
              if (k === primera.number) cls += ' mv-callout-titulo';
              if (k === ultima.number || (plegado && !editando)) cls += ' mv-callout-fin';
              if (k > primera.number && plegado && !editando) cls += ' mv-oculta';
              d.push(linea(cls).range(l.from));
            }
            if (!activas.has(primera.number)) {
              const desde = primera.from + aviso[1].length;
              const hasta = primera.from + primera.text.length - titulo.length;
              d.push(Decoration.replace({ widget: new IconoCallout(tipo, color, signo !== '', plegado, !titulo.trim(), clave, vista) }).range(desde, hasta));
            }
          }
        } else if (nom === 'QuoteMark') {
          if (!activa(n.from)) oculta(n.from, state.doc.sliceString(n.to, n.to + 1) === ' ' ? n.to + 1 : n.to);
        } else if (nom === 'HorizontalRule') {
          if (!activa(n.from)) d.push(Decoration.replace({ widget: new Regla() }).range(n.from, n.to));
        } else if (nom === 'FencedCode' || nom === 'CodeBlock') {
          const a = state.doc.lineAt(n.from).number, b = state.doc.lineAt(n.to).number;
          const viva = rangoActivo(state, activas, n.from, n.to);
          for (let k = a; k <= b; k++) {
            const l = state.doc.line(k);
            let cls = 'mv-bloque-codigo';
            if (nom === 'FencedCode' && (k === a || k === b)) cls += viva ? ' mv-valla' : ' mv-valla mv-valla-oculta';
            if (k === a) cls += ' mv-bloque-inicio';
            if (k === b) cls += ' mv-bloque-fin';
            d.push(linea(cls).range(l.from));
          }
          if (nom === 'FencedCode' && !viva) {
            for (let c = n.node.firstChild; c; c = c.nextSibling) if (c.name === 'CodeMark') oculta(c.from, c.to);
          }
          return false;
        }
      },
    });

    // [[enlaces]], ![[embebidos]] y #etiquetas por línea
    for (let p = from; p <= to;) {
      const l = state.doc.lineAt(p);
      p = l.to + 1;
      if (fm && l.number <= fm.fin) continue;
      const act = activas.has(l.number);
      const re =/(!?)\[\[([^\]\n]+?)\]\]/g;
      let m;
      while ((m = re.exec(l.text))) {
        const a = l.from + m.index, b = a + m[0].length;
        if (esCodigo(state, a)) continue;
        const [destino, alias] = m[2].split('|');
        const dest = destino.trim();
        if (m[1] && IMAGEN.test(dest)) {
          const ruta = vista.enlaces.resolver(dest, vista.getPath());
          if (act) d.push(Decoration.widget({ widget: new Imagen(ruta, m[2], true), side: 1 }).range(b));
          else d.push(Decoration.replace({ widget: new Imagen(ruta, m[2]) }).range(a, b));
          continue;
        }
        const existe = vista.enlaces.resolver(dest, vista.getPath());
        const cls = 'mv-wiki' + (existe || !vista.enlaces.listo ? '' : ' mv-roto');
        if (act) {
          d.push(marca(cls, { 'data-wiki': dest }).range(a, b));
        } else {
          const ini = a + m[1].length + 2;
          const textoDesde = alias !== undefined ? ini + destino.length + 1 : ini;
          oculta(a, textoDesde);
          d.push(marca(cls, { 'data-wiki': dest }).range(textoDesde, b - 2));
          oculta(b - 2, b);
        }
      }
      const reTag = /(^|\s)(#[A-Za-zÁÉÍÓÚáéíóúÑñ][\w\-/áéíóúñÁÉÍÓÚÑ]*)/g;
      while ((m = reTag.exec(l.text))) {
        const a = l.from + m.index + m[1].length;
        if (/^#{1,6}$/.test(m[2]) || esCodigo(state, a)) continue;
        if (state.doc.sliceString(l.from, l.from + 1) === '#' && m.index === 0 && /^#{1,6}\s/.test(l.text)) continue;
        d.push(marca('mv-tag').range(a, a + m[2].length));
      }
      // ==resaltado==
      const reResaltado = /==(?=\S)([^=\n]*?\S)==/g;
      while ((m = reResaltado.exec(l.text))) {
        const a = l.from + m.index;
        const b = a + m[0].length;
        if (esCodigo(state, a)) continue;
        d.push(marca('mv-resaltado').range(a, b));
        if (!act) {
          oculta(a, a + 2);
          oculta(b - 2, b);
        }
      }
      // notas al pie: [^1] en el texto (número volado) y [^1]: al empezar la línea (la nota)
      const def = /^\[\^([^\]\s]+)\]:[ \t]?/.exec(l.text);
      if (def && !esCodigo(state, l.from)) {
        d.push(linea('mv-nota-def').range(l.from));
        if (!act) d.push(Decoration.replace({ widget: new NumeroNota(def[1]) }).range(l.from, l.from + def[0].length));
      }
      const reNota = /\[\^([^\]\s]+)\]/g;
      while ((m = reNota.exec(l.text))) {
        if (def && m.index === 0) continue;
        const a = l.from + m.index;
        const b = a + m[0].length;
        if (esCodigo(state, a)) continue;
        if (act) {
          d.push(marca('mv-nota-ref', { 'data-nota': m[1] }).range(a, b));
        } else {
          oculta(a, a + 2);
          d.push(marca('mv-nota-ref', { 'data-nota': m[1] }).range(a + 2, b - 1));
          oculta(b - 1, b);
        }
      }
    }
    // %% comentarios %%: ocultos fuera de la línea que se edita; en varias líneas, se ocultan todas
    for (const c of comentarios) {
      if (c.to < from || c.from > to) continue;
      const primera = state.doc.lineAt(c.from);
      const ultima = state.doc.lineAt(c.to);
      const editando = rangoActivo(state, activas, c.from, c.to);
      if (primera.number === ultima.number) {
        if (editando) {
          d.push(marca('mv-comentario').range(c.from, c.to));
        } else if (!primera.text.replace(primera.text.slice(c.from - primera.from, c.to - primera.from), '').trim()) {
          d.push(linea('mv-oculta').range(primera.from));
        } else {
          oculta(c.from, c.to);
        }
        continue;
      }
      for (let k = primera.number; k <= ultima.number; k++) {
        const l = state.doc.line(k);
        d.push(linea(editando ? 'mv-comentario' : 'mv-oculta').range(l.from));
      }
    }
  }
  // protección: un plugin no puede reemplazar saltos de línea (CodeMirror lanza RangeError y la vista queda rota)
  return Decoration.set(d.filter((r) => r.from === r.to || !r.value.point || !state.doc.sliceString(r.from, r.to).includes('\n')), true);
}

function pluginEnLinea(vista) {
  return ViewPlugin.fromClass(class {
    constructor(view) { this.decorations = enLinea(view, vista); }
    update(u) {
      const foco = u.startState.field(campoFoco) !== u.state.field(campoFoco);
      const plegados = vista.versionCallouts !== this.verCallouts;
      if (u.docChanged || u.viewportChanged || u.selectionSet || foco || plegados || syntaxTree(u.state) !== syntaxTree(u.startState) || vista.enlaces.version !== this.ver) {
        this.ver = vista.enlaces.version;
        this.verCallouts = vista.versionCallouts;
        this.decorations = enLinea(u.view, vista);
      }
    }
  }, { decorations: (v) => v.decorations });
}

// flecha arriba/abajo junto a una tabla o propiedades: entra al bloque (lo muestra como código) en vez de saltarlo
function entrarBloque(view, abajo) {
  const st = view.state, sel = st.selection.main;
  if (!sel.empty || st.selection.ranges.length > 1) return false;
  const l = st.doc.lineAt(sel.head);
  if (abajo ? l.number === st.doc.lines : l.number === 1) return false;
  const vecina = st.doc.line(l.number + (abajo ? 1 : -1));
  let destino = null;
  st.field(campoBloques).between(vecina.from, vecina.to, (from, to) => {
    if (abajo && from === vecina.from) destino = from;
    if (!abajo && to === vecina.to) destino = st.doc.lineAt(to).from;
  });
  if (destino === null) return false;
  view.dispatch({ selection: { anchor: destino }, effects: ponerFoco.of(true), scrollIntoView: true });
  return true;
}

// clic en [^1]: va a la línea de la nota; clic en el número de la nota: vuelve a la primera referencia
function irANota(view, id, haciaReferencia) {
  const doc = view.state.doc;
  const marca = `[^${id}]`;
  for (let n = 1; n <= doc.lines; n++) {
    const l = doc.line(n);
    const esDefinicion = l.text.startsWith(marca + ':');
    if (!haciaReferencia && esDefinicion) {
      view.dispatch({ selection: { anchor: l.to }, effects: ponerFoco.of(true), scrollIntoView: true });
      view.focus();
      return true;
    }
    if (haciaReferencia && !esDefinicion) {
      const columna = l.text.indexOf(marca);
      if (columna >= 0) {
        view.dispatch({ selection: { anchor: l.from + columna + marca.length }, effects: ponerFoco.of(true), scrollIntoView: true });
        view.focus();
        return true;
      }
    }
  }
  return false;
}

// eventos: foco y clics en enlaces --------------------------------------------
function eventos(vista) {
  return EditorView.domEventHandlers({
    focus: (e, view) => { if (!view.state.field(campoFoco)) setTimeout(() => view.dispatch({ effects: ponerFoco.of(true) })); },
    blur: (e, view) => { setTimeout(() => { if (!view.hasFocus) view.dispatch({ effects: ponerFoco.of(false) }); }); },
    keydown: (e, view) => {
      if (e.key !== 'Escape' || searchPanelOpen(view.state) || !view.state.field(campoFoco)) return false;
      view.dispatch({ effects: ponerFoco.of(false) });
      return true;
    },
    mousedown: (e, view) => {
      const nota = e.button === 0 && e.target.closest && e.target.closest('.mv-nota-ref, .mv-nota-num');
      if (nota) {
        const pos = view.posAtDOM(nota);
        const editando = lineasActivas(view.state).has(view.state.doc.lineAt(pos).number);
        if (!editando || e.ctrlKey) {
          e.preventDefault();
          return irANota(view, nota.dataset.nota || nota.dataset.notaDef, Boolean(nota.dataset.notaDef));
        }
      }
      const el = e.target.closest && e.target.closest('.mv-wiki, .mv-enlace');
      if (!el) return false;
      const pos = view.posAtDOM(el);
      const lineaActiva = lineasActivas(view.state).has(view.state.doc.lineAt(pos).number);
      if (lineaActiva && !e.ctrlKey) return false;
      e.preventDefault();
      if (el.dataset.wiki) vista.enlaces.abrirWiki(el.dataset.wiki, vista.getPath());
      else vista.enlaces.abrirHref(el.dataset.href, vista.getPath());
      return true;
    },
  });
}

// estilo de código dentro de bloques -------------------------------------------
const estiloCodigo = HighlightStyle.define([
  // código dentro de bloques
  { tag: [t.keyword, t.operatorKeyword, t.modifier, t.controlKeyword], color: 'var(--mv-s-clave)' },
  { tag: [t.string, t.special(t.string), t.regexp], color: 'var(--mv-s-cadena)' },
  { tag: [t.number, t.bool, t.null, t.atom], color: 'var(--mv-s-numero)' },
  { tag: [t.comment, t.lineComment, t.blockComment], color: 'var(--mv-s-comentario)', fontStyle: 'italic' },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], color: 'var(--mv-s-funcion)' },
  { tag: [t.typeName, t.className, t.definition(t.variableName)], color: 'var(--mv-s-tipo)' },
  { tag: [t.propertyName, t.attributeName, t.tagName], color: 'var(--mv-s-propiedad)' },
  { tag: [t.operator, t.punctuation, t.bracket], color: 'var(--mv-s-signo)' },
  // Markdown (se ve en la línea activa y en el modo código)
  { tag: t.heading1, color: 'var(--mv-h1)', fontWeight: '700' },
  { tag: t.heading2, color: 'var(--mv-h2)', fontWeight: '700' },
  { tag: t.heading3, color: 'var(--mv-h3)', fontWeight: '700' },
  { tag: [t.heading4, t.heading5, t.heading6], color: 'var(--mv-h4)', fontWeight: '700' },
  { tag: t.strong, fontWeight: '700', color: 'var(--mv-negrita)' },
  { tag: t.emphasis, fontStyle: 'italic', color: 'var(--mv-cursiva)' },
  { tag: t.strikethrough, textDecoration: 'line-through' },
  { tag: t.processingInstruction, color: 'var(--mv-marca)' },
  { tag: t.quote, color: 'var(--mv-suave)' },
  { tag: t.contentSeparator, color: 'var(--mv-marca)' },
  { tag: t.labelName, color: 'var(--mv-ion-suave)' },
  { tag: t.monospace, fontFamily: 'var(--mv-mono)', color: 'var(--mv-codigo)' },
  { tag: t.link, color: 'var(--mv-acento)' },
  { tag: t.url, color: 'var(--mv-suave)' },
  { tag: t.meta, color: 'var(--mv-suave)' },
]);

function vivo(vista) {
  return [campoFoco, campoBloques, pluginEnLinea(vista), eventos(vista),
    Prec.highest(keymap.of([{ key: 'ArrowDown', run: (v) => entrarBloque(v, true) }, { key: 'ArrowUp', run: (v) => entrarBloque(v, false) }])), EditorView.editorAttributes.of({ class: 'mv-vivo' })];
}

module.exports = { vivo, estiloCodigo, campoFoco, ponerFoco };
