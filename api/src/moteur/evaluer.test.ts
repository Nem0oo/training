import { test } from 'node:test'
import assert from 'node:assert/strict'
import { evaluerSeance, type SeanceAEvaluer } from './evaluer.js'
import { PARAMETRES_COMMUNS_DEFAUT } from './signal.js'
import { REGISTRE, estImplemente, parametresParDefaut } from './registre.js'
import type { GarminActivity } from '../garmin/client.js'

// Activité synthétique d'une heure, un point par seconde : EF à 10 km/h et
// 150 bpm jusqu'à 50 min, puis bloc à 14 km/h et 175 bpm. Montée de 10 m
// sur les 10 premières minutes. Séance programmée : 2 étapes.
const T0 = Date.parse('2026-08-22T06:25:00Z')
function activite(): GarminActivity {
  const n = 3600
  const iso = (s: number) => new Date(T0 + s * 1000).toISOString()
  const bloc = (i: number) => i >= 3000
  return {
    activity_id: '42',
    summary: { duration_seconds: n, start_time: iso(0), end_time: iso(n), total_distance_km: 10.3 },
    series: {
      timestamps: Array.from({ length: n }, (_, i) => iso(i)),
      hr_bpm: Array.from({ length: n }, (_, i) => (bloc(i) ? 175 : i < 120 ? 130 : 150)),
      speed_kmh: Array.from({ length: n }, (_, i) => (bloc(i) ? 14 : 10)),
      distance_km: null,
      altitude_m: Array.from({ length: n }, (_, i) => 100 + Math.min(i, 600) / 60),
      cadence: null,
      power_w: null,
      temperature_c: Array.from({ length: n }, () => 24),
    },
    laps: [
      { start_time: iso(0), duration_s: 3000, trigger: 'time', intensity: 'active', wkt_step_index: 0 },
      { start_time: iso(3000), duration_s: 600, trigger: 'session_end', intensity: 'active', wkt_step_index: 1 },
    ],
  }
}

const ZONES_FC: Record<string, [number, number]> = { Z1: [129, 146], Z2: [147, 163], Z3: [164, 181], Z4: [182, 198], Z5: [198, 215] }

const paramsTests = Object.fromEntries(REGISTRE.filter(estImplemente).map(m => [m.id, parametresParDefaut(m)]))
const base: SeanceAEvaluer = {
  type: 'endurance',
  tags: [],
  phases_prescrites: ['ef', 'bloc'],
  blocs_prescrits: [{ role: 'ef', duree_min: 50, zone_cible: 'Z2' }, { role: 'bloc', duree_min: 10, fc_cible: [170, 180] }],
  duree_prescrite_min: 10,
  nutrition_prevue_g_h: 60,
  nutrition_respectee: true,
  nutrition_realisee_g_h: null,
  parametres_coach: { T1: { delta_max_pct: 110 } },
}
const evaluer = (s: Partial<SeanceAEvaluer> = {}, fcEntreeZ2: number | null = 147) =>
  evaluerSeance(activite(), { ...base, ...s }, { communs: PARAMETRES_COMMUNS_DEFAUT, tests: paramsTests, fcEntreeZ2, zonesFc: ZONES_FC })
const res = (r: ReturnType<typeof evaluer>, id: string) => r.resultats.find(x => x.test_id === id)!

