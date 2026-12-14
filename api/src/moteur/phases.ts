// Découpage d'une activité en phases (section 4 de la spec). La séance
// Training définit ses phases, dans l'ordre ; les tours de la montre donnent
// seulement les heures de passage d'une phase à la suivante :
// - séance programmée (tours avec index d'étape) : une phase par passage dans
//   une étape, les tours automatiques à l'intérieur d'une étape ne coupent pas ;
// - sinon : seul un appui manuel coupe, à la fin du tour appuyé.
// Le début d'un tour est le début du tour précédent plus sa durée
// (`duration_s`, à la milliseconde) : l'heure de début du FIT n'est qu'à la
// seconde. Sans durée du tour précédent, l'heure de début du tour fait foi.
// La fin de la dernière phase est la durée de l'activité.
import type { GarminLap } from '../garmin/client.js'
import type { Intervalle } from './fenetre.js'

export const ROLES_PHASE = ['echauffement', 'ef', 'bloc', 'recuperation', 'retour_calme'] as const
export type RolePhase = typeof ROLES_PHASE[number]

export interface Phase extends Intervalle {
  role: RolePhase | null // null : rôle inconnu
}

export interface Decoupage {
  phases: Phase[]
  conforme: boolean // les phases de l'activité correspondent à celles de la séance
  raison?: string
}

function coupures(laps: GarminLap[], t0: number, dureeS: number): number[] {
  const heure = (l: GarminLap) => (l.start_time ? (Date.parse(l.start_time) - t0) / 1000 : null)
  const debuts: (number | null)[] = []
  laps.forEach((l, i) => {
    const prec = i > 0 ? debuts[i - 1] : null
    const duree = i > 0 ? laps[i - 1].duration_s : null
    debuts.push(prec != null && duree != null ? prec + duree : heure(l))
  })
  const res: number[] = []
  const programmee = laps.some(l => l.wkt_step_index != null)
  for (let i = 1; i < laps.length; i++) {
    const coupe = programmee
      ? laps[i].wkt_step_index !== laps[i - 1].wkt_step_index
      : laps[i - 1].trigger === 'manual'
    const s = debuts[i]
    if (coupe && s != null && s > 0 && s < dureeS) res.push(s)
  }
  return res
}

export function decouper(laps: GarminLap[], debutActivite: string, dureeS: number, prescrites: RolePhase[] | null): Decoupage {
  const bornes = [0, ...coupures(laps, Date.parse(debutActivite), dureeS), dureeS]
  const intervalles = bornes.slice(1).map((fin, i) => ({ debut_s: bornes[i], fin_s: fin }))
  // Exactement une phase de plus que la séance : la dernière est rattachée à la précédente.
  if (prescrites?.length && intervalles.length === prescrites.length + 1) {
    const derniere = intervalles.pop()!
    intervalles[intervalles.length - 1].fin_s = derniere.fin_s
  }
  if (!prescrites?.length) {
    return { phases: intervalles.map(p => ({ ...p, role: null })), conforme: false, raison: 'phases de la séance non renseignées' }
  }
  if (prescrites.length !== intervalles.length) {
    return {
      phases: intervalles.map(p => ({ ...p, role: null })),
      conforme: false,
      raison: `${intervalles.length} phases dans l'activité, ${prescrites.length} prévues par la séance`,
    }
  }
  return { phases: intervalles.map((p, i) => ({ ...p, role: prescrites[i] })), conforme: true }
}

// Rôle de phase sur lequel porte un test (gabarit).
// chaque_phase : chaque phase retenue par la ligne du gabarit (rôle de phase,
// cible), un résultat par phase (l'évaluation les énumère, voir evaluer.ts).
// chaque_groupe : chaque groupe de répétitions (phases d'un même nœud des
// blocs prescrits, rôles de la ligne du gabarit), un résultat par groupe.
export type RoleTest = 'partie_ef' | 'bloc' | 'entiere' | 'bloc_ou_entiere' | 'chaque_phase' | 'chaque_groupe'

export interface PhaseTest {
  intervalle: Intervalle | null
  absente?: true  // la séance n'a pas cette phase (test non applicable)
  raison?: string // rôles inconnus (test non évaluable)
}

export function phasePourRole(d: Decoupage, role: RoleTest, dureeS: number): PhaseTest {
  const entiere = { debut_s: 0, fin_s: dureeS }
  if (role === 'entiere') return { intervalle: entiere }
  // Rôles inconnus : une phase unique est l'activité entière, sans bloc.
  const unique = !d.conforme && d.phases.length === 1
  if (!d.conforme && !unique) return { intervalle: null, raison: d.raison }
  const blocs = d.conforme ? d.phases.filter(p => p.role === 'bloc') : []
  const bloc = blocs.length ? { debut_s: blocs[0].debut_s, fin_s: blocs[blocs.length - 1].fin_s } : null
  switch (role) {
    case 'partie_ef': return { intervalle: bloc ? { debut_s: 0, fin_s: bloc.debut_s } : entiere }
    case 'bloc': return bloc ? { intervalle: bloc } : { intervalle: null, absente: true }
    case 'bloc_ou_entiere': return { intervalle: bloc ?? entiere }
    case 'chaque_phase': case 'chaque_groupe': return { intervalle: entiere }
  }
}
