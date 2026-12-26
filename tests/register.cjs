// Exercise the app's pure TypeScript functions with Node's built-in test runner.
const fs = require('node:fs');
const ts = require('typescript');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const mod = require('node:module');
const orig = mod._resolveFilename;
mod._resolveFilename = function(name, ...rest) {
  return orig.call(this, name.startsWith('@/') ? path.join(root, name.slice(2)) : name, ...rest);
};
require.extensions['.ts'] = (module, filename) => {
  const compiled = ts.transpileModule(fs.readFileSync(filename,'utf8'), {
    compilerOptions: { target:ts.ScriptTarget.ES2020, module:ts.ModuleKind.CommonJS }
  });
  module._compile(compiled.outputText,filename);
};
