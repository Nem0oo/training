// Lecture et modification des paramètres des tests (table parametres_tests).
import db from '../db.js'
import { PARAMETRES_COMMUNS_DEFAUT, type ParametresCommuns } from '../moteur/signal.js'
import { REGISTRE, estImplemente } from '../moteur/registre.js'
import type { DefinitionParametre, Parametres } from '../moteur/types.js'
import { GROUPE_COMMUN, definitionsParGroupe, initialiserParametres } from './parametres-init.js'

export { initialiserParametres, GROUPE_COMMUN }

function valeursEnBase(): Map<string, number | null> {
  const rows = db.prepare('SELECT groupe, cle, valeur FROM parametres_tests').all() as { groupe: string; cle: string; valeur: number | null }[]
  return new Map(rows.map(r => [`${r.groupe}/${r.cle}`, r.valeur]))
}

// Valeurs courantes, prêtes pour le moteur (défaut du code si une ligne manque).
export function lireParametres(): { communs: ParametresCommuns; tests: Record<string, Parametres> } {
  const enBase = valeursEnBase()
  const val = (groupe: string, d: DefinitionParametre) => {
    const k = `${groupe}/${d.cle}`
    return enBase.has(k) ? enBase.get(k)! : d.defaut
  }
  const groupes = definitionsParGroupe()
  const communs = { ...PARAMETRES_COMMUNS_DEFAUT } as ParametresCommuns & Record<string, unknown>
  for (const d of groupes.get(GROUPE_COMMUN)!) communs[d.cle] = val(GROUPE_COMMUN, d)
  const tests: Record<string, Parametres> = {}
  for (const [groupe, defs] of groupes) {
    if (groupe === GROUPE_COMMUN) continue
    tests[groupe] = Object.fromEntries(defs.map(d => [d.cle, val(groupe, d)]))
  }
  return { communs, tests }
}

const avecValeur = (groupe: string, enBase: Map<string, number | null>) => (d: DefinitionParametre) => {
  const k = `${groupe}/${d.cle}`
  return { ...d, valeur: enBase.has(k) ? enBase.get(k)! : d.defaut }
}

// Vue de la page « Paramètres des tests » : communs puis tous les tests du
// registre (un test non implémenté n'a aucun paramètre).
export function listerParametres() {
  const enBase = valeursEnBase()
  const groupes = definitionsParGroupe()
  return {
    methode_pente: PARAMETRES_COMMUNS_DEFAUT.methode_pente,
    communs: groupes.get(GROUPE_COMMUN)!.map(avecValeur(GROUPE_COMMUN, enBase)),
    tests: REGISTRE.map(t => ({
      id: t.id,
      nom: t.nom,
      implemente: estImplemente(t),
      version: estImplemente(t) ? t.version : null,
      parametres: estImplemente(t) ? t.parametres.map(avecValeur(t.id, enBase)) : [],
    })),
  }
}

export class ErreurParametre extends Error {
  constructor(public status: 400 | 404, message: string) { super(message) }
}

export function definition(groupe: string, cle: string): DefinitionParametre {
  const d = definitionsParGroupe().get(groupe)?.find(x => x.cle === cle)
  if (!d) throw new ErreurParametre(404, `Paramètre inconnu : ${groupe}/${cle}`)
  return d
}

export function validerValeur(d: DefinitionParametre, valeur: unknown): number | null {
  if (valeur === null) {
    if (d.defaut !== null) throw new ErreurParametre(400, `${d.libelle} : une valeur est requise`)
    return null
  }
  if (typeof valeur !== 'number' || !Number.isFinite(valeur)) throw new ErreurParametre(400, `${d.libelle} : nombre attendu`)
  if (d.entier && !Number.isInteger(valeur)) throw new ErreurParametre(400, `${d.libelle} : nombre entier attendu`)
  if (d.min !== undefined && valeur < d.min) throw new ErreurParametre(400, `${d.libelle} : au moins ${d.min} ${d.unite}`)
  if (d.max !== undefined && valeur > d.max) throw new ErreurParametre(400, `${d.libelle} : au plus ${d.max} ${d.unite}`)
  return valeur
}

export function modifierParametre(groupe: string, cle: string, valeur: unknown): void {
  const d = definition(groupe, cle)
  const v = validerValeur(d, valeur)
  db.prepare(`INSERT INTO parametres_tests (groupe, cle, valeur, updated_at) VALUES (?, ?, ?, ?)
              ON CONFLICT (groupe, cle) DO UPDATE SET valeur = excluded.valeur, updated_at = excluded.updated_at`)
    .run(groupe, cle, v, new Date().toISOString())
}

export function remettreParDefaut(groupe: string, cle: string): void {
  const d = definition(groupe, cle)
  modifierParametre(groupe, cle, d.defaut)
}

// Valeurs du coach pour une séance : { T2: { fc_max: 160 }, … }. Seuls les
// paramètres marqués « coach » des tests implémentés sont acceptés.
export function validerParametresCoach(v: unknown): string | null {
  if (v === null || v === undefined) return null
  if (typeof v !== 'object' || Array.isArray(v)) return 'parametres_coach doit être un objet { T2: { fc_max: 160 } }'
  const groupes = definitionsParGroupe()
  for (const [testId, valeurs] of Object.entries(v as Record<string, unknown>)) {
    const defs = testId === GROUPE_COMMUN ? undefined : groupes.get(testId)
    if (!defs) return `parametres_coach : test inconnu ou non implémenté : ${testId}`
    if (typeof valeurs !== 'object' || valeurs === null || Array.isArray(valeurs)) return `parametres_coach.${testId} doit être un objet`
    for (const [cle, valeur] of Object.entries(valeurs as Record<string, unknown>)) {
      const d = defs.find(x => x.cle === cle)
      if (!d || !d.coach) return `parametres_coach.${testId} : ${cle} n'est pas une valeur du coach`
      try { validerValeur(d, valeur) } catch (err) { return `parametres_coach.${testId} : ${(err as Error).message}` }
    }
  }
  return null
}

// Borne basse de la zone Z2 (FC d'entrée en Z2), null si la zone manque.
export function fcEntreeZ2(): number | null {
  const z = db.prepare("SELECT fc_min FROM fc_zones WHERE nom LIKE 'Zone 2%' OR nom LIKE 'Z2%' ORDER BY ordre LIMIT 1").get() as { fc_min: number } | undefined
  return z?.fc_min ?? null
}

// Bornes des zones de FC par numéro : { Z1: [fc_min, fc_max], … }. Une zone
// est reconnue à son nom (« Zone 2… » ou « Z2… ») ; les zones absentes manquent.
export function zonesFc(): Record<string, [number, number]> {
  const lire = db.prepare("SELECT fc_min, fc_max FROM fc_zones WHERE nom LIKE ? OR nom LIKE ? ORDER BY ordre LIMIT 1")
  const zones: Record<string, [number, number]> = {}
  for (let n = 1; n <= 5; n++) {
    const z = lire.get(`Zone ${n}%`, `Z${n}%`) as { fc_min: number; fc_max: number } | undefined
    if (z) zones[`Z${n}`] = [z.fc_min, z.fc_max]
  }
  return zones
}
