// T11 Récupération entre répétitions : tests unitaires du module sur des séries
// synthétiques à 1 s. Allure en s/km ; vitesse de la série = 1000 / allure (m/s).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { moduleGroupe } from './registre.js'
import { signalCommun, PARAMETRES_COMMUNS_DEFAUT, type Entree, type ParametresCommuns } from './signal.js'
import type { Intervalle } from './fenetre.js'
import type { Parametres } from './types.js'

// Segment [debut, fin[ : allure constante, FC donnée seconde par seconde.
interface Segment { debut: number; fin: number; allure: number | null; fc: (s: number) => number | null; temp?: number }

function entree(duree: number, segments: Segment[], alt: number | null = 10): Entree {
  const t = Array.from({ length: duree + 1 }, (_, i) => i)
  const seg = (s: number) => segments.find(x => s >= x.debut && s < x.fin) ?? segments[segments.length - 1]
  return {
    t,
    hr: t.map(s => seg(s).fc(s)),
    spd: t.map(s => { const a = seg(s).allure; return a == null ? null : 1000 / a }),
    alt: t.map(() => alt),
    temp: t.map(s => seg(s).temp ?? 18),
    duree_s: duree,
  }
}

function t11(e: Entree, phases: Intervalle[], params: Parametres = {}, communs: ParametresCommuns = PARAMETRES_COMMUNS_DEFAUT) {
  return moduleGroupe('T11')!.calculerGroupe({
    signal: signalCommun(e, communs),
    communs,
    phases: phases.map((p, i) => ({ intervalle: p, phase_index: 2 * i + 3, etape: { bloc: 1, role: 'recuperation' } })),
  }, { limite_ecart_fc_fin_bpm: null, ...params })
}
type ParVersion = { brut: number | null; ajuste: number | null }
type Recup = {
  phase_index: number; debut_s: number; fin_s: number; duree_s: number; exploitable: boolean; raison?: string
  fc_pic: number | null; fc_fin: number | null; chute_bpm: number | null
  allure_moyenne_s_km: ParVersion; temperature_moyenne_c: number | null
}
type Details = {
  seuil_s: number; rangs_compares: [number, number]; repetitions: Recup[]
  ecarts: { allure_s_km: ParVersion; temperature_c: number | null; fc_pic_bpm: number | null; chute_bpm: number | null } | null
  raison_ajuste?: string
}
const det = (r: ReturnType<typeof t11>) => r.details as unknown as Details
const proche = (a: number | null | undefined, b: number, tol = 1e-6) => a != null && Math.abs(a - b) <= tol

// Récupération de `duree` s à partir de `debut` : FC qui descend linéairement
// de `pic` à `fin` sur la première moitié puis reste à `fin`.
function recup(debut: number, duree: number, pic: number, fin: number, allure = 400, temp = 18): Segment {
  const demi = duree / 2
  return { debut, fin: debut + duree, allure, temp, fc: s => (s - debut < demi ? pic - ((pic - fin) * (s - debut)) / demi : fin) }
}
const rep = (debut: number, duree: number, fc = 185, allure = 270): Segment => ({ debut, fin: debut + duree, allure, fc: () => fc })

// 3 × (4' répétition, 4' récupération) : FC de fin 150, 154, 160, la
// récupération ralentit (400, 410, 420 s/km) et il fait plus chaud.
const SERIE = entree(2160, [
  rep(0, 240), recup(240, 240, 180, 150, 400, 20),
  rep(480, 240), recup(720, 240, 182, 154, 410, 21),
  rep(960, 240), recup(1200, 240, 185, 160, 420, 23),
  rep(1440, 720),
])
const RECUPS = [{ debut_s: 240, fin_s: 480 }, { debut_s: 720, fin_s: 960 }, { debut_s: 1200, fin_s: 1440 }]

test('T11 : registre, nom, version 2, mode borne_haute, limite du coach vide par défaut', () => {
  const m = moduleGroupe('T11')!
  assert.equal(m.nom, 'Récupération entre répétitions')
  assert.equal(m.version, 2)
  assert.equal(m.mode, 'borne_haute')
  assert.deepEqual(m.parametres.map(p => [p.cle, p.defaut, p.coach]), [['limite_ecart_fc_fin_bpm', null, true]])
})

