import { Router } from 'express'
import { v4 as uuidv4 } from 'uuid'
import db from '../db.js'
import { fetchGarminActivity } from '../garmin/client.js'
import { asyncHandler } from '../lib/asyncHandler.js'
import { enregistrerCalcul } from '../lib/resultats.js'
import { validerParametresCoach } from '../lib/parametres.js'
import { ROLES_PHASE } from '../moteur/phases.js'
import { dureeDepuisBlocs, phasesDepuisBlocs, validerBlocs, type Bloc } from '../moteur/blocs.js'

const router = Router()

// Liaison d'une activité Garmin, identique que l'écriture vienne de l'UI ou
// du canal MCP (qui proxie vers cette même route — voir mcp/src/tools.ts).
// Déclenchée quand garmin_activity_id prend une nouvelle valeur non vide :
// enregistre la distance réalisée et calcule les tests de la séance (calcul
// validé d'emblée), quel que soit `condition_signalee`. Synchrone, dans la
// requête, sans statut ni retry : un échec (ex : activité pas encore
// synchronisée côté Garmin) est renvoyé dans `scoring_error`, la séance reste
// écrite.
async function maybeLinkGarmin(id: string, newGarminActivityId: unknown, previousGarminActivityId: unknown): Promise<string | undefined> {
  if (typeof newGarminActivityId !== 'string' || !newGarminActivityId) return undefined
  if (newGarminActivityId === previousGarminActivityId) return undefined
  try {
    const activity = await fetchGarminActivity(newGarminActivityId)
    db.prepare('UPDATE seances SET distance_realisee_km = ?, updated_at = ? WHERE id = ?')
      .run(activity.summary.total_distance_km, new Date().toISOString(), id)
    enregistrerCalcul(id, { ...activity, activity_id: newGarminActivityId }, true)
    return undefined
  } catch (err) {
    return (err as Error).message
  }
}

const CATEGORIES = ['cardio', 'renforcement', 'competition', 'autre']
const NATURES_EFFORT = ['continu', 'repetition_courte', 'non_applicable']
// Doivent rester alignés sur les CHECK de la table seances (db.ts).
const TYPES = ['endurance', 'fractionne', 'cotes', 'recuperation', 'competition', 'autre']
const ETATS = ['planifiee', 'en_cours', 'terminee', 'annulee']

function isValidDate(value: unknown): boolean {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const d = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value
}

// Validation commune POST/PUT des champs à valeurs fermées. Sur PUT, un champ
// absent (undefined) n'est pas validé : il n'est pas modifié.
function validateSeanceFields(body: Record<string, unknown>): string | null {
  if (body.date !== undefined && !isValidDate(body.date)) return `date invalide (YYYY-MM-DD attendu) : ${body.date}`
  if (body.type !== undefined && !TYPES.includes(body.type as string)) return `type invalide : ${body.type}`
  if (body.etat !== undefined && !ETATS.includes(body.etat as string)) return `etat invalide : ${body.etat}`
  if (body.categorie !== undefined && !CATEGORIES.includes(body.categorie as string)) return `categorie invalide : ${body.categorie}`
  if (body.nature_effort !== undefined && !NATURES_EFFORT.includes(body.nature_effort as string)) return `nature_effort invalide : ${body.nature_effort}`
  if (body.blocs_prescrits !== undefined) {
    const err = validerBlocs(body.blocs_prescrits)
    if (err) return err
  }
  if (body.tags !== undefined) {
    const err = validateTags(body.tags)
    if (err) return err
  }
  for (const k of ['duree_prescrite_min', 'nutrition_prevue_g_h', 'nutrition_realisee_g_h']) {
    const v = body[k]
    if (v !== undefined && v !== null && (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || (k === 'duree_prescrite_min' && v === 0))) {
      return `${k} doit être un nombre ${k === 'duree_prescrite_min' ? '> 0' : '≥ 0'} ou null`
    }
  }
  if (body.nutrition_respectee !== undefined && body.nutrition_respectee !== null && typeof body.nutrition_respectee !== 'boolean') {
    return 'nutrition_respectee doit être un booléen ou null'
  }
  if (body.phases_prescrites !== undefined && body.phases_prescrites !== null) {
    const p = body.phases_prescrites
    if (!Array.isArray(p)) return `phases_prescrites doit être un tableau de rôles (${ROLES_PHASE.join(', ')})`
    for (const r of p) if (!(ROLES_PHASE as readonly string[]).includes(r)) return `rôle de phase invalide : ${r} (${ROLES_PHASE.join(', ')})`
  }
  return validerParametresCoach(body.parametres_coach)
}

