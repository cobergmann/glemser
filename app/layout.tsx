import type { Metadata, Viewport } from 'next'
import type { ReactNode } from 'react'
import { RegisterServiceWorker } from '@/components/RegisterServiceWorker'
import './globals.css'

export const metadata: Metadata = {
  title: 'Glemser',
  description: 'Exam-driven spaced repetition flashcards',
  // iOS ignores the manifest for the home-screen icon and wants this instead.
  icons: { icon: '/icon-192.png', apple: '/apple-touch-icon.png' },
  appleWebApp: { capable: true, title: 'Glemser', statusBarStyle: 'black-translucent' },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  // The grade bar is thumb-anchored to the bottom of the viewport (FR-033),
  // so the layout must not be resized by a pinch zoom mid-session.
  maximumScale: 1,
  themeColor: '#0a0a0a',
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-dvh antialiased">
        {children}
        <RegisterServiceWorker />
      </body>
    </html>
  )
}
