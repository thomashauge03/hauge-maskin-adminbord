import type { Metadata } from 'next'
import { krevAdmin } from '@/lib/auth'
import { hentGjøremål } from '@/lib/gjoremal'
import { Seksjonstittel } from '@/components/ui'
import { Gjøremålsliste } from './liste'

export const metadata: Metadata = { title: 'Gjøremål' }

export default async function GjøremålSide() {
  await krevAdmin()
  const { liste, systemer, idag, mandag } = await hentGjøremål()

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <Seksjonstittel under="Din egen huskeliste. Bare du ser den. De svarte Techauge-merkene er lagt inn fra Techauge-adminsiden, og står der også.">Gjøremål</Seksjonstittel>
      <Gjøremålsliste start={liste} systemer={systemer} idag={idag} mandag={mandag} />
    </div>
  )
}
