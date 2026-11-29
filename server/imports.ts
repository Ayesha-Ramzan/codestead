import { posix } from 'node:path';
import ts from 'typescript';
import type { Dependencies } from '../src/model';

const extensions = ['.ts', '.tsx', '.js', '.jsx', '.mts', '.cts', '.mjs', '.cjs', '.json'];
const counterparts: Record<string, string[]> = {
  '.js': ['.ts', '.tsx'], '.jsx': ['.tsx'], '.mjs': ['.mts'], '.cjs': ['.cts']
};

function moduleSpecifiers(filename: string, contents: string) {
  const source = ts.createSourceFile(filename, contents, ts.ScriptTarget.Latest, false);
  const specifiers = new Set<string>();
  function visit(node: ts.Node) {
    let specifier: ts.Node | undefined;
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) specifier = node.moduleSpecifier;
    else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
      specifier = node.moduleReference.expression;
    } else if (ts.isCallExpression(node) && (
      node.expression.kind === ts.SyntaxKind.ImportKeyword ||
      (ts.isIdentifier(node.expression) && node.expression.text === 'require')
    )) specifier = node.arguments[0];
    if (specifier && ts.isStringLiteralLike(specifier)) specifiers.add(specifier.text);
    ts.forEachChild(node, visit);
  }
  visit(source);
  return specifiers;
}

export function resolveDependencies(filename: string, contents: string, mappedPaths: Set<string>): Dependencies {
  const paths = new Set<string>();
  let unresolved = 0;
  for (const specifier of moduleSpecifiers(filename, contents)) {
    if (!/^\.{1,2}(?:\/|$)/.test(specifier)) continue;
    const target = posix.normalize(posix.join(posix.dirname(filename), specifier)).replace(/\/$/, '');
    const ext = posix.extname(target);
    const candidates = [
      target,
      ...(Object.hasOwn(counterparts, ext) ? counterparts[ext].map(suffix => target.slice(0, -ext.length) + suffix) : []),
      ...extensions.map(suffix => target + suffix),
      ...extensions.map(suffix => posix.join(target, 'index' + suffix))
    ];
    const match = candidates.find(candidate => mappedPaths.has(candidate));
    if (match && match !== filename) paths.add(match);
    else if (!match) unresolved++;
  }
  return { paths: [...paths].sort(), unresolved };
}
