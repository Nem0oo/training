import { allurePhase, type ParVersion, type Version } from './allure.js'
import { MESURE_VIDE, type ContexteGroupe, type Mesure, type ModuleGroupe, type Parametres, type PhaseGroupe, type ResultatCalcul } from './types.js'

// T10 Régularité entre répétitions (section 8), sur un groupe de répétitions
// (phases « bloc » d'un même nœud des blocs prescrits) : la dernière
// répétition comparée à la première, pour dire si la série a été tenue.
// Chaque phase entière, sans temps ignoré ni lissage supplémentaire ; points
// valides, phase exploitable et allure moyenne (brute et ajustée) : voir
// allure.ts. Sur les points de la phase :
// - FC moyenne : pondérée par la durée des points, FC présente et allure valide ;
// - rendement (battements par km) = FC moyenne × allure moyenne ÷ 60 ;
// - température moyenne : points où elle est présente.
// Mode selon la plus courte des deux phases comparées, seuil = 6 × lissage du
// signal (même seuil que T7) :
// - au moins le seuil : « rendement », score = écart relatif du rendement,
//   dernière contre première, en % ;
// - plus courte : « allure » (la FC d'une phase courte monte en retard),
//   score = écart d'allure moyenne, dernière moins première, en s/km.
// Positif = la série coûte plus cher (ou va moins vite) à la fin. reussi =
// score ≤ limite du coach du mode, null sans limite. Les écarts d'allure, de
// FC, de rendement et de température sont toujours donnés en détail.

const VERSIONS: Version[] = ['brut', 'ajuste']

interface Repetition {
  phase_index: number
  debut_s: number
  fin_s: number
  duree_s: number
  exploitable: boolean
  raison?: string
  altitude: boolean
  allure_moyenne_s_km: ParVersion<number | null>
  fc_moyenne: number | null
  rendement_bpk: ParVersion<number | null>
  temperature_moyenne_c: number | null
}

function repetition(ctx: ContexteGroupe, p: PhaseGroupe): Repetition {
  const s = ctx.signal
  const a = allurePhase(s, p.intervalle, ctx.communs)
  let tFc = 0
  let sFc = 0
  let tTemp = 0
  let sTemp = 0
  for (const i of a.idx) {
    const dt = a.dt(i)
    if (a.valide[i] && Number.isFinite(s.fcBrute[i])) { tFc += dt; sFc += s.fcBrute[i] * dt }
    if (Number.isFinite(s.temperature[i])) { tTemp += dt; sTemp += s.temperature[i] * dt }
  }
  const fc = a.exploitable && tFc > 0 ? sFc / tFc : null
  const rendement = (v: Version) => {
    const allure = a.moyenne[v]
    return fc != null && allure != null ? (fc * allure) / 60 : null
  }
  return {
    phase_index: p.phase_index,
    debut_s: p.intervalle.debut_s,
    fin_s: p.intervalle.fin_s,
    duree_s: a.duree,
    exploitable: a.exploitable,
    ...(a.raison ? { raison: a.raison } : {}),
    altitude: a.altitude,
    allure_moyenne_s_km: a.moyenne,
    fc_moyenne: fc,
    rendement_bpk: { brut: rendement('brut'), ajuste: rendement('ajuste') },
    temperature_moyenne_c: a.exploitable && tTemp > 0 ? sTemp / tTemp : null,
  }
}

const diff = (a: number | null, b: number | null) => (a != null && b != null ? b - a : null)
const relatif = (a: number | null, b: number | null) => (a != null && b != null && a > 0 ? ((b - a) / a) * 100 : null)

function calculerGroupe(ctx: ContexteGroupe, params: Parametres): ResultatCalcul {
  const reps = ctx.phases.map(p => repetition(ctx, p))
  const premiere = reps[0]
  const derniere = reps[reps.length - 1]
  const seuil = 6 * ctx.communs.lissage_signal_s
  const mode = Math.min(premiere.duree_s, derniere.duree_s) >= seuil ? 'rendement' : 'allure'
  const phase = { debut_s: premiere.debut_s, fin_s: derniere.fin_s }
  const detailsCommuns = {
    mode,
    seuil_s: seuil,
    rangs_compares: [premiere.phase_index, derniere.phase_index],
    repetitions: reps.map(({ altitude: _, ...r }) => r),
  }
  const vide = (raison: string): ResultatCalcul => ({
    statut: 'non_evaluable',
    raison,
    phase,
    mesures: { brut: MESURE_VIDE, ajuste: MESURE_VIDE },
    representatif: 'oui',
    details: { ...detailsCommuns, ecarts: null },
  })
  const nonExploitable = [premiere, derniere].find(r => !r.exploitable)
  if (nonExploitable) {
    const n = reps.indexOf(nonExploitable) + 1
    return vide(`répétition ${n} (phase ${nonExploitable.phase_index}) : ${nonExploitable.raison}`)
  }
  if (mode === 'rendement') {
    const sansFc = [premiere, derniere].find(r => r.fc_moyenne == null)
    if (sansFc) return vide(`répétition ${reps.indexOf(sansFc) + 1} (phase ${sansFc.phase_index}) : FC absente, rendement impossible`)
  }

  const ecarts = {
    allure_s_km: { brut: diff(premiere.allure_moyenne_s_km.brut, derniere.allure_moyenne_s_km.brut), ajuste: diff(premiere.allure_moyenne_s_km.ajuste, derniere.allure_moyenne_s_km.ajuste) },
    fc_bpm: diff(premiere.fc_moyenne, derniere.fc_moyenne),
    rendement_pct: { brut: relatif(premiere.rendement_bpk.brut, derniere.rendement_bpk.brut), ajuste: relatif(premiere.rendement_bpk.ajuste, derniere.rendement_bpk.ajuste) },
    temperature_c: diff(premiere.temperature_moyenne_c, derniere.temperature_moyenne_c),
  }
  const limite = mode === 'rendement' ? params.limite_ecart_rendement_pct : params.limite_ecart_allure_s_km
  const mesure = (v: Version): Mesure => {
    const score = mode === 'rendement' ? ecarts.rendement_pct[v] : ecarts.allure_s_km[v]
    if (score == null) return MESURE_VIDE
    return { valeur: score, score, reussi: limite == null ? null : score <= limite + 1e-9 }
  }
  const altitude = premiere.altitude && derniere.altitude
  return {
    statut: 'evalue',
    phase,
    mesures: Object.fromEntries(VERSIONS.map(v => [v, mesure(v)])),
    representatif: 'oui',
    details: {
      ...detailsCommuns,
      ecarts,
      ...(altitude ? {} : { raison_ajuste: 'altitude absente sur une répétition comparée : allure et rendement ajustés impossibles' }),
    },
  }
}

export const T10: ModuleGroupe = {
  id: 'T10',
  nom: 'Régularité entre répétitions',
  version: 1,
  mode: 'borne_haute',
  parametres: [
    { cle: 'limite_ecart_rendement_pct', libelle: 'Limite d\'écart de rendement (dernière contre première, mode rendement)', unite: '%', defaut: null, min: -100, max: 100, coach: true },
    { cle: 'limite_ecart_allure_s_km', libelle: 'Limite d\'écart d\'allure (dernière moins première, mode allure)', unite: 's/km', defaut: null, min: -300, max: 300, coach: true },
  ],
  calculerGroupe,
}
