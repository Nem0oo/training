import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dureeDepuisBlocs, phasesDepuisBlocs, validerBlocs, type Bloc } from './blocs.js'

// Échauffement 15' EF puis 3 × (20" rapide, 40" lent), bloc 20' Z3, retour au calme 10'.
const SEANCE: Bloc[] = [
  {
    role: 'echauffement',
    etapes: [
      { duree_min: 15, zone_cible: 'Z1' },
      { repetitions: 3, etapes: [{ duree_min: 20 / 60, libelle: 'rapide' }, { duree_min: 40 / 60, libelle: 'lent' }] },
    ],
  },
  { role: 'bloc', duree_min: 20, zone_cible: 'Z3' },
  { role: 'retour_calme', duree_min: 10, zone_cible: 'Z1' },
]

test('phases : une par étape de la montre, rôle hérité du bloc', () => {
  assert.deepEqual(phasesDepuisBlocs(SEANCE), [
    'echauffement', 'echauffement', 'echauffement', 'echauffement', 'echauffement', 'echauffement', 'echauffement',
    'bloc', 'retour_calme',
  ])
})

test('phases : une sous-étape peut avoir son propre rôle (récupérations d’un fractionné)', () => {
  const fractionne: Bloc[] = [
    { role: 'echauffement', duree_min: 20 },
    { role: 'bloc', repetitions: 2, etapes: [{ duree_min: 4 }, { duree_min: 2, role: 'recuperation' }] },
  ]
  assert.deepEqual(phasesDepuisBlocs(fractionne), ['echauffement', 'bloc', 'recuperation', 'bloc', 'recuperation'])
})

test('phases : un bloc simple répété donne une phase par répétition', () => {
  assert.deepEqual(phasesDepuisBlocs([{ role: 'bloc', duree_min: 5, repetitions: 3 }]), ['bloc', 'bloc', 'bloc'])
})

test('phases : aucune si une étape n’a pas de rôle (anciens blocs) ou sans blocs', () => {
  assert.equal(phasesDepuisBlocs([{ zone_cible: 'Z3', duree_min: 20 }, { zone_cible: 'Z1', duree_min: 25 }]), null)
  assert.equal(phasesDepuisBlocs([{ role: 'ef', duree_min: 20 }, { duree_min: 5 }]), null)
  assert.equal(phasesDepuisBlocs([]), null)
  assert.equal(phasesDepuisBlocs(null), null)
})

test('durée : somme des étapes, répétitions comprises ; inconnue si une durée manque', () => {
  assert.equal(dureeDepuisBlocs(SEANCE), 48)
  assert.equal(dureeDepuisBlocs([{ role: 'bloc', duree_min: 5, repetitions: 3 }]), 15)
  assert.equal(dureeDepuisBlocs([{ role: 'ef', duree_min: 20 }, { role: 'bloc', etapes: [{ libelle: 'au feeling' }] }]), null)
  assert.equal(dureeDepuisBlocs(null), null)
})

test('validation : nouveaux et anciens blocs acceptés', () => {
  assert.equal(validerBlocs(SEANCE), null)
  assert.equal(validerBlocs([{ zone_cible: 'Z1', duree_min: 30, repetitions: 2 }]), null)
  assert.equal(validerBlocs(null), null)
})

test('validation : erreurs explicites', () => {
  assert.match(validerBlocs('x')!, /tableau/)
  assert.match(validerBlocs([{ role: 'sprint', duree_min: 5 }])!, /role invalide/)
  assert.match(validerBlocs([{ zone_cible: 'Z9', duree_min: 5 }])!, /zone_cible invalide/)
  assert.match(validerBlocs([{ duree_min: 0 }])!, /duree_min/)
  assert.match(validerBlocs([{ duree_min: 5, repetitions: 1.5 }])!, /repetitions/)
  assert.match(validerBlocs([{ duree_min: 5, repetitions: 51 }])!, /repetitions/)
  assert.match(validerBlocs([{ role: 'ef' }])!, /duree_min ou etapes/)
  assert.match(validerBlocs([{ etapes: [] }])!, /etapes/)
  assert.match(validerBlocs([{ duree_min: 5, libelle: 3 }])!, /libelle/)
  const profond: Bloc[] = [{ etapes: [{ etapes: [{ etapes: [{ etapes: [{ duree_min: 1 }] }] }] }] }]
  assert.match(validerBlocs(profond)!, /imbrication/)
})

test('validation : au plus 200 étapes une fois les répétitions déroulées', () => {
  assert.equal(validerBlocs([{ repetitions: 50, etapes: [{ duree_min: 1 }, { duree_min: 1 }, { duree_min: 1 }, { duree_min: 1 }] }]), null)
  assert.match(validerBlocs([{ repetitions: 50, etapes: [{ duree_min: 1 }, { duree_min: 1 }, { duree_min: 1 }, { duree_min: 1 }, { duree_min: 1 }] }])!, /200 étapes/)
})
