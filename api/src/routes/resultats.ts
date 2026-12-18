import { Router, type Response } from 'express'
import { asyncHandler } from '../lib/asyncHandler.js'
import {
  ErreurCalcul, recalculer, recalculerHistorique, resultatsPourLecture, validerCalcul, validerTout, vueResultats,
} from '../lib/resultats.js'
import db from '../db.js'
import { listGarminActivities } from '../garmin/client.js'
import { formeDuJour } from '../lib/forme.js'

// Résultats des tests de séance, monté sous /api.
const router = Router()

function erreur(res: Response, err: unknown) {
  if (err instanceof ErreurCalcul) { res.status(err.status).json({ error: err.message }); return }
  throw err
}

const existe = (id: string) => Boolean(db.prepare('SELECT 1 FROM seances WHERE id = ?').get(id))

// Calcul courant et calcul en attente de validation, avec le détail pour les graphiques.
router.get('/seances/:id/resultats', (req, res) => {
  if (!existe(req.params.id)) { res.status(404).json({ error: 'Séance introuvable' }); return }
  res.json({ data: vueResultats(req.params.id) })
})

// Activités Garmin commencées le jour de la séance, proposées pour la lier.
// `seance_liee` : autre séance déjà liée à cette activité, sinon null.
router.get('/seances/:id/activites-garmin', asyncHandler(async (req, res) => {
  const seance = db.prepare('SELECT date FROM seances WHERE id = ?').get(req.params.id) as { date: string } | undefined
  if (!seance) { res.status(404).json({ error: 'Séance introuvable' }); return }
  let activites
  try {
    activites = await listGarminActivities(seance.date)
  } catch (err) {
    res.status(502).json({ error: (err as Error).message }); return
  }
  const liee = db.prepare('SELECT id, nom FROM seances WHERE garmin_activity_id = ? AND id != ?')
  res.json({
    data: activites.map(a => ({ ...a, seance_liee: (liee.get(a.activity_id, req.params.id) as { id: string; nom: string } | undefined) ?? null })),
  })
}))

// Forme du jour de la séance : VFC et sommeil de la nuit, FC au repos, Body Battery, stress.
router.get('/seances/:id/forme', asyncHandler(async (req, res) => {
  const seance = db.prepare('SELECT date FROM seances WHERE id = ?').get(req.params.id) as { date: string } | undefined
  if (!seance) { res.status(404).json({ error: 'Séance introuvable' }); return }
  try {
    res.json({ data: await formeDuJour(seance.date) })
  } catch (err) {
    res.status(502).json({ error: (err as Error).message })
  }
}))

// Recalcul de tout l'historique (séances liées à une activité), séance par séance.
router.post('/seances/recalcul', asyncHandler(async (_req, res) => {
  res.json({ data: await recalculerHistorique() })
}))

router.post('/seances/:id/recalcul', asyncHandler(async (req, res) => {
  try {
    await recalculer(req.params.id)
    res.json({ data: vueResultats(req.params.id) })
  } catch (err) { erreur(res, err) }
}))

router.post('/calculs/valider', (_req, res) => {
  res.json({ data: { validees: validerTout() } })
})

router.post('/calculs/:id/valider', (req, res) => {
  try {
    res.json({ data: vueResultats(validerCalcul(req.params.id)) })
  } catch (err) { erreur(res, err) }
})

// Lecture pour le conseil de classe : ?seance_id=… ou ?from=…&to=…
router.get('/resultats', (req, res) => {
  const q = (k: string) => (typeof req.query[k] === 'string' ? (req.query[k] as string) : undefined)
  res.json({ data: resultatsPourLecture({ seance_id: q('seance_id'), from: q('from'), to: q('to') }) })
})

export default router
