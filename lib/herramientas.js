// Barra de herramientas de MD Vivo: acciones de formato sobre CodeMirror y la barra de estado de abajo
const { EditorSelection } = require('@codemirror/state');

// ----------------------------------------
// íconos (trazo, 24x24)
const svg = (d, extra = '') => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" ${extra}>${d}</svg>`;
const ICONOS = {
  negrita: svg('<path d="M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z"/>'),
  cursiva: svg('<path d="M14 5h-4M14 19h-4M15 5l-6 14"/>'),
  tachado: svg('<path d="M5 12h14M16 7.5C15.4 6 13.9 5 12 5c-2.5 0-4 1.3-4 3 0 1.2.8 2.2 2.6 2.8M8 16.5C8.6 18 10.1 19 12 19c2.5 0 4-1.3 4-3"/>'),
  codigo: svg('<path d="M9 8l-4 4 4 4M15 8l4 4-4 4"/>'),
  enlace: svg('<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>'),
  wiki: svg('<path d="M8 5H5v14h3M16 5h3v14h-3M10 9v6M14 9v6"/>'),
  vinetas: svg('<path d="M10 6h10M10 12h10M10 18h10"/><circle cx="5" cy="6" r="1" fill="currentColor"/><circle cx="5" cy="12" r="1" fill="currentColor"/><circle cx="5" cy="18" r="1" fill="currentColor"/>'),
  numeros: svg('<path d="M10 6h10M10 12h10M10 18h10M4 5l1.5-1v5M4 14.5c0-.8.7-1.5 1.5-1.5S7 13.7 7 14.5c0 1-3 2-3 3.5h3"/>'),
  tarea: svg('<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8.5 12l2.5 2.5 4.5-5"/>'),
  cita: svg('<path d="M5 6v12M9 8h10M9 12h10M9 16h6"/>'),
  bloque: svg('<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M9.5 10l-2 2 2 2M14.5 10l2 2-2 2"/>'),
  tabla: svg('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M3 15h18M9 4v16"/>'),
  regla: svg('<path d="M4 12h16"/><path d="M4 7h3M4 17h3M17 7h3M17 17h3" opacity=".45"/>'),
  ojo: svg('<path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="2.8"/>'),
  lupa: svg('<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>'),
  limpiar: svg('<path d="M7 20h10M5.5 14.5l7-9a2 2 0 0 1 2.8-.3l2.5 2a2 2 0 0 1 .3 2.8L11 19H7.5z"/><path d="M9 10l5.5 4.5"/>'),
  fecha: svg('<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M8.5 3v4M15.5 3v4"/>'),
};

// ----------------------------------------
// formato en línea: envuelve o quita la marca alrededor de cada selección
function envolver(view, marca) {
  const { state } = view;
  const n = marca.length;
  view.dispatch(state.changeByRange((r) => {
    const antes = state.sliceDoc(r.from - n, r.from), despues = state.sliceDoc(r.to, r.to + n);
    if (antes === marca && despues === marca) {
      return { changes: [{ from: r.from - n, to: r.from }, { from: r.to, to: r.to + n }], range: EditorSelection.range(r.from - n, r.to - n) };
    }
    const sel = state.sliceDoc(r.from, r.to);
    if (sel.length > 2 * n && sel.startsWith(marca) && sel.endsWith(marca)) {
      return { changes: { from: r.from, to: r.to, insert: sel.slice(n, -n) }, range: EditorSelection.range(r.from, r.to - 2 * n) };
    }
    return { changes: [{ from: r.from, insert: marca }, { from: r.to, insert: marca }], range: EditorSelection.range(r.from + n, r.to + n) };
  }));
  view.focus();
}

// al escribir una marca con texto elegido: siempre agrega (escribir = dos veces da ==texto==)
function envolverSiempre(view, marca) {
  const n = marca.length;
  view.dispatch(view.state.changeByRange((r) => ({
    changes: [{ from: r.from, insert: marca }, { from: r.to, insert: marca }],
    range: EditorSelection.range(r.from + n, r.to + n),
  })), { userEvent: 'input.type' });
}

