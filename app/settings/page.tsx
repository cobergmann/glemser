import type { Metadata } from 'next'
import { requireLearner } from '@/lib/auth/session'
import { getSettings } from '@/lib/actions/getSettings'
import { SettingsForm } from './settings-form'

export const metadata: Metadata = { title: 'Settings · Glemser' }

export default async function SettingsPage() {
  // The auth boundary sits next to the data, not in a layout.
  await requireLearner()

  const settings = await getSettings()

  return (
    <main className="mx-auto flex w-full grow max-w-xl flex-col gap-8 px-4 py-10">
      <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
      <SettingsForm settings={settings} />
    </main>
  )
}
