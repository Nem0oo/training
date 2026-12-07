import { fenetreAnalysee, type Intervalle } from './fenetre.js'
import { nonEvaluable, type ContexteTest, type ModuleTest, type Parametres, type ResultatCalcul } from './types.js'

// Part du temps de `intervalle` où la FC brute est dans [fc_min, fc_max], sur
// les points valides ; chaque point compte jusqu'au suivant, 10 s au plus
// (le dernier compte comme l'écart précédent).
function partDansLaPlage(ctx: ContexteTest, intervalle: Intervalle, params: Parametres): ResultatCalcul {
  const { t, valide, fcBrute } = ctx.signal
  const fcMin = params.fc_min ?? 0
  const fcMax = params.fc_max ?? Infinity
  const n = t.length
  let total = 0
  let dedans = 0
  let dessus = 0
  let dessous = 0
  for (let i = 0; i < n; i++) {
    if (t[i] < intervalle.debut_s || t[i] > intervalle.fin_s || !valide[i]) continue
    const dt = i < n - 1 ? Math.min(t[i + 1] - t[i], 10) : n > 1 ? Math.min(t[i] - t[i - 1], 10) : 0
    total += dt
    if (fcBrute[i] > fcMax) dessus += dt
    else if (fcBrute[i] < fcMin) dessous += dt
    else dedans += dt
  }
  if (total === 0) return nonEvaluable(intervalle, 'aucun point avec FC et allure dans la fenêtre')
  const valeur = (dedans / total) * 100
  return {
    statut: 'evalue',
    phase: intervalle,
    mesures: { principal: { valeur, score: valeur, reussi: null } },
    representatif: 'oui',
    details: { au_dessus_pct: (dessus / total) * 100, en_dessous_pct: (dessous / total) * 100, temps_compte_s: total },
  }
}

const PARAMETRES_FC = [
  { cle: 'fc_min', libelle: 'FC min', unite: 'bpm', defaut: 0, min: 0, max: 250, coach: true },
  { cle: 'fc_max', libelle: 'FC max', unite: 'bpm', defaut: 163, min: 0, max: 250, coach: true },
]

// T2 FC dans la plage (section 8), sur la fenêtre analysée de la phase :
// début à l'entrée en Z2.
export const T2: ModuleTest = {
  id: 'T2',
  nom: 'FC dans la plage',
  version: 1,
  mode: 'plage',
  parametres: PARAMETRES_FC,
  calculer(ctx, params) {
    if (ctx.fcEntreeZ2 == null) return nonEvaluable(ctx.phase, 'zone Z2 absente des zones de FC')
    const f = fenetreAnalysee(ctx.signal, ctx.phase, { fcEntreeZ2: ctx.fcEntreeZ2, plafondZ2S: ctx.communs.plafond_z2_min * 60, finIgnoreeS: 0 })
    return partDansLaPlage(ctx, { debut_s: f.debut_s, fin_s: f.fin_s }, params)
  },
}

// T8 FC dans la plage du bloc : même calcul sur toute la phase, sans attendre
// l'entrée en Z2.
export const T8: ModuleTest = {
  id: 'T8',
  nom: 'FC dans la plage du bloc',
  version: 1,
  mode: 'plage',
  parametres: PARAMETRES_FC,
  calculer(ctx, params) {
    return partDansLaPlage(ctx, ctx.phase, params)
  },
}
