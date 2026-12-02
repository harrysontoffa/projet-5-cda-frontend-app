// Colonnes de la table absence_type
export interface AbsenceType {
  id_absence_type: number
  label: string
  description: string | null
  is_active: boolean
  deducts_balance: boolean
}

// Demande déjà enregistrée pour l'utilisateur connecté
export interface ExistingAbsence {
  id_absence: number
  start_date: string
  end_date: string
  status: string
}

// Données envoyées au serveur. RG-DEM-05, 07 et 08 : working_days, id_user,
// status et created_at sont fixés par le serveur, jamais par le navigateur.
export interface AbsenceRequestPayload {
  id_absence_type: number
  start_date: string
  end_date: string
  comment: string | null
}

// RG-DEM-06 : première demande PENDING ou APPROVED qui chevauche la période
export function findOverlap(absences: ExistingAbsence[], start: string, end: string) {
  return absences.find(
    (absence) =>
      (absence.status === 'PENDING' || absence.status === 'APPROVED') &&
      start <= absence.end_date &&
      end >= absence.start_date,
  )
}

// Libellé d'une demande bloquante
export const statusLabel = (absence: ExistingAbsence) =>
  absence.status === 'APPROVED' ? 'approuvée' : 'en attente'
