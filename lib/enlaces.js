// Índice de archivos para resolver [[enlaces]]: solo en las carpetas del proyecto abierto
const fs = require('fs');
const path = require('path');
const { shell } = require('electron');

const SALTAR = new Set(['node_modules', '.git', '.obsidian', '.trash', '.venv', 'venv', '__pycache__', '.godot', '$RECYCLE.BIN', 'AppData']);
const LIMITE = 400000;

class Enlaces {
  constructor() {
    this.indice = new Map();
    this.listo = false;
    this.version = 0;
    this.alCambiarCarpetas = atom.project.onDidChangePaths(() => this.reconstruir());
    this.construir();
  }

  destruir() {
    if (this.alCambiarCarpetas) {
      this.alCambiarCarpetas.dispose();
      this.alCambiarCarpetas = null;
    } else {
      return;
    }
  }

  // si cambian las carpetas mientras se indexa, se vuelve a indexar al terminar (si no, quedarían fuera las nuevas)
  reconstruir() {
    const enCurso = this.construyendo;
    if (enCurso) {
      return enCurso.then(() => this.construir());
    } else {
      return this.construir();
    }
  }

  raices() {
    return [...new Set(atom.project.getPaths().map((r) => path.resolve(r)))];
  }

  // sin carpetas el indexado termina sin ningún await: el "construyendo = null" corría antes de guardar la
  // promesa y quedaba una promesa vieja para siempre (nunca más se reindexaba). Se limpia en finally, que es asíncrono.
  construir(avisar) {
    if (this.construyendo) {
      return this.construyendo;
    } else {
      const tarea = this.indexar(avisar).finally(() => {
        this.construyendo = null;
      });
      this.construyendo = tarea;
      return tarea;
    }
  }

  async indexar(avisar) {
    const t0 = Date.now();
    const indice = new Map();
    let n = 0;
    const pila = this.raices().filter((r) => fs.existsSync(r));
    const vistos = new Set();
    while (pila.length && n < LIMITE) {
      const dir = pila.pop();
      let real;
      try { real = (await fs.promises.realpath(dir)).toLowerCase(); } catch (e) { continue; }
      if (vistos.has(real)) continue;
      vistos.add(real);
      let ents;
      try { ents = await fs.promises.readdir(dir, { withFileTypes: true }); } catch (e) { continue; }
      for (const e of ents) {
        if (e.name.startsWith('.') && e.name !== '.claude') continue;
        const full = path.join(dir, e.name);
        let esDir = e.isDirectory();
        if (e.isSymbolicLink()) { try { esDir = (await fs.promises.stat(full)).isDirectory(); } catch (er) { continue; } }
        if (esDir) { if (!SALTAR.has(e.name)) pila.push(full); continue; }
        n++;
        const clave = e.name.toLowerCase();
        if (!indice.has(clave)) indice.set(clave, []);
        indice.get(clave).push(full);
      }
    }
    this.indice = indice;
    this.listo = true;
    this.version++;
    if (avisar) atom.notifications.addSuccess(`md-ion: ${n} files indexed in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  }

  // nombre del enlace -> ruta (o null)
  resolver(destino, desde) {
    const k = `${this.version}|${desde}|${destino}`;
    if (this.cache?.k0 !== this.version) this.cache = { k0: this.version, m: new Map() };
    if (this.cache.m.has(k)) return this.cache.m.get(k);
    const r = this.resolverSinCache(destino, desde);
    this.cache.m.set(k, r);
    return r;
  }

  resolverSinCache(destino, desde) {
    let d = destino.split('#')[0].split('^')[0].trim();
    if (!d) return desde;
    d = d.replace(/\//g, path.sep);
    const conExt = path.extname(d) ? [d] : [d + '.md', d];
    const base = path.dirname(desde);
    for (const c of conExt) {
      if (path.isAbsolute(c) && fs.existsSync(c)) return c;
      const rel = path.resolve(base, c);
      if (fs.existsSync(rel)) return rel;
    }
    for (const c of conExt) {
      const lista = this.indice.get(path.basename(c).toLowerCase());
      if (!lista) continue;
      const sub = c.includes(path.sep) ? lista.filter((r) => r.toLowerCase().endsWith(c.toLowerCase())) : lista;
      const cands = sub.length ? sub : lista;
      return this.masCercano(cands, desde);
    }
    return null;
  }

  rutaRecurso(href, desde) {
    if (/^https?:/i.test(href)) return href;
    const limpio = href.replace(/^file:\/\/\/?/i, '');
    if (path.isAbsolute(limpio) && fs.existsSync(limpio)) return limpio;
    const rel = path.resolve(path.dirname(desde), limpio);
    return fs.existsSync(rel) ? rel : this.resolver(path.basename(limpio), desde);
  }

  masCercano(cands, desde) {
    const partes = desde.toLowerCase().split(path.sep);
    let mejor = cands[0], puntos = -1;
    for (const c of cands) {
      const p = c.toLowerCase().split(path.sep);
      let k = 0;
      while (k < p.length && k < partes.length && p[k] === partes[k]) k++;
      if (k > puntos) { puntos = k; mejor = c; }
    }
    return mejor;
  }

  // abrir ------------------------------------------------------------------
  async abrirWiki(destino, desde) {
    let ruta = this.resolver(destino, desde);
    if (!ruta && !this.listo) { await this.construir(); ruta = this.resolver(destino, desde); }
    if (!ruta) return this.ofrecerCrear(destino, desde);
    this.abrirRuta(ruta);
  }

  abrirHref(href, desde) {
    if (/^(https?|mailto):/i.test(href)) return shell.openExternal(href);
    let h = href;
    try { h = decodeURI(href); } catch (e) { /* tal cual */ }
    const ruta = this.rutaRecurso(h.split('#')[0], desde);
    if (ruta && fs.existsSync(ruta)) return this.abrirRuta(ruta);
    atom.notifications.addWarning(`Not found: ${href}`);
  }

  abrirRuta(ruta) {
    let st;
    try { st = fs.statSync(ruta); } catch (e) { return atom.notifications.addWarning(`Doesn't exist: ${ruta}`); }
    if (st.isDirectory()) return shell.openPath(ruta);
    if (/\.(pdf|docx?|xlsx?|pptx?|zip|exe|mp4|mp3)$/i.test(ruta)) return shell.openPath(ruta);
    atom.workspace.open(ruta);
  }

  ofrecerCrear(destino, desde) {
    const nombre = destino.split('#')[0].trim();
    const ruta = path.join(path.dirname(desde), path.extname(nombre) ? nombre : nombre + '.md');
    const r = atom.confirm({
      message: `The note "${nombre}" doesn't exist`,
      detail: `Create it in ${path.dirname(ruta)}?`,
      buttons: ['Create', 'Cancel'],
    });
    if (r !== 0) return;
    fs.mkdirSync(path.dirname(ruta), { recursive: true });
    if (!fs.existsSync(ruta)) fs.writeFileSync(ruta, `# ${path.basename(nombre)}\n`, 'utf8');
    const clave = path.basename(ruta).toLowerCase();
    if (!this.indice.has(clave)) this.indice.set(clave, []);
    this.indice.get(clave).push(ruta);
    this.version++;
    atom.workspace.open(ruta);
  }
}

module.exports = Enlaces;
