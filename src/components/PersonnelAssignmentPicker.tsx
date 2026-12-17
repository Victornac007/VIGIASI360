import React, { useMemo } from 'react';
import { Check, UserCheck, UserPlus, Users, X } from 'lucide-react';
import type { CrewTeam, UserProfile } from '../types/logistics';
import { buildTechnicianDirectory } from '../utils/schedulingAvailabilityEngine';

function deriveCrewIdFromTechnicians(
  selectedTechIds: string[],
  directoryById: Map<string, { crewId: string }>
): string | null {
  if (selectedTechIds.length === 0) return null;
  const crewIds = new Set<string>();
  for (const id of selectedTechIds) {
    const entry = directoryById.get(id);
    if (entry?.crewId) crewIds.add(entry.crewId);
  }
  return crewIds.size === 1 ? Array.from(crewIds)[0] : null;
}

interface PersonnelAssignmentPickerProps {
  crews: CrewTeam[];
  users: UserProfile[];
  selectedCrewId: string | null;
  selectedMemberUids: string[];
  onChange: (nextCrewId: string | null, nextMemberUids: string[]) => void;
  label?: string;
  compact?: boolean;
  selectId?: string;
}

export const PersonnelAssignmentPicker: React.FC<PersonnelAssignmentPickerProps> = ({
  crews,
  users,
  selectedCrewId,
  selectedMemberUids,
  onChange,
  label = 'Cuadrilla y técnicos asignados',
  compact = false,
  selectId,
}) => {
  const directory = useMemo(() => buildTechnicianDirectory(users, crews), [users, crews]);
  const techById = useMemo(
    () => new Map(directory.map((t) => [t.id, t])),
    [directory]
  );
  const crewById = useMemo(() => new Map(crews.map((c) => [c.id, c])), [crews]);

  const selectedSet = useMemo(() => new Set(selectedMemberUids), [selectedMemberUids]);

  const getCrewTechnicianIds = (crew: CrewTeam): string[] => {
    const matched = directory
      .filter(
        (t) =>
          t.crewId === crew.id ||
          (crew.memberUids ?? []).includes(t.id) ||
          crew.members.some(
            (m) => m.trim().toLowerCase() === t.displayName.trim().toLowerCase()
          )
      )
      .map((t) => t.id);
    if (matched.length > 0) return matched;
    return crew.memberUids ?? [];
  };

  const handleSelectCrew = (nextCrewValue: string) => {
    if (!nextCrewValue) {
      onChange(null, selectedMemberUids);
      return;
    }
    const crew = crewById.get(nextCrewValue);
    if (!crew) {
      onChange(null, selectedMemberUids);
      return;
    }
    const crewIds = getCrewTechnicianIds(crew);
    onChange(crew.id, crewIds);
  };

  const handleToggleTechnician = (techId: string) => {
    const nextIds = selectedSet.has(techId)
      ? selectedMemberUids.filter((id) => id !== techId)
      : [...selectedMemberUids, techId];

    if (nextIds.length === 0) {
      onChange(null, []);
      return;
    }

    const derivedCrew = deriveCrewIdFromTechnicians(nextIds, techById);
    const keepExplicitCrew =
      selectedCrewId &&
      nextIds.some((id) => {
        const tech = techById.get(id);
        const crew = crewById.get(selectedCrewId);
        return (
          tech?.crewId === selectedCrewId ||
          Boolean(crew?.memberUids?.includes(id))
        );
      })
        ? selectedCrewId
        : derivedCrew;

    onChange(keepExplicitCrew ?? null, nextIds);
  };

  const handleClearAll = () => {
    onChange(null, []);
  };

  const selectedTechNames = useMemo(
    () =>
      selectedMemberUids
        .map((id) => techById.get(id)?.displayName)
        .filter((name): name is string => Boolean(name)),
    [selectedMemberUids, techById]
  );

  return (
    <div
      className={`rounded-xl border border-slate-200 bg-slate-50/70 ${
        compact ? 'p-3 space-y-2.5' : 'p-3.5 space-y-3'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
          <Users className="w-3.5 h-3.5 text-blue-700 shrink-0" aria-hidden="true" />
          <span>{label}</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-mono tabular-nums font-semibold text-slate-600">
            {selectedMemberUids.length}{' '}
            {selectedMemberUids.length === 1 ? 'técnico' : 'técnicos'}
          </span>
          {(selectedCrewId || selectedMemberUids.length > 0) && (
            <button
              type="button"
              onClick={handleClearAll}
              className="text-[11px] font-semibold text-slate-500 hover:text-red-700 inline-flex items-center gap-0.5 cursor-pointer"
            >
              <X className="w-3 h-3" aria-hidden="true" />
              Limpiar
            </button>
          )}
        </div>
      </div>

      {/* Base crew selector */}
      <label className="block space-y-1 text-xs font-medium text-slate-700">
        <span className="text-[11px] font-semibold text-slate-600">
          Cuadrilla base (opcional — precarga sus técnicos)
        </span>
        <select
          id={selectId}
          value={selectedCrewId ?? ''}
          onChange={(e) => handleSelectCrew(e.target.value)}
          className={`w-full ${
            compact ? 'min-h-[38px] text-xs' : 'min-h-[42px] text-xs sm:text-sm'
          } px-3 py-1.5 bg-white border border-slate-200 rounded-xl text-slate-900`}
        >
          <option value="">
            {selectedMemberUids.length > 0
              ? 'Equipo personalizado (técnicos individuales)'
              : 'Sin cuadrilla / Selección individual'}
          </option>
          {crews.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} ({c.members.length} téc. · {c.shiftStart}–{c.shiftEnd})
            </option>
          ))}
        </select>
      </label>

      {/* Individual technician toggles */}
      <div className="space-y-1.5">
        <p className="text-[11px] font-semibold text-slate-600">
          Añadir o quitar técnicos de manera individual:
        </p>

        {directory.length === 0 ? (
          <p className="text-xs text-slate-500 italic">
            No hay técnicos registrados todavía en el equipo.
          </p>
        ) : (
          <div
            className={`grid grid-cols-1 sm:grid-cols-2 gap-1.5 ${
              compact ? 'max-h-40' : 'max-h-48'
            } overflow-y-auto pr-0.5`}
          >
            {directory.map((tech) => {
              const isSelected = selectedSet.has(tech.id);
              return (
                <button
                  key={tech.id}
                  type="button"
                  role="checkbox"
                  aria-checked={isSelected}
                  onClick={() => handleToggleTechnician(tech.id)}
                  className={`min-h-[38px] px-2.5 py-1.5 rounded-xl border text-left transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                    isSelected
                      ? 'bg-blue-50 border-blue-400 text-blue-950'
                      : 'bg-white border-slate-200 hover:border-slate-300 text-slate-800'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold truncate">{tech.displayName}</p>
                    <p className="text-[10px] text-slate-500 truncate">
                      {tech.crewName}
                    </p>
                  </div>
                  <span
                    className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 ${
                      isSelected
                        ? 'bg-blue-700 text-white'
                        : 'border border-slate-300 bg-slate-50 text-slate-400'
                    }`}
                  >
                    {isSelected ? (
                      <Check className="w-3.5 h-3.5" aria-hidden="true" />
                    ) : (
                      <UserPlus className="w-3 h-3" aria-hidden="true" />
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {selectedTechNames.length > 0 && (
        <p className="text-[11px] text-blue-900 bg-blue-50/70 border border-blue-200/80 rounded-lg px-2.5 py-1.5 flex items-center gap-1.5">
          <UserCheck className="w-3.5 h-3.5 text-blue-700 shrink-0" aria-hidden="true" />
          <span className="truncate">
            <strong>Asignados:</strong> {selectedTechNames.join(', ')}
          </span>
        </p>
      )}
    </div>
  );
};
