function isEscapedDollar(content: string, position: number) {
  let slashCount = 0
  for (let cursor = position; cursor > 0 && content[cursor - 1] === '\\'; cursor -= 1) slashCount += 1
  return slashCount % 2 === 1
}

function isLikelyProseMath(fragment: string) {
  const trimmed = fragment.trim()
  if (!trimmed || trimmed.includes('\n') || /[\\^_{}=<>+*/0-9]/.test(trimmed)) return false
  const words = trimmed.match(/\p{L}+(?:['’]\p{L}+)*/gu) ?? []
  if (words.length < 2 || !words.some((word) => word.length >= 3)) return false
  return trimmed
    .replace(/\p{L}+(?:['’]\p{L}+)*/gu, '')
    .replace(/[\s.,;:!?"“”'‘’()[\]–—&-]/g, '')
    .length === 0
}

export function normalizeAssistantMarkdownMath(content: string) {
  let markdown = ''
  let cursor = 0
  let copiedUntil = 0

  while (cursor < content.length) {
    if (content[cursor] !== '$' || isEscapedDollar(content, cursor)) {
      cursor += 1
      continue
    }

    const delimiterLength = content[cursor + 1] === '$' ? 2 : 1
    const contentStart = cursor + delimiterLength
    let closing = contentStart
    while (closing < content.length) {
      if (content[closing] !== '$' || isEscapedDollar(content, closing)) {
        closing += 1
        continue
      }
      if (delimiterLength === 2 ? content[closing + 1] === '$' : content[closing + 1] !== '$' && content[closing - 1] !== '$') break
      closing += 1
    }
    if (closing >= content.length) break

    const fragment = content.slice(contentStart, closing)
    if (isLikelyProseMath(fragment)) {
      markdown += content.slice(copiedUntil, cursor)
      markdown += fragment
      copiedUntil = closing + delimiterLength
    }
    cursor = closing + delimiterLength
  }

  return `${markdown}${content.slice(copiedUntil)}`
}
