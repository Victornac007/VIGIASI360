import React, { useMemo, useState } from 'react';
import {
  CalendarClock,
  Check,
  Clock,
  Download,
  Eye,
  FileCheck2,
  History,
  MapPin,
  Plus,
  Shield,
  Users,
  X,
} from 'lucide-react';
import type {
  ApprovalRequest,
  AssetCategory,
  AttendanceLog,
  AuditLog,
  AuditModule,
  ClientAccount,
  CompanyTemplateConfig,
  CrewTeam,
  FieldExecutionRecord,
  SiteAsset,
  SiteLocation,
  UserInvitation,
  UserProfile,
  UserRole,
  WorkOrder,
} from '../types/logistics';
import { REFERENCE_DATE_ISO, WORKSHOP_ORIGIN } from '../data/seedData';
import {
  getRolePermissions,
  ROLE_LABELS,
  summarizeAttendanceForDate,
} from '../utils/governanceEngine';
import {
  buildOperationalAnalyticsCsv,
  calculateOperationalAnalytics,
} from '../utils/analyticsEngine';
import {
  StaffRosterTab,
  type CreateStaffMemberInput,
  type ResetStaffPasswordInput,
  type StaffActionResult,
  type UpdateStaffMemberInput,
} from './StaffRosterTab';
import { ClientsBranchesTab } from './ClientsBranchesTab';
import { TemplatesConfigTab } from './TemplatesConfigTab';

type HubTab =
  | 'clientes'
  | 'plantillas'
  | 'equipos'
  | 'planilla'
  | 'asistencia'
  | 'aprobaciones'
  | 'auditoria'
  | 'analitica';

interface ManagementHubViewProps {
  companyName: string;
  currentUser: UserProfile;
  effectiveRole: UserRole;
  previewRole: UserRole | null;
  onChangePreviewRole: (role: UserRole | null) => void;
  users: UserProfile[];
  invitations: UserInvitation[];
  crews: CrewTeam[];
  clients: ClientAccount[];
  sites: SiteLocation[];
  assets: SiteAsset[];
  templateConfig: CompanyTemplateConfig;
  attendanceLogs: AttendanceLog[];
  approvalRequests: ApprovalRequest[];
  auditLogs: AuditLog[];
  workOrders: WorkOrder[];
  fieldReports: FieldExecutionRecord[];
  onBatchSchedulePreventives?: (onlyOverdue?: boolean) => { count: number; message: string };
  onSaveCrew: (crew: CrewTeam, isNew: boolean) => void;
  onSaveClient: (client: ClientAccount, isNew: boolean) => void;
  onSaveSite: (site: SiteLocation, isNew: boolean) => void;
  onUpdateTemplateConfig: (nextConfig: CompanyTemplateConfig, summary: string) => void;
  onInviteUser: (invitation: UserInvitation) => void;
  onCreateStaffMember: (input: CreateStaffMemberInput) => Promise<StaffActionResult>;
  onUpdateUserProfile: (
    uid: string,
    updates: UpdateStaffMemberInput
  ) => { ok: boolean; message: string };
  onResetStaffPassword: (
    uid: string,
    input: ResetStaffPasswordInput
  ) => Promise<StaffActionResult>;
  onSendPasswordResetEmail: (uid: string) => Promise<{ ok: boolean; message: string }>;
  onResolveApproval: (requestId: string, decision: 'aprobado' | 'rechazado', notes: string) => void;
  onCloseAttendanceLog: (logId: string, checkOutTime: string) => void;
}

const ALL_SPECIALTIES: AssetCategory[] = [
  'Puerta de Emergencia',
  'Cortina Metálica',
  'Aire Acondicionado',
  'Sistema Eléctrico',
  'Puerta de Seguridad',
  'Iluminación',
];

