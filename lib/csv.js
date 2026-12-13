// CSV: lectura con codificación automática, separador, índice de filas y parseo por fila
const fs = require('fs');

const CANDIDATOS = [',', ';', '\t', '|'];
const COMILLA = 34, LF = 10, CR = 13;

function decodificar(buf) {
  if (buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) return { texto: buf.toString('utf8', 3), codificacion: 'UTF-8 BOM' };
  if (buf[0] === 0xff && buf[1] === 0xfe) return { texto: new TextDecoder('utf-16le').decode(buf.subarray(2)), codificacion: 'UTF-16' };
  try {
    return { texto: new TextDecoder('utf-8', { fatal: true }).decode(buf), codificacion: 'UTF-8' };
  } catch (e) {
    return { texto: new TextDecoder('windows-1252').decode(buf), codificacion: 'Latin-1' };
  }
}

function leerArchivo(ruta) {
  return decodificar(fs.readFileSync(ruta));
}

function contarFuera(linea, sep) {
  let n = 0, dentro = false;
  for (let i = 0; i < linea.length; i++) {
    const c = linea[i];
    if (c === '"') dentro = !dentro;
    else if (!dentro && c === sep) n++;
  }
  return n;
}

function detectarSeparador(texto) {
  const lineas = texto.slice(0, 64 * 1024).split('\n').map((l) => l.replace(/\r$/, '')).filter((l) => l.trim()).slice(0, 30);
  if (!lineas.length) return ',';
  let mejor = ',', puntaje = -1;
  for (const sep of CANDIDATOS) {
    const cuentas = lineas.map((l) => contarFuera(l, sep));
    if (!cuentas[0]) continue;
    const iguales = cuentas.filter((c) => c === cuentas[0]).length;
    const p = iguales * 1000 + cuentas[0];
    if (p > puntaje) { puntaje = p; mejor = sep; }
  }
  return mejor;
}

// Inicio de cada fila (respeta saltos de línea dentro de comillas). Es el bucle caliente.
function indexarFilas(texto) {
  const n = texto.length;
  let cap = Math.max(1024, (n / 60) | 0);
  let ini = new Uint32Array(cap);
  let k = 0, dentro = false;
  ini[k++] = 0;
  for (let i = 0; i < n; i++) {
    const c = texto.charCodeAt(i);
    if (c === COMILLA) dentro = !dentro;
    else if (c === LF && !dentro) {
      if (k >= cap) { const m = new Uint32Array(cap *= 2); m.set(ini); ini = m; }
      ini[k++] = i + 1;
    }
  }
  if (ini[k - 1] >= n && k > 1) k--;
  const fin = new Uint32Array(k);
  for (let j = 0; j < k; j++) {
    let f = j + 1 < k ? ini[j + 1] - 1 : n;
    if (j + 1 === k && f > ini[j] && texto.charCodeAt(f - 1) === LF) f--;
    if (f > ini[j] && texto.charCodeAt(f - 1) === CR) f--;
    fin[j] = f;
  }
  return { ini: ini.slice(0, k), fin };
}

function parsearFila(texto, a, b, sep) {
  const campos = [];
  const s = sep.charCodeAt(0);
  let i = a;
  while (i <= b) {
    if (i < b && texto.charCodeAt(i) === COMILLA) {
      let v = '';
      i++;
      while (i < b) {
        const j = texto.indexOf('"', i);
        if (j < 0 || j >= b) { v += texto.slice(i, b); i = b; break; }
        v += texto.slice(i, j);
        if (texto.charCodeAt(j + 1) === COMILLA) { v += '"'; i = j + 2; } else { i = j + 1; break; }
      }
      while (i < b && texto.charCodeAt(i) !== s) v += texto[i++];
      campos.push(v.replace(/\r\n/g, '\n'));
      i++;
    } else {
      let j = i;
      while (j < b && texto.charCodeAt(j) !== s) j++;
      campos.push(texto.slice(i, j));
      i = j + 1;
    }
  }
  return campos;
}

// Solo el campo `col` de una fila (para ordenar sin parsear la fila entera)
function campo(texto, a, b, sep, col) {
  const s = sep.charCodeAt(0);
  let i = a, n = 0, dentro = false;
  while (n < col && i < b) {
    const c = texto.charCodeAt(i++);
    if (c === COMILLA) dentro = !dentro;
    else if (c === s && !dentro) n++;
  }
  if (n < col) return '';
  if (texto.charCodeAt(i) === COMILLA) return parsearFila(texto, i, b, sep)[0];
  let j = i;
  while (j < b && texto.charCodeAt(j) !== s) j++;
  return texto.slice(i, j);
}

function parsearTodo(texto, sep = detectarSeparador(texto)) {
  const { ini, fin } = indexarFilas(texto);
  const filas = [];
  for (let j = 0; j < ini.length; j++) if (fin[j] > ini[j]) filas.push(parsearFila(texto, ini[j], fin[j], sep));
  return filas;
}

const NUMERO = /^[-+]?(\$\s?)?(\d{1,3}([.,]\d{3})*|\d+)([.,]\d+)?\s?%?$/;
const esNumero = (v) => NUMERO.test(v.trim());

function aNumero(v) {
  let s = v.trim().replace(/[$%\s]/g, '');
  const c = s.lastIndexOf(','), p = s.lastIndexOf('.');
  if (c > p) s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(/,/g, '');
  return parseFloat(s);
}

function columnasNumericas(filas) {
  const cols = Math.max(0, ...filas.map((f) => f.length));
  const r = [];
  for (let c = 0; c < cols; c++) {
    let num = 0, total = 0;
    for (const f of filas) {
      const v = (f[c] || '').trim();
      if (!v) continue;
      total++;
      if (esNumero(v)) num++;
    }
    r.push(total > 0 && num / total >= 0.9);
  }
  return r;
}

const nombreSeparador = (s) => ({ ',': 'coma', ';': 'punto y coma', '\t': 'tabulador', '|': 'barra' }[s] || s);

module.exports = { leerArchivo, decodificar, detectarSeparador, indexarFilas, parsearFila, campo, parsearTodo, columnasNumericas, esNumero, aNumero, nombreSeparador };