// comentario %%…%% como Obsidian (sin espacios); sin selección, toda la línea. Si ya lo es, lo quita
function comentario(view) {
  const { state } = view;
  const r = state.selection.main;
  if (r.empty) {
    const linea = state.doc.lineAt(r.head);
    const texto = linea.text;
    const yaEs = texto.length >= 4 && texto.startsWith('%%') && texto.endsWith('%%');
    const nuevo = yaEs ? texto.slice(2, -2) : `%%${texto}%%`;
    const cursor = yaEs ? Math.max(linea.from, r.head - 2) : r.head + 2;
    view.dispatch({ changes: { from: linea.from, to: linea.to, insert: nuevo }, selection: EditorSelection.cursor(Math.min(cursor, linea.from + nuevo.length)) });
    view.focus();
    return;
  }
  envolver(view, '%%');
}

// enlace: [texto](url) con la url seleccionada para escribirla; wiki: [[texto]]
function enlace(view, wiki) {
  const { state } = view;
  view.dispatch(state.changeByRange((r) => {
    const t = state.sliceDoc(r.from, r.to);
    if (wiki) {
      const ins = `[[${t}]]`;
      return { changes: { from: r.from, to: r.to, insert: ins }, range: t ? EditorSelection.cursor(r.from + ins.length) : EditorSelection.cursor(r.from + 2) };
    }
    const esUrl = /^https?:\/\//.test(t);
    const texto = esUrl ? 'text' : (t || 'text'), url = esUrl ? t : 'https://';
    const ins = `[${texto}](${url})`;
    const ini = esUrl ? r.from + 1 : r.from + texto.length + 3;
    return { changes: { from: r.from, to: r.to, insert: ins }, range: esUrl ? EditorSelection.range(ini, ini + texto.length) : EditorSelection.range(ini, ini + url.length) };
  }));
  view.focus();
}