test('endurance : les tests du gabarit, chacun sur la phase de son rôle', () => {
  const r = evaluer()
  assert.deepEqual(r.resultats.map(x => [x.test_id, x.role, x.phase_index, x.statut]), [
    ['T1', 'bloc_ou_entiere', null, 'evalue'],
    ['T2', 'chaque_phase', 1, 'evalue'], ['T2', 'chaque_phase', 2, 'evalue'],
    ['T3', 'partie_ef', null, 'evalue'], ['T4', 'partie_ef', null, 'evalue'], ['T5', 'partie_ef', null, 'non_evaluable'],
    ['T6', 'entiere', null, 'evalue'],
    ['T7', 'chaque_phase', null, 'non_applicable'],
    ['T3', 'chaque_phase', 2, 'evalue'],
    ['T10', 'chaque_groupe', null, 'non_applicable'],
    ['T11', 'chaque_groupe', null, 'non_applicable'],
  ])
  assert.equal(r.decoupage.conforme, true)
  assert.ok(Math.abs(res(r, 'T1').mesures.principal.valeur! - 100) < 1e-9)
  assert.equal(res(r, 'T3').phase.fin_s, 3000)
  assert.equal(res(r, 'T6').mesures.principal.valeur, 0)
})

test('T2 : une ligne par phase à cible FC, chacune sur la cible de son étape', () => {
  const t2 = evaluer().resultats.filter(x => x.test_id === 'T2')
  assert.deepEqual(t2.map(x => [x.phase_index, x.version, x.details.cible]), [
    [1, 3, { zone: 'Z2', fc: [147, 163] }], [2, 3, { fc: [170, 180] }],
  ])
  assert.ok(t2.every(x => x.mesures.principal.valeur! > 99), JSON.stringify(t2.map(x => x.mesures)))
  assert.equal(t2[1].phase.debut_s, 3000) // bloc : toute la phase
})

test('T2 sur toute phase à cible FC (échauffement compris, toute la phase) ; EF ou bloc sans cible : non évaluable ; autre phase sans cible : pas de ligne', () => {
  const a = activite()
  const iso = (s: number) => new Date(T0 + s * 1000).toISOString()
  const lap = (debut: number, duree: number, i: number) => ({ start_time: iso(debut), duration_s: duree, trigger: 'time', intensity: 'active', wkt_step_index: i })
  a.laps = [lap(0, 600, 0), lap(600, 2400, 1), lap(3000, 300, 2), lap(3300, 300, 3)]
  const r = evaluerSeance(a, {
    ...base,
    phases_prescrites: ['echauffement', 'ef', 'bloc', 'retour_calme'],
    blocs_prescrits: [
      { role: 'echauffement', duree_min: 10, zone_cible: 'Z1' }, { role: 'ef', duree_min: 40 },
      { role: 'bloc', duree_min: 5, fc_cible: [170, 180] }, { role: 'retour_calme', duree_min: 5 },
    ],
  }, { communs: PARAMETRES_COMMUNS_DEFAUT, tests: paramsTests, fcEntreeZ2: 147, zonesFc: ZONES_FC })
  const t2 = r.resultats.filter(x => x.test_id === 'T2')
  assert.deepEqual(t2.map(x => [x.phase_index, x.statut]), [[1, 'evalue'], [2, 'non_evaluable'], [3, 'evalue']])
  assert.deepEqual(t2[0].phase, { debut_s: 0, fin_s: 600 })
  assert.equal(t2[0].details.role_phase, 'echauffement')
  assert.match(t2[1].raison!, /aucune cible FC/)
})

test('une cible par phase : allure → T7 et pas T2, FC → T2 et pas T7, sur l\'EF comme sur un bloc', () => {
  const indices = (r: ReturnType<typeof evaluer>, id: string) => r.resultats.filter(x => x.test_id === id).map(x => x.phase_index)
  const blocAllure = evaluer({ blocs_prescrits: [{ role: 'ef', duree_min: 50, zone_cible: 'Z2' }, { role: 'bloc', duree_min: 10, allure_min_s_km: 250, allure_max_s_km: 260 }] })
  assert.deepEqual(indices(blocAllure, 'T2'), [1])
  assert.deepEqual(indices(blocAllure, 'T7'), [2])
  const efAllure = evaluer({ blocs_prescrits: [{ role: 'ef', duree_min: 50, allure_min_s_km: 350, allure_max_s_km: 370 }, { role: 'bloc', duree_min: 10, zone_cible: 'Z3' }] })
  assert.deepEqual(indices(efAllure, 'T2'), [2])
  assert.deepEqual(indices(efAllure, 'T7'), [1])
  // Aucune phase à cible FC : un seul T2, non applicable.
  const toutAllure = evaluer({ blocs_prescrits: [{ role: 'ef', duree_min: 50, allure_min_s_km: 350, allure_max_s_km: 370 }, { role: 'bloc', duree_min: 10, allure_min_s_km: 250, allure_max_s_km: 260 }] })
  const t2 = toutAllure.resultats.filter(x => x.test_id === 'T2')
  assert.deepEqual(t2.map(x => [x.phase_index, x.statut]), [[null, 'non_applicable']])
  assert.match(t2[0].raison!, /cible FC/)
  // T3 sur le bloc quelle que soit sa cible.
  assert.deepEqual(indices(blocAllure, 'T3'), [null, 2])
})

