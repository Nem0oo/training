// Paramètres communs modifiables (section 7), avec unité et bornes de
// validation. La méthode de pente (Theil-Sen) n'a qu'une valeur possible : elle
// est affichée mais pas modifiable.
import { PARAMETRES_COMMUNS_DEFAUT as D } from './signal.js'
import type { DefinitionParametre } from './types.js'

export const DEFINITIONS_COMMUNES: DefinitionParametre[] = [
  { cle: 'allure_max_s_km', libelle: 'Allure la plus lente retenue', unite: 's/km', defaut: D.allure_max_s_km, min: 300, max: 1200, entier: true, coach: false },
  { cle: 'lissage_signal_s', libelle: 'Lissage FC et allure', unite: 's', defaut: D.lissage_signal_s, min: 1, max: 600, coach: false },
  { cle: 'lissage_altitude_s', libelle: 'Lissage altitude', unite: 's', defaut: D.lissage_altitude_s, min: 1, max: 600, coach: false },
  { cle: 'fenetre_pente_s', libelle: 'Fenêtre de pente', unite: 's', defaut: D.fenetre_pente_s, min: 10, max: 600, coach: false },
  { cle: 'plafond_z2_min', libelle: "Plafond d'attente de la Z2", unite: 'min', defaut: D.plafond_z2_min, min: 0, max: 120, coach: false },
  { cle: 'lissage_rendement_s', libelle: 'Lissage du rendement', unite: 's', defaut: D.lissage_rendement_s, min: 1, max: 1800, coach: false },
  { cle: 'echantillonnage_pente', libelle: 'Échantillonnage de la pente (points au plus)', unite: 'points', defaut: D.echantillonnage_pente, min: 3, max: 5000, entier: true, coach: false },
  { cle: 'echantillonnage_detail', libelle: 'Échantillonnage du détail stocké (points environ)', unite: 'points', defaut: D.echantillonnage_detail, min: 50, max: 5000, entier: true, coach: false },
]
