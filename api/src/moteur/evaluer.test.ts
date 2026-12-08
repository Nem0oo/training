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
  assert.deepEqual(r.resultats.map(x => [x.test_id, x.role, x.statut]), [
    ['T1', 'bloc_ou_entiere', 'evalue'], ['T2', 'entiere', 'evalue'], ['T3', 'partie_ef', 'evalue'],
    ['T4', 'partie_ef', 'evalue'], ['T6', 'entiere', 'evalue'],
  ])
  assert.equal(r.decoupage.conforme, true)
  assert.ok(Math.abs(res(r, 'T1').mesures.principal.valeur! - 100) < 1e-9)
  assert.equal(res(r, 'T3').phase.fin_s, 3000)
  assert.equal(res(r, 'T6').mesures.principal.valeur, 0)
})

test('T2 : FC jugée bloc par bloc sur la cible de chaque bloc', () => {
  const t2 = res(evaluer(), 'T2')
  const blocs = t2.details.blocs as { bloc: number; statut: string; dans_pct: number }[]
  assert.deepEqual(blocs.map(b => [b.bloc, b.statut]), [[0, 'evalue'], [1, 'evalue']])
  assert.ok(blocs.every(b => b.dans_pct > 99), JSON.stringify(blocs))
  assert.equal(t2.version, 2)
})

test('chaque résultat garde la version du test et la copie des paramètres utilisés (valeurs du coach comprises)', () => {
  const r = evaluer()
  const t1 = res(r, 'T1')
  assert.equal(t1.version, 2)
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
  assert.equal(t1.version, 2)
  assert.equal(t1.mesures.principal.reussi, true)
  assert.deepEqual((t1.details.blocs as { bloc: number; reussi: boolean }[]).map(b => [b.bloc, b.reussi]), [[0, true], [1, true]])
})