test('T11 trois récupérations de 4 min, FC de fin 150, 154, 160 : +10 bpm, pic et chute de chacune, écarts d\'allure et de température', () => {
  const r = t11(SERIE, RECUPS)
  assert.equal(r.statut, 'evalue')
  assert.equal(r.representatif, 'oui')
  assert.deepEqual(r.phase, { debut_s: 240, fin_s: 1440 })
  assert.deepEqual(Object.keys(r.mesures), ['principal'])
  assert.ok(proche(r.mesures.principal.valeur, 10), String(r.mesures.principal.valeur))
  assert.equal(r.mesures.principal.score, r.mesures.principal.valeur)
  assert.equal(r.mesures.principal.reussi, null)
  const d = det(r)
  assert.equal(d.seuil_s, 180)
  assert.deepEqual(d.rangs_compares, [3, 7])
  assert.deepEqual(d.repetitions.map(x => [x.phase_index, x.debut_s, x.fin_s, x.duree_s, x.exploitable]), [
    [3, 240, 480, 240, true], [5, 720, 960, 240, true], [7, 1200, 1440, 240, true],
  ])
  for (const [x, fin] of d.repetitions.map((x, i) => [x, [150, 154, 160][i]] as const)) assert.ok(proche(x.fc_fin, fin), `${x.fc_fin}`)
  // Pic : FC lissée sur 30 s, au plus près du début (fenêtre bornée à la phase) ;
  // la descente perd 30/120 × 15 = 3,75 bpm en moyenne sur les 15 premières secondes.
  for (const [x, pic] of d.repetitions.map((x, i) => [x, [180, 182, 185][i]] as const)) {
    assert.ok(x.fc_pic! < pic && x.fc_pic! > pic - 4, `${x.fc_pic}`)
    assert.ok(proche(x.chute_bpm, x.fc_pic! - x.fc_fin!))
  }
  assert.ok(proche(d.repetitions[0].allure_moyenne_s_km.brut, 400))
  assert.ok(proche(d.ecarts!.allure_s_km.brut, 20))
  assert.ok(proche(d.ecarts!.allure_s_km.ajuste, 20)) // terrain plat
  assert.ok(proche(d.ecarts!.temperature_c, 3))
  assert.ok(proche(d.ecarts!.fc_pic_bpm, d.repetitions[2].fc_pic! - d.repetitions[0].fc_pic!))
  assert.ok(proche(d.ecarts!.chute_bpm, d.repetitions[2].chute_bpm! - d.repetitions[0].chute_bpm!))
  assert.equal(d.raison_ajuste, undefined)
})

test('T11 seuil : première ou dernière récupération de 2 min calculée, annotée « peut être non représentatif » ; le seuil suit le lissage commun', () => {
  const e = entree(1200, [rep(0, 240), recup(240, 120, 180, 150), rep(360, 240), recup(600, 240, 180, 152), rep(840, 360)])
  const phases = [{ debut_s: 240, fin_s: 360 }, { debut_s: 600, fin_s: 840 }]
  const r = t11(e, phases)
  assert.equal(r.statut, 'evalue')
  assert.ok(proche(r.mesures.principal.valeur, 2))
  assert.equal(r.representatif, 'peut_etre_non')
  assert.equal(r.raison_representatif, 'récupérations de moins de 3 min')
  assert.equal(det(r).repetitions.length, 2)
  const derniere = t11(entree(1200, [rep(0, 240), recup(240, 240, 180, 150), rep(480, 240), recup(720, 120, 180, 152), rep(840, 360)]),
    [{ debut_s: 240, fin_s: 480 }, { debut_s: 720, fin_s: 840 }])
  assert.equal(derniere.statut, 'evalue')
  assert.equal(derniere.representatif, 'peut_etre_non')
  // Lissage de 20 s : seuil 120 s, la récupération de 2 min n'est pas annotée.
  const lissage20 = t11(e, phases, {}, { ...PARAMETRES_COMMUNS_DEFAUT, lissage_signal_s: 20 })
  assert.equal(lissage20.statut, 'evalue')
  assert.equal(lissage20.representatif, 'oui')
  assert.equal(lissage20.raison_representatif, undefined)
  assert.equal(det(lissage20).seuil_s, 120)
  const lissage40 = t11(e, phases, {}, { ...PARAMETRES_COMMUNS_DEFAUT, lissage_signal_s: 40 })
  assert.equal(lissage40.raison_representatif, 'récupérations de moins de 4 min')
})

test('T11 seuil : récupérations courtes non exploitables → non évaluable (la durée ne dispense pas des autres contrôles)', () => {
  const e = entree(1200, [rep(0, 240), { debut: 240, fin: 360, allure: 400, fc: () => null }, rep(360, 240), recup(600, 240, 180, 152), rep(840, 360)])
  const r = t11(e, [{ debut_s: 240, fin_s: 360 }, { debut_s: 600, fin_s: 840 }])
  assert.equal(r.statut, 'non_evaluable')
})

