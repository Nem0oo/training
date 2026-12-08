// Calculs des tests de séance : enregistrement, validation et lecture.
// Un calcul enregistré n'est jamais modifié, sauf sa date de validation. Le
// calcul courant d'une séance est le dernier validé pour son activité liée ;
// un recalcul plus récent, pas encore validé, est « en attente ».
import { v4 as uuidv4 } from 'uuid'
import db from '../db.js'
import { fetchGarminActivity, type GarminActivity } from '../garmin/client.js'
import { evaluerSeance, type SeanceAEvaluer } from '../moteur/evaluer.js'
import { REGISTRE } from '../moteur/registre.js'
import type { TypeSeance } from '../moteur/gabarits.js'
import { fcEntreeZ2, lireParametres, zonesFc } from './parametres.js'

type Ligne = Record<string, unknown>

const json = (v: unknown) => (v == null ? null : JSON.parse(v as string))

function seanceAEvaluer(s: Ligne): SeanceAEvaluer {
  return {
    type: s.type as TypeSeance,
    tags: json(s.tags) ?? [],
    phases_prescrites: json(s.phases_prescrites),
    blocs_prescrits: json(s.blocs_prescrits),
    duree_prescrite_min: s.duree_prescrite_min as number | null,
    nutrition_prevue_g_h: s.nutrition_prevue_g_h as number | null,
    nutrition_respectee: s.nutrition_respectee == null ? null : Boolean(s.nutrition_respectee),
    nutrition_realisee_g_h: s.nutrition_realisee_g_h as number | null,
    parametres_coach: json(s.parametres_coach),
  }
}

// Évalue la séance sur l'activité avec les paramètres courants et enregistre
// le calcul. `valider` : le calcul devient courant tout de suite.
export function enregistrerCalcul(seanceId: string, activite: GarminActivity, valider: boolean): string {
  const s = db.prepare('SELECT * FROM seances WHERE id = ?').get(seanceId) as Ligne
  const params = lireParametres()
  const ev = evaluerSeance(activite, seanceAEvaluer(s), { communs: params.communs, tests: params.tests, fcEntreeZ2: fcEntreeZ2(), zonesFc: zonesFc() })
  const id = uuidv4()
  const now = new Date().toISOString()
  const insererResultat = db.prepare(`
    INSERT INTO resultats_tests (calcul_id, ordre, test_id, version, role, phase_index, statut, raison, phase_debut_s, phase_fin_s,
      mesures, representatif, raison_representatif, parametres, details)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
  db.transaction(() => {
    db.prepare(`INSERT INTO calculs (id, seance_id, garmin_activity_id, calcule_le, valide_le, parametres_communs, decoupage, contexte, detail)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, seanceId, activite.activity_id ?? s.garmin_activity_id, now, valider ? now : null,
        JSON.stringify(params.communs), JSON.stringify(ev.decoupage), JSON.stringify(ev.contexte), JSON.stringify(ev.detail))
    ev.resultats.forEach((r, i) => insererResultat.run(
      id, i, r.test_id, r.version, r.role, r.phase_index, r.statut, r.raison ?? null, r.phase.debut_s, r.phase.fin_s,
      JSON.stringify(r.mesures), r.representatif, r.raison_representatif ?? null, JSON.stringify(r.parametres), JSON.stringify(r.details),
    ))
  })()
  return id
}

const NOMS = new Map(REGISTRE.map(t => [t.id, t.nom]))

function lireCalcul(c: Ligne, avecDetail: boolean) {
  const resultats = (db.prepare('SELECT * FROM resultats_tests WHERE calcul_id = ? ORDER BY ordre').all(c.id) as Ligne[]).map(r => ({
    test_id: r.test_id,
    nom: NOMS.get(r.test_id as string) ?? r.test_id,
    version: r.version,
    role: r.role,
    phase_index: r.phase_index ?? null,
    statut: r.statut,
    raison: r.raison,
    phase: { debut_s: r.phase_debut_s, fin_s: r.phase_fin_s },
    mesures: json(r.mesures),
    representatif: r.representatif,
    raison_representatif: r.raison_representatif,
    parametres: json(r.parametres),
    details: json(r.details),
  }))
  return {
    id: c.id,
    garmin_activity_id: c.garmin_activity_id,
    calcule_le: c.calcule_le,
    valide_le: c.valide_le,
    decoupage: json(c.decoupage),
    contexte: json(c.contexte),
    ...(avecDetail ? { detail: json(c.detail) } : {}),
    resultats,
  }
}

