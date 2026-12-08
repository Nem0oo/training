// Gabarit par type de séance (section 5, niveau 2) : quels tests, sur quel
// rôle de phase. Les bornes par défaut sont celles des paramètres des tests ;
// le coach les change par séance. Une séance taguée « reprise » n'est pas jugée.
import type { RoleTest } from './phases.js'

export const TYPES_SEANCE = ['endurance', 'fractionne', 'cotes', 'recuperation', 'competition', 'autre'] as const
export type TypeSeance = typeof TYPES_SEANCE[number]

export interface LigneGabarit {
  test: string
  role: RoleTest
}

const T1: LigneGabarit = { test: 'T1', role: 'bloc_ou_entiere' }
// T7 juge chaque phase qui a une fourchette d'allure, quel que soit le type.
const T7: LigneGabarit = { test: 'T7', role: 'phases_allure' }

export const GABARITS: Record<TypeSeance, LigneGabarit[]> = {
  endurance: [
    T1,
    { test: 'T2', role: 'entiere' },
    { test: 'T3', role: 'partie_ef' },
    { test: 'T4', role: 'partie_ef' },
    { test: 'T6', role: 'entiere' },
    T7,
  ],
  fractionne: [T1, { test: 'T2', role: 'entiere' }, T7],
  cotes: [T1, T7],
  recuperation: [T1, T7],
  competition: [T1, { test: 'T6', role: 'entiere' }, T7],
  autre: [T1, T7],
}

export const TAG_SANS_TEST = 'reprise'

export function gabarit(type: TypeSeance, tags: string[]): LigneGabarit[] {
  if (tags.some(t => t.trim().toLowerCase() === TAG_SANS_TEST)) return []
  return GABARITS[type] ?? []
}