test('T3 sur un bloc : toute la phase, sans décrochage ; la dérive globale du contexte reste celle de l\'EF', () => {
  const r = evaluer()
  const [ef, bloc] = r.resultats.filter(x => x.test_id === 'T3')
  assert.equal(bloc.version, 2)
  assert.deepEqual(bloc.phase, { debut_s: 3000, fin_s: 3600 })
  assert.equal(bloc.details.role_phase, 'bloc')
  assert.equal(bloc.details.detection_decrochage, false)
  assert.equal(bloc.representatif, 'peut_etre_non') // 10 min < 15 min
  assert.deepEqual(r.contexte.derive_globale_pct_h, ef.details.derive_globale_pct_h)
})

test('séance sans bloc prescrit : tests par phase non applicables', () => {
  const r = evaluer({ blocs_prescrits: null })
  for (const id of ['T2', 'T7']) {
    const x = r.resultats.filter(y => y.test_id === id)
    assert.deepEqual(x.map(y => [y.phase_index, y.statut]), [[null, 'non_applicable']], id)
  }
})

test('chaque résultat garde la version du test et la copie des paramètres utilisés (valeurs du coach comprises)', () => {
  const r = evaluer()
  const t1 = res(r, 'T1')
  assert.equal(t1.version, 3)
  assert.deepEqual(t1.parametres.test, { delta_min_pct: 95, delta_max_pct: 110 })
  assert.equal(t1.parametres.communs.lissage_rendement_s, 120)
  assert.equal(t1.parametres.fc_entree_z2, 147)
  assert.deepEqual(res(r, 'T3').parametres.decrochage, { marge_pct: 3, duree_min_s: 300 })
})

test('reprise : aucun test', () => {
  assert.deepEqual(evaluer({ tags: ['reprise'] }).resultats, [])
})

test('phases de la séance absentes alors que la montre a coupé : non évaluable, sauf les tests sur l’activité entière', () => {
  const r = evaluer({ phases_prescrites: null })
  for (const id of ['T1', 'T3', 'T4']) {
    assert.equal(res(r, id).statut, 'non_evaluable', id)
    assert.match(res(r, id).raison!, /phases de la séance non renseignées/)
  }
  assert.equal(res(r, 'T2').statut, 'non_evaluable')
  assert.equal(res(r, 'T6').statut, 'evalue')
})

test('pas de bloc dans la séance : T1 sur la séance entière', () => {
  const a = activite()
  a.laps = [a.laps[0]]
  const r = evaluerSeance(a, { ...base, phases_prescrites: ['ef'], duree_prescrite_min: 60 },
    { communs: PARAMETRES_COMMUNS_DEFAUT, tests: paramsTests, fcEntreeZ2: 147, zonesFc: ZONES_FC })
  assert.ok(Math.abs(res(r, 'T1').mesures.principal.valeur! - 100) < 1e-9)
})

