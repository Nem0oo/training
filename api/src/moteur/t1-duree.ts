import { apparierBlocs } from './appariement.js'
import type { EtapeDeroulee } from './blocs.js'
import type { RolePhase } from './phases.js'
import type { Signal } from './signal.js'
import { dureeIntervalle, type Intervalle } from './fenetre.js'
import { nonEvaluable, type ContexteTest, type ModuleTest, type Parametres, type ResultatCalcul } from './types.js'

// T1 Durée (section 8).
// Bloc par bloc quand les phases de l'activité correspondent aux blocs
// prescrits : pour chaque bloc de premier niveau, toute étape qui a une durée
// ou une distance prescrite compte, quel que soit son rôle. Les étapes sont
// additionnées par groupe et par unité (la distance fait foi si l'étape a les
// deux) : « EF » et « Bloc » ensemble, chaque autre rôle à part (une
// récupération ne compense pas une répétition). Chaque somme est comparée à
// sa prescription : valeur fixe dans le delta du coach, plage telle quelle.
// Une étape EF ou Bloc sans durée ni distance rend le test non évaluable ; une
// étape d'un autre rôle sans durée ni distance est affichée sans compter.
// Sinon : durée réalisée de la phase du rôle ÷ durée prescrite.
// La durée compte les arrêts et le temps ignoré (différence d'horodatages).

const ROLES_TRAVAIL = new Set<RolePhase>(['bloc', 'ef'])

export interface MesureBloc {
  roles: RolePhase[]         // rôles des étapes additionnées
  unite: 'min' | 'km'
  realise: number
  prescrit: [number, number] // plage, ou valeur fixe [v, v]
  bornes: [number, number]   // plage de réussite (delta appliqué aux valeurs fixes)
  valeur: number             // réalisé ÷ milieu de la prescription, en %
  reussi: boolean
}

export interface BlocJuge {
  bloc: number
  role: RolePhase | null // rôle du bloc de premier niveau
  compte: boolean
  reussi: boolean | null
  mesures: MesureBloc[]
}

// Distance de la montre (km) parcourue sur l'intervalle ; null si absente.
function distanceSur(s: Signal, p: Intervalle): number | null {
  let debut = NaN
  let fin = NaN
  for (let i = 0; i < s.t.length; i++) {
    if (!Number.isFinite(s.distance[i])) continue
    if (s.t[i] >= p.debut_s && Number.isNaN(debut)) debut = s.distance[i]
    if (s.t[i] <= p.fin_s) fin = s.distance[i]
  }
  return Number.isFinite(debut) && Number.isFinite(fin) ? fin - debut : null
}

function jugerBloc(ctx: ContexteTest, index: number, role: RolePhase | null, etapes: { etape: EtapeDeroulee; phase: Intervalle }[], bas: number, haut: number): BlocJuge | string {
  type Somme = { roles: RolePhase[]; unite: 'min' | 'km'; realise: number; prescrit: [number, number]; bornes: [number, number]; cible: number }
  const sommes = new Map<string, Somme>()
  for (const { etape, phase } of etapes) {
    const r = etape.role
    if (!r) continue
    const unite = etape.distance_km ? 'km' : etape.duree_min ? 'min' : null
    if (!unite) {
      if (ROLES_TRAVAIL.has(r)) return `bloc ${index + 1} : étape sans durée ni distance prescrite`
      continue
    }
    const [lo, hi] = (unite === 'km' ? etape.distance_km : etape.duree_min)!
    const realise = unite === 'km' ? distanceSur(ctx.signal, phase) : dureeIntervalle(phase) / 60
    if (realise === null) return `bloc ${index + 1} : distance de l'activité absente`
    const fixe = lo === hi
    const cle = `${ROLES_TRAVAIL.has(r) ? 'travail' : r}/${unite}`
    const m = sommes.get(cle) ?? { roles: [], unite, realise: 0, prescrit: [0, 0], bornes: [0, 0], cible: 0 }
    if (!m.roles.includes(r)) m.roles.push(r)
    m.realise += realise
    m.prescrit = [m.prescrit[0] + lo, m.prescrit[1] + hi]
    m.bornes = [m.bornes[0] + (fixe ? (lo * bas) / 100 : lo), m.bornes[1] + (fixe ? (hi * haut) / 100 : hi)]
    m.cible += (lo + hi) / 2
    sommes.set(cle, m)
  }
  if (!sommes.size) return { bloc: index, role, compte: false, reussi: null, mesures: [] }
  const mesures: MesureBloc[] = [...sommes.values()].map(m => ({
    roles: m.roles,
    unite: m.unite,
    realise: m.realise,
    prescrit: m.prescrit,
    bornes: m.bornes,
    valeur: (m.realise / m.cible) * 100,
    reussi: m.realise >= m.bornes[0] - 1e-9 && m.realise <= m.bornes[1] + 1e-9,
  }))
  return { bloc: index, role, compte: true, reussi: mesures.every(m => m.reussi), mesures }
}

