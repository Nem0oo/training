import { test } from 'node:test'
import assert from 'node:assert/strict'
import { decouper, phasePourRole } from './phases.js'
import { gabarit, TYPES_SEANCE } from './gabarits.js'
import { REGISTRE } from './registre.js'
import { dureeIntervalle } from './fenetre.js'
import type { GarminLap } from '../garmin/client.js'

const T0 = '2026-08-22T06:25:00Z'
const a = (s: number) => new Date(Date.parse(T0) + s * 1000).toISOString()
const lap = (debut: number, duree: number, o: Partial<GarminLap> = {}): GarminLap =>
  ({ start_time: a(debut), duration_s: duree, trigger: 'distance', intensity: 'active', wkt_step_index: null, ...o })

// SL 14 km EF + 3 km allure cible, séance programmée : 3 étapes, des tours
// automatiques au km dans chacune.
const SL_PROGRAMMEE = [
  lap(0, 400, { wkt_step_index: 0 }), lap(400, 400, { wkt_step_index: 0 }), lap(800, 4200, { wkt_step_index: 0 }),
  lap(5000, 300, { wkt_step_index: 1 }), lap(5300, 480, { wkt_step_index: 1 }),
  lap(5780, 600, { wkt_step_index: 2, trigger: 'session_end' }),
]

test('séance programmée : une phase par étape, les tours automatiques dans une étape ne coupent pas', () => {
  const d = decouper(SL_PROGRAMMEE, T0, 6380, ['ef', 'bloc', 'retour_calme'])
  assert.equal(d.conforme, true)
  assert.deepEqual(d.phases, [
    { debut_s: 0, fin_s: 5000, role: 'ef' },
    { debut_s: 5000, fin_s: 5780, role: 'bloc' },
    { debut_s: 5780, fin_s: 6380, role: 'retour_calme' },
  ])
})

test('répétitions : la même étape répétée redonne une phase à chaque passage', () => {
  const laps = [
    lap(0, 900, { wkt_step_index: 0 }),
    lap(900, 240, { wkt_step_index: 1 }), lap(1140, 120, { wkt_step_index: 2 }),
    lap(1260, 240, { wkt_step_index: 1 }), lap(1500, 120, { wkt_step_index: 2 }),
    lap(1620, 600, { wkt_step_index: 3 }),
  ]
  const d = decouper(laps, T0, 2220, ['echauffement', 'bloc', 'recuperation', 'bloc', 'recuperation', 'retour_calme'])
  assert.equal(d.conforme, true)
  assert.deepEqual(d.phases.map(p => [p.debut_s, p.role]), [
    [0, 'echauffement'], [900, 'bloc'], [1140, 'recuperation'], [1260, 'bloc'], [1500, 'recuperation'], [1620, 'retour_calme'],
  ])
})

test('bornes = cumul des durées de tour depuis le début du premier : une récup de 180 s reste de 180 s', () => {
  // Séance du 16 juin : heures de début du FIT à la seconde (tronquées), durées à la milliseconde.
  const laps = [
    lap(0, 899.6, { wkt_step_index: 0 }),
    lap(899, 180, { wkt_step_index: 1 }),
    lap(1079, 20.4, { wkt_step_index: 2 }),
    lap(1100, 300, { wkt_step_index: 3 }),
  ]
  const d = decouper(laps, T0, 1400, ['echauffement', 'recuperation', 'bloc', 'retour_calme'])
  assert.deepEqual(d.phases.map(p => [p.debut_s, p.fin_s]), [[0, 899.6], [899.6, 1079.6], [1079.6, 1100], [1100, 1400]])
  // 1079,6 − 899,6 vaut 179,9999999999999 en virgule flottante : la durée est arrondie à la milliseconde.
  assert.equal(dureeIntervalle(d.phases[1]), 180)
})

test('tour sans durée : le tour suivant reprend son heure de début', () => {
  const laps = [
    lap(0, 600.4, { wkt_step_index: 0 }),
    lap(600, 0, { wkt_step_index: 1, duration_s: null }),
    lap(900, 100.5, { wkt_step_index: 2 }),
    lap(1000, 200, { wkt_step_index: 3 }),
  ]
  const d = decouper(laps, T0, 1200, ['echauffement', 'bloc', 'recuperation', 'retour_calme'])
  assert.deepEqual(d.phases.map(p => p.debut_s), [0, 600.4, 900, 1000.5])
})

