// Pegar o soltar imágenes: se guardan en una carpeta junto al .md y se inserta el enlace
const fs = require('fs');
const path = require('path');

const EXT_IMAGEN = /\.(png|jpe?g|gif|webp|svg|bmp)$/i;
const dos = (n) => String(n).padStart(2, '0');

function nombreImagen(fecha = new Date(), ext = 'png') {
  const f = `${fecha.getFullYear()}${dos(fecha.getMonth() + 1)}${dos(fecha.getDate())}-${dos(fecha.getHours())}${dos(fecha.getMinutes())}${dos(fecha.getSeconds())}`;
  return `Pegado-${f}.${ext}`;
}

// Ruta libre dentro de <carpeta del .md>/<carpeta>: agrega -2, -3… si ya existe
function rutaLibre(rutaMd, carpeta, nombre) {
  const dir = path.join(path.dirname(rutaMd), carpeta);
  const ext = path.extname(nombre), base = path.basename(nombre, ext);
  let r = path.join(dir, nombre), k = 2;
  while (fs.existsSync(r)) r = path.join(dir, `${base}-${k++}${ext}`);
  return r;
}

// Enlace Markdown relativo al .md (con / y espacios codificados para que funcione en cualquier visor)
function enlace(rutaMd, rutaImg, estilo = 'markdown') {
  const rel = path.relative(path.dirname(rutaMd), rutaImg).split(path.sep).join('/');
  if (estilo === 'wiki') return `![[${rel}]]`;
  // % primero (si no, "50%.png" queda como una secuencia inválida), después espacios y paréntesis
  return `![](${rel.replace(/%/g, '%25').replace(/ /g, '%20').replace(/\(/g, '%28').replace(/\)/g, '%29')})`;
}

function guardar(rutaMd, carpeta, nombre, datos) {
  const r = rutaLibre(rutaMd, carpeta, nombre);
  fs.mkdirSync(path.dirname(r), { recursive: true });
  if (Buffer.isBuffer(datos)) fs.writeFileSync(r, datos);
  else fs.copyFileSync(datos, r);
  return r;
}

// Inserta los enlaces en el cursor (una imagen por línea si son varias) y deja el cursor en la línea de abajo,
// para que la imagen se vea dibujada y no su código (como en Obsidian)
function insertar(view, enlaces, pos) {
  const p = pos ?? view.state.selection.main.from;
  const hasta = pos == null ? view.state.selection.main.to : p;
  // si el cursor estaba a mitad de una línea con texto, la imagen va en su propia línea
  const antes = p > view.state.doc.lineAt(p).from ? '\n' : '';
  const texto = antes + enlaces.join('\n') + '\n';
  view.dispatch({ changes: { from: p, to: hasta, insert: texto }, selection: { anchor: p + texto.length } });
  view.focus();
}

function config() {
  return {
    carpeta: (atom.config.get('md-ion.imageFolder') || 'Resource').trim() || 'Resource',
    estilo: atom.config.get('md-ion.imageLinkStyle') || 'markdown',
  };
}

// Ruta en disco de un File: Electron 32 quitó File.path; ahora es webUtils.getPathForFile ('' si no viene de un archivo)
function rutaArchivo(f) {
  if (f.path) return f.path;
  try { return require('electron').webUtils.getPathForFile(f) || ''; } catch (_) { return ''; }
}

function rutasImagen(files) {
  return [...(files || [])].map(rutaArchivo).filter((r) => r && EXT_IMAGEN.test(r));
}

// Portapapeles del sistema: en Electron 45+ `clipboard` ya no existe en la ventana; queda el de @electron/remote
function portapapeles() {
  const { clipboard } = require('electron');
  if (clipboard) return clipboard;
  try { return require('@electron/remote').clipboard; } catch (_) { return null; }
}

const EXT_TIPO = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/bmp': 'bmp', 'image/svg+xml': 'svg' };

// Devuelve true si se encargó del evento
function alPegar(e, view, rutaMd) {
  const cd = e.clipboardData;
  if (!cd || !rutaMd) return false;
  const { carpeta, estilo } = config();
  // archivos de imagen copiados desde el Explorador
  const archivos = rutasImagen(cd.files);
  if (archivos.length) {
    e.preventDefault();
    insertar(view, archivos.map((r) => enlace(rutaMd, guardar(rutaMd, carpeta, path.basename(r), r), estilo)));
    return true;
  }
  // si hay texto (por ejemplo celdas de Excel, que traen texto + imagen), pegar el texto como siempre
  if ((cd.getData('text/plain') || '').length) return false;
  // imagen en el portapapeles (captura de pantalla, imagen copiada de una página): la API web, igual en cualquier Electron
  const item = [...(cd.items || [])].find((i) => i.kind === 'file' && EXT_TIPO[i.type]);
  const archivo = item && item.getAsFile();
  if (archivo) {
    e.preventDefault();
    archivo.arrayBuffer().then((b) => {
      const r = guardar(rutaMd, carpeta, nombreImagen(new Date(), EXT_TIPO[item.type]), Buffer.from(b));
      insertar(view, [enlace(rutaMd, r, estilo)]);
    }, (err) => atom.notifications.addWarning('md-ion: couldn\'t paste the image', { detail: err.message }));
    return true;
  }
  const cb = portapapeles();
  const img = cb && cb.readImage();
  if (!img || img.isEmpty()) return false;
  e.preventDefault();
  const r = guardar(rutaMd, carpeta, nombreImagen(), img.toPNG());
  insertar(view, [enlace(rutaMd, r, estilo)]);
  return true;
}

function alSoltar(e, view, rutaMd) {
  const archivos = rutasImagen(e.dataTransfer?.files);
  if (!archivos.length || !rutaMd) return false;
  e.preventDefault();
  const { carpeta, estilo } = config();
  const pos = view.posAtCoords({ x: e.clientX, y: e.clientY }) ?? view.state.selection.main.head;
  insertar(view, archivos.map((r) => enlace(rutaMd, guardar(rutaMd, carpeta, path.basename(r), r), estilo)), pos);
  return true;
}

module.exports = { nombreImagen, rutaLibre, enlace, guardar, alPegar, alSoltar, rutaArchivo };