// Champs de la séance pour le moteur de tests : valeurs du coach et saisie de
// la nutrition. Les JSON sont stockés en TEXT, le booléen en 0/1.
const CHAMPS_MOTEUR = [
  'duree_prescrite_min', 'nutrition_prevue_g_h', 'nutrition_respectee', 'nutrition_realisee_g_h',
  'phases_prescrites', 'parametres_coach',
]
function versColonne(k: string, v: unknown): unknown {
  if (v === undefined || v === null) return null
  if (k === 'nutrition_respectee') return v ? 1 : 0
  if (k === 'phases_prescrites' || k === 'parametres_coach') return JSON.stringify(v)
  return v
}

// Phases et durée prescrites calculées depuis les blocs, ajoutées au corps de
// la requête quand il ne les fournit pas et que `remplir` l'autorise. Un calcul
// sans résultat (anciens blocs sans rôle, durée incomplète) ne remplace rien.
function avecValeursDesBlocs(
  body: Record<string, unknown>, blocs: Bloc[] | null | undefined, remplir: { phases: boolean; duree: boolean },
): Record<string, unknown> {
  const corps = { ...body }
  const phases = phasesDepuisBlocs(blocs)
  if (remplir.phases && corps.phases_prescrites === undefined && phases) corps.phases_prescrites = phases
  const duree = dureeDepuisBlocs(blocs)
  if (remplir.duree && corps.duree_prescrite_min === undefined && duree !== null) corps.duree_prescrite_min = duree
  return corps
}

function validateTags(tags: unknown): string | null {
  if (tags === undefined || tags === null) return null
  if (!Array.isArray(tags)) return 'tags doit être un tableau'
  for (const t of tags) if (typeof t !== 'string') return 'chaque tag doit être une chaîne'
  return null
}

// Ligne SQLite -> objet API : parse les colonnes JSON stockées en TEXT et
// convertit le booléen SQLite (0/1) en booléen JS.
function deserialize(row: Record<string, unknown>) {
  return {
    ...row,
    condition_signalee: Boolean(row.condition_signalee),
    blocs_prescrits: row.blocs_prescrits ? JSON.parse(row.blocs_prescrits as string) : null,
    tags: row.tags ? JSON.parse(row.tags as string) : [],
    nutrition_respectee: row.nutrition_respectee == null ? null : Boolean(row.nutrition_respectee),
    phases_prescrites: row.phases_prescrites ? JSON.parse(row.phases_prescrites as string) : null,
    parametres_coach: row.parametres_coach ? JSON.parse(row.parametres_coach as string) : null,
  }
}

router.get('/', (req, res) => {
  let query = 'SELECT * FROM seances WHERE 1=1'
  const args: unknown[] = []

  const { from, to, type, etat, limit, order } = req.query
  if (order !== undefined && order !== 'asc' && order !== 'desc') {
    res.status(400).json({ error: `order invalide : ${order} (asc ou desc)` })
    return
  }
  if (from)  { query += ' AND date >= ?'; args.push(from) }
  if (to)    { query += ' AND date <= ?'; args.push(to) }
  if (type)  { query += ' AND type = ?';  args.push(type) }
  if (etat)  { query += ' AND etat = ?';  args.push(etat) }
  // asc par défaut (Planning) ; desc pour récupérer les plus récentes (Historique, MCP).
  query += ` ORDER BY date ${order === 'desc' ? 'DESC' : 'ASC'} LIMIT ?`
  args.push(Number(limit) || 50)

  const rows = db.prepare(query).all(...args) as Record<string, unknown>[]
  res.json({ data: rows.map(deserialize) })
})

router.get('/tags', (req, res) => {
  const rows = db.prepare(`SELECT tags FROM seances WHERE tags IS NOT NULL AND tags != '[]'`).all() as { tags: string }[]
  const set = new Set<string>()
  for (const r of rows) for (const t of JSON.parse(r.tags) as string[]) set.add(t)
  res.json({ data: [...set].sort() })
})

