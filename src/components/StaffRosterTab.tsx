import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Briefcase,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileDown,
  KeyRound,
  Lock,
  Mail,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import type {
  CompanyProfile,
  CrewTeam,
  FixedInventoryCategory,
  FixedInventoryCondition,
  FixedInventoryItem,
  StaffAuthMethod,
  UserInvitation,
  UserProfile,
  UserRole,
  UserStatus,
} from '../types/logistics';
import {
  canAssignRole,
  canModifyUserRole,
  getRolePermissions,
  normalizeInviteId,
  ROLE_LABELS,
} from '../utils/governanceEngine';
import {
  sanitizeFixedInventoryItems,
  summarizeFixedInventory,
} from '../utils/logisticsEngine';
import {
  buildStaffRosterCsv,
  generateSecurePassword,
  normalizeUsername,
  suggestUsername,
  validatePasswordStrength,
  validateUsername,
} from '../utils/staffCredentials';
import { normalizeRut } from '../utils/montelecConfigEngine';
import {
  createStaffRosterPdfDocument,
  downloadPdfDocument,
} from '../utils/reportingExportEngine';
import { REFERENCE_DATE_ISO } from '../data/seedData';
import { PrintableDocumentModal } from './PrintableDocumentModal';

export interface CreateStaffMemberInput {
  displayName: string;
  username: string;
  rut?: string;
  mutual?: string;
  jobTitle: string;
  email: string;
  phone: string;
  role: UserRole;
  crewId: string;
  shiftStart: string;
  shiftEnd: string;
  status: UserStatus;
  authMethod: StaffAuthMethod;
  initialPassword: string;
  mustChangePassword: boolean;
}

export interface UpdateStaffMemberInput {
  displayName?: string;
  username?: string;
  rut?: string;
  mutual?: string;
  jobTitle?: string;
  email?: string;
  phone?: string;
  role: UserRole;
  status: UserStatus;
  crewId: string;
  shiftStart: string;
  shiftEnd: string;
  authMethod?: StaffAuthMethod;
  fixedInventory?: FixedInventoryItem[];
}

export interface ResetStaffPasswordInput {
  newPassword: string;
  mustChangePassword: boolean;
  authMethod?: StaffAuthMethod;
}

export interface StaffActionResult {
  ok: boolean;
  message: string;
  authNote?: string;
  tempCredentials?: {
    displayName: string;
    username: string;
    email: string;
    password: string;
  };
}

interface StaffRosterTabProps {
  companyName: string;
  companyProfile?: CompanyProfile;
  currentUser: UserProfile;
  effectiveRole: UserRole;
  users: UserProfile[];
  invitations: UserInvitation[];
  crews: CrewTeam[];
  onCreateStaffMember: (input: CreateStaffMemberInput) => Promise<StaffActionResult>;
  onUpdateUserProfile: (uid: string, updates: UpdateStaffMemberInput) => { ok: boolean; message: string };
  onResetStaffPassword: (uid: string, input: ResetStaffPasswordInput) => Promise<StaffActionResult>;
  onSendPasswordResetEmail: (uid: string) => Promise<{ ok: boolean; message: string }>;
  onInviteUser: (invitation: UserInvitation) => void;
  onNotice: (message: string) => void;
}

const AUTH_METHOD_LABELS: Record<StaffAuthMethod, string> = {
  google: 'Solo Google',
  usuario_clave: 'Usuario y contraseña',
  google_y_clave: 'Google + Contraseña',
};

const STATUS_LABELS: Record<UserStatus, string> = {
  activo: 'Activo',
  pendiente: 'Pendiente',
  suspendido: 'Suspendido',
};

