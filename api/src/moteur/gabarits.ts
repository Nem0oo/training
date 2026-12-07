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

export const GABARITS: Record<TypeSeance, LigneGabarit[]> = {
  endurance: [
    T1,
    { test: 'T2', role: 'partie_ef' },
    { test: 'T3', role: 'partie_ef' },
    { test: 'T4', role: 'partie_ef' },
    { test: 'T6', role: 'entiere' },
    { test: 'T8', role: 'bloc' },
  ],
  fractionne: [T1, { test: 'T8', role: 'bloc' }],
  cotes: [T1],
  recuperation: [T1],
  competition: [T1, { test: 'T6', role: 'entiere' }],
  autre: [T1],
}

export const TAG_SANS_TEST = 'reprise'

export function gabarit(type: TypeSeance, tags: string[]): LigneGabarit[] {
  if (tags.some(t => t.trim().toLowerCase() === TAG_SANS_TEST)) return []
  return GABARITS[type] ?? []
}
