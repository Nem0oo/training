import type { BlocPrescrit, RolePhase } from '../types'

// Aperçu dans le formulaire des phases et de la durée que l'API calcule depuis
// les blocs : même règle que api/src/moteur/blocs.ts (une phase par étape de
// montre, rôle hérité du bloc parent ; null si une étape n'a pas de rôle).

function roles(b: BlocPrescrit, herite: RolePhase | undefined): (RolePhase | undefined)[] {
  const role = b.role ?? herite
  const une = b.etapes ? b.etapes.flatMap(e => roles(e, role)) : [role]
  return Array.from({ length: b.repetitions ?? 1 }, () => une).flat()
}

export function phasesDepuisBlocs(blocs: BlocPrescrit[]): RolePhase[] | null {
  if (!blocs.length) return null
  const r = blocs.flatMap(b => roles(b, undefined))
  return r.every((x): x is RolePhase => x !== undefined) ? r : null
}

function duree(b: BlocPrescrit): number | null {
  const parties = b.etapes ? b.etapes.map(duree) : [b.duree_min ?? null]
  if (parties.some(d => d === null)) return null
  return (parties as number[]).reduce((s, d) => s + d, 0) * (b.repetitions ?? 1)
}

export function dureeDepuisBlocs(blocs: BlocPrescrit[]): number | null {
  if (!blocs.length) return null
  const parties = blocs.map(duree)
  if (parties.some(d => d === null)) return null
  return Math.round((parties as number[]).reduce((s, d) => s + d, 0) * 100) / 100
}

// Durée en minutes affichée « 15' » ou « 20" » ou « 1'30 ».
export function texteDuree(min: number): string {
  const s = Math.round(min * 60)
  if (s < 60) return `${s}"`
  return s % 60 ? `${Math.floor(s / 60)}'${String(s % 60).padStart(2, '0')}` : `${s / 60}'`
}

// Saisie d'une durée : « 15 », « 0,5 » (minutes) ou « 0:20 » (min:s).
export function lireDuree(texte: string): number | undefined {
  const t = texte.trim()
  const ms = /^(\d+):([0-5]?\d)$/.exec(t)
  if (ms) return Number(ms[1]) + Number(ms[2]) / 60 || undefined
  const n = Number(t.replace(',', '.'))
  return t && Number.isFinite(n) && n > 0 ? n : undefined
}

export const LIBELLES_ROLE: Record<RolePhase, string> = {
  echauffement: 'Échauffement', ef: 'EF', bloc: 'Bloc', recuperation: 'Récupération', retour_calme: 'Retour au calme',
}

// Texte d'une étape ou d'un groupe : « 15' Z1 », « 3 × (20" rapide, 40" lent) ».
export function texteEtape(b: BlocPrescrit, avecRole = false): string {
  const parties = [
    avecRole && b.role ? LIBELLES_ROLE[b.role] : null,
    b.etapes ? `(${b.etapes.map(e => texteEtape(e, true)).join(', ')})` : null,
    b.duree_min != null && !b.etapes ? texteDuree(b.duree_min) : null,
    b.libelle ?? null,
    b.zone_cible ?? null,
  ].filter(Boolean)
  const corps = parties.join(' ')
  return b.repetitions && b.repetitions > 1 ? `${b.repetitions} × ${corps}` : corps
}
