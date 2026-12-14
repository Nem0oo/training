// Gabarit par type de séance (section 5, niveau 2) : quels tests, sur quel
// rôle de phase. Un test réalisable sur la séance est gardé, le coach juge de
// son intérêt. Les bornes par défaut sont celles des paramètres des tests ; le
// coach les change par séance. Une séance taguée « reprise » n'est pas jugée.
import type { RolePhase, RoleTest } from './phases.js'

export const TYPES_SEANCE = ['endurance', 'fractionne', 'cotes', 'recuperation', 'competition', 'autre'] as const
export type TypeSeance = typeof TYPES_SEANCE[number]

// Cible d'une phase : « allure » si son étape prescrite a une fourchette
// d'allure, « fc » si elle a une zone ou une plage de FC, aucune sinon.
export type CiblePhase = 'fc' | 'allure'

export interface LigneGabarit {
  test: string
  role: RoleTest
  cible?: CiblePhase                // chaque_phase : seulement les phases de cette cible
  roles_sans_cible?: RolePhase[]    // chaque_phase avec cible : phases de ces rôles retenues même sans cible
  roles_phase?: RolePhase[]         // chaque_phase, chaque_groupe : seulement les phases de ces rôles
}

const T1: LigneGabarit = { test: 'T1', role: 'bloc_ou_entiere' }
// Une cible par phase : T2 juge toute phase à cible FC, T7 toute phase à
// cible allure. Une phase EF ou bloc sans cible a sa ligne T2 (non évaluable)
// pour signaler la cible manquante.
const T2: LigneGabarit = { test: 'T2', role: 'chaque_phase', cible: 'fc', roles_sans_cible: ['ef', 'bloc'] }
const T7: LigneGabarit = { test: 'T7', role: 'chaque_phase', cible: 'allure' }
// Dérive du rendement sur chaque bloc, quelle que soit sa cible.
const T3_BLOCS: LigneGabarit = { test: 'T3', role: 'chaque_phase', roles_phase: ['bloc'] }
// Régularité de chaque série de répétitions de bloc.
const T10: LigneGabarit = { test: 'T10', role: 'chaque_groupe', roles_phase: ['bloc'] }
// Usure de la récupération sur chaque série de récupérations.
const T11: LigneGabarit = { test: 'T11', role: 'chaque_groupe', roles_phase: ['recuperation'] }

export const GABARITS: Record<TypeSeance, LigneGabarit[]> = {
  endurance: [
    T1,
    T2,
    { test: 'T3', role: 'partie_ef' },
    { test: 'T4', role: 'partie_ef' },
    { test: 'T5', role: 'partie_ef' },
    { test: 'T6', role: 'entiere' },
    T7,
    T3_BLOCS,
    T10,
    T11,
  ],
  fractionne: [T1, T2, T7, T3_BLOCS, T10, T11],
  cotes: [T1, T2, T7, T3_BLOCS, T10, T11],
  recuperation: [T1, T2, T7, T3_BLOCS, T10, T11],
  competition: [T1, T2, { test: 'T6', role: 'entiere' }, T7, T3_BLOCS, T10, T11],
  autre: [T1, T2, T7, T3_BLOCS, T10, T11],
}

export const TAG_SANS_TEST = 'reprise'

export function gabarit(type: TypeSeance, tags: string[]): LigneGabarit[] {
  if (tags.some(t => t.trim().toLowerCase() === TAG_SANS_TEST)) return []
  return GABARITS[type] ?? []
}
