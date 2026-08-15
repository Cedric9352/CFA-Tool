import { useEffect, useMemo, useState } from 'react'
import Markdown from 'react-markdown'
import rehypeKatex from 'rehype-katex'
import rehypeRaw from 'rehype-raw'
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import { normalizeAssistantMarkdownMath } from '../lib/markdownMath'
import type { Backend, Citation, MarkdownEmbed, ParsedMarkdown } from '../types'

interface ContentRendererProps {
  content: string
  parsed?: ParsedMarkdown | null
  backend?: Backend
  repositoryId?: number
  documentPath?: string
  repairProseMath?: boolean
}

type ExtensionKind = 'embed' | 'highlight' | 'property'
type AttachmentState = { state: 'loading' } | { state: 'ready'; src: string } | { state: 'error'; message: string }

interface ExtensionSpan {
  start: number
  end: number
  kind: ExtensionKind
  index: number
}

const cfaMarkerClasses = ['cfa-error', 'cfa-conclusion', 'cfa-definition', 'cfa-exam', 'cfa-practice-pack', 'cfa-mock']

const sanitizeSchema = {
  ...defaultSchema,
  tagNames: defaultSchema.tagNames?.filter((tagName) => tagName !== 'img'),
  attributes: {
    ...defaultSchema.attributes,
    span: [...(defaultSchema.attributes?.span ?? []), ['className', ...cfaMarkerClasses]],
  },
}

function byteIndexMap(content: string) {
  const offsets = new Map<number, number>([[0, 0]])
  let bytes = 0
  let characters = 0
  for (const character of content) {
    bytes += new TextEncoder().encode(character).length
    characters += character.length
    offsets.set(bytes, characters)
  }
  return (offset: number) => offsets.get(offset) ?? content.length
}