// prefijo de línea (títulos, listas, tareas, citas): se pone, se cambia o se quita en todas las líneas elegidas
const PREFIJO = /^(\s*)(#{1,6} |[-*+] \[[ xX]\] |[-*+] |\d+[.)] |> )?/;
function prefijo(view, tipo) {
  const { state } = view;
  const lineas = new Set();
  for (const r of state.selection.ranges) {
    for (let l = state.doc.lineAt(r.from).number; l <= state.doc.lineAt(r.to).number; l++) lineas.add(l);
  }
  const cambios = [];
  let i = 0;
  const lista = [...lineas].sort((a, b) => a - b);
  const todasIguales = lista.every((n) => mismoTipo(state.doc.line(n).text, tipo)); // ya lo tienen: se quita
  for (const n of lista) {
    const linea = state.doc.line(n);
    const m = linea.text.match(PREFIJO);
    const ind = m[1], actual = m[2] || '';
    i++;
    const nuevo = todasIguales ? '' : marcaDe(tipo, i);
    cambios.push({ from: linea.from + ind.length, to: linea.from + ind.length + actual.length, insert: nuevo });
  }
  view.dispatch({ changes: cambios });
  view.focus();
}
// texto normal: quita solo el título (#) de las líneas elegidas; listas y citas quedan como están
function cuerpo(view) {
  const { state } = view;
  const cambios = [];
  const vistas = new Set();
  for (const r of state.selection.ranges) {
    for (let n = state.doc.lineAt(r.from).number; n <= state.doc.lineAt(r.to).number; n++) {
      if (vistas.has(n)) continue;
      vistas.add(n);
      const linea = state.doc.line(n);
      const titulo = linea.text.match(/^(\s*)(#{1,6} )/);
      if (titulo) cambios.push({ from: linea.from + titulo[1].length, to: linea.from + titulo[0].length });
    }
  }
  if (cambios.length) view.dispatch({ changes: cambios });
  view.focus();
}

function marcaDe(tipo, i) {
  if (/^h[1-6]$/.test(tipo)) return '#'.repeat(+tipo[1]) + ' ';
  return { vinetas: '- ', numeros: `${i}. `, tarea: '- [ ] ', cita: '> ' }[tipo] || '';
}
function mismoTipo(texto, tipo) {
  const p = (texto.match(PREFIJO)[2] || '');
  if (/^h[1-6]$/.test(tipo)) return p === marcaDe(tipo);
  if (tipo === 'vinetas') return /^[-*+] $/.test(p);
  if (tipo === 'numeros') return /^\d+[.)] $/.test(p);
  if (tipo === 'tarea') return /^[-*+] \[[ xX]\] $/.test(p);
  if (tipo === 'cita') return p === '> ';
  return false;
}

// bloques: se insertan en su propio renglón
function bloque(view, tipo) {
  const { state } = view;
  const r = state.selection.main;
  const linea = state.doc.lineAt(r.from);
  const sel = state.sliceDoc(r.from, r.to);
  const sep = linea.text.trim() && r.from === linea.from ? '' : (linea.text.trim() ? '\n\n' : '');
  let ins, cursor;
  if (tipo === 'bloque') { ins = `${sep}\`\`\`\n${sel}\n\`\`\`\n`; cursor = sep.length + 3; }
  else if (tipo === 'tabla') { ins = `${sep}| Column 1 | Column 2 |\n| --- | --- |\n|  |  |\n`; cursor = sep.length + 2; }
  else { ins = `${sep}---\n`; cursor = ins.length; }
  const desde = tipo === 'bloque' ? r.from : (sep ? linea.to : r.from), hasta = tipo === 'bloque' ? r.to : desde;
  view.dispatch({ changes: { from: desde, to: hasta, insert: ins }, selection: tipo === 'tabla' ? EditorSelection.range(desde + cursor, desde + cursor + 9) : EditorSelection.cursor(desde + cursor) });
  view.focus();
}

// ----------------------------------------
// limpiar formato: quita negrita, cursiva, tachado, resaltado, código y comentarios de lo elegido
// (sin selección, de toda la línea del cursor). Los enlaces y títulos se dejan.
const MARCAS_FORMATO = [/\*\*(.+?)\*\*/g, /__(.+?)__/g, /(?<![*\w])\*(?!\s)(.+?)(?<!\s)\*(?![*\w])/g, /(?<![_\w])_(?!\s)(.+?)(?<!\s)_(?![_\w])/g,
  /~~(.+?)~~/g, /==(.+?)==/g, /%%(.+?)%%/g, /`([^`]+)`/g];
function sinFormato(texto) {
  let resultado = texto;
  for (const patron of MARCAS_FORMATO) resultado = resultado.replace(patron, '$1');
  return resultado;
}
function limpiarFormato(view) {
  const { state } = view;
  view.dispatch(state.changeByRange((r) => {
    let desde = r.from;
    let hasta = r.to;
    if (r.empty) {
      const linea = state.doc.lineAt(r.from);
      desde = linea.from;
      hasta = linea.to;
    }
    const limpio = sinFormato(state.sliceDoc(desde, hasta));
    const rango = r.empty ? EditorSelection.cursor(Math.min(r.from, desde + limpio.length)) : EditorSelection.range(desde, desde + limpio.length);
    return { changes: { from: desde, to: hasta, insert: limpio }, range: rango };
  }));
  view.focus();
}

// fecha de hoy como AAAA-MM-DD (igual que Obsidian), en la hora local
function fechaHoy() {
  const hoy = new Date();
  const mes = String(hoy.getMonth() + 1).padStart(2, '0');
  const dia = String(hoy.getDate()).padStart(2, '0');
  return `${hoy.getFullYear()}-${mes}-${dia}`;
}
function insertarFecha(view) {
  const fecha = fechaHoy();
  view.dispatch(view.state.changeByRange((r) => ({
    changes: { from: r.from, to: r.to, insert: fecha },
    range: EditorSelection.cursor(r.from + fecha.length),
  })));
  view.focus();
}

// recuadro de aviso: las líneas elegidas quedan dentro de > [!NOTE]
function insertarCallout(view) {
  const { state } = view;
  const r = state.selection.main;
  const primera = state.doc.lineAt(r.from);
  const ultima = state.doc.lineAt(r.to);
  const texto = state.sliceDoc(primera.from, ultima.to);
  let insertar;
  if (texto.trim()) {
    const lineas = texto.split('\n');
    const citadas = [];
    for (const l of lineas) citadas.push('> ' + l);
    insertar = '> [!NOTE]\n' + citadas.join('\n');
  } else {
    insertar = '> [!NOTE]\n> ';
  }
  view.dispatch({ changes: { from: primera.from, to: ultima.to, insert: insertar }, selection: EditorSelection.cursor(primera.from + insertar.length) });
  view.focus();
}

// nota al pie: [^n] en el cursor y su línea [^n]: al final del documento, con el cursor ahí para escribirla
function insertarNotaPie(view) {
  const { state } = view;
  const texto = state.doc.toString();
  let mayor = 0;
  const patron = /\[\^(\d+)\]/g;
  let m;
  while ((m = patron.exec(texto))) mayor = Math.max(mayor, Number(m[1]));
  const numero = mayor + 1;
  const marca = `[^${numero}]`;
  const r = state.selection.main;
  const final = state.doc.length;
  const separador = texto.endsWith('\n\n') ? '' : (texto.endsWith('\n') ? '\n' : '\n\n');
  const definicion = `${separador}${marca}: `;
  const cursorFinal = final + marca.length - (r.to - r.from) + definicion.length;
  view.dispatch({
    changes: [{ from: r.from, to: r.to, insert: marca }, { from: final, insert: definicion }],
    selection: EditorSelection.cursor(cursorFinal),
    scrollIntoView: true,
  });
  view.focus();
}

// ----------------------------------------
// qué es la línea del cursor (cuadro de la izquierda, como la celda en CSV Vivo)
function tipoDeLinea(state) {
  const pos = state.selection.main.head;
  const t = state.doc.lineAt(pos).text;
  // dentro de un bloque de código: contar vallas hasta aquí
  let vallas = 0;
  for (let n = 1; n < state.doc.lineAt(pos).number; n++) if (/^\s*(```|~~~)/.test(state.doc.line(n).text)) vallas++;
  if (vallas % 2 === 1 || /^\s*(```|~~~)/.test(t)) return 'Code';
  let m;
  if ((m = t.match(/^(#{1,6}) /))) return `Heading ${m[1].length}`;
  if (/^\s*[-*+] \[[ xX]\] /.test(t)) return 'Task';
  if (/^\s*[-*+] /.test(t)) return 'Bullet';
  if (/^\s*\d+[.)] /.test(t)) return 'Numbered list';
  if (/^\s*>/.test(t)) return 'Quote';
  if (/^\s*\|/.test(t)) return 'Table';
  if (/^\s*(---|\*\*\*|___)\s*$/.test(t)) return 'Rule';
  if (!t.trim()) return 'Empty';
  return 'Paragraph';
}

// palabras, caracteres, líneas y minutos de lectura
function contar(state) {
  const sel = state.selection.main;
  const texto = sel.empty ? state.doc.toString() : state.sliceDoc(sel.from, sel.to);
  const palabras = (texto.match(/[\p{L}\p{N}][\p{L}\p{N}'’_-]*/gu) || []).length;
  return { palabras, caracteres: texto.length, lineas: state.doc.lines, seleccion: !sel.empty, minutos: Math.max(1, Math.round(palabras / 220)) };
}

module.exports = { ICONOS, envolver, envolverSiempre, comentario, enlace, prefijo, cuerpo, bloque, tipoDeLinea, contar, sinFormato, limpiarFormato, fechaHoy, insertarFecha, insertarCallout, insertarNotaPie };
