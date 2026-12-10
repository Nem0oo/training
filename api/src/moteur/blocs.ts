import { ROLES_PHASE, type RolePhase } from './phases.js'

// Blocs prescrits d'une séance, écrits par le coach : la structure de la
// séance telle qu'elle est poussée sur la montre. Un bloc est soit une étape
// (durée et/ou distance), soit un groupe d'étapes (etapes) ; `repetitions` le
// répète. Durée et distance sont une valeur fixe ou une plage [bas, haut].
// Une étape vise une FC ou une allure, pas les deux : FC en zone (zone_cible)
// ou en bpm (fc_cible), allure en fourchette allure_min_s_km (la plus rapide)
// à allure_max_s_km (la plus lente).
// Le rôle d'une étape est le sien, sinon celui du bloc qui la contient. Une
// étape sans rôle propre hérite aussi de la fourchette d'allure du bloc ; une
// étape qui a son propre rôle (une récupération) n'en hérite pas.
// `sans_derniere_recuperation` (bloc répété dont la dernière étape a le rôle
// recuperation) : la montre saute cette récupération à la dernière
// répétition, l'étape n'existe pas dans l'activité.
// Les anciens blocs (zone + durée, sans rôle) restent valides mais ne donnent
// aucune phase.
export type Valeur = number | [number, number]

export interface Bloc {
  role?: RolePhase
  libelle?: string
  zone_cible?: string
  fc_cible?: [number, number]
  allure_min_s_km?: number
  allure_max_s_km?: number
  duree_min?: Valeur
  distance_km?: Valeur
  repetitions?: number
  sans_derniere_recuperation?: boolean
  etapes?: Bloc[]
}

// Répète `une` (les étapes d'un passage) `repetitions` fois, sans la dernière
// étape du dernier passage si la dernière récupération est sautée.
function repeter<T>(b: Bloc, une: T[]): T[] {
  const tout = Array.from({ length: b.repetitions ?? 1 }, () => une).flat()
  return b.sans_derniere_recuperation ? tout.slice(0, -1) : tout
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
  allure_s_km?: [number, number] // fourchette [la plus rapide, la plus lente], héritée comprise
}

const ALLURE_MIN = 150
const ALLURE_MAX = 900
const ERREUR_ALLURE = `allure_min_s_km et allure_max_s_km : deux nombres de ${ALLURE_MIN} à ${ALLURE_MAX} s/km, min ≤ max, ensemble ou aucun`

const ZONES = ['Z1', 'Z2', 'Z3', 'Z4', 'Z5']
const PROFONDEUR_MAX = 3
const REPETITIONS_MAX = 50
const ETAPES_MAX = 200

const positif = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0

function valeurValide(v: unknown): boolean {
  if (positif(v)) return true
  return Array.isArray(v) && v.length === 2 && positif(v[0]) && positif(v[1]) && v[0] <= v[1]
}

// Plage de FC : la borne basse peut être 0 (seul le plafond compte).
function fcValide(v: unknown): boolean {
  return Array.isArray(v) && v.length === 2 && typeof v[0] === 'number' && Number.isFinite(v[0]) && v[0] >= 0 && positif(v[1]) && v[0] <= v[1]
}

export function plage(v: Valeur | undefined): [number, number] | undefined {
  if (v === undefined) return undefined
  return typeof v === 'number' ? [v, v] : [v[0], v[1]]
}

// Nombre d'étapes de montre une fois les répétitions déroulées.
function nbEtapes(b: Bloc): number {
  const une = b.etapes ? b.etapes.reduce((n, e) => n + nbEtapes(e), 0) : 1
  return une * (b.repetitions ?? 1) - (b.sans_derniere_recuperation ? 1 : 0)
}

function allureValide(b: Record<string, unknown>): boolean {
  const { allure_min_s_km: a, allure_max_s_km: z } = b
  if (a === undefined && z === undefined) return true
  const dansBornes = (x: unknown) => typeof x === 'number' && Number.isFinite(x) && x >= ALLURE_MIN && x <= ALLURE_MAX
  return dansBornes(a) && dansBornes(z) && (a as number) <= (z as number)
}

