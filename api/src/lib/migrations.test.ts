// Retrait de l'ancien moteur de scoring sur une base qui a encore ses tables
// et colonnes : sauvegarde complète d'abord, aucune séance perdue.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, existsSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import Database from 'better-sqlite3'
import { migrerVersMoteurTests, COLONNES_MOTEUR_TESTS } from './migrations.js'

function ancienneBase(dir: string) {
  const db = new Database(join(dir, 'training.db'))
  db.exec(`
    CREATE TABLE seances (
      id TEXT PRIMARY KEY, nom TEXT NOT NULL, date TEXT NOT NULL,
      garmin_activity_id TEXT, distance_realisee_km REAL,
      effet_reel_brut TEXT, conformite TEXT, distance_prevue_km REAL
    );
    CREATE TABLE power_zones (id TEXT PRIMARY KEY, zone TEXT);
    CREATE TABLE radar_cumule (id TEXT PRIMARY KEY, vma REAL);
    INSERT INTO seances VALUES ('s1', 'EF', '2026-10-01', 'g1', 12.3, '{"vma":1}', '{}', 11.5);
    INSERT INTO seances VALUES ('s2', 'SL', '2026-10-05', NULL, NULL, NULL, NULL, NULL);
    INSERT INTO power_zones VALUES ('z', 'Z1');
  `)
  return db
}

const colonnes = (db: Database.Database) =>
  (db.prepare('PRAGMA table_info(seances)').all() as { name: string }[]).map(c => c.name)
