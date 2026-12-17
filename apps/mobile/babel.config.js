const fs = require('fs');
const path = require('path');

let lucideMap = null;
function getLucideIconMap() {
  if (lucideMap) return lucideMap;
  lucideMap = new Map();
  try {
    const entry = path.join(__dirname, 'node_modules/lucide-react-native/dist/cjs/lucide-react-native.js');
    const source = fs.readFileSync(entry, 'utf8');
    const vars = new Map();
    for (const match of source.matchAll(/^var (\w+) = require\('\.\/icons\/([^']+)\.js'\);$/gm)) {
      vars.set(match[1], match[2]);
    }
    for (const match of source.matchAll(/^exports\.(\w+) = (\w+)\.default;$/gm)) {
      const file = vars.get(match[2]);
      if (file) lucideMap.set(match[1], `lucide-react-native/icons/${file}`);
    }
  } catch {}
  return lucideMap;
}

function lucideDirectImports({ types: t }) {
  return {
    visitor: {
      ImportDeclaration(nodePath) {
        if (nodePath.node.source.value !== 'lucide-react-native') return;
        if (nodePath.node.importKind === 'type') return;
        const map = getLucideIconMap();
        if (!map.size) return;
        const replacements = [];
        const remaining = [];
        for (const spec of nodePath.node.specifiers) {
          if (t.isImportSpecifier(spec) && spec.importKind !== 'type') {
            const importedName = t.isIdentifier(spec.imported) ? spec.imported.name : spec.imported.value;
            const target = map.get(importedName);
            if (target) {
              replacements.push(t.importDeclaration([t.importDefaultSpecifier(spec.local)], t.stringLiteral(target)));
              continue;
            }
          }
          remaining.push(spec);
        }
        if (!replacements.length) return;
        if (remaining.length) {
          replacements.push(t.importDeclaration(remaining, nodePath.node.source));
        }
        nodePath.replaceWithMultiple(replacements);
      },
    },
  };
}

module.exports = function (api) {
  const isTest = api.env('test');
  return {
    plugins: [
      ...(!isTest ? [lucideDirectImports] : []),
      '@babel/plugin-transform-export-namespace-from',
      'react-native-worklets/plugin',
    ],
    presets: ['module:@react-native/babel-preset'],
  };
};