// `allureHeritee` : le bloc parent vise une allure.
function validerBloc(v: unknown, profondeur: number, allureHeritee = false): string | null {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return 'chaque bloc doit être un objet'
  const b = v as Record<string, unknown>
  if (!allureValide(b)) return ERREUR_ALLURE
  const allure = b.allure_min_s_km !== undefined || (allureHeritee && b.role === undefined)
  if (allure && (b.zone_cible !== undefined || b.fc_cible !== undefined)) return 'une étape vise une FC ou une allure, pas les deux'
  if (b.role !== undefined && !ROLES_PHASE.includes(b.role as RolePhase)) return `role invalide : ${b.role}`
  if (b.libelle !== undefined && typeof b.libelle !== 'string') return 'libelle doit être une chaîne'
  if (b.zone_cible !== undefined && !ZONES.includes(b.zone_cible as string)) return `zone_cible invalide : ${b.zone_cible}`
  if (b.duree_min !== undefined && !valeurValide(b.duree_min)) return 'duree_min doit être un nombre > 0 ou une plage [bas, haut]'
  if (b.distance_km !== undefined && !valeurValide(b.distance_km)) return 'distance_km doit être un nombre > 0 ou une plage [bas, haut]'
  if (b.fc_cible !== undefined && !fcValide(b.fc_cible)) return 'fc_cible doit être une plage [bas, haut] en bpm (bas ≥ 0, haut > 0)'
  if (b.fc_cible !== undefined && b.zone_cible !== undefined) return 'un bloc a une zone_cible ou fc_cible, pas les deux'
  if (b.repetitions !== undefined && (!Number.isInteger(b.repetitions) || (b.repetitions as number) < 1 || (b.repetitions as number) > REPETITIONS_MAX)) {
    return `repetitions doit être un entier entre 1 et ${REPETITIONS_MAX}`
  }
  if (b.sans_derniere_recuperation !== undefined) {
    if (typeof b.sans_derniere_recuperation !== 'boolean') return 'sans_derniere_recuperation doit être un booléen'
    const derniere = Array.isArray(b.etapes) ? (b.etapes[b.etapes.length - 1] as Record<string, unknown> | undefined) : undefined
    const valide = (b.repetitions as number) >= 2 && derniere?.role === 'recuperation' && derniere.etapes === undefined
    if (b.sans_derniere_recuperation && !valide) {
      return 'sans_derniere_recuperation : bloc répété (repetitions ≥ 2) dont la dernière étape a le rôle recuperation'
    }
  }
  if (b.etapes !== undefined) {
    if (profondeur >= PROFONDEUR_MAX) return `imbrication des étapes limitée à ${PROFONDEUR_MAX} niveaux`
    if (!Array.isArray(b.etapes) || b.etapes.length === 0) return 'etapes doit être un tableau non vide'
    for (const e of b.etapes) {
      const err = validerBloc(e, profondeur + 1, allure)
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

function derouler(b: Bloc, index: number, herite: RolePhase | undefined, allureHeritee?: [number, number]): EtapeDeroulee[] {
  const role = b.role ?? herite
  const allure: [number, number] | undefined = b.allure_min_s_km !== undefined && b.allure_max_s_km !== undefined
    ? [b.allure_min_s_km, b.allure_max_s_km]
    : b.role === undefined ? allureHeritee : undefined
  let une: EtapeDeroulee[]
  if (b.etapes) {
    une = b.etapes.flatMap(e => derouler(e, index, role, allure))
  } else {
    const etape: EtapeDeroulee = { bloc: index }
    if (role !== undefined) etape.role = role
    const duree = plage(b.duree_min)
    const distance = plage(b.distance_km)
    if (duree) etape.duree_min = duree
    if (distance) etape.distance_km = distance
    if (b.zone_cible !== undefined) etape.zone_cible = b.zone_cible
    if (b.fc_cible !== undefined) etape.fc_cible = [b.fc_cible[0], b.fc_cible[1]]
    if (allure) etape.allure_s_km = [allure[0], allure[1]]
    une = [etape]
  }
  return repeter(b, une)
}

// Étapes de montre dans l'ordre, une par phase attendue de l'activité.
export function deroulerEtapes(blocs: Bloc[] | null | undefined): EtapeDeroulee[] {
  return (blocs ?? []).flatMap((b, i) => derouler(b, i, undefined))
}

// Repère d'une étape déroulée : nœud de la définition (chemin des index depuis
// le bloc de premier niveau, « 2.0 » ; le même à chaque répétition) et rang de
// l'occurrence dans ce nœud (1 à N, répétitions imbriquées comprises).
export interface RepereEtape {
  noeud: string
  occurrence: number
}

function noeuds(b: Bloc, chemin: string): string[] {
  const une = b.etapes ? b.etapes.flatMap((e, i) => noeuds(e, `${chemin}.${i}`)) : [chemin]
  return repeter(b, une)
}

// Repères des étapes, dans l'ordre de deroulerEtapes.
export function reperesEtapes(blocs: Bloc[] | null | undefined): RepereEtape[] {
  const vus = new Map<string, number>()
  return (blocs ?? []).flatMap((b, i) => noeuds(b, String(i))).map(noeud => {
    const occurrence = (vus.get(noeud) ?? 0) + 1
    vus.set(noeud, occurrence)
    return { noeud, occurrence }
  })
}

// Groupes de répétitions : rangs (dans deroulerEtapes) des étapes d'un même
// nœud dont le rôle est dans `roles`, dans l'ordre ; un groupe a au moins 2
// étapes. Groupes dans l'ordre de leur première étape.
export function groupesRepetitions(blocs: Bloc[] | null | undefined, roles: RolePhase[]): number[][] {
  const etapes = deroulerEtapes(blocs)
  const groupes = new Map<string, number[]>()
  reperesEtapes(blocs).forEach(({ noeud }, i) => {
    const role = etapes[i].role
    if (!role || !roles.includes(role)) return
    groupes.set(noeud, [...(groupes.get(noeud) ?? []), i])
  })
  return [...groupes.values()].filter(g => g.length >= 2)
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
