// Non-régression (section 11 de la spec) : les cinq activités du labo
// (fixtures/reference-lab-activities.json, séries à 5 s, vitesse en m/s), avec
// les paramètres par défaut, la FC d'entrée en Z2 à 147 et les minutes
// ignorées à la fin propres à chaque activité, sauf l'allure la plus lente
// retenue, celle du labo (10:00/km), avec laquelle les valeurs ont été
// calculées. Tolérances : 0,3 %/h sur les
// dérives, 0,5 min sur le début et la durée du décrochage.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PARAMETRES_COMMUNS_DEFAUT, signalCommun, type Entree } from './signal.js'
import { fenetreAnalysee } from './fenetre.js'
import { derive, PARAMETRES_DECROCHAGE_DEFAUT } from './derive.js'
import { moduleTest, parametresParDefaut, type ContexteTest } from './registre.js'

interface ActiviteLabo {
  id: number
  duration_s: number
  series: { t: number[]; hr: (number | null)[]; spd: (number | null)[]; alt: (number | null)[]; temp: (number | null)[] }
}

const COMMUNS_LABO = { ...PARAMETRES_COMMUNS_DEFAUT, allure_max_s_km: 600 }

const ACTIVITES = JSON.parse(readFileSync(new URL('./fixtures/reference-lab-activities.json', import.meta.url), 'utf8')) as ActiviteLabo[]

function analyser(id: number, finIgnoreeMin: number) {
  const a = ACTIVITES.find(x => x.id === id)!
  const entree: Entree = { t: a.series.t, hr: a.series.hr, spd: a.series.spd, alt: a.series.alt, temp: a.series.temp, duree_s: a.duration_s }
  const p = COMMUNS_LABO
  const s = signalCommun(entree, p)
  const f = fenetreAnalysee(s, { debut_s: 0, fin_s: a.duration_s }, { fcEntreeZ2: 147, plafondZ2S: p.plafond_z2_min * 60, finIgnoreeS: finIgnoreeMin * 60 })
  const opts = { ...PARAMETRES_DECROCHAGE_DEFAUT, echantillonnage: p.echantillonnage_pente }
  return { brut: derive(s.t, s.rendementBrut, f, opts), ajuste: derive(s.t, s.rendementAjuste, f, opts) }
}

const proche = (obtenu: number, attendu: number, tol: number, quoi: string) =>
  assert.ok(Math.abs(obtenu - attendu) <= tol, `${quoi} : ${obtenu.toFixed(3)} au lieu de ${attendu} ± ${tol}`)

const CAS: [string, number, number, number, number][] = [
  ['EF 18 km, 27 sept.', 24510102323, 0, 13.7, 11.5],
  ['SL 25 km, 10 août', 23919661354, 40, 3.3, 10.2],
  ['SL 14 + 3 km, 22 août', 24065466358, 14, 1.7, 1.4],
  ['Marathon NC, 6 sept.', 24252983103, 0, 13.8, 13.4],
  ['Simulée EF 2 h', 999000001, 0, 11.2, 7.9],
]

for (const [nom, id, finIgnoree, deriveBrute, deriveAjustee] of CAS) {
  test(`${nom} : dérive globale brute ${deriveBrute} / ajustée ${deriveAjustee} %/h`, () => {
    const { brut, ajuste } = analyser(id, finIgnoree)
    proche(brut!.penteParHeurePct, deriveBrute, 0.3, 'dérive brute')
    proche(ajuste!.penteParHeurePct, deriveAjustee, 0.3, 'dérive ajustée')
  })
}

for (const [nom, id, finIgnoree] of CAS.slice(0, 4)) {
  test(`${nom} : aucun décrochage, ni en brute ni en ajustée`, () => {
    const { brut, ajuste } = analyser(id, finIgnoree)
    assert.equal(brut!.decrochage, null)
    assert.equal(ajuste!.decrochage, null)
  })
}

test('Simulée EF 2 h : décrochage en ajustée à 89,7 min pendant 30,3 min, dérive avant +5,2 %/h ; aucun en brute', () => {
  const { brut, ajuste } = analyser(999000001, 0)
  assert.equal(brut!.decrochage, null)
  const d = ajuste!.decrochage!
  proche(d.debut_s / 60, 89.7, 0.5, 'début du décrochage (min)')
  proche(d.duree_s / 60, 30.3, 0.5, 'durée du décrochage (min)')
  proche(ajuste!.avantDecrochage!.penteParHeurePct, 5.2, 0.3, 'dérive avant décrochage')
})

// Bloc de 31 min de la SL du 10 août (finish à ~4:25/km), bornes lues sur
// l'allure de la fixture : 6 890 s à 8 770 s. T3 sur un bloc : toute la phase,
// sans détection de décrochage.
test('SL 25 km, 10 août, bloc de 31 min : T3 ≈ 14 %/h en allure brute', () => {
  const a = ACTIVITES.find(x => x.id === 23919661354)!
  const s = signalCommun({ t: a.series.t, hr: a.series.hr, spd: a.series.spd, alt: a.series.alt, temp: a.series.temp, duree_s: a.duration_s }, COMMUNS_LABO)
  const ctx: ContexteTest = {
    signal: s,
    phase: { debut_s: 6890, fin_s: 8770 },
    fcEntreeZ2: 147,
    communs: COMMUNS_LABO,
    decrochage: PARAMETRES_DECROCHAGE_DEFAUT,
    seance: { blocs_prescrits: null, duree_prescrite_min: null, nutrition_prevue_g_h: null, nutrition_respectee: null, nutrition_realisee_g_h: null },
    decoupage: null,
    zonesFc: {},
    etape: { bloc: 1, role: 'bloc' },
  }
  const m = moduleTest('T3')!
  const r = m.calculer(ctx, parametresParDefaut(m))
  assert.equal(r.statut, 'evalue')
  assert.deepEqual(r.phase, { debut_s: 6890, fin_s: 8770 })
  assert.equal(r.details.detection_decrochage, false)
  proche(r.mesures.brut.valeur!, 14, 0.5, 'dérive brute du bloc')
})

// Relief du même bloc : montée, descente puis montée à allure brute constante ;
// le rendement ajusté suit le relief (dérive ajustée ≈ 50 %/h).
test('SL 25 km, 10 août, bloc de 31 min : relief de la fenêtre dans les détails de T3', () => {
  const a = ACTIVITES.find(x => x.id === 23919661354)!
  const s = signalCommun({ t: a.series.t, hr: a.series.hr, spd: a.series.spd, alt: a.series.alt, temp: a.series.temp, duree_s: a.duration_s }, COMMUNS_LABO)
  const ctx: ContexteTest = {
    signal: s, phase: { debut_s: 6890, fin_s: 8770 }, fcEntreeZ2: 147, communs: COMMUNS_LABO, decrochage: PARAMETRES_DECROCHAGE_DEFAUT,
    seance: { blocs_prescrits: null, duree_prescrite_min: null, nutrition_prevue_g_h: null, nutrition_respectee: null, nutrition_realisee_g_h: null },
    decoupage: null, zonesFc: {}, etape: { bloc: 1, role: 'bloc' },
  }
  const m = moduleTest('T3')!
  const relief = m.calculer(ctx, parametresParDefaut(m)).details.relief as { denivele_positif_m: number; denivele_negatif_m: number; pente_min_pct: number; pente_max_pct: number }
  assert.ok(relief.denivele_positif_m > 20 && relief.denivele_negatif_m > 10, JSON.stringify(relief))
  assert.ok(relief.pente_max_pct > 2.5 && relief.pente_min_pct < -1.5, JSON.stringify(relief))
})
