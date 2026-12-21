export type NavTab =
  | 'empresas'
  | 'operaciones'
  | 'cuadro_mando'
  | 'agenda'
  | 'mapa'
  | 'activos'
  | 'herramientas'
  | 'gestion'
  | 'finanzas';

export type UserRole = 'superadmin' | 'admin' | 'supervisor' | 'operario';

export type UserStatus = 'activo' | 'pendiente' | 'suspendido';

export type CompanyStatus = 'activa' | 'suspendida';

export type CompanyVisibility = 'publica' | 'privada';

export type CompanyCurrency = 'USD' | 'EUR' | 'MXN' | 'CLP' | 'COP' | 'ARS';

export type CompanyAccent = 'slate' | 'blue' | 'emerald' | 'indigo' | 'amber' | 'crimson';

export interface CompanyProfile {
  id: string;
  name: string;
  codePrefix: string; // e.g. 'DEMO', 'ACM'
  sector: string;
  rut?: string;
  address?: string;
  phone?: string;
  officePhone?: string;
  contactEmail?: string;
  currency: CompanyCurrency;
  timezone: string;
  accentColor: CompanyAccent;
  status: CompanyStatus;
  visibility: CompanyVisibility;
  adminEmail: string;
  adminName: string;
  createdByUid: string;
  createdAt: string;
  updatedAt: string;
}

export type VenueType = 'Centro Comercial' | 'Banco' | 'Tienda Retail' | 'Edificio Corporativo';

export type BuiltInAssetCategory =
  | 'Cortina Metálica'
  | 'Rampas Niveladoras de andén'
  | 'Puertas de Salida de emergencias'
  | 'Puertas alto impacto'
  | 'Puertas de Acceso'
  | 'Obras Civiles'
  | 'Filtraciones de tuberías'
  | 'Filtraciones de accesorios de baño'
  | 'Puerta Mampara de vidrio con quisio'
  | 'Puerta Mampara con marco de aluminio'
  | 'Puerta Mampara Giratoria'
  | 'Circuitos Eléctricos'
  | 'Tendido Eléctrico'
  | 'Tablero Eléctrico'
  | 'Techumbre'
  | 'Sistema Eléctrico'
  | 'Iluminación'
  | 'Puerta de Seguridad'
  | 'Aire Acondicionado'
  | 'Puerta de Emergencia';

export type AssetCategory = BuiltInAssetCategory | (string & {});

export type WorkOrderPriority = 'Urgente' | 'Alta' | 'Normal';

export type WorkOrderStatus = 'Pendiente' | 'En Camino' | 'En Sitio' | 'Completada';

export type PermitStatus = 'Borrador' | 'Pendiente Firma' | 'Aprobado' | 'Vencido';

export type PermitRiskLevel = 'Normal' | 'Medio' | 'Alto' | 'Crítico';

export type PermitExpirationStatus =
  | 'vencido'
  | 'vence_hoy'
  | 'por_vencer_urgente'
  | 'por_vencer_proximo'
  | 'vigente'
  | 'pendiente_aprobacion'
  | 'sin_permiso';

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
  | 'empresas'
  | 'clientes'
  | 'plantillas'
  | 'usuarios'
  | 'equipos'
  | 'agenda'
  | 'asistencia'
  | 'aprobaciones'
  | 'operaciones'
  | 'finanzas';

export type ServiceType =
  | 'preventiva_cortinas'
  | 'checklist_cortinas_ac'
  | 'puertas_emergencia'
  | 'emergencia'
  | 'trabajo_correctivo'
  | 'instalacion_nueva'
  | 'ingenieria_electrica'
  | 'obras_civiles';

export type ChecklistItemStatus = 'OK' | 'R' | 'X' | 'NA';

export interface ClientAccount {
  id: string;
  name: string;
  code: string;
  logoUrl?: string;
  accentColor: CompanyAccent;
  primaryContactName: string;
  primaryContactEmail: string;
  primaryContactPhone: string;
  zonalManagerName?: string;
  requiresAccessRoster: boolean;
  accessLeadDays: number; // e.g. 3-5 days prior for access roster
  notes?: string;
  status: 'activo' | 'inactivo';
  createdAt: string;
  updatedAt: string;
}