// Fractionné 30/30 programmé : échauffement 10', 6 × (30" bloc à 4'40–4'50, 30"
// récupération), retour au calme 5'. Un point par seconde, un tour par étape.
function trenteTrente(): GarminActivity {
  const bornes = [0, 600]
  for (let k = 0; k < 6; k++) bornes.push(bornes[bornes.length - 1] + 30, bornes[bornes.length - 1] + 60)
  bornes.push(bornes[bornes.length - 1] + 300)
  const n = bornes[bornes.length - 1]
  const iso = (s: number) => new Date(T0 + s * 1000).toISOString()
  const enBloc = (s: number) => s >= 600 && s < 960 && (s - 600) % 60 < 30
  return {
    activity_id: '43',
    summary: { duration_seconds: n, start_time: iso(0), end_time: iso(n), total_distance_km: 4 },
    series: {
      timestamps: Array.from({ length: n }, (_, i) => iso(i)),
      hr_bpm: Array.from({ length: n }, () => 160),
      speed_kmh: Array.from({ length: n }, (_, i) => (enBloc(i) ? 3600 / 285 : 9)),
      distance_km: null,
      altitude_m: Array.from({ length: n }, () => 100),
      cadence: null,
      power_w: null,
      temperature_c: Array.from({ length: n }, () => 18),
    },
    laps: bornes.slice(0, -1).map((d, i) => ({
      start_time: iso(d), duration_s: bornes[i + 1] - d, trigger: 'time', intensity: 'active',
      wkt_step_index: i === 0 ? 0 : i === bornes.length - 2 ? 3 : i % 2 === 1 ? 1 : 2,
    })),
  }
}

test('fractionné 30/30 : un résultat T7 par répétition, repéré par le rang de sa phase, sans récupération', () => {
  const blocs = [
    { role: 'echauffement' as const, duree_min: 10 },
    { role: 'bloc' as const, repetitions: 6, allure_min_s_km: 280, allure_max_s_km: 290, etapes: [{ duree_min: 0.5 }, { role: 'recuperation' as const, duree_min: 0.5 }] },
    { role: 'retour_calme' as const, duree_min: 5 },
  ]
  const roles = ['echauffement', ...Array.from({ length: 6 }, () => ['bloc', 'recuperation']).flat(), 'retour_calme'] as SeanceAEvaluer['phases_prescrites']
  const r = evaluerSeance(trenteTrente(), { ...base, type: 'fractionne', blocs_prescrits: blocs, phases_prescrites: roles, duree_prescrite_min: null },
    { communs: PARAMETRES_COMMUNS_DEFAUT, tests: paramsTests, fcEntreeZ2: 147, zonesFc: ZONES_FC })
  assert.equal(r.decoupage.conforme, true)
  const t7 = r.resultats.filter(x => x.test_id === 'T7')
  assert.deepEqual(t7.map(x => x.phase_index), [2, 4, 6, 8, 10, 12])
  assert.deepEqual(t7.map(x => x.phase), Array.from({ length: 6 }, (_, k) => ({ debut_s: 600 + 60 * k, fin_s: 630 + 60 * k })))
  for (const x of t7) {
    assert.equal(x.statut, 'evalue')
    assert.equal(x.role, 'chaque_phase')
    assert.equal(x.mesures.brut.reussi, true)
    assert.ok(Math.abs(x.mesures.brut.valeur! - 285) < 1, String(x.mesures.brut.valeur))
  }
  // Répétitions de 30 s : T3 ne peut pas être calculé (fenêtre de 2 min au plus), aucune ligne par phase.
  const t3 = r.resultats.filter(x => x.test_id === 'T3')
  assert.deepEqual(t3.map(x => [x.phase_index, x.statut]), [[null, 'non_applicable']])
  assert.match(t3[0].raison!, /trop courtes/)
  assert.deepEqual(r.resultats.filter(x => x.test_id === 'T2').map(x => [x.phase_index, x.statut]), [[null, 'non_applicable']])
  assert.ok(r.resultats.filter(x => !['T2', 'T3', 'T7', 'T10', 'T11'].includes(x.test_id)).every(x => x.phase_index === null))
})