router.post('/', asyncHandler(async (req, res) => {
  const {
    nom, date, contenu, type, etat, commentaire_coach,
    condition_signalee, garmin_activity_id, categorie, nature_effort, blocs_prescrits, tags,
  } = req.body
  if (!nom || !date || !type) {
    res.status(400).json({ error: 'nom, date et type sont requis' })
    return
  }
  const validationError = validateSeanceFields(req.body)
  if (validationError) { res.status(400).json({ error: validationError }); return }
  const corps = avecValeursDesBlocs(req.body, req.body.blocs_prescrits, { phases: true, duree: true })

  const now = new Date().toISOString()
  const id = uuidv4()
  db.prepare(`
    INSERT INTO seances (
      id, nom, date, contenu, type, etat, commentaire_coach,
      condition_signalee, garmin_activity_id, categorie, nature_effort, blocs_prescrits, tags,
      ${CHAMPS_MOTEUR.join(', ')},
      created_at, updated_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ${CHAMPS_MOTEUR.map(() => '?').join(', ')}, ?, ?)
  `).run(
    id, nom, date, contenu ?? '', type, etat ?? 'planifiee', commentaire_coach ?? '',
    condition_signalee ? 1 : 0,
    garmin_activity_id ?? null,
    categorie ?? 'autre',
    nature_effort ?? 'non_applicable',
    blocs_prescrits ? JSON.stringify(blocs_prescrits) : null,
    JSON.stringify(tags ?? []),
    ...CHAMPS_MOTEUR.map(k => versColonne(k, corps[k])),
    now, now,
  )

  const scoring_error = await maybeLinkGarmin(id, garmin_activity_id, null)
  const data = deserialize(db.prepare('SELECT * FROM seances WHERE id = ?').get(id) as Record<string, unknown>)
  res.status(201).json(scoring_error ? { data, scoring_error } : { data })
}))

router.get('/:id', (req, res) => {
  const row = db.prepare('SELECT * FROM seances WHERE id = ?').get(req.params.id) as Record<string, unknown> | undefined
  if (!row) { res.status(404).json({ error: 'Séance introuvable' }); return }
  res.json({ data: deserialize(row) })
})

router.put('/:id', asyncHandler(async (req, res) => {
  const existing = db.prepare('SELECT * FROM seances WHERE id = ?').get(req.params.id) as Record<string, unknown> | undefined
  if (!existing) { res.status(404).json({ error: 'Séance introuvable' }); return }

  const validationError = validateSeanceFields(req.body)
  if (validationError) { res.status(400).json({ error: validationError }); return }

  // distance_realisee_km vient de l'activité Garmin : jamais acceptée en
  // écriture via create_seance/update_seance (MCP ou UI).
  const allowed = [
    'nom', 'date', 'contenu', 'type', 'etat', 'commentaire_coach',
    'condition_signalee', 'garmin_activity_id', 'categorie', 'nature_effort', 'blocs_prescrits', 'tags',
    ...CHAMPS_MOTEUR,
  ]
  // Phases et durée sont recalculées depuis les blocs si ceux-ci changent, ou
  // remplies si elles sont vides : des valeurs corrigées à la main survivent au
  // renvoi des mêmes blocs par le formulaire.
  const blocsChanges = 'blocs_prescrits' in req.body
    && JSON.stringify(req.body.blocs_prescrits ?? null) !== ((existing.blocs_prescrits as string | null) ?? 'null')
  const blocs = 'blocs_prescrits' in req.body
    ? req.body.blocs_prescrits
    : existing.blocs_prescrits ? JSON.parse(existing.blocs_prescrits as string) : null
  const corps = avecValeursDesBlocs(req.body, blocs, {
    phases: blocsChanges || existing.phases_prescrites == null,
    duree: blocsChanges || existing.duree_prescrite_min == null,
  })
  const updates = Object.entries(corps).filter(([k]) => allowed.includes(k))
  if (updates.length === 0) { res.json({ data: deserialize(existing as Record<string, unknown>) }); return }

  const fields = updates.map(([k]) => `${k} = ?`).join(', ')
  const values = updates.map(([k, v]) => {
    if (k === 'condition_signalee') return v ? 1 : 0
    if (k === 'blocs_prescrits') return v ? JSON.stringify(v) : null
    if (k === 'tags') return JSON.stringify(v ?? [])
    if (CHAMPS_MOTEUR.includes(k)) return versColonne(k, v)
    return v
  })

  // Activité Garmin déliée : sa distance ne compte plus dans le volume réalisé.
  const garminDelie = 'garmin_activity_id' in req.body && !req.body.garmin_activity_id
  const clearGarmin = garminDelie ? ', distance_realisee_km = NULL' : ''

  db.prepare(`UPDATE seances SET ${fields}, updated_at = ?${clearGarmin} WHERE id = ?`)
    .run(...values, new Date().toISOString(), req.params.id)

  const scoring_error = await maybeLinkGarmin(req.params.id, req.body.garmin_activity_id, existing.garmin_activity_id)
  const data = deserialize(db.prepare('SELECT * FROM seances WHERE id = ?').get(req.params.id) as Record<string, unknown>)
  res.json(scoring_error ? { data, scoring_error } : { data })
}))

router.delete('/:id', (req, res) => {
  const existing = db.prepare('SELECT * FROM seances WHERE id = ?').get(req.params.id)
  if (!existing) { res.status(404).json({ error: 'Séance introuvable' }); return }
  db.prepare('DELETE FROM seances WHERE id = ?').run(req.params.id)
  res.status(204).send()
})

export default router