export const StaffRosterTab: React.FC<StaffRosterTabProps> = ({
  companyName,
  companyProfile,
  currentUser,
  effectiveRole,
  users,
  invitations,
  crews,
  onCreateStaffMember,
  onUpdateUserProfile,
  onResetStaffPassword,
  onSendPasswordResetEmail,
  onInviteUser,
  onNotice,
}) => {
  const perms = useMemo(() => getRolePermissions(effectiveRole), [effectiveRole]);
  const crewById = useMemo(() => new Map(crews.map((c) => [c.id, c.name])), [crews]);

  // Search & filters
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'todos' | UserRole>('todos');
  const [statusFilter, setStatusFilter] = useState<'todos' | UserStatus>('todos');

  // One-time temporary credentials confirmation (never persisted to storage)
  const [oneTimeCredentials, setOneTimeCredentials] = useState<{
    displayName: string;
    username: string;
    email: string;
    password: string;
    authNote?: string;
  } | null>(null);
  const [copiedCreds, setCopiedCreds] = useState(false);
  const [showPrintRosterModal, setShowPrintRosterModal] = useState(false);

  // Create / Edit Staff Modal state
  const [memberModalOpen, setMemberModalOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<UserProfile | null>(null);
  const [formName, setFormName] = useState('');
  const [formUsername, setFormUsername] = useState('');
  const [formRut, setFormRut] = useState('');
  const [formMutual, setFormMutual] = useState('Asociación Chilena Seguridad');
  const [usernameTouched, setUsernameTouched] = useState(false);
  const [formJobTitle, setFormJobTitle] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formRole, setFormRole] = useState<UserRole>('operario');
  const [formCrewId, setFormCrewId] = useState('');
  const [formShiftStart, setFormShiftStart] = useState('08:00');
  const [formShiftEnd, setFormShiftEnd] = useState('18:00');
  const [formStatus, setFormStatus] = useState<UserStatus>('activo');
  const [formAuthMethod, setFormAuthMethod] = useState<StaffAuthMethod>('google_y_clave');
  const [formPassword, setFormPassword] = useState('');
  const [showFormPassword, setShowFormPassword] = useState(false);
  const [formMustChange, setFormMustChange] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSubmitting, setFormSubmitting] = useState(false);

  // Password Reset / Rotation Modal state
  const [passwordModalUser, setPasswordModalUser] = useState<UserProfile | null>(null);
  const [resetPasswordValue, setResetPasswordValue] = useState('');
  const [showResetPassword, setShowResetPassword] = useState(false);
  const [resetMustChange, setResetMustChange] = useState(true);
  const [resetAuthMethod, setResetAuthMethod] = useState<StaffAuthMethod>('google_y_clave');
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetSubmitting, setResetSubmitting] = useState(false);
  const [sendingResetEmail, setSendingResetEmail] = useState(false);

  // Fixed Inventory Manager Modal state
  const [fixedModalUser, setFixedModalUser] = useState<UserProfile | null>(null);
  const [fixedDraftItems, setFixedDraftItems] = useState<FixedInventoryItem[]>([]);
  const [newFixedName, setNewFixedName] = useState('');
  const [newFixedCode, setNewFixedCode] = useState('');
  const [newFixedCategory, setNewFixedCategory] =
    useState<FixedInventoryCategory>('Herramienta Manual');
  const [newFixedQty, setNewFixedQty] = useState('1');
  const [newFixedCondition, setNewFixedCondition] =
    useState<FixedInventoryCondition>('Operativo');
  const [newFixedNotes, setNewFixedNotes] = useState('');
  const [fixedModalError, setFixedModalError] = useState<string | null>(null);

  // Collapsible Google pre-assignment invitations drawer
  const [showInvitationsPanel, setShowInvitationsPanel] = useState(false);
  const [inviteName, setInviteName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<UserRole>('operario');
  const [inviteCrewId, setInviteCrewId] = useState(crews[0]?.id ?? '');
  const [inviteShiftStart, setInviteShiftStart] = useState('08:00');
  const [inviteShiftEnd, setInviteShiftEnd] = useState('18:00');

  // KPI metrics
  const kpis = useMemo(() => {
    const activeCount = users.filter((u) => u.status === 'activo').length;
    const withPasswordCount = users.filter((u) => u.hasPasswordConfigured).length;
    const pendingInvites = invitations.filter((i) => i.status === 'pendiente').length;
    const pendingUsers = users.filter((u) => u.status === 'pendiente').length;
    return {
      total: users.length,
      activeCount,
      withPasswordCount,
      pendingTotal: pendingInvites + pendingUsers,
    };
  }, [users, invitations]);

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== 'todos' && u.role !== roleFilter) return false;
      if (statusFilter !== 'todos' && u.status !== statusFilter) return false;
      if (!q) return true;
      const username = (u.username || suggestUsername(u.displayName, u.email)).toLowerCase();
      return (
        u.displayName.toLowerCase().includes(q) ||
        username.includes(q) ||
        (u.rut ?? '').toLowerCase().includes(q) ||
        (u.mutual ?? '').toLowerCase().includes(q) ||
        (u.email ?? '').toLowerCase().includes(q) ||
        (u.jobTitle ?? '').toLowerCase().includes(q) ||
        ROLE_LABELS[u.role].toLowerCase().includes(q)
      );
    });
  }, [users, searchQuery, roleFilter, statusFilter]);

  const canManageTarget = (target: UserProfile): boolean => {
    if (target.isPermanentCreator || target.role === 'superadmin') return false;
    if (effectiveRole === 'admin' && target.role === 'admin') {
      return false;
    }
    return perms.canManageUsers;
  };

  const openCreateModal = () => {
    setEditingMember(null);
    setFormName('');
    setFormUsername('');
    setFormRut('');
    setFormMutual('Asociación Chilena Seguridad');
    setUsernameTouched(false);
    setFormJobTitle('');
    setFormEmail('');
    setFormPhone('');
    setFormRole('operario');
    setFormCrewId(crews[0]?.id ?? '');
    setFormShiftStart('08:00');
    setFormShiftEnd('18:00');
    setFormStatus('activo');
    setFormAuthMethod('google_y_clave');
    setFormPassword('');
    setShowFormPassword(false);
    setFormMustChange(true);
    setFormError(null);
    setMemberModalOpen(true);
  };

  const openEditModal = (user: UserProfile) => {
    setEditingMember(user);
    setFormName(user.displayName);
    setFormUsername(user.username || suggestUsername(user.displayName, user.email));
    setFormRut(user.rut ?? '');
    setFormMutual(user.mutual ?? 'Asociación Chilena Seguridad');
    setUsernameTouched(true);
    setFormJobTitle(user.jobTitle ?? '');
    setFormEmail(user.email ?? '');
    setFormPhone(user.phone ?? '');
    setFormRole(user.role);
    setFormCrewId(user.crewId ?? '');
    setFormShiftStart(user.shiftStart || '08:00');
    setFormShiftEnd(user.shiftEnd || '18:00');
    setFormStatus(user.status);
    setFormAuthMethod(user.authMethod ?? (user.hasPasswordConfigured ? 'google_y_clave' : 'google'));
    setFormPassword('');
    setShowFormPassword(false);
    setFormMustChange(Boolean(user.mustChangePassword));
    setFormError(null);
    setMemberModalOpen(true);
  };

  const openPasswordModal = (user: UserProfile) => {
    setPasswordModalUser(user);
    setResetPasswordValue('');
    setShowResetPassword(false);
    setResetMustChange(true);
    setResetAuthMethod(
      user.authMethod === 'usuario_clave' ? 'usuario_clave' : 'google_y_clave'
    );
    setResetError(null);
  };

  const openFixedInventoryModal = (user: UserProfile) => {
    setFixedModalUser(user);
    setFixedDraftItems(sanitizeFixedInventoryItems(user.fixedInventory));
    setNewFixedName('');
    setNewFixedCode('');
    setNewFixedCategory('Herramienta Manual');
    setNewFixedQty('1');
    setNewFixedCondition('Operativo');
    setNewFixedNotes('');
    setFixedModalError(null);
  };

  const handleAddFixedDraftItem = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newFixedName.trim();
    if (!cleanName) {
      setFixedModalError('Ingresa el nombre de la herramienta o equipo fijo.');
      return;
    }
    if (fixedDraftItems.length >= 40) {
      setFixedModalError('Máximo 40 ítems fijos por técnico.');
      return;
    }
    const qty = Math.max(1, Math.min(999, Math.round(Number(newFixedQty) || 1)));
    const nextItem: FixedInventoryItem = {
      id: `fix-${Date.now().toString(36)}-${Math.floor(Math.random() * 900 + 100)}`,
      name: cleanName.slice(0, 120),
      category: newFixedCategory,
      quantity: qty,
      condition: newFixedCondition,
      assignedAt: REFERENCE_DATE_ISO,
      ...(newFixedCode.trim() ? { code: newFixedCode.trim().slice(0, 40) } : {}),
      ...(newFixedNotes.trim() ? { notes: newFixedNotes.trim().slice(0, 200) } : {}),
    };
    setFixedDraftItems((prev) => [nextItem, ...prev]);
    setNewFixedName('');
    setNewFixedCode('');
    setNewFixedQty('1');
    setNewFixedCondition('Operativo');
    setNewFixedNotes('');
    setFixedModalError(null);
  };

  const handleSaveFixedInventoryModal = () => {
    if (!fixedModalUser) return;
    const check = canModifyUserRole(
      effectiveRole,
      fixedModalUser,
      fixedModalUser.role,
      fixedModalUser.status
    );
    if (!check.allowed) {
      setFixedModalError(check.reason ?? 'Sin permisos para editar este inventario fijo.');
      return;
    }
    const sanitized = sanitizeFixedInventoryItems(fixedDraftItems);
    const res = onUpdateUserProfile(fixedModalUser.uid, {
      role: fixedModalUser.role,
      status: fixedModalUser.status,
      crewId: fixedModalUser.crewId,
      shiftStart: fixedModalUser.shiftStart,
      shiftEnd: fixedModalUser.shiftEnd,
      fixedInventory: sanitized,
    });
    if (!res.ok) {
      setFixedModalError(res.message);
      return;
    }
    setFixedModalUser(null);
    onNotice(
      `Inventario fijo actualizado para ${fixedModalUser.displayName} (${sanitized.length} ítems asignados).`
    );
  };

  const handleNameChange = (value: string) => {
    setFormName(value);
    if (!editingMember && !usernameTouched) {
      setFormUsername(suggestUsername(value, formEmail));
    }
  };

  const handleEmailChange = (value: string) => {
    setFormEmail(value);
    if (!editingMember && !usernameTouched && !formName.trim()) {
      setFormUsername(suggestUsername('', value));
    }
  };

  const formPasswordStrength = useMemo(
    () => (formPassword ? validatePasswordStrength(formPassword) : null),
    [formPassword]
  );

  const resetPasswordStrength = useMemo(
    () => (resetPasswordValue ? validatePasswordStrength(resetPasswordValue) : null),
    [resetPasswordValue]
  );

  const handleMemberSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const trimmedName = formName.trim();
    if (!trimmedName) {
      setFormError('Ingresa el nombre completo del miembro.');
      return;
    }

    const usernameCheck = validateUsername(
      formUsername || suggestUsername(trimmedName, formEmail),
      users,
      editingMember?.uid
    );
    if (!usernameCheck.valid) {
      setFormError(usernameCheck.reason ?? 'Nombre de usuario inválido.');
      return;
    }

    const trimmedEmail = formEmail.trim().toLowerCase();
    if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setFormError('Ingresa un correo electrónico válido.');
      return;
    }

    if (editingMember) {
      const check = canModifyUserRole(effectiveRole, editingMember, formRole, formStatus);
      if (!check.allowed) {
        setFormError(check.reason ?? 'No tienes permisos para modificar este perfil.');
        return;
      }

      const res = onUpdateUserProfile(editingMember.uid, {
        displayName: trimmedName,
        username: usernameCheck.normalized,
        rut: formRut.trim() ? normalizeRut(formRut) : '',
        mutual: formMutual.trim(),
        jobTitle: formJobTitle.trim(),
        email: trimmedEmail || editingMember.email,
        phone: formPhone.trim(),
        role: formRole,
        status: formStatus,
        crewId: formRole === 'operario' ? formCrewId : '',
        shiftStart: formShiftStart,
        shiftEnd: formShiftEnd,
        authMethod: formAuthMethod,
      });

      if (!res.ok) {
        setFormError(res.message);
        return;
      }

      setMemberModalOpen(false);
      onNotice(res.message);
      return;
    }

    // Creating a new staff member
    const roleCheck = canAssignRole(effectiveRole, formRole);
    if (!roleCheck.allowed) {
      setFormError(roleCheck.reason ?? 'No tienes permisos para asignar este rol.');
      return;
    }

    if (formAuthMethod !== 'google') {
      const pwdCheck = validatePasswordStrength(formPassword);
      if (!pwdCheck.valid) {
        setFormError(pwdCheck.reason ?? 'La contraseña inicial no cumple los requisitos.');
        return;
      }
    }

    setFormSubmitting(true);
    try {
      const res = await onCreateStaffMember({
        displayName: trimmedName,
        username: usernameCheck.normalized,
        rut: formRut.trim() ? normalizeRut(formRut) : '',
        mutual: formMutual.trim(),
        jobTitle: formJobTitle.trim(),
        email: trimmedEmail,
        phone: formPhone.trim(),
        role: formRole,
        crewId: formRole === 'operario' ? formCrewId : '',
        shiftStart: formShiftStart,
        shiftEnd: formShiftEnd,
        status: formStatus,
        authMethod: formAuthMethod,
        initialPassword: formAuthMethod === 'google' ? '' : formPassword,
        mustChangePassword: formAuthMethod === 'google' ? false : formMustChange,
      });

      if (!res.ok) {
        setFormError(res.message);
        return;
      }

      setMemberModalOpen(false);
      onNotice(res.message);
      if (res.tempCredentials) {
        setCopiedCreds(false);
        setOneTimeCredentials({
          ...res.tempCredentials,
          authNote: res.authNote,
        });
      }
    } finally {
      setFormSubmitting(false);
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passwordModalUser) return;
    setResetError(null);

    const check = validatePasswordStrength(resetPasswordValue);
    if (!check.valid) {
      setResetError(check.reason ?? 'La nueva contraseña no cumple los requisitos mínimos.');
      return;
    }

    setResetSubmitting(true);
    try {
      const res = await onResetStaffPassword(passwordModalUser.uid, {
        newPassword: resetPasswordValue,
        mustChangePassword: resetMustChange,
        authMethod: resetAuthMethod,
      });

      if (!res.ok) {
        setResetError(res.message);
        return;
      }

      setPasswordModalUser(null);
      setResetPasswordValue('');
      onNotice(res.message);
      if (res.tempCredentials) {
        setCopiedCreds(false);
        setOneTimeCredentials({
          ...res.tempCredentials,
          authNote: res.authNote,
        });
      }
    } finally {
      setResetSubmitting(false);
    }
  };

  const handleSendResetEmailClick = async () => {
    if (!passwordModalUser) return;
    setSendingResetEmail(true);
    setResetError(null);
    try {
      const res = await onSendPasswordResetEmail(passwordModalUser.uid);
      if (!res.ok) {
        setResetError(res.message);
      } else {
        onNotice(res.message);
        setPasswordModalUser(null);
      }
    } finally {
      setSendingResetEmail(false);
    }
  };

  const handleInlineUpdate = (
    user: UserProfile,
    nextRole: UserRole,
    nextStatus: UserStatus,
    nextCrewId: string
  ) => {
    const check = canModifyUserRole(effectiveRole, user, nextRole, nextStatus);
    if (!check.allowed) {
      onNotice(check.reason ?? 'Acción no permitida para este perfil.');
      return;
    }
    const res = onUpdateUserProfile(user.uid, {
      role: nextRole,
      status: nextStatus,
      crewId: nextRole === 'operario' ? nextCrewId : '',
      shiftStart: user.shiftStart,
      shiftEnd: user.shiftEnd,
    });
    onNotice(res.message);
  };

  const handleExportCsv = () => {
    const csv = buildStaffRosterCsv(filteredUsers, crews);
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const safeCompany = companyName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    a.download = `planilla-personal-${safeCompany || 'empresa'}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onNotice(`Planilla exportada (${filteredUsers.length} miembros, sin contraseñas).`);
  };

  const rosterFilterLabel = `${roleFilter === 'todos' ? 'Todos los roles' : ROLE_LABELS[roleFilter]} · ${
    statusFilter === 'todos' ? 'Todos los estados' : statusFilter
  }${searchQuery.trim() ? ` · Búsqueda "${searchQuery.trim()}"` : ''}`;

  const handleDownloadRosterPdf = () => {
    const doc = createStaffRosterPdfDocument({
      companyName,
      users: filteredUsers,
      crews,
      filterLabel: rosterFilterLabel,
      generatedBy: currentUser.displayName,
    });
    const safeCompany = companyName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    downloadPdfDocument(`planilla-personal-${safeCompany || 'empresa'}-${REFERENCE_DATE_ISO}.pdf`, doc);
    onNotice(`Planilla PDF descargada (${filteredUsers.length} colaboradores, sin contraseñas).`);
  };

  const handleCopyCredentials = async () => {
    if (!oneTimeCredentials) return;
    const lines = [
      `Empresa: ${companyName}`,
      `Colaborador: ${oneTimeCredentials.displayName}`,
      `Usuario: @${oneTimeCredentials.username}`,
      oneTimeCredentials.email ? `Correo: ${oneTimeCredentials.email}` : null,
      `Contraseña temporal: ${oneTimeCredentials.password}`,
    ].filter(Boolean);
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedCreds(true);
    } catch {
      setCopiedCreds(false);
    }
  };

  const handleInviteSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = inviteEmail.trim().toLowerCase();
    if (!cleanEmail || !inviteName.trim()) return;
    const roleCheck = canAssignRole(effectiveRole, inviteRole);
    if (!roleCheck.allowed) {
      onNotice(roleCheck.reason ?? 'No está permitido invitar usuarios con este rol.');
      return;
    }
    const inv: UserInvitation = {
      id: normalizeInviteId(cleanEmail),
      email: cleanEmail,
      displayName: inviteName.trim(),
      role: inviteRole,
      crewId: inviteRole === 'operario' ? inviteCrewId : '',
      specialties: inviteRole === 'operario' ? ['Puerta de Emergencia', 'Cortina Metálica'] : [],
      shiftStart: inviteShiftStart,
      shiftEnd: inviteShiftEnd,
      status: 'pendiente',
      invitedByUid: currentUser.uid,
      createdAt: new Date().toISOString(),
    };
    onInviteUser(inv);
    setInviteEmail('');
    setInviteName('');
    onNotice(`Pre-asignación Google creada para ${cleanEmail} (${ROLE_LABELS[inviteRole]}).`);
  };

  const roleFilterItems: Array<{ id: 'todos' | UserRole; label: string }> = [
    { id: 'todos', label: 'Todos' },
    { id: 'superadmin', label: 'Superadmin' },
    { id: 'admin', label: 'Admin' },
    { id: 'supervisor', label: 'Supervisor' },
    { id: 'operario', label: 'Operario' },
  ];

  return (
    <div className="space-y-5">
      {/* Section Header & Primary Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            Planilla de personal · {companyName}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Administra miembros, cargos, usuarios corporativos, roles de acceso y contraseñas cifradas del equipo.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowPrintRosterModal(true)}
            className="min-h-[42px] px-3.5 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-800 text-xs font-medium rounded-xl inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" aria-hidden="true" />
            Imprimir / PDF
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="min-h-[42px] px-3.5 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-medium rounded-xl inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            Exportar CSV
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="min-h-[42px] px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer"
          >
            <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
            Nuevo miembro
          </button>
        </div>
      </div>

      {(companyProfile?.rut || companyProfile?.address || companyProfile?.phone || companyProfile?.officePhone) && (
        <div className="bg-slate-50 border border-slate-200 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-xs">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-bold text-slate-900">{companyProfile.name}</span>
            {companyProfile.rut && (
              <span className="font-mono text-slate-700">RUT {companyProfile.rut}</span>
            )}
            {companyProfile.address && (
              <span className="text-slate-600">{companyProfile.address}</span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-600 font-mono text-xs">
            {companyProfile.phone && <span>Tel: {companyProfile.phone}</span>}
            {companyProfile.officePhone && <span>Oficina: {companyProfile.officePhone}</span>}
            {companyProfile.adminEmail && <span>{companyProfile.adminEmail}</span>}
            {companyProfile.contactEmail && <span>{companyProfile.contactEmail}</span>}
          </div>
        </div>
      )}

      {/* 4-KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs text-slate-500">Total personal</p>
          <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {kpis.total}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs text-slate-500">Cuentas activas</p>
          <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-emerald-700">
            {kpis.activeCount}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs text-slate-500">Con clave configurada</p>
          <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-blue-700">
            {kpis.withPasswordCount}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs text-slate-500">Pendientes / Invitaciones</p>
          <p
            className={`mt-1 text-2xl font-bold font-mono tabular-nums ${
              kpis.pendingTotal > 0 ? 'text-amber-700' : 'text-slate-900'
            }`}
          >
            {kpis.pendingTotal}
          </p>
        </div>
      </div>

      {/* One-Time Temporary Credentials Confirmation Banner (cleared on dismiss, never persisted) */}
      {oneTimeCredentials && (
        <section
          role="status"
          aria-live="polite"
          className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 sm:p-5 space-y-3"
        >
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-1">
                <h3 className="text-sm font-bold text-slate-900">
                  Credenciales listas para entregar a {oneTimeCredentials.displayName}
                </h3>
                <p className="text-xs text-slate-700 leading-relaxed">
                  Guarda o comparte esta contraseña temporal ahora. Por seguridad, en la base de datos solo se almacena su hash cifrado y no volverá a mostrarse al cerrar este aviso.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setOneTimeCredentials(null)}
              className="min-h-[36px] px-3 py-1.5 bg-white border border-emerald-200 hover:bg-emerald-100 text-emerald-900 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0 cursor-pointer"
            >
              Entendido, ocultar
            </button>
          </div>

          <div className="bg-white border border-emerald-200/80 rounded-xl p-3.5 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div>
              <span className="text-slate-500 block text-xs">Usuario corporativo</span>
              <span className="font-mono font-semibold text-slate-900">
                @{oneTimeCredentials.username}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block text-xs">Correo asignado</span>
              <span className="font-mono text-slate-800 break-all">
                {oneTimeCredentials.email || 'Sin correo configurado'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <span className="text-slate-500 block text-xs">Contraseña temporal (única vez)</span>
                <span className="font-mono font-bold text-slate-900 select-all break-all">
                  {oneTimeCredentials.password}
                </span>
              </div>
              <button
                type="button"
                onClick={handleCopyCredentials}
                className="min-h-[36px] px-2.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copiedCreds ? (
                  <>
                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                    Copiado
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    Copiar
                  </>
                )}
              </button>
            </div>
          </div>

          {oneTimeCredentials.authNote && (
            <p className="text-xs text-slate-600 leading-relaxed">
              {oneTimeCredentials.authNote}
            </p>
          )}
        </section>
      )}

      {/* Search & Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-3.5 sm:p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="relative flex-1 min-w-0">
          <Search
            className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar por nombre, RUT, @usuario, cargo o correo..."
            aria-label="Buscar miembro del personal"
            className="w-full min-h-[42px] pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl overflow-x-auto max-w-full">
            {roleFilterItems.map((item) => {
              const active = roleFilter === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setRoleFilter(item.id)}
                  className={`min-h-[34px] px-2.5 py-1 text-xs font-medium rounded-lg whitespace-nowrap transition-colors cursor-pointer ${
                    active
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          <select
            aria-label="Filtrar personal por estado"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'todos' | UserStatus)}
            className="min-h-[42px] px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900"
          >
            <option value="todos">Todos los estados</option>
            <option value="activo">Activos</option>
            <option value="pendiente">Pendientes</option>
            <option value="suspendido">Suspendidos</option>
          </select>
        </div>
      </div>

      {/* Main Staff Roster Directory */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900">
            Directorio de miembros, usuarios y credenciales
          </h3>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            {filteredUsers.length} de {users.length} registros
          </span>
        </div>

        {filteredUsers.length === 0 ? (
          <div className="p-8 text-center space-y-2">
            <p className="text-sm font-semibold text-slate-900">
              No se encontraron miembros con los filtros aplicados
            </p>
            <p className="text-xs text-slate-500">
              Ajusta la búsqueda o agrega un nuevo integrante a la planilla de {companyName}.
            </p>
          </div>
        ) : (
          <>
            {/* Desktop High-Density Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-500 uppercase tracking-wider">
                    <th className="py-3 pl-5 pr-3">Miembro y cargo</th>
                    <th className="py-3 px-3">Usuario y credenciales</th>
                    <th className="py-3 px-3">Rol y cuadrilla</th>
                    <th className="py-3 px-3">Turno y estado</th>
                    <th className="py-3 pl-3 pr-5 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {filteredUsers.map((user) => {
                    const editable = canManageTarget(user);
                    const username = user.username || suggestUsername(user.displayName, user.email);
                    const authMethod: StaffAuthMethod =
                      user.authMethod ?? (user.hasPasswordConfigured ? 'google_y_clave' : 'google');
                    const crewName = user.crewId ? crewById.get(user.crewId) : undefined;

                    return (
                      <tr key={user.uid} className="hover:bg-slate-50/60 transition-colors align-top">
                        <td className="py-3.5 pl-5 pr-3 min-w-[210px]">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-sm font-semibold text-slate-900">
                              {user.displayName}
                            </span>
                            {user.isPermanentCreator && (
                              <span className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700">
                                <Lock className="w-3 h-3" aria-hidden="true" />
                                Creador
                              </span>
                            )}
                          </div>
                          {user.jobTitle && (
                            <p className="text-xs text-slate-600 mt-0.5">{user.jobTitle}</p>
                          )}
                          <p className="text-xs text-slate-500 mt-0.5 font-mono truncate max-w-[290px]">
                            {user.rut ? `RUT ${user.rut}` : 'Sin RUT'}
                            {user.email ? ` · ${user.email}` : ''}
                            {user.phone ? ` · ${user.phone}` : ''}
                          </p>
                          {user.mutual && (
                            <p className="text-xs text-slate-500 mt-0.5">
                              Mutual: <span className="text-slate-700 font-medium">{user.mutual}</span>
                            </p>
                          )}
                        </td>

                        <td className="py-3.5 px-3 min-w-[185px]">
                          <p className="font-mono font-semibold text-slate-900">@{username}</p>
                          <p className="text-xs text-slate-500 mt-0.5">
                            {AUTH_METHOD_LABELS[authMethod]}
                          </p>
                          <p
                            className={`text-xs font-medium mt-0.5 ${
                              user.hasPasswordConfigured
                                ? user.mustChangePassword
                                  ? 'text-amber-700'
                                  : 'text-emerald-700'
                                : 'text-slate-500'
                            }`}
                          >
                            {user.hasPasswordConfigured
                              ? user.mustChangePassword
                                ? 'Clave temporal · cambio pendiente'
                                : 'Clave cifrada activa'
                              : 'Sin contraseña asignada'}
                          </p>
                        </td>

                        <td className="py-3.5 px-3 min-w-[190px]">
                          <div className="space-y-1.5">
                            <select
                              aria-label={`Rol de ${user.displayName}`}
                              disabled={!editable}
                              value={user.role}
                              onChange={(e) =>
                                handleInlineUpdate(
                                  user,
                                  e.target.value as UserRole,
                                  user.status,
                                  user.crewId
                                )
                              }
                              className="w-full min-h-[34px] px-2.5 py-1 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-900 disabled:opacity-60"
                            >
                              <option value="operario">Operario</option>
                              <option value="supervisor">Supervisor</option>
                              {(perms.canManageCompanyAdmins || user.role === 'admin') && (
                                <option value="admin">Administrador</option>
                              )}
                              {user.role === 'superadmin' && (
                                <option value="superadmin">Superadmin (Creador)</option>
                              )}
                            </select>

                            {user.role === 'operario' ? (
                              <select
                                aria-label={`Cuadrilla de ${user.displayName}`}
                                disabled={!editable}
                                value={user.crewId}
                                onChange={(e) =>
                                  handleInlineUpdate(user, user.role, user.status, e.target.value)
                                }
                                className="w-full min-h-[32px] px-2.5 py-1 bg-white border border-slate-200 rounded-lg text-xs text-slate-700 disabled:opacity-60"
                              >
                                <option value="">Sin cuadrilla</option>
                                {crews.map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.name}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <p className="text-xs text-slate-400 px-1">
                                {crewName ?? 'Gestión / Supervisión'}
                              </p>
                            )}
                          </div>
                        </td>

                        <td className="py-3.5 px-3 min-w-[152px]">
                          <div className="space-y-1.5">
                            <select
                              aria-label={`Estado de ${user.displayName}`}
                              disabled={!editable}
                              value={user.status}
                              onChange={(e) =>
                                handleInlineUpdate(
                                  user,
                                  user.role,
                                  e.target.value as UserStatus,
                                  user.crewId
                                )
                              }
                              className={`w-full min-h-[34px] px-2.5 py-1 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium disabled:opacity-60 ${
                                user.status === 'activo'
                                  ? 'text-emerald-800'
                                  : user.status === 'suspendido'
                                  ? 'text-red-700'
                                  : 'text-amber-700'
                              }`}
                            >
                              <option value="activo">Activo</option>
                              <option value="pendiente">Pendiente</option>
                              <option value="suspendido">Suspendido</option>
                            </select>
                            <p className="font-mono tabular-nums text-xs text-slate-500 px-1 whitespace-nowrap">
                              Turno {user.shiftStart}–{user.shiftEnd}
                            </p>
                            {(() => {
                              const kit = summarizeFixedInventory(user.fixedInventory);
                              return (
                                <p className="text-xs px-1 text-slate-600">
                                  {kit.distinctItems > 0 ? (
                                    <>
                                      Kit fijo:{' '}
                                      <span className="font-mono font-semibold text-slate-800">
                                        {kit.distinctItems}
                                      </span>{' '}
                                      ({kit.totalUnits} und)
                                      {kit.attentionCount > 0 && (
                                        <span className="text-red-700 font-semibold">
                                          {' '}· {kit.attentionCount} reposición
                                        </span>
                                      )}
                                    </>
                                  ) : (
                                    <span className="text-slate-400">Sin kit fijo</span>
                                  )}
                                </p>
                              );
                            })()}
                          </div>
                        </td>

                        <td className="py-3.5 pl-3 pr-5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              disabled={!editable}
                              onClick={() => openFixedInventoryModal(user)}
                              title={
                                editable
                                  ? `Gestionar inventario fijo de ${user.displayName}`
                                  : 'Perfil protegido por jerarquía de roles'
                              }
                              className="min-h-[36px] px-2.5 py-1.5 bg-blue-50 border border-blue-200 hover:bg-blue-100 disabled:opacity-45 text-blue-900 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed"
                            >
                              <Briefcase className="w-3.5 h-3.5" aria-hidden="true" />
                              Kit fijo
                            </button>
                            <button
                              type="button"
                              disabled={!editable}
                              onClick={() => openEditModal(user)}
                              title={
                                editable
                                  ? `Editar perfil de ${user.displayName}`
                                  : 'Perfil protegido por jerarquía de roles'
                              }
                              className="min-h-[36px] px-2.5 py-1.5 bg-white border border-slate-200 hover:bg-slate-100 disabled:opacity-45 text-slate-800 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed"
                            >
                              <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                              Editar
                            </button>
                            <button
                              type="button"
                              disabled={!editable}
                              onClick={() => openPasswordModal(user)}
                              title={
                                editable
                                  ? `Gestionar contraseña de ${user.displayName}`
                                  : 'Perfil protegido por jerarquía de roles'
                              }
                              className="min-h-[36px] px-2.5 py-1.5 bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-xs font-medium rounded-lg inline-flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed"
                            >
                              <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                              Contraseña
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Stacked Roster Cards */}
            <div className="md:hidden divide-y divide-slate-100">
              {filteredUsers.map((user) => {
                const editable = canManageTarget(user);
                const username = user.username || suggestUsername(user.displayName, user.email);
                const authMethod: StaffAuthMethod =
                  user.authMethod ?? (user.hasPasswordConfigured ? 'google_y_clave' : 'google');

                return (
                  <article key={user.uid} className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <h4 className="text-sm font-bold text-slate-900">{user.displayName}</h4>
                          {user.isPermanentCreator && (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700">
                              <Lock className="w-3 h-3" aria-hidden="true" />
                              Creador
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-600 mt-0.5">
                          {user.jobTitle ? `${user.jobTitle} · ` : ''}
                          <span className="font-mono text-slate-800">@{username}</span>
                        </p>
                        <p className="text-xs font-mono text-slate-500 truncate mt-0.5">
                          {user.rut ? `RUT ${user.rut}` : 'Sin RUT'}
                          {user.email ? ` · ${user.email}` : ''}
                        </p>
                        {user.mutual && (
                          <p className="text-xs text-slate-500 mt-0.5">
                            Mutual: <span className="text-slate-700 font-medium">{user.mutual}</span>
                          </p>
                        )}
                      </div>

                      <span
                        className={`text-xs font-semibold shrink-0 ${
                          user.status === 'activo'
                            ? 'text-emerald-700'
                            : user.status === 'suspendido'
                            ? 'text-red-700'
                            : 'text-amber-700'
                        }`}
                      >
                        {STATUS_LABELS[user.status]}
                      </span>
                    </div>

                    <div className="text-xs text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span>{AUTH_METHOD_LABELS[authMethod]}</span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={
                          user.hasPasswordConfigured
                            ? user.mustChangePassword
                              ? 'text-amber-700 font-medium'
                              : 'text-emerald-700 font-medium'
                            : 'text-slate-500'
                        }
                      >
                        {user.hasPasswordConfigured
                          ? user.mustChangePassword
                            ? 'Clave temporal'
                            : 'Clave cifrada activa'
                          : 'Sin clave'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {user.shiftStart}–{user.shiftEnd}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        Kit fijo: {summarizeFixedInventory(user.fixedInventory).distinctItems} ítems
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <select
                        aria-label={`Rol móvil de ${user.displayName}`}
                        disabled={!editable}
                        value={user.role}
                        onChange={(e) =>
                          handleInlineUpdate(
                            user,
                            e.target.value as UserRole,
                            user.status,
                            user.crewId
                          )
                        }
                        className="min-h-[44px] px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 disabled:opacity-60"
                      >
                        <option value="operario">Operario</option>
                        <option value="supervisor">Supervisor</option>
                        {(perms.canManageCompanyAdmins || user.role === 'admin') && (
                          <option value="admin">Administrador</option>
                        )}
                        {user.role === 'superadmin' && (
                          <option value="superadmin">Superadmin (Creador)</option>
                        )}
                      </select>

                      <select
                        aria-label={`Estado móvil de ${user.displayName}`}
                        disabled={!editable}
                        value={user.status}
                        onChange={(e) =>
                          handleInlineUpdate(
                            user,
                            user.role,
                            e.target.value as UserStatus,
                            user.crewId
                          )
                        }
                        className="min-h-[44px] px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 disabled:opacity-60"
                      >
                        <option value="activo">Activo</option>
                        <option value="pendiente">Pendiente</option>
                        <option value="suspendido">Suspendido</option>
                      </select>
                    </div>

                    <div className="grid grid-cols-3 gap-2 pt-1">
                      <button
                        type="button"
                        disabled={!editable}
                        onClick={() => openFixedInventoryModal(user)}
                        className="min-h-[44px] px-2 py-2 bg-blue-50 border border-blue-200 hover:bg-blue-100 disabled:opacity-45 text-blue-900 text-xs font-medium rounded-xl inline-flex items-center justify-center gap-1"
                      >
                        <Briefcase className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        Kit fijo
                      </button>
                      <button
                        type="button"
                        disabled={!editable}
                        onClick={() => openEditModal(user)}
                        className="min-h-[44px] px-2 py-2 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-45 text-slate-800 text-xs font-medium rounded-xl inline-flex items-center justify-center gap-1"
                      >
                        <Pencil className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        Editar
                      </button>
                      <button
                        type="button"
                        disabled={!editable}
                        onClick={() => openPasswordModal(user)}
                        className="min-h-[44px] px-2 py-2 bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-1"
                      >
                        <KeyRound className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        Clave
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Collapsible Secondary Section: Google Pre-Assignments / Invitations */}
      <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <button
          type="button"
          onClick={() => setShowInvitationsPanel((v) => !v)}
          aria-expanded={showInvitationsPanel}
          className="w-full min-h-[52px] px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50/70 transition-colors cursor-pointer"
        >
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-slate-900">
              Pre-asignaciones rápidas por correo Google ({invitations.length})
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Reserva un rol corporativo para que un colaborador entre directamente con su cuenta de Google sin contraseña temporal.
            </p>
          </div>
          {showInvitationsPanel ? (
            <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" aria-hidden="true" />
          ) : (
            <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" aria-hidden="true" />
          )}
        </button>

        {showInvitationsPanel && (
          <div className="border-t border-slate-200 p-4 sm:p-5 space-y-4">
            <form onSubmit={handleInviteSubmit} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                <label className="block space-y-1 text-xs font-medium text-slate-700">
                  <span>Nombre completo</span>
                  <input
                    type="text"
                    required
                    value={inviteName}
                    onChange={(e) => setInviteName(e.target.value)}
                    placeholder="Ej. Carlos Mendoza"
                    className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl text-xs text-slate-900"
                  />
                </label>

                <label className="block space-y-1 text-xs font-medium text-slate-700">
                  <span>Correo Google</span>
                  <input
                    type="email"
                    required
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    placeholder="colaborador@empresa.com"
                    className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl text-xs text-slate-900"
                  />
                </label>

                <label className="block space-y-1 text-xs font-medium text-slate-700">
                  <span>Rol asignado</span>
                  <select
                    value={inviteRole}
                    onChange={(e) => setInviteRole(e.target.value as UserRole)}
                    className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl text-xs text-slate-900"
                  >
                    <option value="operario">Operario de campo</option>
                    <option value="supervisor">Supervisor de operaciones</option>
                    {perms.canManageCompanyAdmins && <option value="admin">Administrador</option>}
                  </select>
                </label>

                {inviteRole === 'operario' && (
                  <label className="block space-y-1 text-xs font-medium text-slate-700">
                    <span>Cuadrilla inicial</span>
                    <select
                      value={inviteCrewId}
                      onChange={(e) => setInviteCrewId(e.target.value)}
                      className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl text-xs text-slate-900"
                    >
                      <option value="">Sin cuadrilla</option>
                      {crews.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                <label className="block space-y-1 text-xs font-medium text-slate-700">
                  <span>Turno inicio</span>
                  <input
                    type="time"
                    value={inviteShiftStart}
                    onChange={(e) => setInviteShiftStart(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl font-mono text-xs text-slate-900"
                  />
                </label>

                <label className="block space-y-1 text-xs font-medium text-slate-700">
                  <span>Turno fin</span>
                  <input
                    type="time"
                    value={inviteShiftEnd}
                    onChange={(e) => setInviteShiftEnd(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl font-mono text-xs text-slate-900"
                  />
                </label>
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  className="min-h-[42px] px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-xl whitespace-nowrap cursor-pointer"
                >
                  Crear pre-asignación Google
                </button>
              </div>
            </form>

            {invitations.length > 0 && (
              <div className="border-t border-slate-100 pt-3 divide-y divide-slate-100">
                {invitations.map((inv) => (
                  <div
                    key={inv.id}
                    className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <span className="font-semibold text-slate-900">{inv.displayName}</span>
                      <span className="text-slate-400 mx-1.5">·</span>
                      <span className="font-mono text-slate-600">{inv.email}</span>
                      <span className="text-slate-400 mx-1.5">·</span>
                      <span className="text-slate-700">{ROLE_LABELS[inv.role]}</span>
                    </div>
                    <span
                      className={`font-medium ${
                        inv.status === 'aceptada'
                          ? 'text-emerald-700'
                          : inv.status === 'pendiente'
                          ? 'text-amber-700'
                          : 'text-slate-500'
                      }`}
                    >
                      {inv.status === 'aceptada'
                        ? 'Activada'
                        : inv.status === 'pendiente'
                        ? 'Esperando primer ingreso Google'
                        : 'Revocada'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* ─── MODAL 1: CREATE / EDIT STAFF MEMBER ───────────────────────────── */}
      {memberModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="staff-member-modal-title"
          className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto"
          onClick={() => !formSubmitting && setMemberModalOpen(false)}
        >
          <div
            className="w-full max-w-2xl bg-white border border-slate-200 rounded-t-3xl sm:rounded-2xl shadow-[var(--shadow-modal)] p-5 sm:p-6 sm:my-auto max-h-[92vh] sm:max-h-[90vh] overflow-y-auto space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sm:hidden w-10 h-1.5 bg-slate-300 rounded-full mx-auto -mt-2 mb-1" aria-hidden="true" />
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 id="staff-member-modal-title" className="text-base font-bold text-slate-900">
                  {editingMember
                    ? `Editar miembro: ${editingMember.displayName}`
                    : `Registrar nuevo miembro en ${companyName}`}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Define el usuario corporativo, cargo, rol de permisos y método de autenticación.
                </p>
              </div>
              <button
                type="button"
                disabled={formSubmitting}
                onClick={() => setMemberModalOpen(false)}
                aria-label="Cerrar ventana"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {formError && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800"
              >
                {formError}
              </div>
            )}

            <form onSubmit={handleMemberSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <label className="block space-y-1 text-xs font-medium text-slate-700">
                  <span>Nombre completo *</span>
                  <input
                    type="text"
                    required
                    value={formName}
                    onChange={(e) => handleNameChange(e.target.value)}
                    placeholder="Ej. Matías Sepúlveda"
                    className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl text-xs text-slate-900"
                  />
                </label>

                <label className="block space-y-1 text-xs font-medium text-slate-700">
                  <span>Cargo / Especialidad</span>
                  <input
                    type="text"
                    value={formJobTitle}
                    onChange={(e) => setFormJobTitle(e.target.value)}
                    placeholder="Ej. Técnico Cortinas Metálicas"
                    className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl text-xs text-slate-900"
                  />
                </label>

                <label className="block space-y-1 text-xs font-medium text-slate-700">
                  <span>Usuario corporativo (@usuario) *</span>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 font-mono text-xs text-slate-400">
                      @
                    </span>
                    <input
                      type="text"
                      required
                      value={formUsername}
                      onChange={(e) => {
                        setUsernameTouched(true);
                        setFormUsername(normalizeUsername(e.target.value));
                      }}
                      placeholder="matias.sepulveda"
                      className="w-full min-h-[42px] pl-7 pr-3 py-2 border border-slate-200 rounded-xl font-mono text-xs text-slate-900"
                    />
                  </div>
                </label>

                <label className="block space-y-1 text-xs font-medium text-slate-700">
                  <span>Correo corporativo</span>
                  <input
                    type="email"
                    value={formEmail}
                    onChange={(e) => handleEmailChange(e.target.value)}
                    placeholder="nombre@empresa.cl"
                    className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl text-xs text-slate-900"
                  />
                </label>

                <label className="block space-y-1 text-xs font-medium text-slate-700">
                  <span>Teléfono de contacto</span>
                  <input
                    type="tel"
                    value={formPhone}
                    onChange={(e) => setFormPhone(e.target.value)}
                    placeholder="+56 9 8000 0000"
                    className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl font-mono text-xs text-slate-900"
                  />
                </label>

                <label className="block space-y-1 text-xs font-medium text-slate-700">
                  <span>RUT / Carnet de Identidad (para nóminas)</span>
                  <input
                    type="text"
                    value={formRut}
                    onChange={(e) => setFormRut(e.target.value)}
                    onBlur={() => {
                      if (formRut.trim()) setFormRut(normalizeRut(formRut));
                    }}
                    placeholder="Ej. 18.421.903-4"
                    className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl font-mono text-xs text-slate-900"
                  />
                </label>

                <label className="block space-y-1 text-xs font-medium text-slate-700">
                  <span>Mutualidad / Organismo Administrador</span>
                  <input
                    type="text"
                    value={formMutual}
                    onChange={(e) => setFormMutual(e.target.value)}
                    placeholder="Ej. Asociación Chilena Seguridad"
                    className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl text-xs text-slate-900"
                  />
                </label>

                <label className="block space-y-1 text-xs font-medium text-slate-700">
                  <span>Rol de permisos *</span>
                  <select
                    value={formRole}
                    onChange={(e) => setFormRole(e.target.value as UserRole)}
                    className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl text-xs text-slate-900"
                  >
                    <option value="operario">Operario de campo</option>
                    <option value="supervisor">Supervisor de operaciones</option>
                    {perms.canManageCompanyAdmins && <option value="admin">Administrador</option>}
                  </select>
                </label>

                {formRole === 'operario' && (
                  <label className="block space-y-1 text-xs font-medium text-slate-700">
                    <span>Cuadrilla asignada</span>
                    <select
                      value={formCrewId}
                      onChange={(e) => setFormCrewId(e.target.value)}
                      className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl text-xs text-slate-900"
                    >
                      <option value="">Sin cuadrilla</option>
                      {crews.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                <label className="block space-y-1 text-xs font-medium text-slate-700">
                  <span>Estado de la cuenta</span>
                  <select
                    value={formStatus}
                    onChange={(e) => setFormStatus(e.target.value as UserStatus)}
                    className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl text-xs text-slate-900"
                  >
                    <option value="activo">Activo</option>
                    <option value="pendiente">Pendiente</option>
                    <option value="suspendido">Suspendido</option>
                  </select>
                </label>

                <label className="block space-y-1 text-xs font-medium text-slate-700">
                  <span>Turno inicio</span>
                  <input
                    type="time"
                    value={formShiftStart}
                    onChange={(e) => setFormShiftStart(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl font-mono text-xs text-slate-900"
                  />
                </label>

                <label className="block space-y-1 text-xs font-medium text-slate-700">
                  <span>Turno fin</span>
                  <input
                    type="time"
                    value={formShiftEnd}
                    onChange={(e) => setFormShiftEnd(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl font-mono text-xs text-slate-900"
                  />
                </label>

                <label className="block space-y-1 text-xs font-medium text-slate-700 sm:col-span-2">
                  <span>Método de acceso</span>
                  <select
                    value={formAuthMethod}
                    onChange={(e) => setFormAuthMethod(e.target.value as StaffAuthMethod)}
                    className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl text-xs text-slate-900"
                  >
                    <option value="google_y_clave">Google + Contraseña asignada</option>
                    <option value="usuario_clave">Usuario y contraseña</option>
                    <option value="google">Solo Google Workspace</option>
                  </select>
                </label>
              </div>

              {/* Initial Password Setup (Create Mode Only when authMethod !== 'google') */}
              {!editingMember && formAuthMethod !== 'google' && (
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <h4 className="text-xs font-bold text-slate-900">
                        Contraseña inicial del colaborador
                      </h4>
                      <p className="text-xs text-slate-500">
                        Se cifra automáticamente con PBKDF2-SHA256 antes de guardarse.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setFormPassword(generateSecurePassword(12));
                        setShowFormPassword(true);
                      }}
                      className="min-h-[36px] px-3 py-1.5 bg-white border border-slate-200 hover:bg-slate-100 text-slate-800 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                      Generar clave segura
                    </button>
                  </div>

                  <div className="relative">
                    <input
                      type={showFormPassword ? 'text' : 'password'}
                      required
                      value={formPassword}
                      onChange={(e) => setFormPassword(e.target.value)}
                      placeholder="Mínimo 8 caracteres, letras y números"
                      aria-label="Contraseña inicial"
                      autoComplete="new-password"
                      className="w-full min-h-[42px] pl-3 pr-11 py-2 bg-white border border-slate-200 rounded-xl font-mono text-xs text-slate-900"
                    />
                    <button
                      type="button"
                      onClick={() => setShowFormPassword((v) => !v)}
                      aria-label={showFormPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[34px] min-w-[34px] flex items-center justify-center text-slate-500 hover:text-slate-800 cursor-pointer"
                    >
                      {showFormPassword ? (
                        <EyeOff className="w-4 h-4" aria-hidden="true" />
                      ) : (
                        <Eye className="w-4 h-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>

                  {formPasswordStrength && (
                    <p
                      className={`text-xs font-medium ${
                        formPasswordStrength.score === 'fuerte'
                          ? 'text-emerald-700'
                          : formPasswordStrength.score === 'media'
                          ? 'text-blue-700'
                          : 'text-red-700'
                      }`}
                    >
                      {formPasswordStrength.valid
                        ? formPasswordStrength.score === 'fuerte'
                          ? 'Fortaleza: Fuerte'
                          : 'Fortaleza: Media (cumple requisitos mínimos)'
                        : formPasswordStrength.reason}
                    </p>
                  )}

                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formMustChange}
                      onChange={(e) => setFormMustChange(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300 text-blue-700"
                    />
                    <span>Exigir cambio de contraseña en el primer ingreso</span>
                  </label>
                </div>
              )}

              <div className="pt-2 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={formSubmitting}
                  onClick={() => setMemberModalOpen(false)}
                  className="min-h-[42px] px-4 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-medium rounded-xl cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={formSubmitting}
                  className="min-h-[42px] px-5 py-2 bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-semibold rounded-xl cursor-pointer"
                >
                  {formSubmitting
                    ? 'Guardando...'
                    : editingMember
                    ? 'Guardar cambios'
                    : 'Registrar miembro'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ─── MODAL 2: PASSWORD ROTATION & RECOVERY ─────────────────────────── */}
      {passwordModalUser && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="staff-password-modal-title"
          className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto"
          onClick={() => !resetSubmitting && setPasswordModalUser(null)}
        >
          <div
            className="w-full max-w-lg bg-white border border-slate-200 rounded-t-3xl sm:rounded-2xl shadow-[var(--shadow-modal)] p-5 sm:p-6 sm:my-auto space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sm:hidden w-10 h-1.5 bg-slate-300 rounded-full mx-auto -mt-2 mb-1" aria-hidden="true" />
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 id="staff-password-modal-title" className="text-base font-bold text-slate-900">
                  Gestionar contraseña
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {passwordModalUser.displayName} ·{' '}
                  <span className="font-mono text-slate-700">
                    @{passwordModalUser.username || suggestUsername(passwordModalUser.displayName, passwordModalUser.email)}
                  </span>
                </p>
              </div>
              <button
                type="button"
                disabled={resetSubmitting}
                onClick={() => setPasswordModalUser(null)}
                aria-label="Cerrar ventana de contraseña"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 space-y-1">
              <p>
                <strong className="font-semibold text-slate-800">Estado actual:</strong>{' '}
                {passwordModalUser.hasPasswordConfigured
                  ? 'Contraseña cifrada configurada'
                  : 'Sin contraseña configurada'}
                {passwordModalUser.passwordUpdatedAt
                  ? ` · Última rotación ${passwordModalUser.passwordUpdatedAt.slice(0, 10)}`
                  : ''}
              </p>
              <p className="text-xs text-slate-500 leading-relaxed">
                Por seguridad, las contraseñas nunca se almacenan ni se muestran en texto plano. Puedes asignar una nueva clave temporal o enviar un enlace de restablecimiento al correo corporativo.
              </p>
            </div>

            {resetError && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800"
              >
                {resetError}
              </div>
            )}

            <form onSubmit={handlePasswordSubmit} className="space-y-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="reset-password-input"
                    className="text-xs font-medium text-slate-700"
                  >
                    Nueva contraseña temporal *
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setResetPasswordValue(generateSecurePassword(12));
                      setShowResetPassword(true);
                    }}
                    className="min-h-[32px] px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" aria-hidden="true" />
                    Generar clave segura
                  </button>
                </div>

                <div className="relative">
                  <input
                    id="reset-password-input"
                    type={showResetPassword ? 'text' : 'password'}
                    required
                    value={resetPasswordValue}
                    onChange={(e) => setResetPasswordValue(e.target.value)}
                    placeholder="Mínimo 8 caracteres, letras y números"
                    autoComplete="new-password"
                    className="w-full min-h-[42px] pl-3 pr-11 py-2 border border-slate-200 rounded-xl font-mono text-xs text-slate-900"
                  />
                  <button
                    type="button"
                    onClick={() => setShowResetPassword((v) => !v)}
                    aria-label={showResetPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[34px] min-w-[34px] flex items-center justify-center text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    {showResetPassword ? (
                      <EyeOff className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <Eye className="w-4 h-4" aria-hidden="true" />
                    )}
                  </button>
                </div>

                {resetPasswordStrength && (
                  <p
                    className={`text-xs font-medium ${
                      resetPasswordStrength.score === 'fuerte'
                        ? 'text-emerald-700'
                        : resetPasswordStrength.score === 'media'
                        ? 'text-blue-700'
                        : 'text-red-700'
                    }`}
                  >
                    {resetPasswordStrength.valid
                      ? resetPasswordStrength.score === 'fuerte'
                        ? 'Fortaleza: Fuerte'
                        : 'Fortaleza: Media'
                      : resetPasswordStrength.reason}
                  </p>
                )}
              </div>

              <label className="block space-y-1 text-xs font-medium text-slate-700">
                <span>Método de acceso habilitado</span>
                <select
                  value={resetAuthMethod}
                  onChange={(e) => setResetAuthMethod(e.target.value as StaffAuthMethod)}
                  className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl text-xs text-slate-900"
                >
                  <option value="google_y_clave">Google + Contraseña asignada</option>
                  <option value="usuario_clave">Usuario y contraseña</option>
                </select>
              </label>

              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={resetMustChange}
                  onChange={(e) => setResetMustChange(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-blue-700"
                />
                <span>Exigir cambio de contraseña en el próximo ingreso</span>
              </label>

              <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
                {passwordModalUser.email ? (
                  <button
                    type="button"
                    disabled={sendingResetEmail || resetSubmitting}
                    onClick={handleSendResetEmailClick}
                    className="min-h-[42px] px-3.5 py-2 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-60 text-slate-700 text-xs font-medium rounded-xl inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Mail className="w-3.5 h-3.5" aria-hidden="true" />
                    {sendingResetEmail ? 'Enviando enlace...' : 'Enviar enlace por correo'}
                  </button>
                ) : (
                  <span />
                )}

                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={resetSubmitting}
                    onClick={() => setPasswordModalUser(null)}
                    className="min-h-[42px] px-4 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-medium rounded-xl cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={resetSubmitting}
                    className="min-h-[42px] px-4 py-2 bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-semibold rounded-xl cursor-pointer"
                  >
                    {resetSubmitting ? 'Guardando...' : 'Guardar nueva clave'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ─── MODAL 3: FIXED INVENTORY MANAGER PER TECHNICIAN ───────────────── */}
      {fixedModalUser && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="staff-fixed-inventory-title"
          className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto"
          onClick={() => setFixedModalUser(null)}
        >
          <div
            className="w-full sm:max-w-2xl bg-white border border-slate-200 rounded-t-3xl sm:rounded-2xl p-5 sm:p-6 my-auto space-y-5 max-h-[92vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 id="staff-fixed-inventory-title" className="text-base font-bold text-slate-900">
                  Inventario fijo a cargo del técnico
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {fixedModalUser.displayName} ·{' '}
                  {fixedModalUser.jobTitle || ROLE_LABELS[fixedModalUser.role]} · Dotación permanente independiente de las herramientas asignadas por obra.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFixedModalUser(null)}
                aria-label="Cerrar inventario fijo"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {(() => {
              const summary = summarizeFixedInventory(fixedDraftItems);
              return (
                <div className="grid grid-cols-3 gap-2.5 bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs">
                  <div>
                    <span className="text-xs text-slate-500 block">Ítems asignados</span>
                    <span className="font-mono font-bold text-slate-900 tabular-nums text-sm">
                      {summary.distinctItems}
                    </span>
                  </div>
                  <div>
                    <span className="text-xs text-slate-500 block">Unidades totales</span>
                    <span className="font-mono font-bold text-slate-900 tabular-nums text-sm">
                      {summary.totalUnits}
                    </span>
                  </div>
                  <div>
                    <span className="text-xs text-slate-500 block">Requieren reposición</span>
                    <span
                      className={`font-mono font-bold tabular-nums text-sm ${
                        summary.attentionCount > 0 ? 'text-red-700' : 'text-emerald-700'
                      }`}
                    >
                      {summary.attentionCount}
                    </span>
                  </div>
                </div>
              );
            })()}

            {fixedModalError && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 flex items-center gap-2"
              >
                <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{fixedModalError}</span>
              </div>
            )}

            {/* Add New Fixed Inventory Item */}
            <form
              onSubmit={handleAddFixedDraftItem}
              className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3"
            >
              <p className="text-xs font-bold text-slate-900">
                Agregar herramienta, EPP o equipo fijo
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                <label className="sm:col-span-6 block space-y-1 text-xs font-medium text-slate-700">
                  <span>Nombre del equipo o herramienta *</span>
                  <input
                    type="text"
                    value={newFixedName}
                    onChange={(e) => setNewFixedName(e.target.value)}
                    placeholder="Ej. Maleta herramientas 1000V o Esmeril 4-1/2"
                    className="w-full min-h-[40px] px-3 py-1.5 bg-white border border-slate-200 rounded-xl text-xs text-slate-900"
                  />
                </label>

                <label className="sm:col-span-3 block space-y-1 text-xs font-medium text-slate-700">
                  <span>Código / Serie</span>
                  <input
                    type="text"
                    value={newFixedCode}
                    onChange={(e) => setNewFixedCode(e.target.value)}
                    placeholder="Ej. KIT-01"
                    className="w-full min-h-[40px] px-3 py-1.5 bg-white border border-slate-200 rounded-xl font-mono text-xs text-slate-900"
                  />
                </label>

                <label className="sm:col-span-3 block space-y-1 text-xs font-medium text-slate-700">
                  <span>Cantidad</span>
                  <input
                    type="number"
                    min={1}
                    max={999}
                    value={newFixedQty}
                    onChange={(e) => setNewFixedQty(e.target.value)}
                    className="w-full min-h-[40px] px-3 py-1.5 bg-white border border-slate-200 rounded-xl font-mono text-xs text-slate-900"
                  />
                </label>

                <label className="sm:col-span-4 block space-y-1 text-xs font-medium text-slate-700">
                  <span>Categoría</span>
                  <select
                    value={newFixedCategory}
                    onChange={(e) => setNewFixedCategory(e.target.value as FixedInventoryCategory)}
                    className="w-full min-h-[40px] px-3 py-1.5 bg-white border border-slate-200 rounded-xl text-xs text-slate-900"
                  >
                    <option value="Herramienta Manual">Herramienta Manual</option>
                    <option value="Herramienta Eléctrica">Herramienta Eléctrica</option>
                    <option value="EPP y Seguridad">EPP y Seguridad</option>
                    <option value="Medición">Medición</option>
                    <option value="Insumo Base">Insumo Base</option>
                  </select>
                </label>

                <label className="sm:col-span-4 block space-y-1 text-xs font-medium text-slate-700">
                  <span>Estado inicial</span>
                  <select
                    value={newFixedCondition}
                    onChange={(e) => setNewFixedCondition(e.target.value as FixedInventoryCondition)}
                    className="w-full min-h-[40px] px-3 py-1.5 bg-white border border-slate-200 rounded-xl text-xs text-slate-900"
                  >
                    <option value="Operativo">Operativo</option>
                    <option value="Desgaste">Desgaste</option>
                    <option value="Reposición Requerida">Reposición Requerida</option>
                  </select>
                </label>

                <label className="sm:col-span-4 block space-y-1 text-xs font-medium text-slate-700">
                  <span>Observación</span>
                  <input
                    type="text"
                    value={newFixedNotes}
                    onChange={(e) => setNewFixedNotes(e.target.value)}
                    placeholder="Opcional"
                    className="w-full min-h-[40px] px-3 py-1.5 bg-white border border-slate-200 rounded-xl text-xs text-slate-900"
                  />
                </label>
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  className="min-h-[40px] px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  Añadir al kit fijo
                </button>
              </div>
            </form>

            {/* Current Fixed Items List */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold text-slate-900">
                  Dotación asignada actualmente ({fixedDraftItems.length})
                </h4>
                <span className="text-xs text-slate-500">
                  Editable antes de guardar
                </span>
              </div>

              {fixedDraftItems.length === 0 ? (
                <div className="p-6 text-center rounded-xl border border-dashed border-slate-200 text-xs text-slate-500">
                  Este técnico aún no tiene herramientas ni EPP registrados en su inventario fijo.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                  {fixedDraftItems.map((item) => (
                    <div
                      key={item.id}
                      className="p-3.5 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-0.5 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                          {item.code && (
                            <span className="font-mono font-semibold text-slate-800">
                              {item.code}
                            </span>
                          )}
                          <span>{item.category}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            Asignado {item.assignedAt}
                          </span>
                        </div>
                        <p className="text-xs font-bold text-slate-900">{item.name}</p>
                        {item.notes && (
                          <p className="text-xs text-slate-500">{item.notes}</p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <input
                          type="number"
                          min={1}
                          max={999}
                          aria-label={`Cantidad de ${item.name}`}
                          value={item.quantity}
                          onChange={(e) => {
                            const nextQty = Math.max(
                              1,
                              Math.min(999, Math.round(Number(e.target.value) || 1))
                            );
                            setFixedDraftItems((prev) =>
                              prev.map((x) => (x.id === item.id ? { ...x, quantity: nextQty } : x))
                            );
                          }}
                          className="w-16 min-h-[36px] px-2 py-1 border border-slate-200 rounded-lg font-mono text-xs text-slate-900"
                        />

                        <select
                          aria-label={`Estado de ${item.name}`}
                          value={item.condition}
                          onChange={(e) =>
                            setFixedDraftItems((prev) =>
                              prev.map((x) =>
                                x.id === item.id
                                  ? {
                                      ...x,
                                      condition: e.target.value as FixedInventoryCondition,
                                    }
                                  : x
                              )
                            )
                          }
                          className={`min-h-[36px] px-2.5 py-1 border border-slate-200 rounded-lg text-xs font-medium bg-white ${
                            item.condition === 'Reposición Requerida'
                              ? 'text-red-700'
                              : item.condition === 'Desgaste'
                              ? 'text-amber-700'
                              : 'text-emerald-700'
                          }`}
                        >
                          <option value="Operativo">Operativo</option>
                          <option value="Desgaste">Desgaste</option>
                          <option value="Reposición Requerida">Reposición Requerida</option>
                        </select>

                        <button
                          type="button"
                          onClick={() =>
                            setFixedDraftItems((prev) => prev.filter((x) => x.id !== item.id))
                          }
                          aria-label={`Quitar ${item.name} del kit fijo`}
                          className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:text-red-700 hover:bg-red-50 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setFixedModalUser(null)}
                className="min-h-[42px] px-4 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-medium rounded-xl cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleSaveFixedInventoryModal}
                className="min-h-[42px] px-5 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-xl cursor-pointer"
              >
                Guardar inventario fijo
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Printable Staff Roster Modal (Direct Print or Binary PDF Download) */}
      {showPrintRosterModal && (
        <PrintableDocumentModal
          title="Planilla Oficial de Personal y Equipamiento"
          subtitle={rosterFilterLabel}
          companyName={companyName}
          issuedBy={currentUser.displayName}
          onDownloadPdf={handleDownloadRosterPdf}
          onClose={() => setShowPrintRosterModal(false)}
        >
          <div className="print-avoid-break grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="border border-slate-200 rounded-lg p-3">
              <p className="text-xs text-slate-500">Personal listado</p>
              <p className="text-lg font-bold font-mono tabular-nums">{filteredUsers.length}</p>
            </div>
            <div className="border border-slate-200 rounded-lg p-3">
              <p className="text-xs text-slate-500">Cuentas activas</p>
              <p className="text-lg font-bold font-mono tabular-nums">
                {filteredUsers.filter((u) => u.status === 'activo').length}
              </p>
            </div>
            <div className="border border-slate-200 rounded-lg p-3">
              <p className="text-xs text-slate-500">Con clave configurada</p>
              <p className="text-lg font-bold font-mono tabular-nums">
                {filteredUsers.filter((u) => u.hasPasswordConfigured).length}
              </p>
            </div>
            <div className="border border-slate-200 rounded-lg p-3">
              <p className="text-xs text-slate-500">Con kit fijo asignado</p>
              <p className="text-lg font-bold font-mono tabular-nums">
                {filteredUsers.filter((u) => (u.fixedInventory?.length ?? 0) > 0).length}
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b-2 border-slate-800 text-xs uppercase tracking-wider text-slate-600">
                  <th className="py-2 pr-3">Colaborador / Cargo</th>
                  <th className="py-2 px-2">RUT</th>
                  <th className="py-2 px-2">Mutual</th>
                  <th className="py-2 px-2">Usuario</th>
                  <th className="py-2 px-2">Contacto</th>
                  <th className="py-2 px-2">Rol y Cuadrilla</th>
                  <th className="py-2 px-2 text-center">Turno</th>
                  <th className="py-2 px-2 text-center">Estado</th>
                  <th className="py-2 pl-2 text-right">Kit Fijo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredUsers.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-6 text-center text-slate-500">
                      Sin colaboradores para los filtros aplicados.
                    </td>
                  </tr>
                ) : (
                  filteredUsers.map((u) => {
                    const kit = summarizeFixedInventory(u.fixedInventory);
                    const crewName = u.crewId ? crewById.get(u.crewId) ?? u.crewId : 'Sin cuadrilla';
                    return (
                      <tr key={u.uid} className="print-avoid-break align-top">
                        <td className="py-2 pr-3">
                          <p className="font-semibold text-slate-900">{u.displayName}</p>
                          {u.jobTitle && <p className="text-xs text-slate-500">{u.jobTitle}</p>}
                        </td>
                        <td className="py-2 px-2 font-mono tabular-nums whitespace-nowrap">
                          {u.rut || 'Sin RUT'}
                        </td>
                        <td className="py-2 px-2 text-xs text-slate-700">
                          {u.mutual || '—'}
                        </td>
                        <td className="py-2 px-2 font-mono whitespace-nowrap">
                          {u.username ? `@${u.username}` : '-'}
                        </td>
                        <td className="py-2 px-2 text-xs">
                          {u.email && <p>{u.email}</p>}
                          {u.phone && <p className="font-mono">{u.phone}</p>}
                          {!u.email && !u.phone && <span>-</span>}
                        </td>
                        <td className="py-2 px-2">
                          <p className="font-medium text-slate-900">{ROLE_LABELS[u.role] ?? u.role}</p>
                          <p className="text-xs text-slate-500">{crewName}</p>
                        </td>
                        <td className="py-2 px-2 text-center font-mono tabular-nums whitespace-nowrap">
                          {u.shiftStart}–{u.shiftEnd}
                        </td>
                        <td className="py-2 px-2 text-center uppercase font-semibold text-xs">
                          {u.status}
                        </td>
                        <td className="py-2 pl-2 text-right font-mono tabular-nums whitespace-nowrap">
                          {kit.distinctItems > 0 ? `${kit.distinctItems} ítem(s) (${kit.totalUnits} u.)` : 'Sin kit'}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </PrintableDocumentModal>
      )}
    </div>
  );
};
