// Registre central des tests de séance. Ajouter un test = écrire son module
// (voir types.ts) et le mettre à sa place dans cette liste.
import { T1 } from './t1-duree.js'
import { T2 } from './t2-fc-plage.js'
import { T3 } from './t3-derive.js'
import { T4 } from './t4-decrochage.js'
import { T6 } from './t6-nutrition.js'
import { T7 } from './t7-allure.js'
import type { ModuleTest, Parametres, TestNonImplemente } from './types.js'

export type { ContexteTest, DonneesSeance, ModuleTest, ResultatCalcul } from './types.js'

const nonImplemente = (id: string, nom: string): TestNonImplemente => ({ id, nom, nonImplemente: true })

export const REGISTRE: (ModuleTest | TestNonImplemente)[] = [
  T1,
  T2,
  T3,
  T4,
  nonImplemente('T5', 'Foulée'),
  T6,
  T7,
  nonImplemente('T10', 'Régularité des répétitions'),
  nonImplemente('T11', 'Récupération'),
  nonImplemente('T13', 'Trail et compétition'),
]

export function estImplemente(t: ModuleTest | TestNonImplemente): t is ModuleTest {
  return !('nonImplemente' in t)
}

export function moduleTest(id: string): ModuleTest | undefined {
  const t = REGISTRE.find(x => x.id === id)
  return t && estImplemente(t) ? t : undefined
}

export function parametresParDefaut(m: ModuleTest): Parametres {
  return Object.fromEntries(m.parametres.map(p => [p.cle, p.defaut]))
}

// Tests retirés : leur identifiant n'est pas réutilisé ; le nom sert à relire
// leurs anciens résultats.
export const RETIRES: Record<string, string> = {
  T8: 'FC dans la plage du bloc (retiré, fusionné dans T2)',
  T12: 'Échauffement et retour au calme (retiré, couvert par T1 et T2)',
}

export function nomTest(id: string): string | undefined {
  return REGISTRE.find(t => t.id === id)?.nom ?? RETIRES[id]
}
