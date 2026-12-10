// T10 Régularité entre répétitions : tests unitaires du module sur des séries
// synthétiques à 1 s. Allure en s/km ; vitesse de la série = 1000 / allure (m/s).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { moduleGroupe } from './registre.js'
import { signalCommun, PARAMETRES_COMMUNS_DEFAUT, type Entree, type ParametresCommuns } from './signal.js'
import type { Intervalle } from './fenetre.js'
import type { Parametres } from './types.js'

// Segment [debut, fin[ à allure, FC et température constantes.
interface Segment { debut: number; fin: number; allure: number | null; fc?: number | null; temp?: number | null }

function entree(duree: number, segments: Segment[], alt: number | null = 10): Entree {
  const t = Array.from({ length: duree + 1 }, (_, i) => i)
  const seg = (s: number) => segments.find(x => s >= x.debut && s < x.fin) ?? segments[segments.length - 1]
  return {
    t,
    hr: t.map(s => { const x = seg(s); return x.fc === undefined ? 150 : x.fc }),
    spd: t.map(s => { const a = seg(s).allure; return a == null ? null : 1000 / a }),
    alt: t.map(() => alt),
    temp: t.map(s => { const x = seg(s); return x.temp === undefined ? 18 : x.temp }),
    duree_s: duree,
  }
}

function t10(e: Entree, phases: Intervalle[], params: Parametres = {}, communs: ParametresCommuns = PARAMETRES_COMMUNS_DEFAUT) {
  return moduleGroupe('T10')!.calculerGroupe({
    signal: signalCommun(e, communs),
    communs,
    phases: phases.map((p, i) => ({ intervalle: p, phase_index: 2 * i + 2, etape: { bloc: 1, role: 'bloc' } })),
  }, { limite_ecart_rendement_pct: null, limite_ecart_allure_s_km: null, ...params })
}
type ParVersion = { brut: number | null; ajuste: number | null }
type Repetition = {
  phase_index: number; debut_s: number; fin_s: number; duree_s: number; exploitable: boolean
  allure_moyenne_s_km: ParVersion; fc_moyenne: number | null; rendement_bpk: ParVersion; temperature_moyenne_c: number | null
}
type Details = {
  mode: 'rendement' | 'allure'; seuil_s: number; rangs_compares: [number, number]
  repetitions: Repetition[]
  ecarts: { allure_s_km: ParVersion; fc_bpm: number | null; rendement_pct: ParVersion; temperature_c: number | null } | null
  raison_ajuste?: string
}
const det = (r: ReturnType<typeof t10>) => r.details as unknown as Details
const proche = (a: number | null, b: number, tol = 1e-6) => a != null && Math.abs(a - b) <= tol

// Seuil 2×15' du 7 octobre : 15 min à 4:37 et FC 186,5, 2 min de récupération,
// 15 min à 4:47 et FC 190, 4,6 °C de plus.
const SEUIL_2X15 = entree(1920, [
  { debut: 0, fin: 900, allure: 277, fc: 186.5, temp: 27 },
  { debut: 900, fin: 1020, allure: 400, fc: 170, temp: 29 },
  { debut: 1020, fin: 1921, allure: 287, fc: 190, temp: 31.6 },
])
const PHASES_2X15 = [{ debut_s: 0, fin_s: 900 }, { debut_s: 1020, fin_s: 1920 }]

test('T10 : registre, nom, version 1, mode borne_haute, limites du coach vides par défaut', () => {
  const m = moduleGroupe('T10')!
  assert.equal(m.nom, 'Régularité entre répétitions')
  assert.equal(m.version, 1)
  assert.equal(m.mode, 'borne_haute')
  assert.deepEqual(m.parametres.map(p => [p.cle, p.defaut, p.coach]), [
    ['limite_ecart_rendement_pct', null, true], ['limite_ecart_allure_s_km', null, true],
  ])
})

