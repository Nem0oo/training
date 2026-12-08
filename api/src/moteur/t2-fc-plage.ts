import { fenetreAnalysee, type Intervalle } from './fenetre.js'
import type { EtapeDeroulee } from './blocs.js'
import { nonEvaluable, type ContexteTest, type ModuleTest, type ResultatCalcul } from './types.js'

// T2 FC dans la plage (section 8), sur une phase dont la cible est une FC :
// la plage de bpm (fc_cible) ou les bornes de la zone (zone_cible, table
// fc_zones) de l'étape prescrite. Une phase EF est jugée dès l'entrée en Z2
// (au plus tard au plafond), une phase de bloc sur toute sa durée. Une phase
// sans cible FC est non évaluable.
// Chaque point compte jusqu'au suivant, 10 s au plus (le dernier compte comme
// l'écart précédent) ; seuls les points valides (FC et allure) comptent.

export interface CibleFc {
  zone?: string
  fc: [number, number]
}

// Cible FC d'une étape, ou la raison pour laquelle elle n'en a pas.
function cible(ctx: ContexteTest, e: EtapeDeroulee): CibleFc | string {
  if (e.fc_cible) return { fc: e.fc_cible }
  const zone = e.zone_cible
  if (zone) return ctx.zonesFc[zone] ? { zone, fc: ctx.zonesFc[zone] } : `zone ${zone} absente des zones de FC`
  return 'aucune cible FC'
}

function calculer(ctx: ContexteTest): ResultatCalcul {
  const e = ctx.etape
  if (!e) return nonEvaluable(ctx.phase, 'pas d\'étape prescrite pour la phase')
  const c = cible(ctx, e)
  if (typeof c === 'string') return nonEvaluable(ctx.phase, c)
  let intervalle: Intervalle = ctx.phase
  if (e.role === 'ef') {
    if (ctx.fcEntreeZ2 == null) return nonEvaluable(ctx.phase, 'zone Z2 absente des zones de FC')
    const f = fenetreAnalysee(ctx.signal, ctx.phase, { fcEntreeZ2: ctx.fcEntreeZ2, plafondZ2S: ctx.communs.plafond_z2_min * 60, finIgnoreeS: 0 })
    intervalle = { debut_s: f.debut_s, fin_s: f.fin_s }
  }

  const { t, valide, fcBrute } = ctx.signal
  const [fcMin, fcMax] = c.fc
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
  if (total === 0) return nonEvaluable(intervalle, 'aucun point avec FC et allure dans la phase')
  const valeur = (dedans / total) * 100
  return {
    statut: 'evalue',
    phase: intervalle,
    mesures: { principal: { valeur, score: valeur, reussi: null } },
    representatif: 'oui',
    details: {
      role_phase: e.role ?? null,
      cible: c,
      au_dessus_pct: (dessus / total) * 100,
      en_dessous_pct: (dessous / total) * 100,
      temps_compte_s: total,
    },
  }
}

export const T2: ModuleTest = {
  id: 'T2',
  nom: 'FC dans la plage',
  version: 3,
  mode: 'plage',
  parametres: [],
  calculer: ctx => calculer(ctx),
}