test('T7 : phases différentes des blocs prescrits → un seul résultat non évaluable', () => {
  const r = evaluer({ blocs_prescrits: [{ role: 'ef', duree_min: 50 }, { role: 'bloc', duree_min: 10, allure_min_s_km: 250, allure_max_s_km: 260 }], phases_prescrites: null })
  const t7 = r.resultats.filter(x => x.test_id === 'T7')
  assert.equal(t7.length, 1)
  assert.equal(t7[0].statut, 'non_evaluable')
  assert.equal(t7[0].phase_index, null)
})

test('T7 : bloc à allure dans une séance d\'endurance', () => {
  const r = evaluer({ blocs_prescrits: [{ role: 'ef', duree_min: 50, zone_cible: 'Z2' }, { role: 'bloc', duree_min: 10, allure_min_s_km: 250, allure_max_s_km: 260 }] })
  const t7 = r.resultats.filter(x => x.test_id === 'T7')
  assert.deepEqual(t7.map(x => [x.phase_index, x.statut, x.phase.debut_s]), [[2, 'evalue', 3000]])
  // 14 km/h ≈ 257 s/km : dans la fourchette.
  assert.ok(t7[0].mesures.brut.valeur! > 95, String(t7[0].mesures.brut.valeur))
})

test('détail compact : séries alignées d’environ 500 points, sans NaN', () => {
  const { detail } = evaluer()
  const n = detail.t.length
  assert.ok(n >= 400 && n <= 600, String(n))
  for (const k of ['fc', 'allure_s_km', 'rendement_brut', 'rendement_ajuste', 'altitude'] as const) {
    assert.equal(detail[k].length, n, k)
    assert.ok(detail[k].every(v => v === null || Number.isFinite(v)), k)
  }
  assert.equal(detail.t[0], 0)
  assert.ok(Math.abs(detail.allure_s_km[100]! - 360) < 1)
})

test('valeurs de contexte pour le conseil de classe', () => {
  const { contexte } = evaluer()
  assert.equal(contexte.duree_s, 3600)
  assert.equal(contexte.distance_km, 10.3)
  assert.ok(Math.abs(contexte.allure_moyenne_s_km! - 3600 / 10.3) < 1e-9)
  assert.ok(contexte.fc_moyenne! > 150 && contexte.fc_moyenne! < 155)
  assert.ok(Math.abs(contexte.denivele_positif_m - 10) < 0.5, String(contexte.denivele_positif_m))
  assert.ok(contexte.denivele_negatif_m < 0.5)
  assert.equal(contexte.temperature_moyenne_c, 24)
  assert.ok(contexte.derive_globale_pct_h && Number.isFinite(contexte.derive_globale_pct_h.brut))
})

test('déterministe : deux calculs identiques donnent le même résultat', () => {
  assert.deepEqual(evaluer(), evaluer())
})

test('T1 bloc par bloc quand les phases viennent des blocs prescrits', () => {
  const r = evaluer({ blocs_prescrits: [{ role: 'ef', duree_min: [45, 55] }, { role: 'bloc', duree_min: 10 }], duree_prescrite_min: 60 })
  const t1 = res(r, 'T1')
  assert.equal(t1.version, 3)
  assert.equal(t1.mesures.principal.reussi, true)
  assert.deepEqual((t1.details.blocs as { bloc: number; reussi: boolean }[]).map(b => [b.bloc, b.reussi]), [[0, true], [1, true]])
})