test('sans séance programmée : seul un appui manuel coupe (la coupure est à la fin du tour appuyé)', () => {
  const laps = [
    lap(0, 1000), lap(1000, 3000, { trigger: 'manual' }),
    lap(4000, 500), lap(4500, 400, { trigger: 'manual' }),
    lap(4900, 300, { trigger: 'session_end' }),
  ]
  const d = decouper(laps, T0, 5200, ['ef', 'bloc', 'retour_calme'])
  assert.deepEqual(d.phases.map(p => [p.debut_s, p.fin_s, p.role]), [[0, 4000, 'ef'], [4000, 4900, 'bloc'], [4900, 5200, 'retour_calme']])
})

test('tours automatiques seuls : une seule phase, l’activité entière', () => {
  const d = decouper([lap(0, 300), lap(300, 300), lap(600, 200)], T0, 800, ['ef'])
  assert.equal(d.conforme, true)
  assert.deepEqual(d.phases, [{ debut_s: 0, fin_s: 800, role: 'ef' }])
  assert.deepEqual(decouper([], T0, 800, null).phases, [{ debut_s: 0, fin_s: 800, role: null }])
})

test('une seule phase de plus que la séance, à la fin : rattachée à la précédente', () => {
  const d = decouper(SL_PROGRAMMEE, T0, 6380, ['ef', 'bloc'])
  assert.equal(d.conforme, true)
  assert.deepEqual(d.phases, [
    { debut_s: 0, fin_s: 5000, role: 'ef' },
    { debut_s: 5000, fin_s: 6380, role: 'bloc' },
  ])
  // Séance programmée de 50 min arrêtée 1 s après le passage à l'étape suivante.
  const reprise = decouper([lap(0, 3000, { wkt_step_index: 0 }), lap(3000, 1, { wkt_step_index: 1 })], T0, 3001, ['ef'])
  assert.equal(reprise.conforme, true)
  assert.deepEqual(reprise.phases, [{ debut_s: 0, fin_s: 3001, role: 'ef' }])
})

test('nombre de phases différent de la séance (plus d’une en trop, ou en moins) : rôles inconnus, raison donnée', () => {
  const d = decouper(SL_PROGRAMMEE, T0, 6380, ['ef'])
  assert.equal(d.conforme, false)
  assert.match(d.raison!, /3 phases .* 1 prévues/)
  assert.ok(d.phases.every(p => p.role === null))
  const moins = decouper(SL_PROGRAMMEE, T0, 6380, ['ef', 'bloc', 'recuperation', 'retour_calme'])
  assert.equal(moins.conforme, false)
  assert.match(moins.raison!, /3 phases .* 4 prévues/)
  const sans = decouper(SL_PROGRAMMEE, T0, 6380, null)
  assert.equal(sans.conforme, false)
  assert.match(sans.raison!, /phases de la séance non renseignées/)
})

test('rôles des tests : partie EF, bloc, entière, bloc ou entière', () => {
  const d = decouper(SL_PROGRAMMEE, T0, 6380, ['ef', 'bloc', 'retour_calme'])
  assert.deepEqual(phasePourRole(d, 'partie_ef', 6380), { intervalle: { debut_s: 0, fin_s: 5000 } })
  assert.deepEqual(phasePourRole(d, 'bloc', 6380), { intervalle: { debut_s: 5000, fin_s: 5780 } })
  assert.deepEqual(phasePourRole(d, 'entiere', 6380), { intervalle: { debut_s: 0, fin_s: 6380 } })
  assert.deepEqual(phasePourRole(d, 'bloc_ou_entiere', 6380), { intervalle: { debut_s: 5000, fin_s: 5780 } })
})