export const ManagementHubView: React.FC<ManagementHubViewProps> = ({
  companyName,
  currentUser,
  effectiveRole,
  previewRole,
  onChangePreviewRole,
  users,
  invitations,
  crews,
  clients,
  sites,
  assets,
  templateConfig,
  attendanceLogs,
  approvalRequests,
  auditLogs,
  workOrders,
  fieldReports,
  onBatchSchedulePreventives,
  onSaveCrew,
  onSaveClient,
  onSaveSite,
  onUpdateTemplateConfig,
  onInviteUser,
  onCreateStaffMember,
  onUpdateUserProfile,
  onResetStaffPassword,
  onSendPasswordResetEmail,
  onResolveApproval,
  onCloseAttendanceLog,
}) => {
  const perms = useMemo(() => getRolePermissions(effectiveRole), [effectiveRole]);
  const realPerms = useMemo(() => getRolePermissions(currentUser.role), [currentUser.role]);
  const [subTab, setSubTab] = useState<HubTab>('clientes');
  const [notice, setNotice] = useState<string | null>(null);

  // Crew builder state
  const [showCrewForm, setShowCrewForm] = useState(false);
  const [editingCrewId, setEditingCrewId] = useState<string | null>(null);
  const [crewName, setCrewName] = useState('');
  const [crewVehicle, setCrewVehicle] = useState('');
  const [crewPhone, setCrewPhone] = useState('');
  const [crewShiftStart, setCrewShiftStart] = useState('08:00');
  const [crewShiftEnd, setCrewShiftEnd] = useState('17:00');
  const [crewLeadUid, setCrewLeadUid] = useState('');
  const [crewMemberUids, setCrewMemberUids] = useState<string[]>([]);
  const [crewSpecialties, setCrewSpecialties] = useState<AssetCategory[]>(['Puerta de Emergencia']);

  // Approvals note map & filter
  const [approvalNotes, setApprovalNotes] = useState<Record<string, string>>({});
  const [approvalFilter, setApprovalFilter] = useState<'pendiente' | 'todas'>('pendiente');

  // Attendance date filter
  const [attendanceDate, setAttendanceDate] = useState<string>(REFERENCE_DATE_ISO);

  // Audit module filter
  const [auditFilter, setAuditFilter] = useState<'todos' | AuditModule>('todos');

  const operarios = useMemo(
    () => users.filter((u) => u.role === 'operario' && u.status === 'activo'),
    [users]
  );

  const pendingApprovalsCount = useMemo(
    () => approvalRequests.filter((r) => r.status === 'pendiente').length,
    [approvalRequests]
  );

  const attendanceSummary = useMemo(
    () => summarizeAttendanceForDate(attendanceLogs, attendanceDate),
    [attendanceLogs, attendanceDate]
  );

  const filteredAttendance = useMemo(
    () => attendanceLogs.filter((l) => l.date === attendanceDate),
    [attendanceLogs, attendanceDate]
  );

  const filteredApprovals = useMemo(
    () =>
      approvalFilter === 'pendiente'
        ? approvalRequests.filter((r) => r.status === 'pendiente')
        : approvalRequests,
    [approvalRequests, approvalFilter]
  );

  const filteredAudit = useMemo(
    () => (auditFilter === 'todos' ? auditLogs : auditLogs.filter((l) => l.module === auditFilter)),
    [auditLogs, auditFilter]
  );

  const openNewCrewBuilder = () => {
    setEditingCrewId(null);
    setCrewName('');
    setCrewVehicle('');
    setCrewPhone('+34 600 112 490');
    setCrewShiftStart('08:00');
    setCrewShiftEnd('17:30');
    setCrewLeadUid(operarios[0]?.uid ?? '');
    setCrewMemberUids(operarios[0] ? [operarios[0].uid] : []);
    setCrewSpecialties(['Puerta de Emergencia', 'Cortina Metálica']);
    setShowCrewForm(true);
  };

  const openEditCrewBuilder = (crew: CrewTeam) => {
    setEditingCrewId(crew.id);
    setCrewName(crew.name);
    setCrewVehicle(crew.vehiclePlate);
    setCrewPhone(crew.phone);
    setCrewShiftStart(crew.shiftStart);
    setCrewShiftEnd(crew.shiftEnd);
    setCrewLeadUid(crew.leadUid ?? '');
    setCrewMemberUids(crew.memberUids ?? []);
    setCrewSpecialties(crew.specialties);
    setShowCrewForm(true);
  };

  const toggleCrewMember = (uid: string) => {
    setCrewMemberUids((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]
    );
  };

  const toggleCrewSpecialty = (spec: AssetCategory) => {
    setCrewSpecialties((prev) =>
      prev.includes(spec) ? prev.filter((s) => s !== spec) : [...prev, spec]
    );
  };

  const handleCrewSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!crewName.trim()) return;
    const memberSet = new Set(crewMemberUids);
    if (crewLeadUid) memberSet.add(crewLeadUid);
    const finalMemberUids = Array.from(memberSet);
    const userMap = new Map(users.map((u) => [u.uid, u]));
    const leadUser = crewLeadUid ? userMap.get(crewLeadUid) : userMap.get(finalMemberUids[0] ?? '');
    const memberNames = finalMemberUids
      .map((uid) => userMap.get(uid)?.displayName)
      .filter((n): n is string => Boolean(n));

    const existing = editingCrewId ? crews.find((c) => c.id === editingCrewId) : undefined;
    const crewPayload: CrewTeam = {
      id: existing ? existing.id : `crew-${Date.now()}`,
      name: crewName.trim(),
      leadUid: leadUser?.uid ?? '',
      leadName: leadUser?.displayName ?? 'Sin líder asignado',
      memberUids: finalMemberUids,
      members: memberNames.length > 0 ? memberNames : ['Equipo en formación'],
      vehiclePlate: crewVehicle.trim() || 'SIN-MAT',
      specialties: crewSpecialties.length > 0 ? crewSpecialties : ['Puerta de Emergencia'],
      status: existing?.status ?? 'Disponible',
      shiftStart: crewShiftStart,
      shiftEnd: crewShiftEnd,
      currentPosition: existing?.currentPosition ?? WORKSHOP_ORIGIN.position,
      currentZoneLabel: existing?.currentZoneLabel ?? 'Base Taller Central · Lista para despacho',
      phone: crewPhone.trim() || '+34 600 000 000',
    };

    onSaveCrew(crewPayload, !existing);
    setShowCrewForm(false);
    setNotice(
      existing
        ? `Cuadrilla ${crewPayload.name} actualizada con ${crewPayload.members.length} integrantes.`
        : `Nueva cuadrilla ${crewPayload.name} creada y lista para programar.`
    );
  };

  const tabItems: Array<{ id: HubTab; label: string; count?: number; visible: boolean }> = [
    {
      id: 'clientes',
      label: 'Clientes y Sucursales',
      count: clients.length,
      visible: perms.canManageCrews,
    },
    {
      id: 'plantillas',
      label: 'Plantillas y Campos',
      count: templateConfig.templates.length,
      visible: perms.canManageUsers,
    },
    { id: 'equipos', label: 'Equipos y Operarios', count: crews.length, visible: perms.canManageCrews },
    { id: 'planilla', label: 'Planilla de Personal', count: users.length, visible: perms.canManageUsers },
    {
      id: 'asistencia',
      label: 'Asistencia GPS',
      count: attendanceSummary.totalActiveCheckIns,
      visible: perms.canManageSchedule,
    },
    {
      id: 'aprobaciones',
      label: 'Aprobaciones',
      count: pendingApprovalsCount,
      visible: perms.canApproveRequests,
    },
    { id: 'auditoria', label: 'Auditoría', count: auditLogs.length, visible: perms.canViewAudit },
    { id: 'analitica', label: 'Analítica y SLAs', visible: perms.canViewAudit },
  ];

  const availableTabs = tabItems.filter((t) => t.visible);
  const activeTab: HubTab = availableTabs.some((t) => t.id === subTab)
    ? subTab
    : availableTabs[0]?.id ?? 'equipos';

  return (
    <div className="space-y-6">
      {/* Superadmin Role Preview Governance Strip */}
      {realPerms.canPreviewRoles && (
        <section className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <Eye className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <h2 className="text-xs font-bold text-slate-900">
                Inspección de vista por rol (Superadmin Creador)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Comprueba exactamente cómo ven la aplicación un Administrador, Supervisor u Operario sin modificar tus privilegios permanentes.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-xl shrink-0">
            {(['superadmin', 'admin', 'supervisor', 'operario'] as UserRole[]).map((role) => {
              const selected = (previewRole ?? currentUser.role) === role;
              return (
                <button
                  key={role}
                  type="button"
                  onClick={() => onChangePreviewRole(role === currentUser.role ? null : role)}
                  className={`min-h-[36px] px-3 py-1 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                    selected
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {role === 'superadmin'
                    ? 'Superadmin'
                    : role === 'admin'
                    ? 'Admin'
                    : role === 'supervisor'
                    ? 'Supervisor'
                    : 'Operario'}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Segmented Sub-Navigation */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {availableTabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`min-h-[42px] px-3.5 py-2 rounded-xl text-xs font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-slate-900 text-white'
                  : 'bg-white border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <span>{tab.label}</span>
              {tab.count !== undefined && (
                <span
                  className={`font-mono tabular-nums text-[11px] ${
                    active ? 'text-amber-300' : 'text-slate-500'
                  }`}
                >
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {notice && (
        <div className="bg-blue-50 border border-blue-200 rounded-xl px-4 py-3 flex items-center justify-between gap-3 text-xs text-blue-900">
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Cerrar notificación"
            className="p-1 text-blue-700 hover:text-blue-900"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* ─── SUB-TAB 0: CLIENTES MANDANTES Y SUCURSALES ──────────────────── */}
      {activeTab === 'clientes' && perms.canManageCrews && (
        <ClientsBranchesTab
          companyName={companyName}
          clients={clients}
          sites={sites}
          assets={assets}
          onSaveClient={onSaveClient}
          onSaveSite={onSaveSite}
          onNotice={setNotice}
        />
      )}

      {/* ─── SUB-TAB 0B: PLANTILLAS DE SERVICIO Y CAMPOS OT ──────────────── */}
      {activeTab === 'plantillas' && perms.canManageUsers && (
        <TemplatesConfigTab
          companyName={companyName}
          templateConfig={templateConfig}
          sites={sites}
          onUpdateTemplateConfig={onUpdateTemplateConfig}
          onNotice={setNotice}
        />
      )}

      {/* ─── SUB-TAB 1: DYNAMIC CREW BUILDER ─────────────────────────────── */}
      {activeTab === 'equipos' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Constructor de equipos y cuadrillas técnicas
              </h2>
              <p className="text-xs text-slate-500">
                Organiza operarios en cuadrillas por turno, vehículo y especialidad para despacho en obra.
              </p>
            </div>
            <button
              type="button"
              onClick={openNewCrewBuilder}
              className="min-h-[44px] px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              Nueva cuadrilla
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {crews.map((crew) => (
              <div
                key={crew.id}
                className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">{crew.name}</h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Líder: <span className="text-slate-700 font-medium">{crew.leadName}</span> ·{' '}
                        <span className="font-mono">{crew.vehiclePlate}</span>
                      </p>
                    </div>
                    <span
                      className={`text-xs font-semibold whitespace-nowrap ${
                        crew.status === 'Disponible'
                          ? 'text-emerald-700'
                          : crew.status === 'En Obra'
                          ? 'text-blue-700'
                          : crew.status === 'En Ruta'
                          ? 'text-amber-700'
                          : 'text-slate-500'
                      }`}
                    >
                      {crew.status}
                    </span>
                  </div>

                  <div className="text-xs text-slate-600 space-y-1">
                    <p>
                      <span className="text-slate-500">Integrantes ({crew.members.length}):</span>{' '}
                      {crew.members.join(' · ')}
                    </p>
                    <p>
                      <span className="text-slate-500">Turno base:</span>{' '}
                      <span className="font-mono tabular-nums text-slate-800">
                        {crew.shiftStart} – {crew.shiftEnd}
                      </span>{' '}
                      · <span className="font-mono text-slate-700">{crew.phone}</span>
                    </p>
                    <p>
                      <span className="text-slate-500">Especialidades:</span>{' '}
                      {crew.specialties.join(' / ')}
                    </p>
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                  <span className="text-xs text-slate-500 truncate">{crew.currentZoneLabel}</span>
                  <button
                    type="button"
                    onClick={() => openEditCrewBuilder(crew)}
                    className="min-h-[38px] px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-medium rounded-lg whitespace-nowrap shrink-0"
                  >
                    Editar equipo
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ─── SUB-TAB 2: GPS ATTENDANCE & WORKED HOURS ────────────────────── */}
      {activeTab === 'asistencia' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white border border-slate-200 rounded-2xl p-4">
              <p className="text-xs text-slate-500">Fichajes activos</p>
              <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-blue-700">
                {attendanceSummary.totalActiveCheckIns}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl p-4">
              <p className="text-xs text-slate-500">Horas registradas</p>
              <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">
                {(attendanceSummary.totalWorkedMinutes / 60).toFixed(1)} h
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl p-4">
              <p className="text-xs text-slate-500">Fuera de radio GPS</p>
              <p
                className={`mt-1 text-2xl font-bold font-mono tabular-nums ${
                  attendanceSummary.outOfRadiusCount > 0 ? 'text-red-700' : 'text-emerald-700'
                }`}
              >
                {attendanceSummary.outOfRadiusCount}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl p-4">
              <p className="text-xs text-slate-500">Retrasos (&gt;10 min)</p>
              <p
                className={`mt-1 text-2xl font-bold font-mono tabular-nums ${
                  attendanceSummary.lateArrivalsCount > 0 ? 'text-amber-700' : 'text-slate-900'
                }`}
              >
                {attendanceSummary.lateArrivalsCount}
              </p>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Registro de asistencia, fichaje GPS y horas por obra
                </h2>
                <p className="text-xs text-slate-500">
                  Radio de validación automática en sede: 250 m respecto a las coordenadas del cliente.
                </p>
              </div>
              <input
                type="date"
                value={attendanceDate}
                onChange={(e) => setAttendanceDate(e.target.value)}
                aria-label="Filtrar asistencia por fecha"
                className="min-h-[40px] px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl font-mono text-xs text-slate-900"
              />
            </div>

            {filteredAttendance.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No existen registros de fichaje para la fecha {attendanceDate}.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {filteredAttendance.map((log) => (
                  <div
                    key={log.id}
                    className="px-4 sm:px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                        <span className="font-semibold text-slate-900">{log.userName}</span>
                        <span aria-hidden="true">·</span>
                        <span>{log.type === 'obra' ? 'Fichaje de obra' : 'Inicio de jornada'}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums text-slate-800">
                          {log.checkInTime} – {log.checkOutTime || 'En curso'}
                        </span>
                      </div>

                      <p className="text-xs text-slate-700">{log.siteName}</p>

                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs">
                        <span
                          className={`inline-flex items-center gap-1 font-medium ${
                            log.geoStatus === 'en_sitio'
                              ? 'text-emerald-700'
                              : log.geoStatus === 'fuera_de_radio'
                              ? 'text-red-700'
                              : 'text-amber-700'
                          }`}
                        >
                          <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                          {log.geoStatus === 'en_sitio'
                            ? `En sitio (${log.distanceMeters} m)`
                            : log.geoStatus === 'fuera_de_radio'
                            ? `Fuera de radio (${log.distanceMeters} m)`
                            : 'Registro manual sin GPS'}
                        </span>
                        <span className="text-slate-300" aria-hidden="true">
                          ·
                        </span>
                        <span className="font-mono tabular-nums text-slate-600">
                          {log.workedMinutes} min efectivos
                        </span>
                        {log.delayMinutes > 0 && (
                          <>
                            <span className="text-slate-300" aria-hidden="true">
                              ·
                            </span>
                            <span
                              className={`font-mono tabular-nums ${
                                log.delayMinutes > 10 ? 'text-amber-700 font-semibold' : 'text-slate-500'
                              }`}
                            >
                              +{log.delayMinutes} min desvío
                            </span>
                          </>
                        )}
                      </div>
                      {log.notes && <p className="text-xs text-slate-500">{log.notes}</p>}
                    </div>

                    {!log.checkOutTime && (
                      <button
                        type="button"
                        onClick={() => {
                          const now = new Date();
                          const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(
                            now.getMinutes()
                          ).padStart(2, '0')}`;
                          onCloseAttendanceLog(log.id, hhmm);
                          setNotice(`Salida registrada manualmente para ${log.userName} a las ${hhmm}.`);
                        }}
                        className="min-h-[40px] px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                      >
                        <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                        Cerrar fichaje
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ─── SUB-TAB 3: CENTRALIZED APPROVALS QUEUE ──────────────────────── */}
      {activeTab === 'aprobaciones' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">Bandeja de aprobaciones operativas</h2>
              <p className="text-xs text-slate-500">
                Valida permisos de trabajo, gastos de campo y ajustes de horario con trazabilidad en auditoría.
              </p>
            </div>
            <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl shrink-0">
              <button
                type="button"
                onClick={() => setApprovalFilter('pendiente')}
                className={`min-h-[36px] px-3 py-1 text-xs font-medium rounded-lg ${
                  approvalFilter === 'pendiente' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                Pendientes ({pendingApprovalsCount})
              </button>
              <button
                type="button"
                onClick={() => setApprovalFilter('todas')}
                className={`min-h-[36px] px-3 py-1 text-xs font-medium rounded-lg ${
                  approvalFilter === 'todas' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                Historial ({approvalRequests.length})
              </button>
            </div>
          </div>

          {filteredApprovals.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-2">
              <FileCheck2 className="w-7 h-7 text-emerald-600 mx-auto" aria-hidden="true" />
              <p className="text-sm font-semibold text-slate-900">Bandeja al día</p>
              <p className="text-xs text-slate-500">
                No hay solicitudes pendientes de aprobación en este momento.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredApprovals.map((req) => (
                <div
                  key={req.id}
                  className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <span className="font-semibold text-slate-800">
                          {req.kind === 'permiso'
                            ? 'Permiso de trabajo'
                            : req.kind === 'gasto'
                            ? 'Gasto de campo'
                            : 'Cambio de horario'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>Solicitado por {req.requestedByName}</span>
                        {req.amount > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono font-semibold text-slate-900 tabular-nums">
                              ${req.amount.toFixed(2)}
                            </span>
                          </>
                        )}
                      </div>
                      <h3 className="text-sm font-bold text-slate-900">{req.title}</h3>
                      <p className="text-xs text-slate-600 leading-relaxed">{req.summary}</p>
                    </div>

                    <span
                      className={`text-xs font-semibold shrink-0 ${
                        req.status === 'aprobado'
                          ? 'text-emerald-700'
                          : req.status === 'rechazado'
                          ? 'text-red-700'
                          : 'text-amber-700'
                      }`}
                    >
                      {req.status === 'aprobado'
                        ? 'Aprobado'
                        : req.status === 'rechazado'
                        ? 'Rechazado'
                        : 'Pendiente'}
                    </span>
                  </div>

                  {req.status === 'pendiente' ? (
                    <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                      <input
                        type="text"
                        value={approvalNotes[req.id] ?? ''}
                        onChange={(e) =>
                          setApprovalNotes((prev) => ({ ...prev, [req.id]: e.target.value }))
                        }
                        placeholder="Observación de supervisión (opcional)"
                        aria-label={`Observación para ${req.title}`}
                        className="flex-1 min-h-[42px] px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900"
                      />
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            onResolveApproval(req.id, 'rechazado', approvalNotes[req.id] ?? '');
                            setNotice(`Solicitud "${req.title}" marcada como rechazada.`);
                          }}
                          className="min-h-[42px] px-3.5 py-2 bg-white border border-red-200 hover:bg-red-50 text-red-700 text-xs font-medium rounded-xl whitespace-nowrap"
                        >
                          Rechazar
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onResolveApproval(req.id, 'aprobado', approvalNotes[req.id] ?? '');
                            setNotice(`Solicitud "${req.title}" aprobada y registrada en auditoría.`);
                          }}
                          className="min-h-[42px] px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap"
                        >
                          <Check className="w-3.5 h-3.5" aria-hidden="true" />
                          Aprobar
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="pt-2 border-t border-slate-100 text-xs text-slate-500">
                      Revisado por <span className="font-medium text-slate-700">{req.reviewedByName}</span>
                      {req.reviewNotes ? ` · "${req.reviewNotes}"` : ''}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ─── SUB-TAB 2: PLANILLA DE PERSONAL (ROLES, USUARIOS Y CONTRASEÑAS) ── */}
      {activeTab === 'planilla' && perms.canManageUsers && (
        <StaffRosterTab
          companyName={companyName}
          currentUser={currentUser}
          effectiveRole={effectiveRole}
          users={users}
          invitations={invitations}
          crews={crews}
          onCreateStaffMember={onCreateStaffMember}
          onUpdateUserProfile={onUpdateUserProfile}
          onResetStaffPassword={onResetStaffPassword}
          onSendPasswordResetEmail={onSendPasswordResetEmail}
          onInviteUser={onInviteUser}
          onNotice={setNotice}
        />
      )}

      {/* ─── SUB-TAB 5: IMMUTABLE AUDIT LOG ──────────────────────────────── */}
      {activeTab === 'auditoria' && perms.canViewAudit && (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-slate-600" aria-hidden="true" />
              <div>
                <h2 className="text-sm font-bold text-slate-900">Bitácora inmutable de auditoría</h2>
                <p className="text-xs text-slate-500">
                  Trazabilidad completa de cambios en roles, cuadrillas, agendas, fichajes y aprobaciones.
                </p>
              </div>
            </div>

            <select
              aria-label="Filtrar auditoría por módulo"
              value={auditFilter}
              onChange={(e) => setAuditFilter(e.target.value as 'todos' | AuditModule)}
              className="min-h-[38px] px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900"
            >
              <option value="todos">Todos los módulos</option>
              <option value="clientes">Clientes y Sucursales</option>
              <option value="plantillas">Plantillas y Campos OT</option>
              <option value="usuarios">Usuarios y Roles</option>
              <option value="equipos">Equipos</option>
              <option value="agenda">Agenda</option>
              <option value="asistencia">Asistencia GPS</option>
              <option value="aprobaciones">Aprobaciones</option>
              <option value="operaciones">Operaciones</option>
              <option value="finanzas">Finanzas</option>
            </select>
          </div>

          {filteredAudit.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              Sin eventos registrados para este módulo.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {filteredAudit.map((entry) => (
                <div
                  key={entry.id}
                  className="px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                      <span className="font-semibold text-slate-900">{entry.action}</span>
                      <span aria-hidden="true">·</span>
                      <span>{entry.actorName}</span>
                      <span aria-hidden="true">·</span>
                      <span>{ROLE_LABELS[entry.actorRole]}</span>
                      <span aria-hidden="true">·</span>
                      <span className="capitalize">{entry.module}</span>
                    </div>
                    <p className="text-xs text-slate-600">{entry.summary}</p>
                  </div>
                  <span className="font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap shrink-0">
                    {entry.createdAt}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Crew Builder Modal */}
      {showCrewForm && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={editingCrewId ? 'Editar cuadrilla' : 'Crear cuadrilla'}
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <form
            onSubmit={handleCrewSubmit}
            className="w-full sm:max-w-xl max-h-[90vh] overflow-y-auto bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-blue-700" aria-hidden="true" />
                <h3 className="text-base font-bold text-slate-900">
                  {editingCrewId ? 'Editar composición de cuadrilla' : 'Crear nueva cuadrilla'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowCrewForm(false)}
                aria-label="Cerrar constructor"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1 text-xs font-medium text-slate-700">
                <span>Nombre de cuadrilla</span>
                <input
                  type="text"
                  required
                  value={crewName}
                  onChange={(e) => setCrewName(e.target.value)}
                  placeholder="Ej. Cuadrilla Épsilon (Nocturna)"
                  className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl text-xs text-slate-900"
                />
              </label>

              <label className="block space-y-1 text-xs font-medium text-slate-700">
                <span>Patente / Unidad móvil</span>
                <input
                  type="text"
                  value={crewVehicle}
                  onChange={(e) => setCrewVehicle(e.target.value)}
                  placeholder="Ej. 6120-VGP"
                  className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl font-mono text-xs text-slate-900"
                />
              </label>

              <label className="block space-y-1 text-xs font-medium text-slate-700">
                <span>Inicio de turno</span>
                <input
                  type="time"
                  value={crewShiftStart}
                  onChange={(e) => setCrewShiftStart(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl font-mono text-xs text-slate-900"
                />
              </label>

              <label className="block space-y-1 text-xs font-medium text-slate-700">
                <span>Fin de turno</span>
                <input
                  type="time"
                  value={crewShiftEnd}
                  onChange={(e) => setCrewShiftEnd(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl font-mono text-xs text-slate-900"
                />
              </label>

              <label className="block space-y-1 text-xs font-medium text-slate-700">
                <span>Líder de cuadrilla</span>
                <select
                  value={crewLeadUid}
                  onChange={(e) => setCrewLeadUid(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl text-xs text-slate-900"
                >
                  <option value="">Seleccionar líder</option>
                  {operarios.map((op) => (
                    <option key={op.uid} value={op.uid}>
                      {op.displayName}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1 text-xs font-medium text-slate-700">
                <span>Teléfono operativo</span>
                <input
                  type="text"
                  value={crewPhone}
                  onChange={(e) => setCrewPhone(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl font-mono text-xs text-slate-900"
                />
              </label>
            </div>

            {/* Operarios selector */}
            <div className="space-y-2">
              <p className="text-xs font-semibold text-slate-700">
                Integrantes operarios ({crewMemberUids.length} seleccionados)
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-40 overflow-y-auto p-2 bg-slate-50 rounded-xl border border-slate-200">
                {operarios.map((op) => {
                  const checked = crewMemberUids.includes(op.uid);
                  const otherCrew =
                    op.crewId && op.crewId !== editingCrewId
                      ? crews.find((c) => c.id === op.crewId)?.name
                      : null;
                  return (
                    <label
                      key={op.uid}
                      className="flex items-start gap-2 p-2 bg-white border border-slate-200 rounded-lg cursor-pointer text-xs"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleCrewMember(op.uid)}
                        className="mt-0.5"
                      />
                      <span className="min-w-0">
                        <span className="block font-medium text-slate-900">{op.displayName}</span>
                        {otherCrew && (
                          <span className="block text-[11px] text-amber-700">
                            Actualmente en {otherCrew}
                          </span>
                        )}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>

            {/* Specialties selector */}
            <div className="space-y-2">
              <p className="text-xs font-semibold text-slate-700">Especialidades cubiertas</p>
              <div className="flex flex-wrap gap-1.5">
                {ALL_SPECIALTIES.map((spec) => {
                  const active = crewSpecialties.includes(spec);
                  return (
                    <button
                      key={spec}
                      type="button"
                      onClick={() => toggleCrewSpecialty(spec)}
                      className={`min-h-[36px] px-3 py-1 text-xs font-medium rounded-lg border transition-colors ${
                        active
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {spec}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCrewForm(false)}
                className="min-h-[44px] px-4 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-medium rounded-xl"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="min-h-[44px] px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5"
              >
                <Shield className="w-3.5 h-3.5" aria-hidden="true" />
                Guardar cuadrilla
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ─── SUB-TAB: ANALÍTICA Y SLAS ───────────────────────────────────── */}
      {activeTab === 'analitica' && perms.canViewAudit && (
        <div className="space-y-6">
          {(() => {
            const analytics = calculateOperationalAnalytics(
              workOrders,
              fieldReports,
              crews,
              clients,
              sites,
              assets,
              REFERENCE_DATE_ISO
            );
            const pendingPreventiveTotal =
              analytics.overdueUnscheduledCount + analytics.dueSoonUnscheduledCount;

            const handleExportAnalyticsCsv = () => {
              const csv = buildOperationalAnalyticsCsv(companyName, analytics);
              const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = `sla-operaciones-${REFERENCE_DATE_ISO}.csv`;
              document.body.appendChild(a);
              a.click();
              document.body.removeChild(a);
              URL.revokeObjectURL(url);
              setNotice('Reporte SLA de operaciones exportado en CSV.');
            };

            return (
              <>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold text-slate-900">
                      Analítica operativa, SLAs y cobertura preventiva
                    </h2>
                    <p className="text-xs text-slate-500">
                      Cumplimiento técnico por cuadrilla, cartera de mandantes y alertas preventivas sin OT asignada.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {onBatchSchedulePreventives && pendingPreventiveTotal > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          const res = onBatchSchedulePreventives(false);
                          setNotice(res.message);
                        }}
                        className="min-h-[42px] px-3.5 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                      >
                        <CalendarClock className="w-4 h-4" aria-hidden="true" />
                        Programar {pendingPreventiveTotal} preventivos pendientes
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleExportAnalyticsCsv}
                      className="min-h-[42px] px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <Download className="w-4 h-4" aria-hidden="true" />
                      Exportar reporte SLA
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                  <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5">
                    <p className="text-xs text-slate-500 font-medium">Órdenes Totales</p>
                    <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                      {analytics.totalOrders}
                    </p>
                    <p className="text-xs text-emerald-700 font-medium mt-1 font-mono tabular-nums">
                      {analytics.completedOrdersCount} completadas ({analytics.completionRatePercent}%)
                    </p>
                  </div>
                  <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5">
                    <p className="text-xs text-slate-500 font-medium">Urgencias Atendidas</p>
                    <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                      {analytics.urgentCompletedCount} / {analytics.urgentOrdersCount}
                    </p>
                    <p className="text-xs text-slate-500 mt-1">SLA crítico de emergencia</p>
                  </div>
                  <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5">
                    <p className="text-xs text-slate-500 font-medium">Planilla 22 Puntos</p>
                    <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                      {analytics.hasChecklistData ? `${analytics.checklistCompliancePercent}%` : 'Sin med.'}
                    </p>
                    <p className="text-xs text-blue-800 mt-1 font-mono tabular-nums">
                      {analytics.hasChecklistData
                        ? `${analytics.totalChecklistItems} puntos auditados`
                        : 'Sin planillas registradas'}
                    </p>
                  </div>
                  <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5">
                    <p className="text-xs text-slate-500 font-medium">Preventivos Sin OT</p>
                    <p
                      className={`text-2xl font-bold font-mono tabular-nums mt-1 ${
                        analytics.overdueUnscheduledCount > 0 ? 'text-red-700' : 'text-slate-900'
                      }`}
                    >
                      {pendingPreventiveTotal}
                    </p>
                    <p className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
                      {analytics.overdueUnscheduledCount} vencidos · {analytics.dueSoonUnscheduledCount} próx.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                  {/* Crew Performance */}
                  <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                    <div className="px-5 py-4 border-b border-slate-200">
                      <h3 className="text-sm font-bold text-slate-900">
                        Rendimiento por cuadrilla
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Órdenes cerradas respecto a la carga asignada por equipo.
                      </p>
                    </div>
                    <div className="divide-y divide-slate-100">
                      {analytics.crewMetrics.length === 0 ? (
                        <p className="p-5 text-xs text-slate-500">Sin cuadrillas configuradas.</p>
                      ) : (
                        analytics.crewMetrics.map((cm) => (
                          <div
                            key={cm.crewId}
                            className="px-5 py-3.5 flex items-center justify-between gap-4"
                          >
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-slate-900 truncate">
                                {cm.crewName}
                              </p>
                              <p className="text-xs text-slate-500 truncate">
                                Líder: {cm.leaderName}
                              </p>
                            </div>
                            <div className="text-right shrink-0 font-mono tabular-nums">
                              <p className="text-xs font-bold text-emerald-700">
                                {cm.efficiencyPercent}% efectividad
                              </p>
                              <p className="text-[11px] text-slate-500">
                                {cm.completedCount} / {cm.assignedCount} OTs
                              </p>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </section>

                  {/* Client SLA Breakdown */}
                  <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                    <div className="px-5 py-4 border-b border-slate-200">
                      <h3 className="text-sm font-bold text-slate-900">
                        SLA y estado preventivo por mandante
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Cumplimiento de visitas y equipos vencidos por cliente.
                      </p>
                    </div>
                    <div className="divide-y divide-slate-100">
                      {analytics.clientSlaMetrics.length === 0 ? (
                        <p className="p-5 text-xs text-slate-500">
                          Sin movimientos registrados por mandante todavía.
                        </p>
                      ) : (
                        analytics.clientSlaMetrics.map((cli) => (
                          <div
                            key={cli.clientId}
                            className="px-5 py-3.5 flex items-center justify-between gap-4"
                          >
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-slate-900 truncate">
                                {cli.clientName}
                              </p>
                              <p className="text-xs text-slate-500 font-mono tabular-nums">
                                {cli.totalAssets} equipos ·{' '}
                                <span
                                  className={
                                    cli.overdueAssets > 0
                                      ? 'font-semibold text-red-700'
                                      : 'text-slate-600'
                                  }
                                >
                                  {cli.overdueAssets} vencidos
                                </span>
                                {cli.unscheduledDueAssets > 0 &&
                                  ` · ${cli.unscheduledDueAssets} sin OT`}
                              </p>
                            </div>
                            <div className="text-right shrink-0 font-mono tabular-nums">
                              <p className="text-xs font-bold text-slate-900">
                                {cli.slaCompletionPercent}% SLA
                              </p>
                              <p className="text-[11px] text-slate-500">
                                {cli.completedOrders} / {cli.totalOrders} OTs
                              </p>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </section>
                </div>
              </>
            );
          })()}
        </div>
      )}
    </div>
  );
};
