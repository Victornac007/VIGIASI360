export type NavTab = 'operaciones' | 'mapa' | 'activos' | 'herramientas' | 'finanzas';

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

export type ExpenseCategory = 'Repuestos' | 'Combustible' | 'Peajes y Estacionamiento' | 'Alquiler Equipos' | 'Viáticos';

export interface LatLngPoint {
  lat: number;
  lng: number;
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
  leadName: string;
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
}
