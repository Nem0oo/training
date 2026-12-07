import type Database from 'better-sqlite3'
import { DEFINITIONS_COMMUNES } from '../moteur/parametres-communs.js'
import { REGISTRE, estImplemente } from '../moteur/registre.js'
import type { DefinitionParametre } from '../moteur/types.js'

export const GROUPE_COMMUN = 'commun'

// Toutes les définitions, par groupe : « commun » puis l'identifiant de chaque
// test implémenté.
export function definitionsParGroupe(): Map<string, DefinitionParametre[]> {
  const groupes = new Map<string, DefinitionParametre[]>([[GROUPE_COMMUN, DEFINITIONS_COMMUNES]])
  for (const t of REGISTRE) if (estImplemente(t)) groupes.set(t.id, t.parametres)
  return groupes
}

// Crée la table et y copie la valeur par défaut de chaque paramètre absent ;
// une valeur déjà en base n'est jamais remplacée.
export function initialiserParametres(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS parametres_tests (
      groupe TEXT NOT NULL,
      cle TEXT NOT NULL,
      valeur REAL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (groupe, cle)
    )
  `)
  const inserer = db.prepare('INSERT OR IGNORE INTO parametres_tests (groupe, cle, valeur, updated_at) VALUES (?, ?, ?, ?)')
  const now = new Date().toISOString()
  db.transaction(() => {
    for (const [groupe, defs] of definitionsParGroupe()) for (const d of defs) inserer.run(groupe, d.cle, d.defaut, now)
  })()
}