function calculsDeSeance(seanceId: string) {
  const s = db.prepare('SELECT garmin_activity_id FROM seances WHERE id = ?').get(seanceId) as { garmin_activity_id: string | null } | undefined
  if (!s?.garmin_activity_id) return { courant: null, enAttente: null }
  const courant = db.prepare(`SELECT * FROM calculs WHERE seance_id = ? AND garmin_activity_id = ? AND valide_le IS NOT NULL
                              ORDER BY valide_le DESC, calcule_le DESC LIMIT 1`).get(seanceId, s.garmin_activity_id) as Ligne | undefined
  const enAttente = db.prepare(`SELECT * FROM calculs WHERE seance_id = ? AND garmin_activity_id = ? AND valide_le IS NULL
                                AND calcule_le > ? ORDER BY calcule_le DESC LIMIT 1`)
    .get(seanceId, s.garmin_activity_id, (courant?.calcule_le as string) ?? '') as Ligne | undefined
  return { courant: courant ?? null, enAttente: enAttente ?? null }
}

export function vueResultats(seanceId: string, avecDetail = true) {
  const { courant, enAttente } = calculsDeSeance(seanceId)
  return {
    courant: courant ? lireCalcul(courant, avecDetail) : null,
    en_attente: enAttente ? lireCalcul(enAttente, avecDetail) : null,
  }
}

export class ErreurCalcul extends Error {
  constructor(public status: 400 | 404 | 502, message: string) { super(message) }
}

// Recalcul d'une séance avec les paramètres courants. Le nouveau calcul
// attend une validation s'il existe déjà un calcul courant pour l'activité.
export async function recalculer(seanceId: string): Promise<void> {
  const s = db.prepare('SELECT garmin_activity_id FROM seances WHERE id = ?').get(seanceId) as { garmin_activity_id: string | null } | undefined
  if (!s) throw new ErreurCalcul(404, 'Séance introuvable')
  if (!s.garmin_activity_id) throw new ErreurCalcul(400, 'Aucune activité Garmin liée à la séance')
  let activite: GarminActivity
  try {
    activite = await fetchGarminActivity(s.garmin_activity_id)
  } catch (err) {
    throw new ErreurCalcul(502, (err as Error).message)
  }
  enregistrerCalcul(seanceId, { ...activite, activity_id: s.garmin_activity_id }, !calculsDeSeance(seanceId).courant)
}

export async function recalculerHistorique(): Promise<{ traitees: number; erreurs: { seance_id: string; erreur: string }[] }> {
  const ids = (db.prepare("SELECT id FROM seances WHERE garmin_activity_id IS NOT NULL AND garmin_activity_id != '' ORDER BY date").all() as { id: string }[]).map(r => r.id)
  const erreurs: { seance_id: string; erreur: string }[] = []
  let traitees = 0
  for (const id of ids) {
    try { await recalculer(id); traitees++ } catch (err) { erreurs.push({ seance_id: id, erreur: (err as Error).message }) }
  }
  return { traitees, erreurs }
}

export function validerCalcul(calculId: string): string {
  const c = db.prepare('SELECT seance_id FROM calculs WHERE id = ?').get(calculId) as { seance_id: string } | undefined
  if (!c) throw new ErreurCalcul(404, 'Calcul introuvable')
  db.prepare('UPDATE calculs SET valide_le = ? WHERE id = ? AND valide_le IS NULL').run(new Date().toISOString(), calculId)
  return c.seance_id
}

// Valide le calcul en attente de chaque séance.
export function validerTout(): number {
  const ids = (db.prepare('SELECT id FROM seances').all() as { id: string }[]).map(r => r.id)
  let n = 0
  for (const id of ids) {
    const { enAttente } = calculsDeSeance(id)
    if (enAttente) { validerCalcul(enAttente.id as string); n++ }
  }
  return n
}

// Lecture pour le conseil de classe : calcul courant des séances d'une
// période (ou d'une séance), sans les séries du détail.
export function resultatsPourLecture(f: { seance_id?: string; from?: string; to?: string }) {
  let q = 'SELECT id, date, nom, type FROM seances WHERE garmin_activity_id IS NOT NULL'
  const args: string[] = []
  if (f.seance_id) { q += ' AND id = ?'; args.push(f.seance_id) }
  if (f.from) { q += ' AND date >= ?'; args.push(f.from) }
  if (f.to) { q += ' AND date <= ?'; args.push(f.to) }
  q += ' ORDER BY date'
  const seances = db.prepare(q).all(...args) as { id: string; date: string; nom: string; type: string }[]
  return seances.flatMap(s => {
    const { courant } = vueResultats(s.id, false)
    if (!courant) return []
    const { id: calcul_id, ...reste } = courant
    return [{ seance_id: s.id, date: s.date, nom: s.nom, type: s.type, calcul_id, ...reste }]
  })
}