test('T10 deux répétitions de 15 min : mode rendement, +5,6 % de rendement, +10 s/km, +3,5 bpm', () => {
  const r = t10(SEUIL_2X15, PHASES_2X15)
  assert.equal(r.statut, 'evalue')
  assert.equal(r.representatif, 'oui')
  assert.deepEqual(r.phase, { debut_s: 0, fin_s: 1920 })
  const d = det(r)
  assert.equal(d.mode, 'rendement')
  assert.equal(d.seuil_s, 180)
  assert.deepEqual(d.rangs_compares, [2, 4])
  assert.ok(Math.abs(r.mesures.brut.valeur! - 5.6) <= 0.1, String(r.mesures.brut.valeur))
  assert.equal(r.mesures.brut.score, r.mesures.brut.valeur)
  assert.equal(r.mesures.brut.reussi, null)
  assert.ok(proche(r.mesures.ajuste.valeur, r.mesures.brut.valeur!)) // terrain plat
  assert.ok(proche(d.ecarts!.allure_s_km.brut, 10))
  assert.ok(proche(d.ecarts!.fc_bpm, 3.5))
  assert.ok(proche(d.ecarts!.temperature_c, 4.6))
  assert.ok(proche(d.ecarts!.rendement_pct.brut, r.mesures.brut.valeur!))
  const [p1, p2] = d.repetitions
  assert.deepEqual([p1.phase_index, p1.debut_s, p1.fin_s, p1.duree_s, p1.exploitable], [2, 0, 900, 900, true])
  assert.ok(proche(p1.allure_moyenne_s_km.brut, 277))
  assert.ok(proche(p1.fc_moyenne, 186.5))
  assert.ok(proche(p1.rendement_bpk.brut, (186.5 * 277) / 60))
  assert.ok(proche(p2.temperature_moyenne_c, 31.6))
})

// Dix répétitions de 30 s à 4:00, récupérations de 30 s à 6:40 ; la dernière
// répétition à `derniere` s/km.
function trenteTrente(derniere: number) {
  const segments: Segment[] = []
  const phases: Intervalle[] = []
  for (let k = 0; k < 10; k++) {
    segments.push({ debut: 60 * k, fin: 60 * k + 30, allure: k === 9 ? derniere : 240, fc: 170 + k })
    segments.push({ debut: 60 * k + 30, fin: 60 * k + 60, allure: 400, fc: 160 })
    phases.push({ debut_s: 60 * k, fin_s: 60 * k + 30 })
  }
  return t10(entree(600, segments), phases)
}

test('T10 dix répétitions de 30 s : mode allure, score = écart d\'allure ; FC et rendement en détail seulement', () => {
  const r = trenteTrente(250)
  const d = det(r)
  assert.equal(d.mode, 'allure')
  assert.equal(d.repetitions.length, 10)
  assert.deepEqual(d.rangs_compares, [2, 20])
  assert.ok(proche(r.mesures.brut.valeur, 10))
  assert.equal(r.mesures.brut.score, r.mesures.brut.valeur)
  assert.ok(proche(d.ecarts!.fc_bpm, 9))
  assert.ok(d.ecarts!.rendement_pct.brut! > 0)
  assert.ok(d.repetitions.every(p => p.fc_moyenne != null && p.rendement_bpk.brut != null))
  assert.ok(proche(trenteTrente(240).mesures.brut.valeur, 0))
})

test('T10 répétitions de 5 et 2 min : mode allure (la plus courte sous le seuil) ; le seuil suit le lissage commun', () => {
  const e = entree(600, [{ debut: 0, fin: 300, allure: 250 }, { debut: 300, fin: 420, allure: 400 }, { debut: 420, fin: 601, allure: 255 }])
  const phases = [{ debut_s: 0, fin_s: 300 }, { debut_s: 420, fin_s: 540 }]
  assert.equal(det(t10(e, phases)).mode, 'allure')
  const communs = { ...PARAMETRES_COMMUNS_DEFAUT, lissage_signal_s: 15 }
  const r = t10(entree(600, [{ debut: 0, fin: 300, allure: 250 }, { debut: 300, fin: 420, allure: 400 }, { debut: 420, fin: 601, allure: 255 }]), phases, {}, communs)
  assert.equal(det(r).seuil_s, 90)
  assert.equal(det(r).mode, 'rendement')
})

