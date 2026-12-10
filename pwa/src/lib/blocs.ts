import type { BlocPrescrit, RolePhase, ValeurPrescrite } from '../types'

// Aperçu dans le formulaire des phases et de la durée que l'API calcule depuis
// les blocs : même règle que api/src/moteur/blocs.ts (une phase par étape de
// montre, rôle hérité du bloc parent, récupération finale retirée si la
// dernière récupération est sautée ; null si une étape n'a pas de rôle ;
// durée : plage comptée à son milieu, inconnue si une étape n'a pas de durée).

function roles(b: BlocPrescrit, herite: RolePhase | undefined): (RolePhase | undefined)[] {
  const role = b.role ?? herite
  const une = b.etapes ? b.etapes.flatMap(e => roles(e, role)) : [role]
  const tout = Array.from({ length: b.repetitions ?? 1 }, () => une).flat()
  return b.sans_derniere_recuperation ? tout.slice(0, -1) : tout
}

export function phasesDepuisBlocs(blocs: BlocPrescrit[]): RolePhase[] | null {
  if (!blocs.length) return null
  const r = blocs.flatMap(b => roles(b, undefined))
  return r.every((x): x is RolePhase => x !== undefined) ? r : null
}

const milieu = (v: ValeurPrescrite) => (typeof v === 'number' ? v : (v[0] + v[1]) / 2)

function duree(b: BlocPrescrit): number | null {
  const parties = b.etapes ? b.etapes.map(duree) : [b.duree_min == null ? null : milieu(b.duree_min)]
  if (parties.some(d => d === null)) return null
  const total = (parties as number[]).reduce((s, d) => s + d, 0) * (b.repetitions ?? 1)
  return b.sans_derniere_recuperation ? total - (parties[parties.length - 1] as number) : total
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

const nombre = (v: number) => String(Math.round(v * 100) / 100).replace('.', ',')

// « 15' », « 75–90' », « 3 km », « 12–14 km ».
export function texteValeur(v: ValeurPrescrite, unite: 'min' | 'km'): string {
  if (unite === 'min') return typeof v === 'number' ? texteDuree(v) : `${texteDuree(v[0]).replace(/'$/, '')}–${texteDuree(v[1])}`
  return typeof v === 'number' ? `${nombre(v)} km` : `${nombre(v[0])}–${nombre(v[1])} km`
}

// Saisie d'une durée : « 15 », « 0,5 » (minutes) ou « 0:20 » (min:s).
export function lireDuree(texte: string): number | undefined {
  const t = texte.trim()
  const ms = /^(\d+):([0-5]?\d)$/.exec(t)
  if (ms) return Number(ms[1]) + Number(ms[2]) / 60 || undefined
  const n = Number(t.replace(',', '.'))
  return t && Number.isFinite(n) && n > 0 ? n : undefined
}

// Saisie d'une distance en km : « 3 », « 1,5 ».
export function lireDistance(texte: string): number | undefined {
  const t = texte.trim()
  const n = Number(t.replace(',', '.'))
  return t && Number.isFinite(n) && n > 0 ? n : undefined
}

// Saisie d'une allure en min:s par km : « 4:50 » → 290 s/km.
export function lireAllure(texte: string): number | undefined {
  const ms = /^(\d+):([0-5]\d)$/.exec(texte.trim())
  return ms ? Number(ms[1]) * 60 + Number(ms[2]) || undefined : undefined
}

// Saisie d'une FC en bpm : « 165 », ou « 0 » en borne basse (« 0-163 »).
export function lireFc(texte: string): number | undefined {
  const t = texte.trim()
  const n = Number(t)
  return t && Number.isInteger(n) && n >= 0 ? n : undefined
}

// Allure en s/km affichée « 4'50 ».
export function texteAllure(s: number): string {
  const r = Math.round(s)
  return `${Math.floor(r / 60)}'${String(r % 60).padStart(2, '0')}`
}

// Saisie d'une valeur fixe ou d'une plage « bas-haut » (« 75-90 », « 12–14 »).
export function lirePlage(texte: string, lire: (t: string) => number | undefined): ValeurPrescrite | undefined {
  const parties = texte.split(/\s*[-–]\s*/)
  if (parties.length === 1) return lire(parties[0])
  if (parties.length !== 2) return undefined
  const [a, b] = parties.map(lire)
  if (a === undefined || b === undefined || a > b) return undefined
  return a === b ? a : [a, b]
}

export const LIBELLES_ROLE: Record<RolePhase, string> = {
  echauffement: 'Échauffement', ef: 'EF', bloc: 'Bloc', recuperation: 'Récupération', retour_calme: 'Retour au calme',
}

// Texte d'une étape ou d'un groupe : « 15' Z1 », « 3 km rapide @ 4'50/km »,
// « 15' 165–175 bpm », « 3 × (20" rapide, 40" lent) ».
export function texteEtape(b: BlocPrescrit, avecRole = false): string {
  const [a0, a1] = [b.allure_min_s_km, b.allure_max_s_km]
  const parties = [
    avecRole && b.role ? LIBELLES_ROLE[b.role] : null,
    b.etapes ? `(${b.etapes.map(e => texteEtape(e, true)).join(', ')})` : null,
    b.distance_km != null && !b.etapes ? texteValeur(b.distance_km, 'km') : null,
    b.duree_min != null && !b.etapes ? (b.distance_km != null ? `(~${texteValeur(b.duree_min, 'min')})` : texteValeur(b.duree_min, 'min')) : null,
    b.libelle ?? null,
    b.zone_cible ?? null,
    b.fc_cible ? (b.fc_cible[0] === b.fc_cible[1] ? `${b.fc_cible[0]} bpm` : `${b.fc_cible[0]}–${b.fc_cible[1]} bpm`) : null,
    a0 != null && a1 != null ? `@ ${a0 === a1 ? texteAllure(a0) : `${texteAllure(a0)}–${texteAllure(a1)}`}/km` : null,
  ].filter(Boolean)
  const corps = parties.join(' ')
  if (!b.repetitions || b.repetitions < 2) return corps
  return `${b.repetitions} × ${corps}${b.sans_derniere_recuperation ? ' sans la dernière récup' : ''}`
}
