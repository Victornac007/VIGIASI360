export type NavTab =
  | 'operaciones'
  | 'agenda'
  | 'mapa'
  | 'activos'
  | 'herramientas'
  | 'gestion'
  | 'finanzas';

export type UserRole = 'superadmin' | 'admin' | 'supervisor' | 'operario';

export type UserStatus = 'activo' | 'pendiente' | 'suspendido';

export type VenueType = 'Centro Comercial' | 'Banco' | 'Tienda Retail' | 'Edificio Corporativo';

export type AssetCategory =
  | 'Puerta de Emergencia'
  | 'Cortina Metálica'
  | 'Aire Acondicionado'
  | 'Sistema Eléctrico'
  | 'Puerta de Seguridad'
  | 'Iluminación';

export type WorkOrderPriority = 'Urgente' | 'Alta' | 'Normal';

export type WorkOrderStatus = 'Pendiente' | 'En Camino' | 'En Sitio' | 'Completada';

export type PermitStatus = 'Borrador' | 'Pendiente Firma' | 'Aprobado';

export type CrewStatus = 'Disponible' | 'En Ruta' | 'En Obra' | 'Descanso';

export type ToolStatus = 'En Taller' | 'En Obra' | 'Mantenimiento';

export type InvoiceStatus = 'Borrador' | 'Emitida' | 'Pagada' | 'Vencida';

export type ExpenseCategory =
  | 'Repuestos'
  | 'Combustible'
  | 'Peajes y Estacionamiento'
  | 'Alquiler Equipos'
  | 'Viáticos';

export type AttendanceGeoStatus = 'en_sitio' | 'fuera_de_radio' | 'manual';

export type ApprovalKind = 'permiso' | 'gasto' | 'horario';

export type ApprovalStatus = 'pendiente' | 'aprobado' | 'rechazado';

export type AuditModule =
  | 'usuarios'
  | 'equipos'
  | 'agenda'
  | 'asistencia'
  | 'aprobaciones'
  | 'operaciones'
  | 'finanzas';

export interface LatLngPoint {
  lat: number;
  lng: number;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  email?: string;
  phone?: string;
  emergencyContact?: string;
  role: UserRole;
  status: UserStatus;
  isPermanentCreator: boolean;
  crewId: string; // '' if not assigned to a crew
  specialties: AssetCategory[];
  shiftStart: string; // HH:MM
  shiftEnd: string; // HH:MM
  createdAt: string;
  updatedAt: string;
}

export interface UserInvitation {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  crewId: string;
  specialties: AssetCategory[];
  shiftStart: string;
  shiftEnd: string;
  status: 'pendiente' | 'aceptada' | 'revocada';
  invitedByUid: string;
  createdAt: string;
}

export interface AttendanceLog {
  id: string;
  userId: string;
  userName: string;
  crewId: string;
  workOrderId: string; // '' for general shift check-in
  siteName: string;
  type: 'jornada' | 'obra';
  date: string; // YYYY-MM-DD
  checkInTime: string; // HH:MM
  checkOutTime: string; // '' if still active
  checkInCoords?: LatLngPoint;
  geoStatus: AttendanceGeoStatus;
  distanceMeters: number; // -1 if manual/no GPS
  workedMinutes: number;
  delayMinutes: number;
  notes: string;
}

export interface ApprovalRequest {
  id: string;
  kind: ApprovalKind;
  title: string;
  summary: string;
  targetId: string;
  amount: number;
  requestedByUid: string;
  requestedByName: string;
  status: ApprovalStatus;
  reviewedByUid: string;
  reviewedByName: string;
  reviewNotes: string;
  createdAt: string;
}

export interface AuditLog {
  id: string;
  actorUid: string;
  actorName: string;
  actorRole: UserRole;
  module: AuditModule;
  action: string;
  targetId: string;
  summary: string;
  createdAt: string;
}

export interface SiteLocation {
  id: string;
  code: string;
  name: string;
  venueType: VenueType;
  sector: string;
  address: string;
  contactName: string;
  contactPhone: string;
  accessNotes: string;
  position: LatLngPoint;
  placeId?: string;
}

export interface CrewTeam {
  id: string;
  name: string;
  leadUid?: string;
  leadName: string;
  memberUids?: string[];
  members: string[];
  vehiclePlate: string;
  specialties: AssetCategory[];
  status: CrewStatus;
  shiftStart: string;
  shiftEnd: string;
  currentPosition: LatLngPoint;
  currentZoneLabel: string;
  phone: string;
}