test('T3 par bloc : une phase trop courte pour le calcul n\'a pas de ligne, les autres sont calculées', () => {
  const a = activite()
  const iso = (s: number) => new Date(T0 + s * 1000).toISOString()
  a.laps = [
    { start_time: iso(0), duration_s: 2900, trigger: 'time', intensity: 'active', wkt_step_index: 0 },
    { start_time: iso(2900), duration_s: 100, trigger: 'time', intensity: 'active', wkt_step_index: 1 },
    { start_time: iso(3000), duration_s: 600, trigger: 'session_end', intensity: 'active', wkt_step_index: 2 },
  ]
  const r = evaluerSeance(a, {
    ...base,
    phases_prescrites: ['ef', 'bloc', 'bloc'],
    blocs_prescrits: [{ role: 'ef', duree_min: 48, zone_cible: 'Z2' }, { role: 'bloc', duree_min: 2, zone_cible: 'Z3' }, { role: 'bloc', duree_min: 10, zone_cible: 'Z3' }],
  }, { communs: PARAMETRES_COMMUNS_DEFAUT, tests: paramsTests, fcEntreeZ2: 147, zonesFc: ZONES_FC })
  assert.deepEqual(r.resultats.filter(x => x.test_id === 'T3').map(x => [x.role, x.phase_index]), [['partie_ef', null], ['chaque_phase', 3]])
  // T2 n'a pas de durée minimale : la phase courte garde sa ligne.
  assert.deepEqual(r.resultats.filter(x => x.test_id === 'T2').map(x => x.phase_index), [1, 2, 3])
})

test('T10 sur le 30/30 : un résultat pour la série de 6 répétitions, rang de la première, intervalle de la série', () => {
  const blocs = [
    { role: 'echauffement' as const, duree_min: 10 },
    { role: 'bloc' as const, repetitions: 6, allure_min_s_km: 280, allure_max_s_km: 290, etapes: [{ duree_min: 0.5 }, { role: 'recuperation' as const, duree_min: 0.5 }] },
    { role: 'retour_calme' as const, duree_min: 5 },
  ]
  const roles = ['echauffement', ...Array.from({ length: 6 }, () => ['bloc', 'recuperation']).flat(), 'retour_calme'] as SeanceAEvaluer['phases_prescrites']
  const r = evaluerSeance(trenteTrente(), { ...base, type: 'fractionne', blocs_prescrits: blocs, phases_prescrites: roles, duree_prescrite_min: null },
    { communs: PARAMETRES_COMMUNS_DEFAUT, tests: paramsTests, fcEntreeZ2: 147, zonesFc: ZONES_FC })
  const t10 = r.resultats.filter(x => x.test_id === 'T10')
  assert.equal(t10.length, 1)
  const [g] = t10
  assert.deepEqual([g.role, g.phase_index, g.statut, g.version], ['chaque_groupe', 2, 'evalue', 1])
  assert.deepEqual(g.phase, { debut_s: 600, fin_s: 930 })
  assert.equal(g.details.serie, 1)
  assert.equal(g.details.mode, 'allure')
  assert.deepEqual((g.details.repetitions as { phase_index: number }[]).map(p => p.phase_index), [2, 4, 6, 8, 10, 12])
  assert.ok(Math.abs(g.mesures.brut.valeur!) < 1e-6)
})

// Deux séries : 2 × (5' bloc, 1' récup) puis 2 × (5' bloc, 1' récup), un tour par étape.
test('T10 : deux nœuds de répétitions donnent deux séries, numérotées dans l\'ordre', () => {
  const a = activite()
  const iso = (s: number) => new Date(T0 + s * 1000).toISOString()
  const bornes = [0, 300, 360, 660, 720, 1020, 1080, 1380, 3600]
  const etapes = [0, 1, 0, 1, 2, 3, 2, 3]
  a.laps = etapes.map((e, i) => ({ start_time: iso(bornes[i]), duration_s: bornes[i + 1] - bornes[i], trigger: 'time', intensity: 'active', wkt_step_index: e }))
  const serie = { role: 'bloc' as const, repetitions: 2, etapes: [{ duree_min: 5, zone_cible: 'Z2' }, { role: 'recuperation' as const, duree_min: 1 }] }
  const r = evaluerSeance(a, {
    ...base, type: 'fractionne', blocs_prescrits: [serie, serie],
    phases_prescrites: ['bloc', 'recuperation', 'bloc', 'recuperation', 'bloc', 'recuperation', 'bloc', 'recuperation'],
  }, { communs: PARAMETRES_COMMUNS_DEFAUT, tests: paramsTests, fcEntreeZ2: 147, zonesFc: ZONES_FC })
  const t10 = r.resultats.filter(x => x.test_id === 'T10')
  assert.deepEqual(t10.map(x => [x.phase_index, x.statut, x.details.serie]), [[1, 'evalue', 1], [5, 'evalue', 2]])
  assert.deepEqual(t10.map(x => x.phase), [{ debut_s: 0, fin_s: 660 }, { debut_s: 720, fin_s: 1380 }])
  assert.equal(t10[0].details.mode, 'rendement')
})