test('T10 limites du coach : reussi nul sans limite, vrai ou faux avec, dans les deux modes', () => {
  assert.equal(t10(SEUIL_2X15, PHASES_2X15).mesures.brut.reussi, null)
  assert.equal(t10(SEUIL_2X15, PHASES_2X15, { limite_ecart_rendement_pct: 6 }).mesures.brut.reussi, true)
  assert.equal(t10(SEUIL_2X15, PHASES_2X15, { limite_ecart_rendement_pct: 5 }).mesures.brut.reussi, false)
  // La limite d'allure ne joue pas en mode rendement.
  assert.equal(t10(SEUIL_2X15, PHASES_2X15, { limite_ecart_allure_s_km: 0 }).mesures.brut.reussi, null)
  const segments: Segment[] = [{ debut: 0, fin: 30, allure: 240 }, { debut: 30, fin: 60, allure: 400 }, { debut: 60, fin: 91, allure: 250 }]
  const phases = [{ debut_s: 0, fin_s: 30 }, { debut_s: 60, fin_s: 90 }]
  assert.equal(t10(entree(90, segments), phases).mesures.brut.reussi, null)
  assert.equal(t10(entree(90, segments), phases, { limite_ecart_allure_s_km: 10 }).mesures.brut.reussi, true)
  assert.equal(t10(entree(90, segments), phases, { limite_ecart_allure_s_km: 5 }).mesures.brut.reussi, false)
  assert.equal(t10(entree(90, segments), phases, { limite_ecart_allure_s_km: 5 }).mesures.ajuste.reussi, false)
})

test('T10 première ou dernière répétition non exploitable : non évaluable avec la raison, détail des répétitions gardé', () => {
  // Première répétition : allure absente sur 70 % de la phase.
  const e = entree(1920, [
    { debut: 0, fin: 630, allure: null }, { debut: 630, fin: 900, allure: 277 },
    { debut: 900, fin: 1020, allure: 400 }, { debut: 1020, fin: 1921, allure: 287 },
  ])
  const r = t10(e, PHASES_2X15)
  assert.equal(r.statut, 'non_evaluable')
  assert.match(r.raison!, /répétition 1 .*moins de 50 %/)
  assert.deepEqual(Object.keys(r.mesures), ['brut', 'ajuste'])
  assert.deepEqual(det(r).repetitions.map(p => p.exploitable), [false, true])
  assert.equal(det(r).ecarts, null)
  const fin = entree(1920, [{ debut: 0, fin: 900, allure: 277 }, { debut: 900, fin: 1400, allure: 400 }, { debut: 1400, fin: 1921, allure: null }])
  assert.match(t10(fin, PHASES_2X15).raison!, /répétition 2 /)
})

test('T10 altitude absente : ajusté vide avec la raison, brut calculé', () => {
  const e = entree(1920, [
    { debut: 0, fin: 900, allure: 277, fc: 186.5 }, { debut: 900, fin: 1020, allure: 400 }, { debut: 1020, fin: 1921, allure: 287, fc: 190 },
  ], null)
  const r = t10(e, PHASES_2X15)
  assert.equal(r.statut, 'evalue')
  assert.ok(Math.abs(r.mesures.brut.valeur! - 5.6) <= 0.1)
  assert.deepEqual(r.mesures.ajuste, { valeur: null, score: null, reussi: null })
  assert.match(det(r).raison_ajuste!, /altitude absente/)
  assert.equal(det(r).ecarts!.allure_s_km.ajuste, null)
  assert.equal(det(r).repetitions[0].rendement_bpk.ajuste, null)
})
