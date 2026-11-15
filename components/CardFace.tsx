/**
 * A card's question or answer.
 *
 * Markdown with GFM, because the decks use tables and code fences for the
 * programming subjects. Raw HTML is not rendered: react-markdown ignores it
 * unless rehype-raw is added, and `rehype-sanitize` is here as the second lock
 * so that a future contributor adding raw HTML support cannot turn an imported
 * CSV into a script injection.
 */

import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import rehypeSanitize from 'rehype-sanitize'

export function CardFace({ children, label }: { children: string; label?: string }) {
  return (
    <section aria-label={label} className="flex flex-col gap-2">
      {label && <h2 className="text-xs font-medium uppercase tracking-wide opacity-50">{label}</h2>}
      {/* Readable at phone width: generous line height, no fixed columns. */}
      <div className="prose-sm flex flex-col gap-3 text-base leading-relaxed break-words [&_code]:rounded [&_code]:bg-black/5 [&_code]:px-1 [&_code]:py-0.5 [&_li]:ml-4 [&_li]:list-disc [&_pre]:overflow-x-auto [&_pre]:rounded [&_pre]:bg-black/5 [&_pre]:p-3 [&_table]:block [&_table]:overflow-x-auto dark:[&_code]:bg-white/10 dark:[&_pre]:bg-white/10">
        <Markdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeSanitize]}>
          {children}
        </Markdown>
      </div>
    </section>
  )
}
