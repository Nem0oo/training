export type SeanceType = 'endurance' | 'fractionne' | 'cotes' | 'recuperation' | 'competition' | 'autre'
export type SeanceEtat = 'planifiee' | 'en_cours' | 'terminee' | 'annulee'
export type SeanceCategorie = 'cardio' | 'renforcement' | 'competition' | 'autre'
export type NatureEffort = 'continu' | 'repetition_courte' | 'non_applicable'
export type ZoneCible = 'Z1' | 'Z2' | 'Z3' | 'Z4' | 'Z5'

// Durée (min) ou distance (km) prescrite : valeur fixe ou plage [bas, haut].
export type ValeurPrescrite = number | [number, number]

// Bloc de la séance tel que poussé sur la montre : une étape (durée et/ou
// distance, cible FC en zone ou en bpm ou fourchette d'allure en s/km, pas
// les deux) ou un groupe
// d'étapes (etapes), répété `repetitions` fois. Rôle hérité du parent s'il est
// absent. Les anciens blocs n'ont que zone_cible et duree_min.
export interface BlocPrescrit {
  role?: RolePhase
  libelle?: string
  zone_cible?: ZoneCible
  fc_cible?: [number, number]
  allure_min_s_km?: number // fourchette d'allure en s/km : la plus rapide
  allure_max_s_km?: number // la plus lente
  duree_min?: ValeurPrescrite
  distance_km?: ValeurPrescrite
  repetitions?: number
  sans_derniere_recuperation?: boolean // la montre saute la récupération finale de la dernière répétition
  etapes?: BlocPrescrit[]
}

export interface Seance {
  id: string
  nom: string
  date: string
  contenu: string
  type: SeanceType
  etat: SeanceEtat
  commentaire_coach: string
  condition_signalee: boolean
  garmin_activity_id: string | null
  // Valeurs du coach et saisie de la nutrition, pour les tests de séance.
  duree_prescrite_min: number | null
  nutrition_prevue_g_h: number | null
  nutrition_respectee: boolean | null
  nutrition_realisee_g_h: number | null
  phases_prescrites: RolePhase[] | null
  parametres_coach: Record<string, Record<string, number | null>> | null
  categorie: SeanceCategorie
  nature_effort: NatureEffort
  blocs_prescrits: BlocPrescrit[] | null
  tags: string[]
  // Distance de l'activité Garmin liée — renseignée par l'API quand l'activité
  // est récupérée, jamais écrite par l'UI/MCP.
  distance_realisee_km: number | null
  created_at: string
  updated_at: string
}

// Un point par semaine ISO (lundi), cumulé depuis la première séance du plan.
export interface VolumePoint {
  semaine: string
  cumule_realise_km: number
}

export interface Stats {
  total_seances: number
  par_type: Partial<Record<SeanceType, number>>
  par_etat: Partial<Record<SeanceEtat, number>>
  seances_cette_semaine: number
}

export interface VMA {
  id: string
  valeur: number
  date_test: string
  note: string
  created_at: string
}

export interface ParametreTest {
  cle: string
  libelle: string
  unite: string
  defaut: number | null
  valeur: number | null
  min?: number
  max?: number
  entier?: boolean
  coach: boolean
}

export interface ParametresTests {
  methode_pente: string
  communs: ParametreTest[]
  tests: { id: string; nom: string; implemente: boolean; version: number | null; parametres: ParametreTest[] }[]
}

export interface FCZone {
  id: string
  nom: string
  fc_min: number
  fc_max: number
  ordre: number
  created_at: string
  updated_at: string
}

export type RolePhase = 'echauffement' | 'ef' | 'bloc' | 'recuperation' | 'retour_calme'

export interface Mesure {
  valeur: number | null
  score: number | null
  reussi: boolean | null
}

export interface ResultatTest {
  test_id: string
  nom: string
  version: number
  role: string
  phase_index: number | null // tests par phase (T2, T3 sur les blocs, T7) : rang de la phase dans l'activité, sinon null
  statut: 'evalue' | 'non_evaluable' | 'non_applicable'
  raison: string | null
  phase: { debut_s: number; fin_s: number }
  mesures: Record<string, Mesure>
  representatif: 'oui' | 'non' | 'peut_etre_non'
  raison_representatif: string | null
  parametres: { test: Record<string, number | null> } & Record<string, unknown>
  details: Record<string, unknown>
}

export interface DetailSeance {
  t: number[]
  fc: (number | null)[]
  allure_s_km: (number | null)[]
  rendement_brut: (number | null)[]
  rendement_ajuste: (number | null)[]
  altitude: (number | null)[]
}

export interface Calcul {
  id: string
  garmin_activity_id: string
  calcule_le: string
  valide_le: string | null
  decoupage: { conforme: boolean; raison?: string; phases: { debut_s: number; fin_s: number; role: RolePhase | null }[] }
  contexte: {
    duree_s: number
    distance_km: number | null
    fc_moyenne: number | null
    allure_moyenne_s_km: number | null
    denivele_positif_m: number
    denivele_negatif_m: number
    temperature_moyenne_c: number | null
    points?: { total: number; exclus: number } // absent des calculs antérieurs
  }
  detail: DetailSeance
  resultats: ResultatTest[]
}

// Activité Garmin du jour d'une séance, proposée pour la lier.
export interface ActiviteGarmin {
  activity_id: string
  name: string | null
  start_time_local: string | null
  duration_s: number | null
  distance_km: number | null
  type: string | null
  seance_liee: { id: string; nom: string } | null
}

// Forme du jour (GET /seances/:id/forme) : VFC et sommeil de la nuit qui finit
// ce jour-là, FC au repos, Body Battery et stress du jour. Section absente chez Garmin : null.
export interface FormeDuJour {
  date: string
  recupere_le: string
  hrv: { last_night_avg_ms: number; weekly_avg_ms: number | null; status: string | null; balanced_low_ms: number | null; balanced_upper_ms: number | null } | null
  resting_hr: { bpm: number; last_7_days_avg_bpm: number | null } | null
  body_battery: { at_wake: number | null; highest: number | null; lowest: number | null; activities: { activity_id: string; impact: number | null }[] } | null
  stress: { average: number } | null
  sleep: { score: number | null; duration_s: number; deep_s: number | null; light_s: number | null; rem_s: number | null; awake_s: number | null } | null
}

export interface ResultatsSeance {
  courant: Calcul | null
  en_attente: Calcul | null
}

// Séance envoyée par le formulaire : phases et durée prescrites absentes quand
// elles n'ont pas été modifiées à la main (l'API les calcule depuis les blocs).
export type DonneesSeance = Omit<Seance, 'id' | 'created_at' | 'updated_at' | 'phases_prescrites' | 'duree_prescrite_min'>
  & Partial<Pick<Seance, 'phases_prescrites' | 'duree_prescrite_min'>>
