import { Router } from 'express'
import { ErreurParametre, listerParametres, modifierParametre, remettreParDefaut } from '../lib/parametres.js'

// Paramètres des tests de séance. Une modification ne touche à aucun résultat
// déjà calculé : chaque résultat garde la copie des paramètres utilisés.
const router = Router()

function repondre(res: import('express').Response, action: () => void) {
  try {
    action()
    res.json({ data: listerParametres() })
  } catch (err) {
    if (err instanceof ErreurParametre) { res.status(err.status).json({ error: err.message }); return }
    throw err
  }
}

router.get('/', (_req, res) => {
  res.json({ data: listerParametres() })
})

router.put('/:groupe/:cle', (req, res) => {
  repondre(res, () => modifierParametre(req.params.groupe, req.params.cle, req.body?.valeur))
})

router.post('/:groupe/:cle/defaut', (req, res) => {
  repondre(res, () => remettreParDefaut(req.params.groupe, req.params.cle))
})

export default router
