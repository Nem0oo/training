import type Database from 'better-sqlite3'

// Tables et colonnes de l'ancien moteur de scoring (conformité par zone de
// puissance, effet sur 7 axes, radar cumulé) et du volume prévu.
const TABLES_RETIREES = ['radar_cumule', 'power_zones']
const COLONNES_RETIREES = ['effet_reel_brut', 'conformite', 'distance_prevue_km']

// Colonnes de la séance utiles au moteur de tests : valeurs du coach
// (durée prescrite, nutrition prévue, phases, valeurs par test) et saisie de
// la nutrition après la séance.
const COLONNES_AJOUTEES: [string, string][] = [
  ['duree_prescrite_min', 'REAL'],
  ['nutrition_prevue_g_h', 'REAL'],
  ['nutrition_respectee', 'INTEGER'], // null : pas encore saisie ; 0/1
  ['nutrition_realisee_g_h', 'REAL'],
  ['phases_prescrites', 'TEXT'],      // JSON : rôles des phases, dans l'ordre
  ['parametres_coach', 'TEXT'],       // JSON : { T2: { fc_max: 160 }, … }
]
export const COLONNES_MOTEUR_TESTS = COLONNES_AJOUTEES.map(([c]) => c)

// Un calcul = une évaluation d'une séance sur une activité, avec ses
// paramètres ; il porte un résultat par test. Le calcul courant d'une séance
// est le dernier validé pour son activité liée. Un calcul n'est jamais modifié
// après coup, sauf sa validation.
const TABLES_AJOUTEES = `
  CREATE TABLE IF NOT EXISTS calculs (
    id TEXT PRIMARY KEY,
    seance_id TEXT NOT NULL REFERENCES seances(id) ON DELETE CASCADE,
    garmin_activity_id TEXT NOT NULL,
    calcule_le TEXT NOT NULL,
    valide_le TEXT,
    parametres_communs TEXT NOT NULL,
    decoupage TEXT NOT NULL,
    contexte TEXT NOT NULL,
    detail TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS calculs_seance ON calculs(seance_id);
  CREATE TABLE IF NOT EXISTS resultats_tests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    calcul_id TEXT NOT NULL REFERENCES calculs(id) ON DELETE CASCADE,
    ordre INTEGER NOT NULL,
    test_id TEXT NOT NULL,
    version INTEGER NOT NULL,
    role TEXT NOT NULL,
    phase_index INTEGER,
    statut TEXT NOT NULL,
    raison TEXT,
    phase_debut_s REAL NOT NULL,
    phase_fin_s REAL NOT NULL,
    mesures TEXT NOT NULL,
    representatif TEXT NOT NULL,
    raison_representatif TEXT,
    parametres TEXT NOT NULL,
    details TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS resultats_calcul ON resultats_tests(calcul_id);
  CREATE TABLE IF NOT EXISTS forme_jour (
    date TEXT PRIMARY KEY,
    donnees TEXT NOT NULL,
    recupere_le TEXT NOT NULL
  );
`

// Met la base au schéma du moteur de tests : retire l'ancien moteur, ajoute
// les colonnes de la séance et les tables des résultats. S'il y a quelque
// chose à faire, copie d'abord la base entière dans `cheminSauvegarde`
// (VACUUM INTO), puis fait tout dans une transaction. Renvoie false, sans
// sauvegarde, si la base est déjà à jour.
export function migrerVersMoteurTests(db: Database.Database, cheminSauvegarde: string): boolean {
  const tables = new Set((db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map(t => t.name))
  const colonnes = new Set((db.prepare('PRAGMA table_info(seances)').all() as { name: string }[]).map(c => c.name))
  const tablesARetirer = TABLES_RETIREES.filter(t => tables.has(t))
  const colonnesARetirer = COLONNES_RETIREES.filter(c => colonnes.has(c))
  const colonnesAAjouter = COLONNES_AJOUTEES.filter(([c]) => !colonnes.has(c))
  // forme_jour : forme du jour lue sur la passerelle (VFC, sommeil…), une ligne par date.
  const tablesAAjouter = !tables.has('calculs') || !tables.has('resultats_tests') || !tables.has('forme_jour')
  // Rang de la phase d'un résultat (un résultat par phase, T7) ; null pour les autres.
  const sansPhaseIndex = tables.has('resultats_tests')
    && !(db.prepare('PRAGMA table_info(resultats_tests)').all() as { name: string }[]).some(c => c.name === 'phase_index')
  if (!tablesARetirer.length && !colonnesARetirer.length && !colonnesAAjouter.length && !tablesAAjouter && !sansPhaseIndex) return false

  db.prepare('VACUUM INTO ?').run(cheminSauvegarde)
  db.transaction(() => {
    for (const t of tablesARetirer) db.exec(`DROP TABLE ${t}`)
    for (const c of colonnesARetirer) db.exec(`ALTER TABLE seances DROP COLUMN ${c}`)
    for (const [c, type] of colonnesAAjouter) db.exec(`ALTER TABLE seances ADD COLUMN ${c} ${type}`)
    if (sansPhaseIndex) db.exec('ALTER TABLE resultats_tests ADD COLUMN phase_index INTEGER')
    db.exec(TABLES_AJOUTEES)
  })()
  return true
}
