import type * as TS from "typescript";

const pathPattern = /^apps\/web\/src\/components\/presentation\/[A-Z][A-Za-z0-9]{0,63}\.tsx$/;
const elements = new Set(["main", "section", "article", "header", "footer", "div", "span", "p", "h1", "h2", "h3",
  "h4", "ul", "ol", "li", "strong", "em", "small"]);
const escapeHtml = (value: string) => value.replace(/[&<>"']/g, char => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[char]!);

type Presentation = { component: string; html: string };

/** A deliberately static TSX subset for the synthetic catalog and isolated fixture renderer. */
export function readStaticPresentation(path: string, contents: string): Presentation | null {
  if (!pathPattern.test(path) || typeof contents !== "string" || contents.length > 32_000) return null;
  let ts: typeof TS;
  try { ts = require("typescript") as typeof TS; } catch { return null; }
  const file = ts.createSourceFile(path, contents, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  if ((file as TS.SourceFile & { parseDiagnostics: TS.Diagnostic[] }).parseDiagnostics.length || file.statements.length !== 1) return null;
  const component = file.statements[0]!;
  if (!ts.isFunctionDeclaration(component) || !component.name || component.asteriskToken ||
      component.parameters.length || component.type || component.typeParameters?.length ||
      component.modifiers?.length !== 2 ||
      component.modifiers[0]?.kind !== ts.SyntaxKind.ExportKeyword || component.modifiers[1]?.kind !== ts.SyntaxKind.DefaultKeyword ||
      component.body?.statements.length !== 1) return null;
  const result = component.body.statements[0]!;
  if (!ts.isReturnStatement(result) || !result.expression) return null;
  const root = ts.isParenthesizedExpression(result.expression) ? result.expression.expression : result.expression;
  if (!ts.isJsxElement(root)) return null;

  function render(element: TS.JsxElement, depth: number): string | null {
    if (depth > 12 || !ts.isIdentifier(element.openingElement.tagName) || !ts.isIdentifier(element.closingElement.tagName)) return null;
    const tag = element.openingElement.tagName.text;
    if (!elements.has(tag) || tag !== element.closingElement.tagName.text) return null;
    const attributes = new Map<string, string>();
    for (const attr of element.openingElement.attributes.properties) {
      if (!ts.isJsxAttribute(attr) || !ts.isIdentifier(attr.name) || !attr.initializer || !ts.isStringLiteral(attr.initializer)) return null;
      const name = attr.name.text;
      const value = attr.initializer.text;
      if (attributes.has(name) || !value || value.length > 140) return null;
      if (name === "className" ? !/^[a-zA-Z0-9_-]+(?: [a-zA-Z0-9_-]+)*$/.test(value) :
          name !== "aria-label" || /[\u0000-\u001f<>]/.test(value)) return null;
      attributes.set(name, value);
    }
    const children: string[] = [];
    for (const child of element.children) {
      const value = ts.isJsxText(child) ? escapeHtml(child.text) : ts.isJsxElement(child) ? render(child, depth + 1) : null;
      if (value === null) return null;
      children.push(value);
    }
    const attrs = [...attributes].map(([name, value]) => " " + (name === "className" ? "class" : name) + '="' + escapeHtml(value) + '"').join("");
    return "<" + tag + attrs + ">" + children.join("") + "</" + tag + ">";
  }
  const html = render(root, 0);
  return html === null ? null : { component: component.name.text, html };
}
