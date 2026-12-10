// Contrat d'un module de test de séance (section 5 de la spec, niveau 1 :
// définition du test, dans le code). Un module est une fonction pure : il ne
// lit ni la base ni le réseau, tout vient du contexte.
import type { Signal, ParametresCommuns } from './signal.js'
import type { ParametresDecrochage } from './derive.js'
import type { Intervalle } from './fenetre.js'
import type { Decoupage } from './phases.js'
import type { Bloc, EtapeDeroulee } from './blocs.js'

export type ModeScore = 'plage' | 'borne_haute' | 'borne_basse' | 'cible_delta' | 'booleen'

export interface DefinitionParametre {
  cle: string
  libelle: string
  unite: string
  defaut: number | null // null : à fixer par séance (coach)
  min?: number
  max?: number
  entier?: boolean
  coach: boolean        // valeur écrite par le coach à la création de la séance
}

// Valeurs saisies sur la séance (coach et Guillaume) utiles aux calculs.
export interface DonneesSeance {
  blocs_prescrits: Bloc[] | null
  duree_prescrite_min: number | null
  nutrition_prevue_g_h: number | null
  nutrition_respectee: boolean | null
  nutrition_realisee_g_h: number | null
}

export interface ContexteTest {
  signal: Signal
  phase: Intervalle           // phase désignée par le rôle du test dans le gabarit
  fcEntreeZ2: number | null   // borne basse de la zone Z2 (fc_zones), null si absente
  communs: ParametresCommuns
  decrochage: ParametresDecrochage
  seance: DonneesSeance
  decoupage: Decoupage | null // phases de l'activité (T1 bloc par bloc)
  zonesFc: Record<string, [number, number]> // « Z1 » à « Z5 » → [fc_min, fc_max] (fc_zones), zones présentes seulement
  etape: EtapeDeroulee | null // étape prescrite de la phase (tests jugés phase par phase : cible, rôle), null sinon
}

export interface Mesure {
  valeur: number | null
  score: number | null
  reussi: boolean | null // null : aucun critère de réussite fixé
}

export type Representatif = 'oui' | 'non' | 'peut_etre_non'

export interface ResultatCalcul {
  statut: 'evalue' | 'non_evaluable' | 'non_applicable'
  raison?: string                 // pourquoi non évaluable ou non applicable
  phase: Intervalle               // intervalle réellement utilisé
  mesures: Record<string, Mesure> // « principal », ou « brut » et « ajuste »
  representatif: Representatif
  raison_representatif?: string
  details: Record<string, unknown>
}

export type Parametres = Record<string, number | null>

// Définition commune à tous les modules.
export interface DefinitionModule {
  id: string
  nom: string
  version: number
  mode: ModeScore
  parametres: DefinitionParametre[]
  duree_min_calcul_s?: number // phase de cette durée ou moins : calcul impossible (jugé phase par phase : pas de ligne)
}

// Test jugé sur une phase (désignée par son rôle, ou chaque phase retenue).
export interface ModuleTest extends DefinitionModule {
  calculer(ctx: ContexteTest, params: Parametres): ResultatCalcul
}

// Phase d'un groupe de répétitions : intervalle, rang dans l'activité (1 à N)
// et étape prescrite.
export interface PhaseGroupe {
  intervalle: Intervalle
  phase_index: number
  etape: EtapeDeroulee
}

export interface ContexteGroupe {
  signal: Signal
  communs: ParametresCommuns
  phases: PhaseGroupe[] // dans l'ordre, 2 au moins
}

// Test jugé sur un groupe de répétitions (rôle de test « chaque_groupe »).
export interface ModuleGroupe extends DefinitionModule {
  calculerGroupe(ctx: ContexteGroupe, params: Parametres): ResultatCalcul
}

export interface TestNonImplemente {
  id: string
  nom: string
  nonImplemente: true
}

export const MESURE_VIDE: Mesure = { valeur: null, score: null, reussi: null }

export function nonEvaluable(phase: Intervalle, raison: string, mesures: string[] = ['principal']): ResultatCalcul {
  return {
    statut: 'non_evaluable',
    raison,
    phase,
    mesures: Object.fromEntries(mesures.map(m => [m, MESURE_VIDE])),
    representatif: 'oui',
    details: {},
  }
}