export interface CurtainTechnicalSpecs {
  operationMode: 'Automatizada' | 'Manual';
  widthMm?: number;
  heightMm?: number;
  motorType?: string;
  motorCapacityKg?: number;
  axleType?: string;
  springCount?: number;
  guideProfile?: string;
  slatType?: string;
}

export interface ChecklistTemplateItem {
  id: string;
  label: string;
  isCore: boolean; // true for mandatory base items (cannot be deleted)
  active: boolean;
  requirePhoto: boolean;
  order: number;
  procedureHint?: string;
  responseMode?: 'status4' | 'si_no_brm';
  groupLabel?: string;
}

export interface ServiceChecklistTemplate {
  serviceType: ServiceType;
  name: string;
  photoMode: 'foto_por_item' | 'antes_durante_despues';
  requirePhotoPerItem: boolean;
  items: ChecklistTemplateItem[];
}

export interface CustomOtField {
  id: string;
  label: string;
  type: 'text' | 'number' | 'select';
  required: boolean;
  siteId?: string; // '' or undefined = global for all sites
  options?: string[];
}

export interface CompanyTemplateConfig {
  nextOtFolio: number;
  allowPhysicalFolioPhoto: boolean;
  allowSecondClientSignature: boolean;
  allowSkipPlanillaClientSignature: boolean;
  templates: ServiceChecklistTemplate[];
  customOtFields: CustomOtField[];
  customCategories?: string[];
  updatedAt: string;
}

export interface LatLngPoint {
  lat: number;
  lng: number;
}

export type StaffAuthMethod = 'google' | 'usuario_clave' | 'google_y_clave';

export type FixedInventoryCategory =
  | 'Herramienta Manual'
  | 'Herramienta Eléctrica'
  | 'EPP y Seguridad'
  | 'Medición'
  | 'Insumo Base';

export type FixedInventoryCondition = 'Operativo' | 'Desgaste' | 'Reposición Requerida';

export interface FixedInventoryItem {
  id: string;
  code?: string;
  name: string;
  category: FixedInventoryCategory;
  quantity: number;
  condition: FixedInventoryCondition;
  assignedAt: string; // YYYY-MM-DD
  notes?: string;
}

