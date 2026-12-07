import Database from 'better-sqlite3'
import { fileURLToPath } from 'url'
import { dirname, join } from 'path'
import { mkdirSync } from 'fs'
import { migrerVersMoteurTests } from './lib/migrations.js'
import { initialiserParametres } from './lib/parametres-init.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const dataDir = process.env.DATA_DIR ?? join(__dirname, '../../data')
const dbPath = join(dataDir, 'training.db')

mkdirSync(dataDir, { recursive: true })

const db = new Database(dbPath)
db.pragma('journal_mode = WAL')
db.pragma('foreign_keys = ON')

db.exec(`
  CREATE TABLE IF NOT EXISTS seances (
    id TEXT PRIMARY KEY,
    nom TEXT NOT NULL,
    date TEXT NOT NULL,
    contenu TEXT NOT NULL DEFAULT '',
    type TEXT NOT NULL CHECK(type IN ('endurance','fractionne','cotes','recuperation','competition','autre')),
    etat TEXT NOT NULL DEFAULT 'planifiee' CHECK(etat IN ('planifiee','en_cours','terminee','annulee')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS vma (
    id TEXT PRIMARY KEY,
    valeur REAL NOT NULL CHECK(valeur > 0),
    date_test TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS fc_zones (
    id TEXT PRIMARY KEY,
    nom TEXT NOT NULL,
    fc_min INTEGER NOT NULL CHECK(fc_min >= 0),
    fc_max INTEGER NOT NULL CHECK(fc_max >= fc_min),
    ordre INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
`)

try {
  db.exec(`ALTER TABLE seances ADD COLUMN commentaire_coach TEXT NOT NULL DEFAULT ''`)
} catch { /* column already exists */ }

// Pas de CHECK sur les colonnes ajoutées : ALTER TABLE ADD COLUMN a des
// limites sur les contraintes selon la version SQLite embarquée ; la
// validation vit dans les routes (voir routes/seances.ts).
try {
  // Case « environnement défavorable » : marque la séance « peut être non
  // représentative » à l'affichage, sans effet sur les calculs.
  db.exec(`ALTER TABLE seances ADD COLUMN condition_signalee INTEGER NOT NULL DEFAULT 0`)
} catch { /* column already exists */ }
try {
  db.exec(`ALTER TABLE seances ADD COLUMN garmin_activity_id TEXT`)
} catch { /* column already exists */ }
try {
  // Pas de mapping automatique depuis l'ancien champ `type` (valeurs non
  // fiables pour le moteur) — 'autre' est un défaut neutre pour l'historique.
  db.exec(`ALTER TABLE seances ADD COLUMN categorie TEXT NOT NULL DEFAULT 'autre'`)
} catch { /* column already exists */ }
try {
  db.exec(`ALTER TABLE seances ADD COLUMN nature_effort TEXT NOT NULL DEFAULT 'non_applicable'`)
} catch { /* column already exists */ }
try {
  db.exec(`ALTER TABLE seances ADD COLUMN blocs_prescrits TEXT`)
} catch { /* column already exists */ }
try {
  // Tags libres, tableau JSON de strings — accepté en écriture via
  // create_seance/update_seance (voir routes/seances.ts).
  db.exec(`ALTER TABLE seances ADD COLUMN tags TEXT`)
} catch { /* column already exists */ }
try {
  // Volume réalisé (km), lu depuis l'activité Garmin
  // (summary.total_distance_km) quand elle est liée — jamais accepté
  // directement du client.
  db.exec(`ALTER TABLE seances ADD COLUMN distance_realisee_km REAL`)
} catch { /* column already exists */ }

// Schéma du moteur de tests (ancien moteur retiré, colonnes et tables des
// résultats ajoutées), après une copie complète de la base à côté d'elle.
const horodatage = new Date().toISOString().replace(/[:.]/g, '-')
if (migrerVersMoteurTests(db, join(dataDir, `training.db.avant-moteur-tests-${horodatage}.bak`))) {
  console.log('Base mise au schéma du moteur de tests (sauvegarde dans le dossier de données)')
}

// Paramètres des tests de séance : valeurs par défaut copiées si absentes.
initialiserParametres(db)

export default db