test('T10 cas particuliers : sans blocs, sans répétitions, phases non appariées', () => {
  const t10 = (r: ReturnType<typeof evaluer>) => r.resultats.filter(x => x.test_id === 'T10').map(x => [x.phase_index, x.statut, x.raison])
  assert.deepEqual(t10(evaluer({ blocs_prescrits: null })), [[null, 'non_applicable', 'pas de blocs prescrits dans la séance']])
  assert.deepEqual(t10(evaluer()), [[null, 'non_applicable', 'pas de répétitions de bloc dans la séance']])
  const nonAppariees = evaluer({ blocs_prescrits: [{ role: 'bloc', repetitions: 2, etapes: [{ duree_min: 25 }, { role: 'recuperation', duree_min: 5 }] }] })
  const [x] = nonAppariees.resultats.filter(y => y.test_id === 'T10')
  assert.equal(x.statut, 'non_evaluable')
  assert.deepEqual(Object.keys(x.mesures), ['brut', 'ajuste'])
})

test('contexte : points exclus du signal (trop lents ou sans FC) sur le total, pour information', () => {
  const a = activite()
  for (let i = 1000; i < 1030; i++) a.series.speed_kmh![i] = 3   // 20:00/km, plus lent que le seuil
  for (let i = 2000; i < 2010; i++) a.series.hr_bpm![i] = null
  a.series.speed_kmh![2500] = 4.5                                  // 13:20/km, gardé (seuil 15:00/km)
  const { contexte } = evaluerSeance(a, base, { communs: PARAMETRES_COMMUNS_DEFAUT, tests: paramsTests, fcEntreeZ2: 147, zonesFc: ZONES_FC })
  assert.deepEqual(contexte.points, { total: 3600, exclus: 40 })
  assert.deepEqual(evaluer().contexte.points, { total: 3600, exclus: 0 })
})

test('seuil d\'allure par défaut : 15:00/km', () => {
  assert.equal(PARAMETRES_COMMUNS_DEFAUT.allure_max_s_km, 900)
})

// 2 × (8' bloc, 4' récup) puis 2 × (5' bloc, 3' récup), retour au calme 20'.
function deuxSeries() {
  const a = activite()
  const iso = (s: number) => new Date(T0 + s * 1000).toISOString()
  const bornes = [0, 480, 720, 1200, 1440, 1740, 1920, 2220, 2400, 3600]
  const etapes = [0, 1, 0, 1, 2, 3, 2, 3, 4]
  a.laps = etapes.map((e, i) => ({ start_time: iso(bornes[i]), duration_s: bornes[i + 1] - bornes[i], trigger: 'time', intensity: 'active', wkt_step_index: e }))
  return evaluerSeance(a, {
    ...base, type: 'fractionne',
    blocs_prescrits: [
      { role: 'bloc', repetitions: 2, etapes: [{ duree_min: 8, zone_cible: 'Z2' }, { role: 'recuperation', duree_min: 4 }] },
      { role: 'bloc', repetitions: 2, etapes: [{ duree_min: 5, zone_cible: 'Z2' }, { role: 'recuperation', duree_min: 3 }] },
      { role: 'retour_calme', duree_min: 20 },
    ],
    phases_prescrites: ['bloc', 'recuperation', 'bloc', 'recuperation', 'bloc', 'recuperation', 'bloc', 'recuperation', 'retour_calme'],
  }, { communs: PARAMETRES_COMMUNS_DEFAUT, tests: paramsTests, fcEntreeZ2: 147, zonesFc: ZONES_FC })
}

