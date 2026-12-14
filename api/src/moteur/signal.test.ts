import { test } from 'node:test'
import assert from 'node:assert/strict'
import { normaliser, rollMean, minetti, theilSen, signalCommun, contactLisse, PARAMETRES_COMMUNS_DEFAUT, type Entree } from './signal.js'
import { fenetreAnalysee } from './fenetre.js'
import { derive, PARAMETRES_DECROCHAGE_DEFAUT } from './derive.js'
import type { GarminActivity } from '../garmin/client.js'

const P = PARAMETRES_COMMUNS_DEFAUT

test('normaliser : secondes depuis le début, vitesse en m/s, distance de la montre, valeurs manquantes à null', () => {
  const activity = {
    activity_id: '1',
    summary: { duration_seconds: 6, start_time: '2026-11-02T07:00:00Z', end_time: '2026-11-02T07:00:06Z', total_distance_km: 0.02 },
    series: {
      timestamps: ['2026-11-02T07:00:00Z', '2026-11-02T07:00:01Z', '2026-11-02T07:00:06Z'],
      hr_bpm: [120, null, 130], speed_kmh: [10.8, 9, null], altitude_m: [100, 100.5, 101],
      temperature_c: null, distance_km: [0, 0.003, null], cadence: null, power_w: null,
    },
    laps: [],
  } as GarminActivity
  assert.deepEqual(normaliser(activity), {
    t: [0, 1, 6], hr: [120, null, 130], spd: [3, 2.5, null], alt: [100, 100.5, 101], temp: [null, null, null], dist: [0, 0.003, null], duree_s: 6,
  })
})

test('normaliser : contact au sol en ms, valeurs manquantes à null ; série nulle ou clé absente sans erreur', () => {
  const activity = (ground_contact_ms?: (number | null)[] | null) => ({
    activity_id: '1',
    summary: { duration_seconds: 2, start_time: '2026-11-02T07:00:00Z', end_time: '2026-11-02T07:00:02Z', total_distance_km: 0 },
    series: {
      timestamps: ['2026-11-02T07:00:00Z', '2026-11-02T07:00:01Z', '2026-11-02T07:00:02Z'],
      hr_bpm: null, speed_kmh: null, altitude_m: null, temperature_c: null, distance_km: null, cadence: null, power_w: null,
      ...(ground_contact_ms === undefined ? {} : { ground_contact_ms }),
    },
    laps: [],
  }) as GarminActivity
  assert.deepEqual(normaliser(activity([271.3, null, 262])).contact, [271.3, null, 262])
  assert.deepEqual(normaliser(activity(null)).contact, [null, null, null])
  assert.equal(normaliser(activity()).contact, undefined)
  const s = signalCommun({ ...entreeConstante(3, 1, () => 150), contact: undefined }, P)
  assert.deepEqual(s.contactBrut, [NaN, NaN, NaN])
})

test('contact au sol lissé : 120 s, point retenu si présent et allure valide, FC non requise', () => {
  const e = entreeConstante(5, 30, i => (i === 3 ? null : 150))
  e.contact = [250, 260, 270, null, 290]
  e.spd[1] = 1.08 // 15:26/km
  const s = signalCommun(e, P)
  assert.deepEqual(s.contactBrut, [250, 260, 270, NaN, 290])
  const lisse = contactLisse(s, P)
  // Fenêtre de ±60 s : le point 1 (allure trop lente) et le point 3 (absent) sont écartés.
  assert.equal(lisse[0], 260)
  assert.ok(Number.isNaN(lisse[1]))
  assert.equal(lisse[2], 270)
  assert.ok(Number.isNaN(lisse[3]))
  assert.equal(lisse[4], 280)
})

test('rollMean : moyenne centrée sur ±W/2 en temps réel, NaN au point manquant', () => {
  const t = [0, 10, 20, 30, 100]
  const out = rollMean(t, [1, 2, NaN, 4, 5], 20)
  assert.deepEqual(out.slice(0, 2), [1.5, 1.5])
  assert.ok(Number.isNaN(out[2]))
  assert.equal(out[3], 4)
  assert.equal(out[4], 5)
})

