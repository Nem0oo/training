import { apparierBlocs, type EtapePhase } from './appariement.js'
import type { RolePhase } from './phases.js'
import { fenetreAnalysee, type Intervalle } from './fenetre.js'
import { nonEvaluable, type ContexteTest, type ModuleTest, type ResultatCalcul } from './types.js'

// T2 FC dans la plage (section 8), bloc par bloc. Les phases de l'activité
// doivent correspondre aux blocs prescrits. Pour chaque bloc de premier
// niveau, les étapes « EF » et « Bloc » sont jugées sur leur propre cible FC :
// la plage de bpm (fc_cible) ou les bornes de la zone (zone_cible, table
// fc_zones). Une étape EF commence à l'entrée en Z2 (au plus tard au plafond),
// une étape Bloc dès son début. Les autres étapes, et celles qui visent une
// allure (jugées par T7), ne comptent pas. Un bloc dont une étape comptée n'a
// pas de cible FC est non évaluable.
// Chaque point compte jusqu'au suivant, 10 s au plus (le dernier compte comme
// l'écart précédent) ; seuls les points valides (FC et allure) comptent.

const ROLES_COMPTES = new Set(['bloc', 'ef'])

export interface CibleFc {
  zone?: string
  fc: [number, number]
}

export interface BlocFc {
  bloc: number
  role: RolePhase | null // rôle du bloc de premier niveau
  compte: boolean
  statut: 'evalue' | 'non_evaluable' | null // null : bloc non compté
  raison?: string
  cibles?: CibleFc[]
  debut_s?: number // début du temps jugé (entrée en Z2 pour une EF)
  fin_s?: number
  temps_compte_s?: number
  dans_pct?: number
  au_dessus_pct?: number
  en_dessous_pct?: number
}

interface Cumul { total: number; dedans: number; dessus: number; dessous: number }

function cumuler(ctx: ContexteTest, intervalle: Intervalle, [fcMin, fcMax]: [number, number], c: Cumul) {
  const { t, valide, fcBrute } = ctx.signal
  const n = t.length
  for (let i = 0; i < n; i++) {
    if (t[i] < intervalle.debut_s || t[i] > intervalle.fin_s || !valide[i]) continue
    const dt = i < n - 1 ? Math.min(t[i + 1] - t[i], 10) : n > 1 ? Math.min(t[i] - t[i - 1], 10) : 0
    c.total += dt
    if (fcBrute[i] > fcMax) c.dessus += dt
    else if (fcBrute[i] < fcMin) c.dessous += dt
    else c.dedans += dt
  }
}

// Cible FC d'une étape, ou la raison pour laquelle elle n'en a pas.
function cible(ctx: ContexteTest, e: EtapePhase): CibleFc | string {
  if (e.etape.fc_cible) return { fc: e.etape.fc_cible }
  const zone = e.etape.zone_cible
  if (zone) return ctx.zonesFc[zone] ? { zone, fc: ctx.zonesFc[zone] } : `zone ${zone} absente des zones de FC`
  return 'aucune cible FC'
}

function jugerBloc(ctx: ContexteTest, index: number, role: RolePhase | null, etapes: EtapePhase[], c: Cumul): BlocFc {
  const comptees = etapes.filter(e => e.etape.role && ROLES_COMPTES.has(e.etape.role) && !e.etape.allure_s_km)
  if (!comptees.length) return { bloc: index, role, compte: false, statut: null }
  const nonEval = (raison: string): BlocFc => ({ bloc: index, role, compte: true, statut: 'non_evaluable', raison })
  const cibles: CibleFc[] = []
  for (const e of comptees) {
    const ci = cible(ctx, e)
    if (typeof ci === 'string') return nonEval(ci)
    cibles.push(ci)
  }
  const du: Cumul = { total: 0, dedans: 0, dessus: 0, dessous: 0 }
  let debut = Infinity
  let fin = -Infinity
  for (let k = 0; k < comptees.length; k++) {
    const { etape, phase } = comptees[k]
    let intervalle = phase
    if (etape.role === 'ef') {
      if (ctx.fcEntreeZ2 == null) return nonEval('zone Z2 absente des zones de FC')
      const f = fenetreAnalysee(ctx.signal, phase, { fcEntreeZ2: ctx.fcEntreeZ2, plafondZ2S: ctx.communs.plafond_z2_min * 60, finIgnoreeS: 0 })
      intervalle = { debut_s: f.debut_s, fin_s: f.fin_s }
    }
    debut = Math.min(debut, intervalle.debut_s)
    fin = Math.max(fin, intervalle.fin_s)
    cumuler(ctx, intervalle, cibles[k].fc, du)
  }
  if (du.total === 0) return nonEval('aucun point avec FC et allure dans le bloc')
  c.total += du.total
  c.dedans += du.dedans
  c.dessus += du.dessus
  c.dessous += du.dessous
  return {
    bloc: index,
    role,
    compte: true,
    statut: 'evalue',
    cibles: cibles.filter((x, i) => cibles.findIndex(y => y.zone === x.zone && y.fc[0] === x.fc[0] && y.fc[1] === x.fc[1]) === i),
    debut_s: debut,
    fin_s: fin,
    temps_compte_s: du.total,
    dans_pct: (du.dedans / du.total) * 100,
    au_dessus_pct: (du.dessus / du.total) * 100,
    en_dessous_pct: (du.dessous / du.total) * 100,
  }
}

function calculer(ctx: ContexteTest): ResultatCalcul {
  const entiere = { debut_s: 0, fin_s: ctx.signal.duree_s }
  const blocs = ctx.seance.blocs_prescrits
  const parBlocs = apparierBlocs(blocs, ctx.decoupage)
  if (!parBlocs) return nonEvaluable(entiere, 'phases de l\'activité différentes des blocs prescrits (ou pas de blocs)')
  const c: Cumul = { total: 0, dedans: 0, dessus: 0, dessous: 0 }
  const juges = parBlocs.map((etapes, b) => jugerBloc(ctx, b, blocs![b].role ?? null, etapes, c))
  if (c.total === 0) {
    const raisons = [...new Set(juges.filter(j => j.raison).map(j => j.raison!))]
    return { ...nonEvaluable(entiere, raisons.length ? raisons.join(' ; ') : 'aucun bloc EF ou Bloc'), details: { blocs: juges } }
  }
  const valeur = (c.dedans / c.total) * 100
  return {
    statut: 'evalue',
    phase: entiere,
    mesures: { principal: { valeur, score: valeur, reussi: null } },
    representatif: 'oui',
    details: {
      blocs: juges,
      au_dessus_pct: (c.dessus / c.total) * 100,
      en_dessous_pct: (c.dessous / c.total) * 100,
      temps_compte_s: c.total,
    },
  }
}

export const T2: ModuleTest = {
  id: 'T2',
  nom: 'FC dans la plage',
  version: 2,
  mode: 'plage',
  parametres: [],
  calculer: ctx => calculer(ctx),
}