test('T11 : un résultat par série de récupérations, distinct des séries T10 de la même séance', () => {
  const r = deuxSeries()
  const t11 = r.resultats.filter(x => x.test_id === 'T11')
  assert.deepEqual(t11.map(x => [x.role, x.phase_index, x.statut, x.details.serie, x.version]), [
    ['chaque_groupe', 2, 'evalue', 1, 2], ['chaque_groupe', 6, 'evalue', 2, 2],
  ])
  assert.deepEqual(t11.map(x => x.phase), [{ debut_s: 480, fin_s: 1440 }, { debut_s: 1740, fin_s: 2400 }])
  assert.deepEqual(t11.map(x => (x.details.repetitions as { phase_index: number }[]).map(p => p.phase_index)), [[2, 4], [6, 8]])
  assert.ok(Math.abs(t11[0].mesures.principal.valeur!) < 1e-6) // FC constante
  assert.deepEqual(r.resultats.filter(x => x.test_id === 'T10').map(x => x.phase_index), [1, 5])
})

test('T11 sur le 30/30 : récupérations de 30 s, calculé et annoté avec la durée du seuil', () => {
  const blocs = [
    { role: 'echauffement' as const, duree_min: 10 },
    { role: 'bloc' as const, repetitions: 6, allure_min_s_km: 280, allure_max_s_km: 290, etapes: [{ duree_min: 0.5 }, { role: 'recuperation' as const, duree_min: 0.5 }] },
    { role: 'retour_calme' as const, duree_min: 5 },
  ]
  const roles = ['echauffement', ...Array.from({ length: 6 }, () => ['bloc', 'recuperation']).flat(), 'retour_calme'] as SeanceAEvaluer['phases_prescrites']
  const r = evaluerSeance(trenteTrente(), { ...base, type: 'fractionne', blocs_prescrits: blocs, phases_prescrites: roles, duree_prescrite_min: null },
    { communs: PARAMETRES_COMMUNS_DEFAUT, tests: paramsTests, fcEntreeZ2: 147, zonesFc: ZONES_FC })
  assert.deepEqual(r.resultats.filter(x => x.test_id === 'T11').map(x => [x.phase_index, x.statut, x.representatif, x.raison_representatif, x.details.serie]), [
    [3, 'evalue', 'peut_etre_non', 'récupérations de moins de 3 min', 1],
  ])
})

test('T11 cas particuliers : sans blocs, sans répétitions de récupération, phases non appariées', () => {
  const t11 = (r: ReturnType<typeof evaluer>) => r.resultats.filter(x => x.test_id === 'T11').map(x => [x.phase_index, x.statut, x.raison])
  assert.deepEqual(t11(evaluer({ blocs_prescrits: null })), [[null, 'non_applicable', 'pas de blocs prescrits dans la séance']])
  assert.deepEqual(t11(evaluer()), [[null, 'non_applicable', 'pas de répétitions de récupération dans la séance']])
  const nonAppariees = evaluer({ blocs_prescrits: [{ role: 'bloc', repetitions: 2, etapes: [{ duree_min: 25 }, { role: 'recuperation', duree_min: 5 }] }] })
  const [x] = nonAppariees.resultats.filter(y => y.test_id === 'T11')
  assert.equal(x.statut, 'non_evaluable')
  assert.deepEqual(Object.keys(x.mesures), ['principal'])
})