test('minetti : coût relatif au plat (1 à pente nulle), pente bornée à ±0,3', () => {
  assert.equal(minetti(0), 1)
  assert.ok(minetti(0.1) > 1 && minetti(-0.1) < 1)
  assert.equal(minetti(0.5), minetti(0.3))
})

test('theilSen : retrouve une droite malgré des points aberrants', () => {
  const ts = Array.from({ length: 50 }, (_, i) => i * 10)
  const es = ts.map(t => 2 * t + 5)
  es[7] = 10_000
  es[30] = -500
  const fit = theilSen(ts, es, 1000)!
  assert.equal(fit.pente, 2)
  assert.equal(fit.ordonnee, 5)
  assert.equal(theilSen([0, 1], [0, 1], 1000), null)
})

function entreeConstante(n: number, pas: number, hr: (i: number) => number | null, spd = 3): Entree {
  const t = Array.from({ length: n }, (_, i) => i * pas)
  return { t, hr: t.map((_, i) => hr(i)), spd: t.map(() => spd), alt: t.map(() => 50), temp: t.map(() => 20), duree_s: t[n - 1] }
}

test("points valides : allure plus lente que 15:00/km ou FC absente ne servent pas aux calculs", () => {
  const e = entreeConstante(4, 5, i => (i === 1 ? null : 150))
  e.spd[2] = 1.08 // 15:26/km
  const s = signalCommun(e, P)
  assert.deepEqual(s.valide, [true, false, false, true])
})

test('rendement : FC × allure en battements par km, brut et ajusté identiques sur le plat', () => {
  const s = signalCommun(entreeConstante(200, 5, () => 150, 2.5), P)
  assert.equal(s.rendementBrut[100], 150 * (1000 / 2.5) / 60)
  assert.equal(s.rendementAjuste[100], s.rendementBrut[100])
})

test("fenêtre : débute à l'entrée en Z2 dans la phase, au plus tard au plafond, finit à la fin de phase moins la fin ignorée", () => {
  const s = signalCommun(entreeConstante(721, 5, i => (i * 5 < 600 ? 130 : 150)), P)
  assert.deepEqual(fenetreAnalysee(s, { debut_s: 0, fin_s: 3600 }, { fcEntreeZ2: 147, plafondZ2S: 1200, finIgnoreeS: 600 }),
    // FC lissée sur 30 s : (130 + 6 × 150) / 7 ≥ 147 à partir de t = 610 s.
    { debut_s: 610, fin_s: 3000, z2Atteinte: true })
  assert.deepEqual(fenetreAnalysee(s, { debut_s: 0, fin_s: 3600 }, { fcEntreeZ2: 160, plafondZ2S: 1200, finIgnoreeS: 0 }),
    { debut_s: 1200, fin_s: 3600, z2Atteinte: false })
  assert.deepEqual(fenetreAnalysee(s, { debut_s: 1000, fin_s: 3600 }, { fcEntreeZ2: 147, plafondZ2S: 1200, finIgnoreeS: 0 }),
    { debut_s: 1000, fin_s: 3600, z2Atteinte: true })
})

test('dérive : non calculable si la fenêtre fait 2 min ou moins, ou a moins de 10 points', () => {
  const s = signalCommun(entreeConstante(721, 5, () => 150), P)
  const opts = { ...PARAMETRES_DECROCHAGE_DEFAUT, echantillonnage: 1000 }
  assert.equal(derive(s.t, s.rendementBrut, { debut_s: 1000, fin_s: 1120 }, opts), null)
  assert.ok(derive(s.t, s.rendementBrut, { debut_s: 1000, fin_s: 1200 }, opts))
})

test("dérive : rendement constant → pente nulle et aucun décrochage", () => {
  const s = signalCommun(entreeConstante(721, 5, () => 150), P)
  const d = derive(s.t, s.rendementBrut, { debut_s: 0, fin_s: 3600 }, { ...PARAMETRES_DECROCHAGE_DEFAUT, echantillonnage: 1000 })!
  assert.equal(d.penteParHeurePct, 0)
  assert.equal(d.decrochage, null)
  assert.equal(d.avantDecrochage, null)
})
