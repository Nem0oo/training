import { ROLES_PHASE, type RolePhase } from './phases.js'

// Blocs prescrits d'une séance, écrits par le coach : la structure de la
// séance telle qu'elle est poussée sur la montre. Un bloc est soit une étape
// (duree_min), soit un groupe d'étapes (etapes) ; `repetitions` le répète.
// Le rôle d'une étape est le sien, sinon celui du bloc qui la contient.
// Les anciens blocs (zone + durée, sans rôle) restent valides mais ne donnent
// aucune phase.
export interface Bloc {
  role?: RolePhase
  libelle?: string
  zone_cible?: string
  duree_min?: number
  repetitions?: number
  etapes?: Bloc[]
}

const ZONES = ['Z1', 'Z2', 'Z3', 'Z4', 'Z5']
const PROFONDEUR_MAX = 3
const REPETITIONS_MAX = 50
const ETAPES_MAX = 200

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
  if (b.duree_min !== undefined && (typeof b.duree_min !== 'number' || !(b.duree_min > 0))) return 'duree_min doit être un nombre > 0'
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
  } else if (b.duree_min === undefined && profondeur === 0 && b.libelle === undefined) {
    return 'un bloc a une duree_min ou etapes'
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

function deroulerRoles(b: Bloc, herite: RolePhase | undefined): (RolePhase | undefined)[] {
  const role = b.role ?? herite
  const une = b.etapes ? b.etapes.flatMap(e => deroulerRoles(e, role)) : [role]
  return Array.from({ length: b.repetitions ?? 1 }, () => une).flat()
}

// Phases de la séance : une par étape de montre, dans l'ordre. null si une
// étape n'a pas de rôle (ou sans blocs) : le coach les saisit alors à la main.
export function phasesDepuisBlocs(blocs: Bloc[] | null | undefined): RolePhase[] | null {
  if (!blocs?.length) return null
  const roles = blocs.flatMap(b => deroulerRoles(b, undefined))
  return roles.every((r): r is RolePhase => r !== undefined) ? roles : null
}

function duree(b: Bloc): number | null {
  let une: number | null
  if (b.etapes) {
    const parties = b.etapes.map(duree)
    une = parties.some(d => d === null) ? null : (parties as number[]).reduce((s, d) => s + d, 0)
  } else {
    une = b.duree_min ?? null
  }
  return une === null ? null : une * (b.repetitions ?? 1)
}

// Durée prescrite (min) : somme des étapes, arrondie au centième ; null si une durée manque.
export function dureeDepuisBlocs(blocs: Bloc[] | null | undefined): number | null {
  if (!blocs?.length) return null
  const parties = blocs.map(duree)
  if (parties.some(d => d === null)) return null
  return Math.round((parties as number[]).reduce((s, d) => s + d, 0) * 100) / 100
}