export interface UserProfile {
  uid: string;
  companyId?: string;
  displayName: string;
  username?: string;
  rut?: string;
  mutual?: string;
  jobTitle?: string;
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
  fixedInventory?: FixedInventoryItem[];
  authMethod?: StaffAuthMethod;
  hasPasswordConfigured?: boolean;
  mustChangePassword?: boolean;
  passwordUpdatedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface StaffCredentialRecord {
  uid: string;
  username: string;
  email: string;
  passwordHash: string; // pbkdf2_sha256$<iterations>$<saltHex>$<hashHex>
  mustChangePassword: boolean;
  updatedByUid: string;
  updatedByName: string;
  updatedAt: string;
}

export interface UserInvitation {
  id: string;
  companyId?: string;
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
  clientId?: string;
  code: string;
  storeCode?: string;
  name: string;
  venueType: VenueType;
  sector: string;
  address: string;
  contactName: string;
  contactPhone: string;
  contactEmail?: string;
  zonalManager?: string;
  accessLeadDays?: number;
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
  validFrom?: string;
  validUntil?: string;
  permitType?: string;
  riskLevel?: PermitRiskLevel;
  issuerEntity?: string;
  contactEmail?: string;
  renewalCount?: number;
  lastRenewedAt?: string;
  renewalNotes?: string;
}

export type TechnicalClosureStage =
  | 'en_terreno'
  | 'esperando_oc_emergencia'
  | 'listo_cierre_tecnico'
  | 'cierre_enviado'
  | 'facturado'
  | 'cobrado';

export interface ClosureAttachmentRef {
  id: string;
  kind: 'oc' | 'cotizacion' | 'orden_servicio';
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  dataUrl?: string;
  documentId?: string;
  uploadedAt: string;
}

export interface ClosureEmailLog {
  id: string;
  kind: 'solicitud_oc_emergencia' | 'cierre_tecnico';
  to: string;
  cc?: string;
  subject: string;
  sentAt: string;
  sentByName: string;
  gmailMessageId?: string;
  deliveryMode: 'gmail_api' | 'demo_sandbox';
  attachments: string[];
}

export interface TechnicalClosureInfo {
  isEmergencyWithoutPriorOc?: boolean;
  emergencyOcRequestedAt?: string;
  ocReceivedAt?: string;
  quoteAmount?: number;
  closureSentAt?: string;
  closureSentTo?: string;
  closureSentBy?: string;
  lastGmailMessageId?: string;
  attachments?: ClosureAttachmentRef[];
  emailHistory?: ClosureEmailLog[];
  notes?: string;
}

export type EmergencyMediaKind = 'photo' | 'video';

export interface EmergencyMediaAttachment {
  id: string;
  kind: EmergencyMediaKind;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  caption?: string;
  /** Document ID under /companies/{companyId}/workOrders/{workOrderId}/emergencyMedia/{mediaDocId} */
  mediaDocId?: string;
  /** Local data URL or cached resolved media data URL (image/* or video/*) */
  dataUrl?: string;
  /** Optional lightweight JPEG poster frame for video attachments */
  thumbnailDataUrl?: string;
  /** Optional duration in seconds for video attachments */
  durationSec?: number;
  uploadedAt: string;
  uploadedByName?: string;
}

export interface EmergencyBriefingInfo {
  /** Administrator's comments / suggestions on what technicians should bring or watch out for */
  adminSuggestions: string;
  /** Attached reference photos and videos of the emergency work to be carried out */
  media: EmergencyMediaAttachment[];
  updatedAt?: string;
  updatedByName?: string;
}

export interface WorkOrder {
  id: string;
  code: string;
  otFolio?: string;
  isAutoSuggestedOtFolio?: boolean;
  serviceType?: ServiceType;
  purchaseOrderNumber?: string;
  quoteNumber?: string;
  accessRosterSentAt?: string;
  accessRosterSentBy?: string;
  title: string;
  description: string;
  siteId: string;
  assetId?: string;
  sourceReportId?: string;
  sourceOtFolio?: string;
  category: AssetCategory;
  priority: WorkOrderPriority;
  status: WorkOrderStatus;
  assignedCrewId: string | null;
  assignedMemberUids?: string[];
  assignmentMode: 'Manual' | 'Automática' | 'Sin asignar';
  scheduledDate: string;
  scheduledTime: string;
  workshopTime?: string;
  storeTime?: string;
  estimatedDurationMin: number;
  estimatedArrivalMin?: number;
  createdAt: string;
  completedAt?: string;
  photos: PhotoEvidence[];
  permit: WorkPermit;
  laborCost: number;
  partsCost: number;
  technicalClosure?: TechnicalClosureInfo;
  emergencyBriefing?: EmergencyBriefingInfo;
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
  shutterSpecs?: CurtainTechnicalSpecs;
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
  purchaseOrderNumber?: string;
  quoteNumber?: string;
  otFolio?: string;
}

export interface ExpenseRecord {
  id: string;
  date: string;
  category: ExpenseCategory;
  description: string;
  crewId?: string;
  siteId?: string;
  workOrderId?: string;
  amount: number;
  receiptRef: string;
  submittedByUid?: string;
  approvalStatus?: ApprovalStatus;
}

export interface SparePartLastConsumption {
  otFolio: string;
  workOrderCode?: string;
  quantity: number;
  date: string;
  technician: string;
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
  lastConsumption?: SparePartLastConsumption;
}

export interface PurchaseOrderItem {
  sparePartId: string;
  sku: string;
  name: string;
  qty: number;
  unitCost: number;
}

export interface PurchaseOrderRecord {
  id: string;
  companyId: string;
  poNumber: string; // e.g. "OC-PROV-2026-001"
  supplierName: string;
  status: 'emitida' | 'recibida' | 'cancelada';
  items: PurchaseOrderItem[];
  totalAmount: number;
  notes?: string;
  createdAt: string;
  receivedAt?: string;
  receivedBy?: string;
}

export interface ChecklistItemResponse {
  itemId: string;
  label: string;
  isCore: boolean;
  requirePhoto: boolean;
  status: ChecklistItemStatus | null;
  note?: string;
  photoDataUrl?: string;
  photoTimestamp?: string;
  procedureHint?: string;
  responseMode?: 'status4' | 'si_no_brm';
  yesNo?: 'SI' | 'NO' | null;
  doorScale?: 'BIEN' | 'REGULAR' | 'MALO' | null;
}

export interface CurtainInspectionSheet {
  id: string;
  assetId?: string;
  sheetKind?: 'cortina' | 'puerta_emergencia';
  curtainLabel: string; // e.g. "Cortina N° 1 — Principal Ingreso"
  locationZone: string;
  operationMode: 'Automatizada' | 'Manual';
  widthMm?: number;
  heightMm?: number;
  motorSpecs?: string;
  doorOpening?: 'DERECHA' | 'IZQUIERDA' | '';
  doorMaterial?: string;
  doorClosureType?: string;
  items: ChecklistItemResponse[];
  observations: string;
  extraObservations?: string;
  completedAt?: string;
}

export interface OtLineItem {
  id: string;
  kind: 'Suministro' | 'Reparación' | 'Servicio';
  sparePartId?: string;
  sku?: string;
  unitCost?: number;
  description: string;
  quantity: number;
  unit: string;
  notes?: string;
}

export interface OtTechnicianAttendance {
  uid: string;
  displayName: string;
  rut: string;
  jobTitle: string;
  present: boolean;
  checkInTime: string;
  checkOutTime: string;
}

export interface DigitalSignatureRecord {
  signerName: string;
  signerRut?: string;
  signerRole: string;
  signatureDataUrl: string;
  signedAt: string;
}

export type OfficeReviewStatus = 'Pendiente Revisión' | 'Aprobado Oficina' | 'Observado';

export interface OfficeReviewRecord {
  status: OfficeReviewStatus;
  reviewedByUid?: string;
  reviewedByName?: string;
  reviewedByRut?: string;
  reviewedByRole?: string;
  reviewedAt?: string;
  notes?: string;
  signedFromOffice?: boolean;
}

export interface FieldExecutionRecord {
  id: string;
  workOrderId: string;
  siteId: string;
  clientId?: string;
  serviceType: ServiceType;
  otFolio: string; // e.g. "09419"
  physicalFolioPhotoUrl?: string;
  executionDate: string; // YYYY-MM-DD
  startTime: string; // HH:MM
  endTime: string; // HH:MM
  requestedBy: string; // Campo "Solicitó"
  purchaseOrderNumber?: string;
  quoteNumber?: string;
  rdmNumber?: string;
  customFieldValues: Record<string, string>;
  technicianAttendance: OtTechnicianAttendance[];
  sheets: CurtainInspectionSheet[];
  lineItems: OtLineItem[];
  stagePhotos: PhotoEvidence[]; // Used for Antes/Durante/Después templates & general evidence
  selectedCollagePhotoIds?: string[]; // Admin-curated photo IDs (6+ recommended) included in PDF/email collage
  generalObservations: string;
  recommendations: string;
  supervisorSignature?: DigitalSignatureRecord;
  clientSignaturePrimary?: DigitalSignatureRecord;
  clientSignatureSecondary?: DigitalSignatureRecord;
  officeReview?: OfficeReviewRecord;
  linkedCorrectiveOrderId?: string;
  appliedPartsUsage?: Record<string, number>;
  closedWithoutClientSignature: boolean;
  noClientSignatureReason?: string;
  status: 'Borrador' | 'En Ejecución' | 'Cerrado Técnico';
  createdAt: string;
  updatedAt: string;
}

export type SparePartMovementType =
  | 'salida_ot'
  | 'devolucion_ot'
  | 'entrada_oc'
  | 'ajuste_manual';

export interface SparePartMovement {
  id: string;
  sparePartId: string;
  sku: string;
  partName: string;
  type: SparePartMovementType;
  quantityDelta: number;
  resultingStock: number;
  unitCost: number;
  date: string;
  timestamp: string;
  workOrderId?: string;
  workOrderCode?: string;
  otFolio?: string;
  purchaseOrderNumber?: string;
  technicianName: string;
  notes?: string;
}

export interface OperationsState {
  clients: ClientAccount[];
  templateConfig: CompanyTemplateConfig;
  sites: SiteLocation[];
  crews: CrewTeam[];
  workOrders: WorkOrder[];
  assets: SiteAsset[];
  tools: WorkshopTool[];
  invoices: InvoiceRecord[];
  expenses: ExpenseRecord[];
  spareParts: SparePartItem[];
  sparePartMovements?: SparePartMovement[];
  purchaseOrders: PurchaseOrderRecord[];
  users: UserProfile[];
  invitations: UserInvitation[];
  attendanceLogs: AttendanceLog[];
  approvalRequests: ApprovalRequest[];
  auditLogs: AuditLog[];
  fieldReports: FieldExecutionRecord[];
}
