import { test } from 'node:test'
import assert from 'node:assert/strict'
import { deroulerEtapes, dureeDepuisBlocs, groupesRepetitions, phasesDepuisBlocs, reperesEtapes, validerBlocs, type Bloc } from './blocs.js'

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
  assert.match(validerBlocs([{ role: 'ef' }])!, /duree_min, distance_km ou etapes/)
  assert.match(validerBlocs([{ etapes: [] }])!, /etapes/)
  assert.match(validerBlocs([{ duree_min: 5, libelle: 3 }])!, /libelle/)
  const profond: Bloc[] = [{ etapes: [{ etapes: [{ etapes: [{ etapes: [{ duree_min: 1 }] }] }] }] }]
  assert.match(validerBlocs(profond)!, /imbrication/)
})

test('validation : au plus 200 étapes une fois les répétitions déroulées', () => {
  assert.equal(validerBlocs([{ repetitions: 50, etapes: [{ duree_min: 1 }, { duree_min: 1 }, { duree_min: 1 }, { duree_min: 1 }] }]), null)
  assert.match(validerBlocs([{ repetitions: 50, etapes: [{ duree_min: 1 }, { duree_min: 1 }, { duree_min: 1 }, { duree_min: 1 }, { duree_min: 1 }] }])!, /200 étapes/)
})

// --- Plages et distance ------------------------------------------------------

test('validation : durée et distance en valeur fixe ou en plage [bas, haut]', () => {
  assert.equal(validerBlocs([{ role: 'ef', duree_min: [75, 90] }, { role: 'bloc', distance_km: 3 }, { role: 'retour_calme', distance_km: [1.5, 2] }]), null)
  assert.equal(validerBlocs([{ role: 'bloc', distance_km: 3, duree_min: 15 }]), null)
  assert.match(validerBlocs([{ role: 'ef', duree_min: [90, 75] }])!, /duree_min/)
  assert.match(validerBlocs([{ role: 'ef', duree_min: [0, 10] }])!, /duree_min/)
  assert.match(validerBlocs([{ role: 'ef', duree_min: [10] }])!, /duree_min/)
  assert.match(validerBlocs([{ role: 'bloc', distance_km: 0 }])!, /distance_km/)
  assert.match(validerBlocs([{ role: 'bloc', distance_km: [3, 'x'] }])!, /distance_km/)
})

test('durée : une plage compte pour son milieu ; inconnue si une étape n’a qu’une distance', () => {
  assert.equal(dureeDepuisBlocs([{ role: 'ef', duree_min: [75, 90] }, { role: 'bloc', duree_min: 15 }]), 97.5)
  assert.equal(dureeDepuisBlocs([{ role: 'ef', duree_min: 60 }, { role: 'bloc', distance_km: 3 }]), null)
  assert.equal(dureeDepuisBlocs([{ role: 'bloc', distance_km: 3, duree_min: 15 }]), 15)
})

test('étapes déroulées : bloc de premier niveau, rôle hérité, prescriptions en plages', () => {
  const blocs: Bloc[] = [
    { role: 'echauffement', duree_min: 10 },
    { role: 'bloc', repetitions: 2, etapes: [{ distance_km: 1 }, { duree_min: 2, role: 'recuperation' }] },
  ]
  assert.deepEqual(deroulerEtapes(blocs), [
    { bloc: 0, role: 'echauffement', duree_min: [10, 10] },
    { bloc: 1, role: 'bloc', distance_km: [1, 1] },
    { bloc: 1, role: 'recuperation', duree_min: [2, 2] },
    { bloc: 1, role: 'bloc', distance_km: [1, 1] },
    { bloc: 1, role: 'recuperation', duree_min: [2, 2] },
  ])
  assert.deepEqual(deroulerEtapes([{ role: 'ef', duree_min: [75, 90], distance_km: 12 }]), [
    { bloc: 0, role: 'ef', duree_min: [75, 90], distance_km: [12, 12] },
  ])
})

test('validation : cible FC en zone ou en plage de bpm', () => {
  assert.equal(validerBlocs([{ role: 'bloc', duree_min: 15, fc_cible: [165, 175] }]), null)
  assert.match(validerBlocs([{ role: 'bloc', duree_min: 15, fc_cible: [175, 165] }])!, /fc_cible/)
  assert.match(validerBlocs([{ role: 'bloc', duree_min: 15, fc_cible: 170 }])!, /fc_cible/)
  assert.equal(validerBlocs([{ role: 'ef', duree_min: 80, fc_cible: [0, 163] }]), null)
  assert.match(validerBlocs([{ role: 'ef', duree_min: 80, fc_cible: [0, 0] }])!, /fc_cible/)
  assert.match(validerBlocs([{ role: 'ef', duree_min: 80, fc_cible: [-5, 163] }])!, /fc_cible/)
  assert.match(validerBlocs([{ role: 'bloc', duree_min: 15, fc_cible: [165, 175], zone_cible: 'Z3' }])!, /zone_cible ou fc_cible/)
})

