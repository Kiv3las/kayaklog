const { existsSync, readFileSync } = require('node:fs');
const { dirname, resolve } = require('node:path');
const ts = require('typescript');

// Carga un módulo de lib/ en Node con sus imports reales. Lo que dependa del
// teléfono (almacenamiento, supabase, i18n) se reemplaza con `stubs`, por el
// nombre con que se importa o por el final de la ruta ("lib/dates").
function loadTs(file, stubs = {}, cache = new Map()) {
  const path = resolve(__dirname, '../..', file);
  if (cache.has(path)) return cache.get(path).exports;
  const module = { exports: {} };
  cache.set(path, module);
  const source = ts.transpileModule(readFileSync(path, 'utf8'), {
    fileName: path,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true, jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;
  // Un stub con `default` se importa como módulo ES.
  const stub = (key) => ('default' in stubs[key] ? { __esModule: true, ...stubs[key] } : stubs[key]);
  const load = (name) => {
    if (name in stubs) return stub(name);
    if (!name.startsWith('.')) return require(name);
    const target = resolve(dirname(path), name);
    for (const key of Object.keys(stubs)) if (target.endsWith(`/${key}`)) return stub(key);
    if (target.endsWith('.json')) return JSON.parse(readFileSync(target, 'utf8'));
    // Las funciones del servidor escriben la extensión en sus imports.
    const found = target.endsWith('.ts') ? target : [`${target}.ts`, `${target}.tsx`, `${target}/index.ts`].find((p) => existsSync(p));
    if (!found) throw new Error(`Unexpected import: ${name} (${file})`);
    return loadTs(found, stubs, cache);
  };
  new Function('require', 'module', 'exports', source)(load, module, module.exports);
  return module.exports;
}

module.exports = { loadTs };
