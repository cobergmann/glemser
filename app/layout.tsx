import type { Metadata, Viewport } from 'next'
import type { ReactNode } from 'react'
import './globals.css'

export const metadata: Metadata = {
  title: 'Glemser',
  description: 'Exam-driven spaced repetition flashcards',
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  // The grade bar is thumb-anchored to the bottom of the viewport (FR-033),
  // so the layout must not be resized by a pinch zoom mid-session.
  maximumScale: 1,
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-dvh antialiased">{children}</body>
    </html>
  )
}