test('validation : fourchette d\'allure 150–900 s/km, les deux bornes ou aucune', () => {
  assert.equal(validerBlocs([{ role: 'bloc', distance_km: 3, allure_min_s_km: 295, allure_max_s_km: 305 }]), null)
  assert.equal(validerBlocs([{ role: 'bloc', distance_km: 3, allure_min_s_km: 300, allure_max_s_km: 300 }]), null)
  for (const b of [
    { allure_min_s_km: 295 },
    { allure_max_s_km: 305 },
    { allure_min_s_km: 305, allure_max_s_km: 295 },
    { allure_min_s_km: 140, allure_max_s_km: 305 },
    { allure_min_s_km: 295, allure_max_s_km: 901 },
    { allure_min_s_km: '4:55', allure_max_s_km: 305 },
  ]) assert.match(validerBlocs([{ role: 'bloc', distance_km: 3, ...b }]) ?? 'accepté', /allure_min_s_km/, JSON.stringify(b))
})

test('validation : une étape vise une FC ou une allure, pas les deux (cible héritée comprise)', () => {
  const allure = { allure_min_s_km: 295, allure_max_s_km: 305 }
  assert.match(validerBlocs([{ role: 'bloc', duree_min: 15, zone_cible: 'Z3', ...allure }])!, /FC ou une allure/)
  assert.match(validerBlocs([{ role: 'bloc', duree_min: 15, fc_cible: [165, 175], ...allure }])!, /FC ou une allure/)
  assert.match(validerBlocs([{ role: 'bloc', ...allure, etapes: [{ duree_min: 1, zone_cible: 'Z4' }] }])!, /FC ou une allure/)
  // Une étape qui a son propre rôle n'hérite pas de l'allure : elle peut viser une FC.
  assert.equal(validerBlocs([{ role: 'bloc', ...allure, etapes: [{ duree_min: 1 }, { role: 'recuperation', duree_min: 1, zone_cible: 'Z1' }] }]), null)
})

test('étapes déroulées : cibles FC et allure, allure héritée sauf par une étape qui a son propre rôle', () => {
  assert.deepEqual(deroulerEtapes([
    { role: 'ef', duree_min: 40, zone_cible: 'Z2' },
    { role: 'bloc', distance_km: 3, fc_cible: [165, 175] },
    { role: 'bloc', repetitions: 2, allure_min_s_km: 280, allure_max_s_km: 290, etapes: [{ duree_min: 0.5 }, { role: 'recuperation', duree_min: 0.5 }] },
  ]), [
    { bloc: 0, role: 'ef', duree_min: [40, 40], zone_cible: 'Z2' },
    { bloc: 1, role: 'bloc', distance_km: [3, 3], fc_cible: [165, 175] },
    { bloc: 2, role: 'bloc', duree_min: [0.5, 0.5], allure_s_km: [280, 290] },
    { bloc: 2, role: 'recuperation', duree_min: [0.5, 0.5] },
    { bloc: 2, role: 'bloc', duree_min: [0.5, 0.5], allure_s_km: [280, 290] },
    { bloc: 2, role: 'recuperation', duree_min: [0.5, 0.5] },
  ])
})

test('repères des étapes : nœud de la définition (même à chaque répétition) et rang de l\'occurrence', () => {
  assert.deepEqual(reperesEtapes([
    { role: 'echauffement', duree_min: 15 },
    { role: 'bloc', repetitions: 2, etapes: [{ duree_min: 15 }, { role: 'recuperation', duree_min: 2 }] },
  ]), [
    { noeud: '0', occurrence: 1 },
    { noeud: '1.0', occurrence: 1 }, { noeud: '1.1', occurrence: 1 },
    { noeud: '1.0', occurrence: 2 }, { noeud: '1.1', occurrence: 2 },
  ])
})

test('groupes de répétitions : étapes d\'un même nœud et des rôles demandés, 2 au moins, rangs dans l\'ordre', () => {
  // Bloc répété : un groupe des étapes « bloc », sans les récupérations.
  assert.deepEqual(groupesRepetitions([
    { role: 'echauffement', duree_min: 15, repetitions: 1 },
    { role: 'bloc', repetitions: 2, etapes: [{ duree_min: 15 }, { role: 'recuperation', duree_min: 2 }] },
  ], ['bloc']), [[1, 3]])
  // Deux nœuds différents : deux groupes.
  const deuxSeries = [
    { role: 'bloc' as const, repetitions: 2, etapes: [{ duree_min: 5 }, { role: 'recuperation' as const, duree_min: 1 }] },
    { role: 'bloc' as const, repetitions: 3, etapes: [{ duree_min: 3 }, { role: 'recuperation' as const, duree_min: 1 }] },
  ]
  assert.deepEqual(groupesRepetitions(deuxSeries, ['bloc']), [[0, 2], [4, 6, 8]])
  // Répétitions imbriquées 3 × [4 × 30 s] : un groupe de 12, dans l'ordre.
  const imbrique = [{ role: 'bloc' as const, repetitions: 3, etapes: [
    { repetitions: 4, etapes: [{ duree_min: 0.5 }, { role: 'recuperation' as const, duree_min: 0.5 }] },
    { role: 'recuperation' as const, duree_min: 3 },
  ] }]
  const [g] = groupesRepetitions(imbrique, ['bloc'])
  assert.equal(g.length, 12)
  assert.deepEqual(g, [...g].sort((a, b) => a - b))
  // Une étape seule, ou des accélérations d'échauffement, ne font pas de groupe « bloc ».
  assert.deepEqual(groupesRepetitions([{ role: 'bloc', duree_min: 20 }, { role: 'echauffement', repetitions: 3, duree_min: 0.3 }], ['bloc']), [])
})