test('T11 seuil : récupérations de 3 min aux bornes au dixième de seconde (cumul des tours) → évaluées', () => {
  // 1079,6 − 899,6 vaut 179,9999999999999 en virgule flottante.
  const e = entree(1800, [rep(0, 900), recup(900, 180, 180, 150), rep(1080, 300), recup(1380, 180, 180, 152), rep(1560, 240)])
  const r = t11(e, [{ debut_s: 899.6, fin_s: 1079.6 }, { debut_s: 1379.6, fin_s: 1559.6 }])
  assert.equal(r.statut, 'evalue')
  assert.equal(det(r).repetitions[0].duree_s, 180)
})

test('T11 seuil : une récupération courte au milieu du groupe n\'empêche pas le calcul', () => {
  const e = entree(1560, [
    rep(0, 240), recup(240, 240, 180, 150), rep(480, 240), recup(720, 60, 180, 170), rep(780, 240), recup(1020, 240, 182, 156), rep(1260, 300),
  ])
  const r = t11(e, [{ debut_s: 240, fin_s: 480 }, { debut_s: 720, fin_s: 780 }, { debut_s: 1020, fin_s: 1260 }])
  assert.equal(r.statut, 'evalue')
  assert.ok(proche(r.mesures.principal.valeur, 6))
  assert.equal(det(r).repetitions[1].duree_s, 60)
  assert.ok(det(r).repetitions[1].fc_fin != null) // valeurs calculées sous le seuil
})

test('T11 lissage borné à la phase : une FC très haute juste avant la récupération ne change ni le pic ni la FC de fin', () => {
  const avec = (fcRep: number) => t11(entree(1200, [rep(0, 240, fcRep), recup(240, 240, 170, 150), rep(480, 240, fcRep), recup(720, 240, 170, 150), rep(960, 240)]),
    [{ debut_s: 240, fin_s: 480 }, { debut_s: 720, fin_s: 960 }])
  const normal = det(avec(175)).repetitions
  const haute = det(avec(230)).repetitions
  assert.deepEqual(haute.map(x => [x.fc_pic, x.fc_fin]), normal.map(x => [x.fc_pic, x.fc_fin]))
  assert.ok(normal[0].fc_pic! <= 170)
})

test('T11 limite du coach : reussi nul sans limite, vrai si l\'écart de FC de fin est sous la limite, faux au-dessus', () => {
  assert.equal(t11(SERIE, RECUPS).mesures.principal.reussi, null)
  assert.equal(t11(SERIE, RECUPS, { limite_ecart_fc_fin_bpm: 10 }).mesures.principal.reussi, true)
  assert.equal(t11(SERIE, RECUPS, { limite_ecart_fc_fin_bpm: 8 }).mesures.principal.reussi, false)
})

test('T11 non évaluable si la première ou la dernière récupération n\'a pas de FC sur la moitié de sa durée', () => {
  const sansFc = (s: number) => (s >= 1200 && s < 1340 ? null : undefined)
  const e = entree(2160, [
    rep(0, 240), recup(240, 240, 180, 150), rep(480, 240), recup(720, 240, 182, 154), rep(960, 240),
    { ...recup(1200, 240, 185, 160), fc: s => sansFc(s) === null ? null : recup(1200, 240, 185, 160).fc(s) },
    rep(1440, 720),
  ])
  const r = t11(e, RECUPS)
  assert.equal(r.statut, 'non_evaluable')
  assert.match(r.raison!, /^récupération 3 \(phase 7\) : FC présente sur moins de 50 % de la phase \(42 %\)$/)
  assert.equal(det(r).repetitions[2].exploitable, false)
  assert.equal(det(r).ecarts, null)
})

test('T11 altitude absente : allure ajustée vide avec la raison, allure brute et score calculés', () => {
  const e = { ...SERIE, alt: SERIE.alt.map(() => null) }
  const r = t11(e, RECUPS)
  assert.equal(r.statut, 'evalue')
  assert.ok(proche(r.mesures.principal.valeur, 10))
  const d = det(r)
  assert.equal(d.repetitions[0].allure_moyenne_s_km.ajuste, null)
  assert.ok(proche(d.repetitions[0].allure_moyenne_s_km.brut, 400))
  assert.equal(d.ecarts!.allure_s_km.ajuste, null)
  assert.ok(proche(d.ecarts!.allure_s_km.brut, 20))
  assert.match(d.raison_ajuste!, /altitude/)
})
