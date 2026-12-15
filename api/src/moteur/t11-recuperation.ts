import { allurePhase, PART_VALIDE_MIN, type ParVersion } from './allure.js'
import { rollMean } from './signal.js'
import { MESURE_VIDE, type ContexteGroupe, type ModuleGroupe, type Parametres, type PhaseGroupe, type ResultatCalcul } from './types.js'

// T11 Récupération entre répétitions (section 8), sur un groupe de
// récupérations (phases « recuperation » d'un même nœud des blocs prescrits) :
// la FC de fin de la dernière récupération comparée à celle de la première,
// pour dire si la récupération s'use au fil de la série.
// Chaque récupération est calculée sur ses seuls points [début, fin[ (un point
// compte jusqu'au suivant, 10 s au plus, comme dans allure.ts) :
// - point valide : FC présente ; phase exploitable si les points valides
//   couvrent au moins 50 % de sa durée ;
// - FC pic : maximum de la FC brute lissée sur la largeur du lissage commun,
//   fenêtre centrée bornée aux points de la phase (rien de la répétition
//   voisine n'y entre) ;
// - FC de fin : moyenne de la FC brute sur la dernière largeur de lissage de
//   la phase, pondérée par la durée des points ;
// - chute = FC pic − FC de fin ;
// - allure moyenne (brute et ajustée, voir allure.ts) et température moyenne,
//   en contexte.
// Seuil = 6 × lissage du signal, sur la plus courte de la première et de la
// dernière récupération : en dessous, la FC lissée décrit encore en partie la
// répétition précédente ; le résultat est calculé et annoté « peut être non
// représentatif ».
// Score = FC de fin dernière − FC de fin première, en bpm ; positif = on
// repart plus haut. reussi = score ≤ limite du coach, null sans limite.

interface Recuperation {
  phase_index: number
  debut_s: number
  fin_s: number
  duree_s: number
  exploitable: boolean
  raison?: string
  altitude: boolean
  fc_pic: number | null
  fc_fin: number | null
  chute_bpm: number | null
  allure_moyenne_s_km: ParVersion<number | null>
  temperature_moyenne_c: number | null
}

function recuperation(ctx: ContexteGroupe, p: PhaseGroupe): Recuperation {
  const s = ctx.signal
  const largeur = ctx.communs.lissage_signal_s
  const a = allurePhase(s, p.intervalle, ctx.communs)
  const fc = (i: number) => s.fcBrute[i]
  const tFc = a.idx.reduce((n, i) => n + (Number.isFinite(fc(i)) ? a.dt(i) : 0), 0)
  const exploitable = a.duree > 0 && tFc >= PART_VALIDE_MIN * a.duree

  const lissee = rollMean(a.idx.map(i => s.t[i]), a.idx.map(fc), largeur)
  const pics = lissee.filter(Number.isFinite)
  const moyenne = (idx: number[], v: (i: number) => number) => {
    let t = 0
    let somme = 0
    for (const i of idx) if (Number.isFinite(v(i))) { t += a.dt(i); somme += v(i) * a.dt(i) }
    return t > 0 ? somme / t : null
  }
  const fcPic = exploitable && pics.length ? Math.max(...pics) : null
  const fcFin = exploitable ? moyenne(a.idx.filter(i => s.t[i] >= p.intervalle.fin_s - largeur), fc) : null
  return {
    phase_index: p.phase_index,
    debut_s: p.intervalle.debut_s,
    fin_s: p.intervalle.fin_s,
    duree_s: a.duree,
    exploitable,
    ...(exploitable ? {} : { raison: `FC présente sur moins de 50 % de la phase (${Math.round((tFc / Math.max(a.duree, 1)) * 100)} %)` }),
    altitude: a.altitude,
    fc_pic: fcPic,
    fc_fin: fcFin,
    chute_bpm: fcPic != null && fcFin != null ? fcPic - fcFin : null,
    allure_moyenne_s_km: a.moyenne,
    temperature_moyenne_c: exploitable ? moyenne(a.idx, i => s.temperature[i]) : null,
  }
}

const diff = (a: number | null, b: number | null) => (a != null && b != null ? b - a : null)
const texteDuree = (s: number) => (s % 60 === 0 ? `${s / 60} min` : `${s} s`)

function calculerGroupe(ctx: ContexteGroupe, params: Parametres): ResultatCalcul {
  const recups = ctx.phases.map(p => recuperation(ctx, p))
  const premiere = recups[0]
  const derniere = recups[recups.length - 1]
  const seuil = 6 * ctx.communs.lissage_signal_s
  const phase = { debut_s: premiere.debut_s, fin_s: derniere.fin_s }
  const detailsCommuns = {
    seuil_s: seuil,
    rangs_compares: [premiere.phase_index, derniere.phase_index],
    repetitions: recups.map(({ altitude: _, ...r }) => r),
  }
  const sans = (statut: 'non_applicable' | 'non_evaluable', raison: string): ResultatCalcul => ({
    statut,
    raison,
    phase,
    mesures: { principal: MESURE_VIDE },
    representatif: 'oui',
    details: { ...detailsCommuns, ecarts: null },
  })
  const courte = Math.min(premiere.duree_s, derniere.duree_s) < seuil
  const nonExploitable = [premiere, derniere].find(r => !r.exploitable)
  if (nonExploitable) {
    return sans('non_evaluable', `récupération ${recups.indexOf(nonExploitable) + 1} (phase ${nonExploitable.phase_index}) : ${nonExploitable.raison}`)
  }
  const sansFin = [premiere, derniere].find(r => r.fc_fin == null)
  if (sansFin) {
    return sans('non_evaluable', `récupération ${recups.indexOf(sansFin) + 1} (phase ${sansFin.phase_index}) : FC absente sur les ${ctx.communs.lissage_signal_s} dernières secondes`)
  }

  const score = derniere.fc_fin! - premiere.fc_fin!
  const limite = params.limite_ecart_fc_fin_bpm
  const altitude = premiere.altitude && derniere.altitude
  return {
    statut: 'evalue',
    phase,
    mesures: { principal: { valeur: score, score, reussi: limite == null ? null : score <= limite + 1e-9 } },
    representatif: courte ? 'peut_etre_non' : 'oui',
    raison_representatif: courte ? `récupérations de moins de ${texteDuree(seuil)}` : undefined,
    details: {
      ...detailsCommuns,
      ecarts: {
        allure_s_km: {
          brut: diff(premiere.allure_moyenne_s_km.brut, derniere.allure_moyenne_s_km.brut),
          ajuste: diff(premiere.allure_moyenne_s_km.ajuste, derniere.allure_moyenne_s_km.ajuste),
        },
        temperature_c: diff(premiere.temperature_moyenne_c, derniere.temperature_moyenne_c),
        fc_pic_bpm: diff(premiere.fc_pic, derniere.fc_pic),
        chute_bpm: diff(premiere.chute_bpm, derniere.chute_bpm),
      },
      ...(altitude ? {} : { raison_ajuste: 'altitude absente sur une récupération comparée : allure ajustée impossible' }),
    },
  }
}

export const T11: ModuleGroupe = {
  id: 'T11',
  nom: 'Récupération entre répétitions',
  version: 2,
  mode: 'borne_haute',
  parametres: [
    { cle: 'limite_ecart_fc_fin_bpm', libelle: 'Limite d\'écart de FC de fin de récupération (dernière moins première)', unite: 'bpm', defaut: null, min: -100, max: 100, coach: true },
  ],
  calculerGroupe,
}