test('dernière récupération sautée : la dernière répétition n\'a pas sa récupération finale', () => {
  const blocs: Bloc[] = [
    { role: 'echauffement', duree_min: 20 },
    { role: 'bloc', repetitions: 3, sans_derniere_recuperation: true, etapes: [{ duree_min: 4 }, { role: 'recuperation', duree_min: 2 }] },
    { role: 'retour_calme', duree_min: 10 },
  ]
  assert.deepEqual(phasesDepuisBlocs(blocs), ['echauffement', 'bloc', 'recuperation', 'bloc', 'recuperation', 'bloc', 'retour_calme'])
  assert.equal(dureeDepuisBlocs(blocs), 20 + 3 * 4 + 2 * 2 + 10)
  assert.deepEqual(reperesEtapes(blocs).map(r => r.noeud), ['0', '1.0', '1.1', '1.0', '1.1', '1.0', '2'])
  assert.deepEqual(groupesRepetitions(blocs, ['bloc']), [[1, 3, 5]])
  assert.equal(validerBlocs(blocs), null)
})

test('dernière récupération sautée : bloc répété (2 au moins) finissant par une étape de rôle recuperation', () => {
  const rep = { role: 'recuperation' as const, duree_min: 2 }
  assert.match(validerBlocs([{ role: 'bloc', sans_derniere_recuperation: true, etapes: [{ duree_min: 4 }, rep] }]) ?? '', /sans_derniere_recuperation/)
  assert.match(validerBlocs([{ role: 'bloc', repetitions: 1, sans_derniere_recuperation: true, etapes: [{ duree_min: 4 }, rep] }]) ?? '', /sans_derniere_recuperation/)
  assert.match(validerBlocs([{ role: 'bloc', repetitions: 3, sans_derniere_recuperation: true, duree_min: 4 }]) ?? '', /sans_derniere_recuperation/)
  assert.match(validerBlocs([{ role: 'bloc', repetitions: 3, sans_derniere_recuperation: true, etapes: [rep, { duree_min: 4 }] }]) ?? '', /sans_derniere_recuperation/)
  assert.match(validerBlocs([{ role: 'recuperation', repetitions: 3, sans_derniere_recuperation: true, etapes: [{ duree_min: 4 }, { duree_min: 2 }] }]) ?? '', /sans_derniere_recuperation/)
  assert.match(validerBlocs([{ role: 'bloc', repetitions: 3, sans_derniere_recuperation: 'oui', etapes: [{ duree_min: 4 }, rep] }] as unknown) ?? '', /sans_derniere_recuperation/)
  assert.equal(validerBlocs([{ role: 'bloc', repetitions: 3, sans_derniere_recuperation: false, etapes: [{ duree_min: 4 }, rep] }]), null)
})

test('groupes de récupérations : mêmes nœuds que les répétitions, rôle recuperation, distincts des groupes de bloc', () => {
  const serie: Bloc[] = [
    { role: 'echauffement', duree_min: 15 },
    { role: 'bloc', repetitions: 3, etapes: [{ duree_min: 4 }, { role: 'recuperation', duree_min: 3 }] },
    { role: 'bloc', repetitions: 2, etapes: [{ duree_min: 5 }, { role: 'recuperation', duree_min: 2 }] },
    { role: 'retour_calme', duree_min: 10 },
  ]
  assert.deepEqual(groupesRepetitions(serie, ['recuperation']), [[2, 4, 6], [8, 10]])
  assert.deepEqual(groupesRepetitions(serie, ['bloc']), [[1, 3, 5], [7, 9]])
  // Sans la dernière récupération : un groupe de 2 récupérations, puis rien pour 2 × (5', 2') réduit à 1.
  const saute: Bloc[] = [
    { role: 'bloc', repetitions: 3, sans_derniere_recuperation: true, etapes: [{ duree_min: 4 }, { role: 'recuperation', duree_min: 3 }] },
    { role: 'bloc', repetitions: 2, sans_derniere_recuperation: true, etapes: [{ duree_min: 5 }, { role: 'recuperation', duree_min: 2 }] },
  ]
  assert.deepEqual(groupesRepetitions(saute, ['recuperation']), [[1, 3]])
})
