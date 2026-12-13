// Lenguajes para resaltar bloques de código. Se cargan con require: el import()
// dinámico de @codemirror/language-data tumba la ventana de Pulsar.
const { LanguageDescription, LanguageSupport, StreamLanguage } = require('@codemirror/language');

const legado = (modo, nombre) => () => new LanguageSupport(StreamLanguage.define(require(`@codemirror/legacy-modes/mode/${modo}`)[nombre]));

const tabla = [
  ['Python', ['py', 'python3'], () => require('@codemirror/lang-python').python()],
  ['JavaScript', ['js', 'javascript', 'node', 'mjs', 'cjs'], () => require('@codemirror/lang-javascript').javascript()],
  ['JSX', ['jsx'], () => require('@codemirror/lang-javascript').javascript({ jsx: true })],
  ['TypeScript', ['ts', 'typescript'], () => require('@codemirror/lang-javascript').javascript({ typescript: true })],
  ['TSX', ['tsx'], () => require('@codemirror/lang-javascript').javascript({ typescript: true, jsx: true })],
  ['JSON', ['json', 'jsonc', 'json5'], () => require('@codemirror/lang-json').json()],
  ['SQL', ['sql'], () => require('@codemirror/lang-sql').sql()],
  ['HTML', ['html', 'htm'], () => require('@codemirror/lang-html').html()],
  ['CSS', ['css'], () => require('@codemirror/lang-css').css()],
  ['Less', ['less'], () => require('@codemirror/lang-less').less()],
  ['XML', ['xml', 'svg'], () => require('@codemirror/lang-xml').xml()],
  ['YAML', ['yaml', 'yml'], () => require('@codemirror/lang-yaml').yaml()],
  ['Java', ['java'], () => require('@codemirror/lang-java').java()],
  ['C++', ['cpp', 'c', 'h', 'hpp', 'ino', 'arduino'], () => require('@codemirror/lang-cpp').cpp()],
  ['Rust', ['rust', 'rs'], () => require('@codemirror/lang-rust').rust()],
  ['Go', ['go', 'golang'], () => require('@codemirror/lang-go').go()],
  ['PHP', ['php'], () => require('@codemirror/lang-php').php()],
  ['PowerShell', ['powershell', 'ps1', 'ps', 'pwsh'], legado('powershell', 'powerShell')],
  ['Shell', ['bash', 'sh', 'shell', 'zsh', 'console'], legado('shell', 'shell')],
  ['Diff', ['diff', 'patch'], legado('diff', 'diff')],
  ['Dockerfile', ['dockerfile', 'docker'], legado('dockerfile', 'dockerFile')],
  ['TOML', ['toml'], legado('toml', 'toml')],
  ['Lua', ['lua'], legado('lua', 'lua')],
];

const lenguajes = tabla.map(([name, alias, cargar]) => LanguageDescription.of({
  name,
  alias,
  load: () => new Promise((ok, mal) => { try { ok(cargar()); } catch (e) { mal(e); } }),
}));

module.exports = { lenguajes };