const tables = (db: Database.Database) =>
  (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map(t => t.name)

test("retire tables et colonnes de l'ancien moteur sans perdre de séance", () => {
  const dir = mkdtempSync(join(tmpdir(), 'migr-'))
  const db = ancienneBase(dir)
  assert.equal(migrerVersMoteurTests(db, join(dir, 'sauvegarde.db')), true)
  assert.deepEqual(colonnes(db), ['id', 'nom', 'date', 'garmin_activity_id', 'distance_realisee_km', ...COLONNES_MOTEUR_TESTS])
  assert.ok(!tables(db).includes('power_zones'))
  assert.ok(!tables(db).includes('radar_cumule'))
  assert.deepEqual(db.prepare('SELECT id, nom, date, garmin_activity_id, distance_realisee_km FROM seances ORDER BY id').all(), [
    { id: 's1', nom: 'EF', date: '2026-10-01', garmin_activity_id: 'g1', distance_realisee_km: 12.3 },
    { id: 's2', nom: 'SL', date: '2026-10-05', garmin_activity_id: null, distance_realisee_km: null },
  ])
})

test("sauvegarde la base entière avant d'y toucher", () => {
  const dir = mkdtempSync(join(tmpdir(), 'migr-'))
  const db = ancienneBase(dir)
  const chemin = join(dir, 'sauvegarde.db')
  migrerVersMoteurTests(db, chemin)
  const copie = new Database(chemin, { readonly: true })
  assert.ok(colonnes(copie).includes('effet_reel_brut'))
  assert.ok(tables(copie).includes('radar_cumule'))
  assert.equal((copie.prepare('SELECT COUNT(*) AS n FROM seances').get() as { n: number }).n, 2)
})

test('base déjà migrée : rien à faire, aucune sauvegarde', () => {
  const dir = mkdtempSync(join(tmpdir(), 'migr-'))
  const db = ancienneBase(dir)
  migrerVersMoteurTests(db, join(dir, 'a.db'))
  assert.equal(migrerVersMoteurTests(db, join(dir, 'b.db')), false)
  assert.equal(existsSync(join(dir, 'b.db')), false)
})

test('ajoute les colonnes de la séance et les tables des résultats, sans perdre de séance', () => {
  const dir = mkdtempSync(join(tmpdir(), 'migr-'))
  const db = ancienneBase(dir)
  migrerVersMoteurTests(db, join(dir, 'a.db'))
  assert.ok(tables(db).includes('calculs'))
  assert.ok(tables(db).includes('resultats_tests'))
  assert.deepEqual(COLONNES_MOTEUR_TESTS, [
    'duree_prescrite_min', 'nutrition_prevue_g_h', 'nutrition_respectee', 'nutrition_realisee_g_h',
    'phases_prescrites', 'parametres_coach',
  ])
  const s1 = db.prepare("SELECT * FROM seances WHERE id = 's1'").get() as Record<string, unknown>
  assert.equal(s1.distance_realisee_km, 12.3)
  assert.equal(s1.nutrition_respectee, null)
})

test('base sans ancien moteur mais sans les nouvelles colonnes : sauvegarde puis ajout', () => {
  const dir = mkdtempSync(join(tmpdir(), 'migr-'))
  const db = new Database(join(dir, 'training.db'))
  db.exec("CREATE TABLE seances (id TEXT PRIMARY KEY, nom TEXT); INSERT INTO seances VALUES ('s', 'EF')")
  assert.equal(migrerVersMoteurTests(db, join(dir, 'a.db')), true)
  assert.equal(existsSync(join(dir, 'a.db')), true)
  assert.ok(colonnes(db).includes('parametres_coach'))
})

test('ajoute phase_index aux résultats existants sans les perdre, après sauvegarde', () => {
  const dir = mkdtempSync(join(tmpdir(), 'migr-'))
  const db = ancienneBase(dir)
  migrerVersMoteurTests(db, join(dir, 'a.db'))
  // Table des résultats telle que créée avant phase_index.
  db.exec(`
    DROP TABLE resultats_tests;
    CREATE TABLE resultats_tests (
      id INTEGER PRIMARY KEY AUTOINCREMENT, calcul_id TEXT NOT NULL, ordre INTEGER NOT NULL, test_id TEXT NOT NULL,
      version INTEGER NOT NULL, role TEXT NOT NULL, statut TEXT NOT NULL, raison TEXT, phase_debut_s REAL NOT NULL,
      phase_fin_s REAL NOT NULL, mesures TEXT NOT NULL, representatif TEXT NOT NULL, raison_representatif TEXT,
      parametres TEXT NOT NULL, details TEXT NOT NULL
    );
    INSERT INTO resultats_tests (calcul_id, ordre, test_id, version, role, statut, phase_debut_s, phase_fin_s, mesures, representatif, parametres, details)
    VALUES ('c1', 0, 'T1', 2, 'bloc_ou_entiere', 'evalue', 0, 60, '{}', 'oui', '{}', '{}');
  `)
  assert.equal(migrerVersMoteurTests(db, join(dir, 'b.db')), true)
  assert.equal(existsSync(join(dir, 'b.db')), true)
  assert.deepEqual(db.prepare('SELECT test_id, phase_index FROM resultats_tests').all(), [{ test_id: 'T1', phase_index: null }])
  assert.equal(migrerVersMoteurTests(db, join(dir, 'c.db')), false)
})

test('nouvelle base : phase_index présent dans la table des résultats', () => {
  const dir = mkdtempSync(join(tmpdir(), 'migr-'))
  const db = ancienneBase(dir)
  migrerVersMoteurTests(db, join(dir, 'a.db'))
  const cols = (db.prepare('PRAGMA table_info(resultats_tests)').all() as { name: string }[]).map(c => c.name)
  assert.ok(cols.includes('phase_index'))
})

test('ajoute la table de la forme du jour à une base déjà migrée, après sauvegarde, sans perdre de séance', () => {
  const dir = mkdtempSync(join(tmpdir(), 'migr-'))
  const db = ancienneBase(dir)
  migrerVersMoteurTests(db, join(dir, 'a.db'))
  db.exec('DROP TABLE forme_jour')
  assert.equal(migrerVersMoteurTests(db, join(dir, 'b.db')), true)
  assert.equal(existsSync(join(dir, 'b.db')), true)
  assert.deepEqual((db.prepare('PRAGMA table_info(forme_jour)').all() as { name: string }[]).map(c => c.name), ['date', 'donnees', 'recupere_le'])
  assert.equal((db.prepare('SELECT COUNT(*) AS n FROM seances').get() as { n: number }).n, 2)
  assert.equal(migrerVersMoteurTests(db, join(dir, 'c.db')), false)
})