test('plusieurs blocs : le rôle « bloc » va du début du premier à la fin du dernier', () => {
  const d = { conforme: true, phases: [
    { debut_s: 0, fin_s: 900, role: 'echauffement' as const },
    { debut_s: 900, fin_s: 1140, role: 'bloc' as const }, { debut_s: 1140, fin_s: 1260, role: 'recuperation' as const },
    { debut_s: 1260, fin_s: 1500, role: 'bloc' as const }, { debut_s: 1500, fin_s: 2100, role: 'retour_calme' as const },
  ] }
  assert.deepEqual(phasePourRole(d, 'bloc', 2100).intervalle, { debut_s: 900, fin_s: 1500 })
  assert.deepEqual(phasePourRole(d, 'partie_ef', 2100).intervalle, { debut_s: 0, fin_s: 900 })
})

test('sans bloc : partie EF = activité entière, bloc absent, bloc ou entière = entière', () => {
  const d = decouper([], T0, 3600, ['ef'])
  assert.deepEqual(phasePourRole(d, 'partie_ef', 3600).intervalle, { debut_s: 0, fin_s: 3600 })
  const bloc = phasePourRole(d, 'bloc', 3600)
  assert.equal(bloc.intervalle, null)
  assert.equal(bloc.absente, true)
  assert.deepEqual(phasePourRole(d, 'bloc_ou_entiere', 3600).intervalle, { debut_s: 0, fin_s: 3600 })
})

test('rôles inconnus : seule « entière » reste calculable ; une phase unique sans séance vaut activité entière', () => {
  const d = decouper(SL_PROGRAMMEE, T0, 6380, null)
  assert.deepEqual(phasePourRole(d, 'entiere', 6380).intervalle, { debut_s: 0, fin_s: 6380 })
  for (const r of ['partie_ef', 'bloc', 'bloc_ou_entiere'] as const) {
    const p = phasePourRole(d, r, 6380)
    assert.equal(p.intervalle, null, r)
    assert.match(p.raison!, /phases de la séance non renseignées/)
  }
  const unique = decouper([lap(0, 3600)], T0, 3600, null)
  assert.deepEqual(phasePourRole(unique, 'partie_ef', 3600).intervalle, { debut_s: 0, fin_s: 3600 })
  assert.equal(phasePourRole(unique, 'bloc', 3600).absente, true)
})

test('gabarits : chaque type a ses tests et leur rôle ; « reprise » n’a aucun test', () => {
  assert.deepEqual([...TYPES_SEANCE], ['endurance', 'fractionne', 'cotes', 'recuperation', 'competition', 'autre'])
  const T2 = { test: 'T2', role: 'chaque_phase', cible: 'fc', roles_sans_cible: ['ef', 'bloc'] }
  const T7 = { test: 'T7', role: 'chaque_phase', cible: 'allure' }
  const T3_BLOCS = { test: 'T3', role: 'chaque_phase', roles_phase: ['bloc'] }
  const T10 = { test: 'T10', role: 'chaque_groupe', roles_phase: ['bloc'] }
  const T11 = { test: 'T11', role: 'chaque_groupe', roles_phase: ['recuperation'] }
  assert.deepEqual(gabarit('endurance', []), [
    { test: 'T1', role: 'bloc_ou_entiere' }, T2, { test: 'T3', role: 'partie_ef' },
    { test: 'T4', role: 'partie_ef' }, { test: 'T5', role: 'partie_ef' }, { test: 'T6', role: 'entiere' }, T7, T3_BLOCS, T10, T11,
  ])
  // Un test réalisable sur la séance est gardé : le coach juge de son intérêt.
  assert.deepEqual(gabarit('competition', []), [{ test: 'T1', role: 'bloc_ou_entiere' }, T2, { test: 'T6', role: 'entiere' }, T7, T3_BLOCS, T10, T11])
  for (const t of ['fractionne', 'cotes', 'recuperation', 'autre'] as const) {
    assert.deepEqual(gabarit(t, []), [{ test: 'T1', role: 'bloc_ou_entiere' }, T2, T7, T3_BLOCS, T10, T11], t)
  }
  for (const t of TYPES_SEANCE) assert.deepEqual(gabarit(t, ['reprise']), [], t)
  assert.deepEqual(gabarit('endurance', ['Reprise']), [])
  const ids = new Set(REGISTRE.map(t => t.id))
  for (const t of TYPES_SEANCE) for (const g of gabarit(t, [])) assert.ok(ids.has(g.test), g.test)
})
