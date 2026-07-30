import { ChevronDown, ChevronRight, FileText, Folder } from 'lucide-react'
import { useMemo, useState } from 'react'
import type { DocumentSummary, ReadDocumentInput } from '../types'

interface DocumentTreeProps {
  documents: DocumentSummary[]
  activeDocument: ReadDocumentInput | null
  onOpenDocument: (input: ReadDocumentInput) => void
}

interface TreeDirectory {
  name: string
  path: string
  directories: TreeDirectory[]
  documents: DocumentSummary[]
}

interface MutableDirectory {
  name: string
  path: string
  directories: Map<string, MutableDirectory>
  documents: DocumentSummary[]
}

function buildTree(documents: DocumentSummary[]): TreeDirectory[] {
  const root = new Map<string, MutableDirectory>()
  const rootDocuments: DocumentSummary[] = []
  for (const document of documents) {
    const parts = document.relative_path.split('/').filter(Boolean)
    const fileName = parts.pop()
    if (!fileName) continue
    let directories = root
    let parent: MutableDirectory | null = null
    let currentPath = ''
    for (const part of parts) {
      currentPath = currentPath ? `${currentPath}/${part}` : part
      let directory = directories.get(part)
      if (!directory) {
        directory = { name: part, path: currentPath, directories: new Map<string, MutableDirectory>(), documents: [] }
        directories.set(part, directory)
      }
      parent = directory
      directories = directory.directories
    }
    if (parent) parent.documents.push(document)
    else rootDocuments.push(document)
  }
  if (rootDocuments.length) root.set('', { name: '', path: '', directories: new Map<string, MutableDirectory>(), documents: rootDocuments })

  const freeze = (directory: MutableDirectory): TreeDirectory => ({
    name: directory.name,
    path: directory.path,
    directories: [...directory.directories.values()].sort((a, b) => a.name.localeCompare(b.name)).map(freeze),
    documents: directory.documents.sort((a, b) => a.relative_path.localeCompare(b.relative_path)),
  })
  return [...root.values()].sort((a, b) => a.name.localeCompare(b.name)).map(freeze)
}

export function DocumentTree({ documents, activeDocument, onOpenDocument }: DocumentTreeProps) {
  const tree = useMemo(() => buildTree(documents), [documents])
  if (!documents.length) return <p className="sidebar-empty">已添加仓库，请先建立索引。</p>
  return <nav aria-label="已索引笔记目录" className="space-y-0.5">{tree.map((directory) => directory.name ? <DirectoryNode key={directory.path} directory={directory} activeDocument={activeDocument} onOpenDocument={onOpenDocument} depth={0} /> : directory.documents.map((document) => <DocumentNode key={document.relative_path} document={document} activeDocument={activeDocument} onOpenDocument={onOpenDocument} depth={0} />))}</nav>
}

function DirectoryNode({ directory, activeDocument, onOpenDocument, depth }: { directory: TreeDirectory; activeDocument: ReadDocumentInput | null; onOpenDocument: (input: ReadDocumentInput) => void; depth: number }) {
  const [open, setOpen] = useState(true)
  return <div><button type="button" className="tree-row font-semibold text-ink" style={{ paddingLeft: `${8 + depth * 14}px` }} onClick={() => setOpen((value) => !value)} aria-expanded={open}><span className="text-muted">{open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}</span><Folder size={14} className="text-gold" /><span className="truncate">{directory.name}</span></button>{open && <div>{directory.directories.map((child) => <DirectoryNode key={child.path} directory={child} activeDocument={activeDocument} onOpenDocument={onOpenDocument} depth={depth + 1} />)}{directory.documents.map((document) => <DocumentNode key={document.relative_path} document={document} activeDocument={activeDocument} onOpenDocument={onOpenDocument} depth={depth + 1} />)}</div>}</div>
}

function DocumentNode({ document, activeDocument, onOpenDocument, depth }: { document: DocumentSummary; activeDocument: ReadDocumentInput | null; onOpenDocument: (input: ReadDocumentInput) => void; depth: number }) {
  const active = activeDocument?.repository_id === document.repository_id && activeDocument.relative_path === document.relative_path
  const fileName = document.relative_path.split('/').pop()?.replace(/\.md$/i, '') ?? document.relative_path
  return <button type="button" className={`tree-row ${active ? 'tree-row-active' : ''}`} style={{ paddingLeft: `${8 + depth * 14}px` }} title={`${document.title} · ${document.relative_path}`} onClick={() => onOpenDocument({ repository_id: document.repository_id, relative_path: document.relative_path })}><FileText size={13} className="shrink-0 text-muted" /><span className="min-w-0 flex-1 truncate">{document.title || fileName}</span></button>
}
