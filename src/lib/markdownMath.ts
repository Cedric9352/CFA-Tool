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

function readableBoxContent(content: string) {
  const readable = content
    .replace(/\\\$/g, 'USD ')
    .replace(/\\(?=\d)/g, '')
    .trim()
  return `**${readable}**`
}

function repairMalformedBoxes(content: string) {
  return content
    .replace(/(^|[^$])\\boxed\{([^{}\n]+)\}\$(?!\$)/g, (_match, prefix: string, boxed: string) => `${prefix}${readableBoxContent(boxed)}`)
    .replace(/(^|[^\\])\$(?!\$)\\boxed\{([^{}\n]+)\}(?!\$)/g, (_match, prefix: string, boxed: string) => `${prefix}${readableBoxContent(boxed)}`)
    .replace(/(^|[^$])\\boxed\{([^{}\n]+)\}/g, (_match, prefix: string, boxed: string) => `${prefix}${readableBoxContent(boxed)}`)
}

function repairCurrencyDollarInsideMath(content: string) {
  return content.replace(
    /(?<!\\)\$([^$\n]*?=\s*)(?<!\\)\$(\d[\d,]*(?:\.\d+)?)(?<!\\)\$?/g,
    (_match, formula: string, amount: string) => `$${formula}${amount}$`,
  )
}

function normalizeMathFragment(fragment: string) {
  return fragment.replace(/(^|[^\\])%/g, '$1\\%')
}

export function normalizeAssistantMarkdownMath(content: string) {
  content = repairCurrencyDollarInsideMath(repairMalformedBoxes(content))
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
    const prose = isLikelyProseMath(fragment)
    const normalized = prose ? fragment : normalizeMathFragment(fragment)
    if (prose || normalized !== fragment) {
      markdown += content.slice(copiedUntil, cursor)
      markdown += prose ? normalized : `${'$'.repeat(delimiterLength)}${normalized}${'$'.repeat(delimiterLength)}`
      copiedUntil = closing + delimiterLength
    }
    cursor = closing + delimiterLength
  }

  return `${markdown}${content.slice(copiedUntil)}`
}
