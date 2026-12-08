import { minetti, rollMean } from './signal.js'
import { MESURE_VIDE, nonEvaluable, type ContexteTest, type Mesure, type ModuleTest, type ResultatCalcul } from './types.js'

// T7 Allure tenue (section 8), sur une phase qui a une fourchette d'allure
// [min, max] en s/km (min = la plus rapide). Calculé en allure brute et en
// allure ajustée à la pente (mesures `brut` et `ajuste`), sans trancher.
// Intervalle entier de la phase [début, fin[ (le point de la fin ouvre la
// phase suivante), sans attente de zone de FC ni temps ignoré.
// Un point compte jusqu'au suivant, 10 s au plus (le dernier comme l'écart
// précédent). Points valides : vitesse présente et allure sous l'allure
// maximale retenue ; la FC n'est pas nécessaire.
// Seuil de durée = 6 × lissage du signal (6 points indépendants) :
// - phase d'au moins le seuil : part du temps où l'allure lissée (lissage du
//   signal) est dans la fourchette ; reussi = null ;
// - phase plus courte : allure moyenne = durée ÷ distance (intégrale de la
//   vitesse brute, ou ajustée) ; score = écart à la borne la plus proche
//   (positif = trop lent) ; reussi = dans la fourchette.

const PART_VALIDE_MIN = 0.5

type Version = 'brut' | 'ajuste'
type ParVersion<T> = Record<Version, T>

function ecart(allure: number, [min, max]: [number, number]): number {
  return allure < min ? allure - min : allure > max ? allure - max : 0
}

function calculer(ctx: ContexteTest): ResultatCalcul {
  const { signal: s, phase, communs } = ctx
  const cible = ctx.etape?.allure_s_km
  if (!cible) return { ...nonEvaluable(phase, 'pas de fourchette d\'allure sur la phase', ['brut', 'ajuste']), statut: 'non_applicable' }
  const duree = phase.fin_s - phase.debut_s
  const seuil = 6 * communs.lissage_signal_s
  const vmin = 1000 / communs.allure_max_s_km
  const n = s.t.length

  const valide = s.vitesseBrute.map(v => Number.isFinite(v) && v >= vmin)
  const idx: number[] = []
  for (let i = 0; i < n; i++) if (s.t[i] >= phase.debut_s && s.t[i] < phase.fin_s) idx.push(i)
  const dt = (i: number) => (i < n - 1 ? Math.min(s.t[i + 1] - s.t[i], 10) : n > 1 ? Math.min(s.t[i] - s.t[i - 1], 10) : 0)
  const tempsValide = idx.reduce((a, i) => a + (valide[i] ? dt(i) : 0), 0)
  if (duree <= 0 || tempsValide < PART_VALIDE_MIN * duree) {
    return nonEvaluable(phase, `points valides sur moins de 50 % de la phase (${Math.round((tempsValide / Math.max(duree, 1)) * 100)} %)`, ['brut', 'ajuste'])
  }
  const altitude = idx.some(i => Number.isFinite(s.altitude[i]))

  // Allure moyenne : temps valide ÷ distance parcourue pendant ce temps.
  const distance: ParVersion<number> = { brut: 0, ajuste: 0 }
  for (const i of idx) {
    if (!valide[i]) continue
    distance.brut += s.vitesseBrute[i] * dt(i)
    distance.ajuste += s.vitesseBrute[i] * minetti(s.pente[i]) * dt(i)
  }
  const moyenne: ParVersion<number | null> = {
    brut: (tempsValide / distance.brut) * 1000,
    ajuste: altitude ? (tempsValide / distance.ajuste) * 1000 : null,
  }
  const ecarts: ParVersion<number | null> = {
    brut: ecart(moyenne.brut!, cible),
    ajuste: moyenne.ajuste == null ? null : ecart(moyenne.ajuste, cible),
  }

  // Part du temps : allure lissée sur les points valides.
  const long = duree >= seuil
  const parts: { dans: ParVersion<number | null>; lent: ParVersion<number | null>; rapide: ParVersion<number | null> } | null = long
    ? { dans: { brut: null, ajuste: null }, lent: { brut: null, ajuste: null }, rapide: { brut: null, ajuste: null } }
    : null
  if (parts) {
    const lissee = rollMean(s.t, s.vitesseBrute.map((v, i) => (valide[i] ? v : NaN)), communs.lissage_signal_s)
    for (const v of ['brut', 'ajuste'] as const) {
      if (v === 'ajuste' && !altitude) continue
      let total = 0
      let dans = 0
      let lent = 0
      let rapide = 0
      for (const i of idx) {
        const vit = v === 'brut' ? lissee[i] : lissee[i] * minetti(s.pente[i])
        if (!valide[i] || !Number.isFinite(vit) || vit <= 0) continue
        const allure = 1000 / vit
        total += dt(i)
        if (allure < cible[0]) rapide += dt(i)
        else if (allure > cible[1]) lent += dt(i)
        else dans += dt(i)
      }
      if (total === 0) continue
      parts.dans[v] = (dans / total) * 100
      parts.lent[v] = (lent / total) * 100
      parts.rapide[v] = (rapide / total) * 100
    }
  }

  const mesure = (v: Version): Mesure => {
    if (v === 'ajuste' && !altitude) return MESURE_VIDE
    if (parts) {
      const p = parts.dans[v]
      return { valeur: p, score: p, reussi: null }
    }
    return { valeur: moyenne[v], score: ecarts[v], reussi: ecarts[v] === 0 }
  }
  return {
    statut: 'evalue',
    phase,
    mesures: { brut: mesure('brut'), ajuste: mesure('ajuste') },
    representatif: 'oui',
    details: {
      mode: long ? 'part_du_temps' : 'allure_moyenne',
      seuil_s: seuil,
      duree_s: duree,
      cible_s_km: cible,
      allure_moyenne_s_km: moyenne,
      ecart_s_km: ecarts,
      part_dans_cible_pct: parts?.dans ?? null,
      trop_lent_pct: parts?.lent ?? null,
      trop_rapide_pct: parts?.rapide ?? null,
      ...(altitude ? {} : { raison_ajuste: 'altitude absente sur la phase : allure ajustée impossible' }),
    },
  }
}

export const T7: ModuleTest = {
  id: 'T7',
  nom: 'Allure tenue',
  version: 1,
  mode: 'cible_delta',
  parametres: [],
  calculer: ctx => calculer(ctx),
}