export interface PhotoEvidence {
  id: string;
  stage: 'Antes' | 'Durante' | 'Después';
  caption: string;
  timestamp: string;
  author: string;
  imageUrl: string;
}

export interface WorkPermitChecklistItem {
  id: string;
  label: string;
  checked: boolean;
}

export interface WorkPermit {
  permitNumber: string;
  status: PermitStatus;
  siteSupervisor: string;
  scheduledWindow: string;
  workTypeTags: string[];
  checklist: WorkPermitChecklistItem[];
  approvedAt?: string;
  notes: string;
}

export interface WorkOrder {
  id: string;
  code: string;
  title: string;
  description: string;
  siteId: string;
  assetId?: string;
  category: AssetCategory;
  priority: WorkOrderPriority;
  status: WorkOrderStatus;
  assignedCrewId: string | null;
  assignedMemberUids?: string[];
  assignmentMode: 'Manual' | 'Automática' | 'Sin asignar';
  scheduledDate: string;
  scheduledTime: string;
  estimatedDurationMin: number;
  estimatedArrivalMin?: number;
  createdAt: string;
  completedAt?: string;
  photos: PhotoEvidence[];
  permit: WorkPermit;
  laborCost: number;
  partsCost: number;
}

export interface MaintenanceHistoryEntry {
  id: string;
  date: string;
  technician: string;
  summary: string;
  result: 'Aprobado' | 'Con Observaciones' | 'Reparación Mayor';
}

export interface SiteAsset {
  id: string;
  qrCode: string;
  barcode: string;
  siteId: string;
  name: string;
  category: AssetCategory;
  zoneInsideStore: string;
  brandModel: string;
  serialNumber: string;
  inspectionIntervalDays: number;
  lastInspectionDate: string; // YYYY-MM-DD
  nextInspectionDate: string; // YYYY-MM-DD
  criticality: 'Crítico' | 'Alto' | 'Estándar';
  photoUrl: string;
  history: MaintenanceHistoryEntry[];
}

export interface ToolCustodyEvent {
  id: string;
  timestamp: string;
  action: 'Salida a Obra' | 'Retorno a Taller' | 'Inspección';
  crewName: string;
  siteName: string;
  condition: 'Óptimo' | 'Desgaste Normal' | 'Requiere Revisión';
  notes?: string;
}

export interface WorkshopTool {
  id: string;
  qrCode: string;
  name: string;
  category: 'Herramienta Eléctrica' | 'Medición' | 'Acceso y Altura' | 'Kit Específico' | 'Seguridad';
  serialNumber: string;
  replacementValue: number;
  status: ToolStatus;
  assignedCrewId: string | null;
  assignedWorkOrderId: string | null;
  assignedSiteName?: string;
  checkedOutAt?: string;
  expectedReturnAt?: string; // ISO datetime string
  lastCondition: 'Óptimo' | 'Desgaste Normal' | 'Requiere Revisión';
  custodyHistory: ToolCustodyEvent[];
}

export interface InvoiceItem {
  id: string;
  description: string;
  qty: number;
  unitPrice: number;
}

export interface InvoiceRecord {
  id: string;
  number: string;
  workOrderId: string;
  siteId: string;
  clientName: string;
  issueDate: string;
  dueDate: string;
  status: InvoiceStatus;
  items: InvoiceItem[];
  taxRate: number;
}

export interface ExpenseRecord {
  id: string;
  date: string;
  category: ExpenseCategory;
  description: string;
  crewId?: string;
  siteId?: string;
  amount: number;
  receiptRef: string;
  submittedByUid?: string;
  approvalStatus?: ApprovalStatus;
}

export interface SparePartItem {
  id: string;
  sku: string;
  name: string;
  category: AssetCategory;
  quantity: number;
  minStock: number;
  unit: string;
  unitCost: number;
  warehouseBin: string;
}

export interface OperationsState {
  sites: SiteLocation[];
  crews: CrewTeam[];
  workOrders: WorkOrder[];
  assets: SiteAsset[];
  tools: WorkshopTool[];
  invoices: InvoiceRecord[];
  expenses: ExpenseRecord[];
  spareParts: SparePartItem[];
  users: UserProfile[];
  invitations: UserInvitation[];
  attendanceLogs: AttendanceLog[];
  approvalRequests: ApprovalRequest[];
  auditLogs: AuditLog[];
}