function extensionMarkdown(parsed: ParsedMarkdown) {
  const toIndex = byteIndexMap(parsed.normalized)
  const spans: ExtensionSpan[] = [
    ...parsed.embeds.map((item, index) => ({ start: item.start, end: item.end, kind: 'embed' as const, index })),
    ...parsed.highlights.map((item, index) => ({ start: item.start, end: item.end, kind: 'highlight' as const, index })),
    ...parsed.property_spans.map((item, index) => ({ start: item.start, end: item.end, kind: 'property' as const, index })),
  ].sort((left, right) => left.start - right.start || right.end - left.end)

  let cursor = 0
  let markdown = ''
  for (const span of spans) {
    const start = toIndex(span.start)
    const end = toIndex(span.end)
    if (start < cursor) continue
    markdown += parsed.normalized.slice(cursor, start)
    markdown += `[obsidian-${span.kind}](#cfa-${span.kind}-${span.index})`
    cursor = end
  }
  markdown += parsed.normalized.slice(cursor)

  const blockIds = new Map(parsed.block_ids.map((block, index) => [block.line, { ...block, index }]))
  const withBlockAnchors = markdown.split('\n').map((line, index) => {
    const block = blockIds.get(index + 1)
    if (!block) return line
    return `${line.replace(new RegExp(`\\s*\\^${block.id}\\s*$`), '')} [obsidian-block](#cfa-block-${block.index})`
  }).join('\n')
  return withBlockAnchors.replace(/\[\[#\^([A-Za-z0-9_-]+)(?:\|([^\]\n]+))?\]\]/g, (_match, blockId: string, alias?: string) => `[${alias?.trim() || blockId}](#cfa-local-block-${blockId})`)
}

function citationLabel(citation: Citation) {
  return `${citation.path}${citation.heading ? `#${citation.heading}` : ''}${citation.block_id ? `^${citation.block_id}` : ''}`
}

function isImageEmbed(embed: MarkdownEmbed) {
  return /\.(?:png|jpe?g|gif|webp|svg)$/i.test(embed.target.path)
}

function EmbeddedImage({ backend, repositoryId, documentPath, embed }: { backend: Backend; repositoryId: number; documentPath: string; embed: MarkdownEmbed }) {
  const [attachment, setAttachment] = useState<AttachmentState>({ state: 'loading' })
  const width = embed.alias && /^\d+$/.test(embed.alias) ? Number(embed.alias) : undefined

  useEffect(() => {
    let active = true
    setAttachment({ state: 'loading' })
    void backend.loadAttachment({ repository_id: repositoryId, document_path: documentPath, target: embed.target.path })
      .then((result) => {
        if (active) setAttachment({ state: 'ready', src: `data:${result.mime};base64,${result.data_base64}` })
      })
      .catch((error) => {
        if (active) setAttachment({ state: 'error', message: error instanceof Error ? error.message : String(error) })
      })
    return () => { active = false }
  }, [backend, documentPath, embed.target.path, repositoryId])

  if (attachment.state === 'loading') return <span className="obsidian-image-error" role="status">正在加载图片：{embed.target.path}</span>
  if (attachment.state === 'error') return <span className="obsidian-image-error" role="alert">图片加载失败：{embed.target.path}（{attachment.message}）</span>
  return <img className="obsidian-image" src={attachment.src} alt={embed.alias && !width ? embed.alias : embed.target.path} width={width} loading="lazy" />
}

export function InlineContentRenderer({ content }: { content: string }) {
  return (
    <Markdown
      remarkPlugins={[remarkGfm, remarkMath]}
      rehypePlugins={[rehypeRaw, [rehypeSanitize, sanitizeSchema], rehypeKatex]}
      components={{ p: ({ children }) => <>{children}</> }}
    >
      {content}
    </Markdown>
  )
}

/**
 * Flatten the bullet that begins a formula/exam-point entry so it renders as a
 * plain paragraph instead of a list item. `extract_marked_formulas` preserves
 * the original `- `/`* `/`+ ` item prefix verbatim (per the "keep all original
 * markers" requirement); stripping only this leading bullet — not the marker
 * comment, not the continuation-line indentation — means react-markdown draws
 * the entry top-aligned without a disc, while nested child indentation still
 * follows ordinary markdown list rules. Applied solely on the formula-handbook
 * render path so document reading and other views are untouched.
 */
function stripLeadingBullet(markdown: string): string {
  return markdown.replace(/^([-*+])\s+(?=\S)/, '')
}

export function ParsedContentRenderer({ content, backend, repositoryId, documentPath, repairProseMath = false }: Omit<ContentRendererProps, 'parsed'>) {
  const [parsed, setParsed] = useState<ParsedMarkdown | null>(null)
  const [failed, setFailed] = useState(false)
  const rendered = useMemo(() => stripLeadingBullet(content), [content])
  const requestKey = useMemo(() => `${repositoryId ?? ''}:${documentPath ?? ''}:${rendered}`, [rendered, documentPath, repositoryId])

  useEffect(() => {
    let active = true
    setParsed(null)
    setFailed(false)
    if (!backend) return () => { active = false }
    void backend.parseMarkdown({ markdown: rendered })
      .then((result) => { if (active) setParsed(result) })
      .catch(() => { if (active) setFailed(true) })
    return () => { active = false }
  }, [backend, rendered, requestKey])

  return <ContentRenderer content={rendered} parsed={failed ? null : parsed} backend={backend} repositoryId={repositoryId} documentPath={documentPath} repairProseMath={repairProseMath} />
}

export function ContentRenderer({ content, parsed, backend, repositoryId, documentPath, repairProseMath = false }: ContentRendererProps) {
  const markdown = parsed ? extensionMarkdown(parsed) : repairProseMath ? normalizeAssistantMarkdownMath(content) : content
  return (
    <div className="study-prose">
      <Markdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeRaw, [rehypeSanitize, sanitizeSchema], rehypeKatex]}
        components={{
          h1: ({ children }) => <div className="sr-only">{children}</div>,
          a: ({ href, children }) => {
            const highlightMatch = href?.match(/^#cfa-highlight-(\d+)$/)
            if (highlightMatch && parsed) return <mark>{parsed.highlights[Number(highlightMatch[1])]?.text}</mark>

            const embedMatch = href?.match(/^#cfa-embed-(\d+)$/)
            if (embedMatch && parsed) {
              const embed = parsed.embeds[Number(embedMatch[1])]
              if (!embed) return null
              if (backend && repositoryId !== undefined && documentPath && isImageEmbed(embed)) {
                return <EmbeddedImage backend={backend} repositoryId={repositoryId} documentPath={documentPath} embed={embed} />
              }
              const label = citationLabel(embed.target)
              return <a className="obsidian-embed" href={embed.target.block_id ? `#${encodeURIComponent(embed.target.block_id)}` : '#main-content'} aria-label={`嵌入引用：${label}`}><span>{embed.alias ?? embed.target.path}</span><small>{label}</small></a>
            }

            const propertyMatch = href?.match(/^#cfa-property-(\d+)$/)
            if (propertyMatch && parsed) {
              const property = parsed.property_spans[Number(propertyMatch[1])]
              if (!property) return null
              return <span className="obsidian-properties" aria-label="PP 属性">{Object.entries(property.properties).map(([key, value]) => <span className="tag tag-muted" key={key}>{key}={value}</span>)}</span>
            }

            const blockMatch = href?.match(/^#cfa-block-(\d+)$/)
            if (blockMatch && parsed) {
              const block = parsed.block_ids[Number(blockMatch[1])]
              return block ? <span id={block.id} className="obsidian-block-anchor" aria-label={`块锚点 ${block.id}`} /> : null
            }

            const localBlockMatch = href?.match(/^#cfa-local-block-([A-Za-z0-9_-]+)$/)
            if (localBlockMatch) {
              const blockId = localBlockMatch[1]
              return <a href={`#${encodeURIComponent(blockId)}`} onClick={(event) => {
                event.preventDefault()
                const root = event.currentTarget.closest('.study-prose')
                const target = root?.querySelector(`#${CSS.escape(blockId)}`)
                if (!target) return
                target.scrollIntoView?.({ block: 'start', behavior: document.documentElement.classList.contains('reduce-motion') ? 'auto' : 'smooth' })
                target.classList.add('citation-target-flash')
                window.setTimeout(() => target.classList.remove('citation-target-flash'), 1800)
              }}>{children}</a>
            }

            return <a href={href}>{children}</a>
          },
        }}
      >
        {markdown}
      </Markdown>
    </div>
  )
}
