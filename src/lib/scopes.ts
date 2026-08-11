import type { DocumentSummary } from '../types'

export function extractScopes(documents: DocumentSummary[]): string[] {
  const scopes = new Set<string>()
  for (const document of documents) {
    const parts = document.relative_path.split(/[\\/]/)
    if (parts.length < 2) continue
    const scope = parts[0].trim()
    if (scope) scopes.add(scope)
  }
  return [...scopes].sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
}

export function defaultScope(scopes: string[]): string | null {
  return scopes.includes('CFA L2') ? 'CFA L2' : scopes[0] ?? null
}

export function pathMatchesScope(relativePath: string, scope: string): boolean {
  const parts = relativePath.split(/[\\/]/)
  return parts.length > 1 && parts[0] === scope
}
