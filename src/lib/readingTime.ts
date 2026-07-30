export function estimateReadingMinutes(content: string): number {
  const plainText = content
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`]*`/g, ' ')
    .replace(/\$\$[\s\S]*?\$\$/g, ' ')
    .replace(/\$[^$]*\$/g, ' ')
    .replace(/\[|\]|[#>*_~|()-]/g, ' ')
  const chineseCharacters = plainText.match(/[\u3400-\u9fff]/g)?.length ?? 0
  const latinWords = plainText.match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g)?.length ?? 0
  return Math.max(1, Math.ceil(chineseCharacters / 300 + latinWords / 220))
}
