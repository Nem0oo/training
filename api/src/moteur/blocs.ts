import { ROLES_PHASE, type RolePhase } from './phases.js'

// Blocs prescrits d'une séance, écrits par le coach : la structure de la
// séance telle qu'elle est poussée sur la montre. Un bloc est soit une étape
// (durée et/ou distance), soit un groupe d'étapes (etapes) ; `repetitions` le
// répète. Durée, distance et allure cible (s/km) sont une valeur fixe ou une
// plage [bas, haut] ; la cible FC est une zone (zone_cible) ou une plage de bpm
// (fc_cible), pas les deux.
// Le rôle d'une étape est le sien, sinon celui du bloc qui la contient.
// Les anciens blocs (zone + durée, sans rôle) restent valides mais ne donnent
// aucune phase.
export type Valeur = number | [number, number]

export interface Bloc {
  role?: RolePhase
  libelle?: string
  zone_cible?: string
  fc_cible?: [number, number]
  allure_cible_s_km?: Valeur
  duree_min?: Valeur
  distance_km?: Valeur
  repetitions?: number
  etapes?: Bloc[]
}

// Étape de montre une fois les répétitions déroulées. `bloc` : index du bloc
// de premier niveau qui la contient ; prescriptions ramenées en plages.
export interface EtapeDeroulee {
  bloc: number
  role?: RolePhase
  duree_min?: [number, number]
  distance_km?: [number, number]
  zone_cible?: string
  fc_cible?: [number, number]
  allure_cible_s_km?: [number, number]
}

const ZONES = ['Z1', 'Z2', 'Z3', 'Z4', 'Z5']
const PROFONDEUR_MAX = 3
const REPETITIONS_MAX = 50
const ETAPES_MAX = 200

const positif = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0

function valeurValide(v: unknown): boolean {
  if (positif(v)) return true
  return Array.isArray(v) && v.length === 2 && positif(v[0]) && positif(v[1]) && v[0] <= v[1]
}

export function plage(v: Valeur | undefined): [number, number] | undefined {
  if (v === undefined) return undefined
  return typeof v === 'number' ? [v, v] : [v[0], v[1]]
}

// Nombre d'étapes de montre une fois les répétitions déroulées.
function nbEtapes(b: Bloc): number {
  const une = b.etapes ? b.etapes.reduce((n, e) => n + nbEtapes(e), 0) : 1
  return une * (b.repetitions ?? 1)
}

function validerBloc(v: unknown, profondeur: number): string | null {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return 'chaque bloc doit être un objet'
  const b = v as Record<string, unknown>
  if (b.role !== undefined && !ROLES_PHASE.includes(b.role as RolePhase)) return `role invalide : ${b.role}`
  if (b.libelle !== undefined && typeof b.libelle !== 'string') return 'libelle doit être une chaîne'
  if (b.zone_cible !== undefined && !ZONES.includes(b.zone_cible as string)) return `zone_cible invalide : ${b.zone_cible}`
  if (b.duree_min !== undefined && !valeurValide(b.duree_min)) return 'duree_min doit être un nombre > 0 ou une plage [bas, haut]'
  if (b.distance_km !== undefined && !valeurValide(b.distance_km)) return 'distance_km doit être un nombre > 0 ou une plage [bas, haut]'
  if (b.fc_cible !== undefined && !(Array.isArray(b.fc_cible) && valeurValide(b.fc_cible))) return 'fc_cible doit être une plage [bas, haut] en bpm'
  if (b.fc_cible !== undefined && b.zone_cible !== undefined) return 'un bloc a une zone_cible ou fc_cible, pas les deux'
  if (b.allure_cible_s_km !== undefined && !valeurValide(b.allure_cible_s_km)) return 'allure_cible_s_km doit être un nombre > 0 ou une plage [bas, haut] (s/km)'
  if (b.repetitions !== undefined && (!Number.isInteger(b.repetitions) || (b.repetitions as number) < 1 || (b.repetitions as number) > REPETITIONS_MAX)) {
    return `repetitions doit être un entier entre 1 et ${REPETITIONS_MAX}`
  }
  if (b.etapes !== undefined) {
    if (profondeur >= PROFONDEUR_MAX) return `imbrication des étapes limitée à ${PROFONDEUR_MAX} niveaux`
    if (!Array.isArray(b.etapes) || b.etapes.length === 0) return 'etapes doit être un tableau non vide'
    for (const e of b.etapes) {
      const err = validerBloc(e, profondeur + 1)
      if (err) return err
    }
  } else if (b.duree_min === undefined && b.distance_km === undefined && profondeur === 0 && b.libelle === undefined) {
    return 'un bloc a une duree_min, distance_km ou etapes'
  }
  return null
}

export function validerBlocs(blocs: unknown): string | null {
  if (blocs === undefined || blocs === null) return null
  if (!Array.isArray(blocs)) return 'blocs_prescrits doit être un tableau'
  for (const b of blocs) {
    const err = validerBloc(b, 0)
    if (err) return err
  }
  if ((blocs as Bloc[]).reduce((n, b) => n + nbEtapes(b), 0) > ETAPES_MAX) return `au plus ${ETAPES_MAX} étapes une fois les répétitions déroulées`
  return null
}

function derouler(b: Bloc, index: number, herite: RolePhase | undefined): EtapeDeroulee[] {
  const role = b.role ?? herite
  let une: EtapeDeroulee[]
  if (b.etapes) {
    une = b.etapes.flatMap(e => derouler(e, index, role))
  } else {
    const etape: EtapeDeroulee = { bloc: index }
    if (role !== undefined) etape.role = role
    const duree = plage(b.duree_min)
    const distance = plage(b.distance_km)
    if (duree) etape.duree_min = duree
    if (distance) etape.distance_km = distance
    if (b.zone_cible !== undefined) etape.zone_cible = b.zone_cible
    if (b.fc_cible !== undefined) etape.fc_cible = [b.fc_cible[0], b.fc_cible[1]]
    const allure = plage(b.allure_cible_s_km)
    if (allure) etape.allure_cible_s_km = allure
    une = [etape]
  }
  return Array.from({ length: b.repetitions ?? 1 }, () => une).flat()
}

// Étapes de montre dans l'ordre, une par phase attendue de l'activité.
export function deroulerEtapes(blocs: Bloc[] | null | undefined): EtapeDeroulee[] {
  return (blocs ?? []).flatMap((b, i) => derouler(b, i, undefined))
}

// Phases de la séance : une par étape de montre, dans l'ordre. null si une
// étape n'a pas de rôle (ou sans blocs) : le coach les saisit alors à la main.
export function phasesDepuisBlocs(blocs: Bloc[] | null | undefined): RolePhase[] | null {
  if (!blocs?.length) return null
  const roles = deroulerEtapes(blocs).map(e => e.role)
  return roles.every((r): r is RolePhase => r !== undefined) ? roles : null
}

// Durée prescrite (min) : somme des étapes, une plage comptant pour son
// milieu, arrondie au centième ; null si une étape n'a pas de durée.
export function dureeDepuisBlocs(blocs: Bloc[] | null | undefined): number | null {
  if (!blocs?.length) return null
  const etapes = deroulerEtapes(blocs)
  if (etapes.some(e => !e.duree_min)) return null
  const total = etapes.reduce((s, e) => s + (e.duree_min![0] + e.duree_min![1]) / 2, 0)
  return Math.round(total * 100) / 100
}