// Blocs jugés un par un ; null si les phases ne correspondent pas aux blocs.
function parBloc(ctx: ContexteTest, bas: number, haut: number): ResultatCalcul | null {
  const blocs = ctx.seance.blocs_prescrits
  const parBlocs = apparierBlocs(blocs, ctx.decoupage)
  if (!parBlocs) return null
  const juges: BlocJuge[] = []
  for (let b = 0; b < parBlocs.length; b++) {
    const j = jugerBloc(ctx, b, blocs![b].role ?? null, parBlocs[b], bas, haut)
    if (typeof j === 'string') return nonEvaluable(ctx.phase, j)
    juges.push(j)
  }
  const comptes = juges.filter(j => j.compte)
  if (!comptes.length) return null
  const toutes = comptes.flatMap(j => j.mesures)
  const decisive = toutes.reduce((pire, m) => (Math.abs(m.valeur - 100) > Math.abs(pire.valeur - 100) ? m : pire))
  return {
    statut: 'evalue',
    phase: { debut_s: 0, fin_s: ctx.signal.duree_s },
    mesures: { principal: { valeur: decisive.valeur, score: decisive.valeur, reussi: comptes.every(j => j.reussi) } },
    representatif: 'oui',
    details: { blocs: juges },
  }
}

function surPhase(ctx: ContexteTest, params: Parametres): ResultatCalcul {
  const prescrite = ctx.seance.duree_prescrite_min
  if (prescrite == null || prescrite <= 0) return nonEvaluable(ctx.phase, 'durée prescrite absente')
  const realisee = dureeIntervalle(ctx.phase)
  const valeur = (realisee / (prescrite * 60)) * 100
  const { delta_min_pct: bas, delta_max_pct: haut } = params
  return {
    statut: 'evalue',
    phase: ctx.phase,
    mesures: { principal: { valeur, score: valeur, reussi: bas == null || haut == null ? null : valeur >= bas && valeur <= haut } },
    representatif: 'oui',
    details: { duree_realisee_s: realisee, duree_prescrite_min: prescrite },
  }
}

export const T1: ModuleTest = {
  id: 'T1',
  nom: 'Durée',
  version: 3,
  mode: 'cible_delta',
  parametres: [
    { cle: 'delta_min_pct', libelle: 'Delta bas autour de la durée prescrite', unite: '%', defaut: 95, min: 0, max: 200, coach: true },
    { cle: 'delta_max_pct', libelle: 'Delta haut autour de la durée prescrite', unite: '%', defaut: 105, min: 0, max: 300, coach: true },
  ],
  calculer(ctx, params) {
    const { delta_min_pct: bas, delta_max_pct: haut } = params
    return (bas != null && haut != null ? parBloc(ctx, bas, haut) : null) ?? surPhase(ctx, params)
  },
}
