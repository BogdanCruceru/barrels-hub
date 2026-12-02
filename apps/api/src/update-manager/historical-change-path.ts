export type Category = "WEB" | "API" | "MIGRATION" | "CONFIGURATION" | "SECURITY" | "DOCUMENTATION" | "OTHER";

/** Labels are conservative path hints, not content or security analysis. */
export function classifyHistoricalPath(path: string): { categories: Category[]; additionalReview: boolean } {
  const p = path.toLowerCase(), c: Category[] = [];
  if (p.startsWith("apps/web/")) c.push("WEB");
  if (p.startsWith("apps/api/")) c.push("API");
  if (/(^|\/)(migrations?|migrate[^/]*|schema[^/]*)(\/|$)|\.sql$/.test(p)) c.push("MIGRATION");
  if (/(^|\/)(docs?|documentation)(\/|$)|\.(md|mdx)$/.test(p)) c.push("DOCUMENTATION");
  if (/(auth|permissions?|polic(?:y|ies)|guards?|security|tls|jwt|rbac)/.test(p)) c.push("SECURITY");
  if (/(^|\/)(\.github|infra(?:structure)?|deploy(?:ment)?|config(?:uration)?)(\/|$)|(^|[\/._-])(railway|docker|config|env|deployment)([\/._-]|$)|(^|\/)(package\.json|pnpm-lock\.yaml|caddyfile)$/.test(p)) c.push("CONFIGURATION");
  if (!c.length) c.push("OTHER");
  return { categories: c, additionalReview: c.some(x => ["API", "WEB", "SECURITY", "MIGRATION", "CONFIGURATION", "OTHER"].includes(x)) };
}
