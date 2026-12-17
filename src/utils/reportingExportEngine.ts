import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type {
  AttendanceGeoStatus,
  AttendanceLog,
  AuditLog,
  AuditModule,
  CompanyCurrency,
  CrewTeam,
  InvoiceRecord,
  PurchaseOrderRecord,
  SiteLocation,
  UserProfile,
  WorkOrder,
} from '../types/logistics';
import { ROLE_LABELS } from './governanceEngine';
import { calculateInvoiceTotals, summarizeFixedInventory } from './logisticsEngine';
import type {
  CompanyProfitabilitySummary,
  OrderProfitabilityRow,
} from './profitabilityEngine';
import { formatCompanyCurrency } from './technicalClosureEngine';

export interface AttendanceFilterOptions {
  fromDate?: string;
  toDate?: string;
  geoStatus?: 'todos' | AttendanceGeoStatus;
  query?: string;
}

export interface WorkerAttendanceSummary {
  userId: string;
  userName: string;
  checkInsCount: number;
  activeCount: number;
  totalWorkedMinutes: number;
  totalWorkedHours: number;
  inSiteCount: number;
  outOfRadiusCount: number;
  manualCount: number;
  lateArrivalsCount: number;
}

export interface AttendanceRangeSummary {
  totalRecords: number;
  totalActiveCheckIns: number;
  totalWorkedMinutes: number;
  totalWorkedHours: number;
  inSiteCount: number;
  outOfRadiusCount: number;
  manualCount: number;
  lateArrivalsCount: number;
  byWorker: WorkerAttendanceSummary[];
}

export interface AuditFilterOptions {
  moduleFilter?: 'todos' | AuditModule;
  fromDate?: string;
  toDate?: string;
  query?: string;
}

export const AUDIT_MODULE_LABELS: Record<'todos' | AuditModule, string> = {
  todos: 'Todos los módulos',
  clientes: 'Clientes y Sucursales',
  plantillas: 'Plantillas y Campos OT',
  usuarios: 'Usuarios y Roles',
  equipos: 'Equipos',
  agenda: 'Agenda',
  asistencia: 'Asistencia GPS',
  aprobaciones: 'Aprobaciones',
  operaciones: 'Operaciones',
  finanzas: 'Finanzas',
  empresas: 'Empresas',
};

export function shiftIsoDateDays(isoDate: string, deltaDays: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return isoDate;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const dt = new Date(Date.UTC(year, month, day));
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

export function extractIsoDatePrefix(timestamp: string): string {
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(timestamp.trim());
  return match ? match[1] : '';
}

function normalizeDateRange(
  fromDate?: string,
  toDate?: string
): { from: string; to: string } {
  const f = (fromDate ?? '').trim();
  const t = (toDate ?? '').trim();
  if (f && t && f > t) {
    return { from: t, to: f };
  }
  return { from: f, to: t };
}

export function formatDateRangeLabel(fromDate?: string, toDate?: string): string {
  const { from, to } = normalizeDateRange(fromDate, toDate);
  if (from && to) {
    return from === to ? from : `${from} al ${to}`;
  }
  if (from) return `Desde ${from}`;
  if (to) return `Hasta ${to}`;
  return 'Todo el historial';
}

export function formatGeoStatusLabel(status: AttendanceGeoStatus): string {
  if (status === 'en_sitio') return 'En sitio';
  if (status === 'fuera_de_radio') return 'Fuera de radio';
  return 'Manual sin GPS';
}

export function formatAttendanceTypeLabel(type: AttendanceLog['type']): string {
  return type === 'obra' ? 'Fichaje de obra' : 'Inicio de jornada';
}

export function filterAttendanceLogs(
  logs: AttendanceLog[],
  options: AttendanceFilterOptions = {}
): AttendanceLog[] {
  const { from, to } = normalizeDateRange(options.fromDate, options.toDate);
  const geoStatus = options.geoStatus ?? 'todos';
  const q = (options.query ?? '').trim().toLowerCase();

  return logs
    .filter((log) => {
      if (from && log.date < from) return false;
      if (to && log.date > to) return false;
      if (geoStatus !== 'todos' && log.geoStatus !== geoStatus) return false;
      if (q) {
        const haystack = [
          log.userName,
          log.siteName,
          log.notes,
          log.workOrderId,
          log.date,
          formatGeoStatusLabel(log.geoStatus),
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    })
    .slice()
    .sort((a, b) => {
      const keyA = `${a.date} ${a.checkInTime}`;
      const keyB = `${b.date} ${b.checkInTime}`;
      return keyB.localeCompare(keyA);
    });
}

export function summarizeAttendanceRange(logs: AttendanceLog[]): AttendanceRangeSummary {
  let totalActiveCheckIns = 0;
  let totalWorkedMinutes = 0;
  let inSiteCount = 0;
  let outOfRadiusCount = 0;
  let manualCount = 0;
  let lateArrivalsCount = 0;

  const byWorkerMap = new Map<string, WorkerAttendanceSummary>();

  for (const log of logs) {
    if (!log.checkOutTime) totalActiveCheckIns += 1;
    totalWorkedMinutes += log.workedMinutes;
    if (log.geoStatus === 'en_sitio') inSiteCount += 1;
    else if (log.geoStatus === 'fuera_de_radio') outOfRadiusCount += 1;
    else manualCount += 1;
    if (log.delayMinutes > 10) lateArrivalsCount += 1;

    const workerKey = log.userId || log.userName;
    const current = byWorkerMap.get(workerKey) ?? {
      userId: log.userId,
      userName: log.userName,
      checkInsCount: 0,
      activeCount: 0,
      totalWorkedMinutes: 0,
      totalWorkedHours: 0,
      inSiteCount: 0,
      outOfRadiusCount: 0,
      manualCount: 0,
      lateArrivalsCount: 0,
    };

    current.checkInsCount += 1;
    if (!log.checkOutTime) current.activeCount += 1;
    current.totalWorkedMinutes += log.workedMinutes;
    current.totalWorkedHours = Number((current.totalWorkedMinutes / 60).toFixed(2));
    if (log.geoStatus === 'en_sitio') current.inSiteCount += 1;
    else if (log.geoStatus === 'fuera_de_radio') current.outOfRadiusCount += 1;
    else current.manualCount += 1;
    if (log.delayMinutes > 10) current.lateArrivalsCount += 1;

    byWorkerMap.set(workerKey, current);
  }

  const byWorker = Array.from(byWorkerMap.values()).sort(
    (a, b) => b.totalWorkedMinutes - a.totalWorkedMinutes || a.userName.localeCompare(b.userName)
  );

  return {
    totalRecords: logs.length,
    totalActiveCheckIns,
    totalWorkedMinutes,
    totalWorkedHours: Number((totalWorkedMinutes / 60).toFixed(2)),
    inSiteCount,
    outOfRadiusCount,
    manualCount,
    lateArrivalsCount,
    byWorker,
  };
}

export function filterAuditLogs(
  logs: AuditLog[],
  options: AuditFilterOptions = {}
): AuditLog[] {
  const moduleFilter = options.moduleFilter ?? 'todos';
  const { from, to } = normalizeDateRange(options.fromDate, options.toDate);
  const q = (options.query ?? '').trim().toLowerCase();

  return logs
    .filter((entry) => {
      if (moduleFilter !== 'todos' && entry.module !== moduleFilter) return false;
      const datePrefix = extractIsoDatePrefix(entry.createdAt);
      if (from && datePrefix && datePrefix < from) return false;
      if (to && datePrefix && datePrefix > to) return false;
      if ((from || to) && !datePrefix) return false;
      if (q) {
        const haystack = [
          entry.action,
          entry.actorName,
          ROLE_LABELS[entry.actorRole] ?? entry.actorRole,
          entry.module,
          entry.targetId,
          entry.summary,
          entry.createdAt,
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    })
    .slice()
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function sanitizeCsvCell(value: string | number | undefined | null): string {
  const raw = value === undefined || value === null ? '' : String(value);
  const singleLine = raw.replace(/\r?\n/g, ' ');
  const neutralized = /^[=+\-@\t\r]/.test(singleLine)
    ? `'${singleLine}`
    : singleLine;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

export function buildAttendanceCsv(
  companyName: string,
  logs: AttendanceLog[],
  summary: AttendanceRangeSummary,
  rangeLabel: string
): string {
  const headers = [
    'Empresa',
    'Periodo',
    'Seccion',
    'Fecha',
    'Tecnico',
    'Tipo',
    'Sede / Obra',
    'Entrada',
    'Salida',
    'Estado GPS',
    'Distancia (m)',
    'Minutos Trabajados',
    'Horas Trabajadas',
    'Desvio (min)',
    'Observaciones',
  ];

  const rows: string[] = [headers.map((h) => sanitizeCsvCell(h)).join(',')];

  for (const w of summary.byWorker) {
    rows.push(
      [
        companyName,
        rangeLabel,
        'Resumen por Tecnico',
        rangeLabel,
        w.userName,
        `${w.checkInsCount} fichajes (${w.activeCount} activos)`,
        `En sitio: ${w.inSiteCount} | Fuera radio: ${w.outOfRadiusCount} | Manual: ${w.manualCount}`,
        '-',
        '-',
        w.outOfRadiusCount > 0 ? 'Con alertas GPS' : 'Validado',
        '-',
        w.totalWorkedMinutes,
        w.totalWorkedHours.toFixed(2),
        w.lateArrivalsCount,
        `Retrasos >10m: ${w.lateArrivalsCount}`,
      ]
        .map((c) => sanitizeCsvCell(c))
        .join(',')
    );
  }

  for (const log of logs) {
    const workedHours = (log.workedMinutes / 60).toFixed(2);
    rows.push(
      [
        companyName,
        rangeLabel,
        'Detalle Fichaje',
        log.date,
        log.userName,
        formatAttendanceTypeLabel(log.type),
        log.siteName,
        log.checkInTime,
        log.checkOutTime || 'En curso',
        formatGeoStatusLabel(log.geoStatus),
        log.distanceMeters >= 0 ? log.distanceMeters : 'Manual',
        log.workedMinutes,
        workedHours,
        log.delayMinutes,
        log.notes,
      ]
        .map((c) => sanitizeCsvCell(c))
        .join(',')
    );
  }

  return `\uFEFF${rows.join('\n')}`;
}

export function buildAuditCsv(
  companyName: string,
  logs: AuditLog[],
  rangeLabel: string
): string {
  const headers = [
    'Empresa',
    'Periodo',
    'Fecha y Hora',
    'Modulo',
    'Accion',
    'Actor',
    'Rol',
    'ID Objetivo',
    'Detalle / Resumen',
  ];

  const rows: string[] = [headers.map((h) => sanitizeCsvCell(h)).join(',')];

  for (const entry of logs) {
    rows.push(
      [
        companyName,
        rangeLabel,
        entry.createdAt,
        AUDIT_MODULE_LABELS[entry.module] ?? entry.module,
        entry.action,
        entry.actorName,
        ROLE_LABELS[entry.actorRole] ?? entry.actorRole,
        entry.targetId,
        entry.summary,
      ]
        .map((c) => sanitizeCsvCell(c))
        .join(',')
    );
  }

  return `\uFEFF${rows.join('\n')}`;
}

function pdfSafeText(value: string | number | undefined | null): string {
  if (value === undefined || value === null) return '';
  return String(value)
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u2192]/g, '->')
    .replace(/[\u2022]/g, '·');
}

function addPdfHeaderAndFooters(
  doc: jsPDF,
  companyName: string,
  title: string,
  subtitle: string,
  generatedBy?: string
): void {
  const pageWidth = doc.internal.pageSize.getWidth();
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 24, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(pdfSafeText(title), 14, 10.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(203, 213, 225);
  doc.text(pdfSafeText(`${companyName}  ·  ${subtitle}`), 14, 17.5);

  const issuedStamp = `Emitido: ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`;
  const rightLine = generatedBy ? `${generatedBy}  ·  ${issuedStamp}` : issuedStamp;
  doc.text(pdfSafeText(rightLine), pageWidth - 14, 17.5, { align: 'right' });
}

function stampPdfPageFooters(doc: jsPDF, companyName: string): void {
  const pageCount = doc.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();

  for (let i = 1; i <= pageCount; i += 1) {
    doc.setPage(i);
    doc.setDrawColor(226, 232, 240);
    doc.line(14, pageHeight - 12, pageWidth - 14, pageHeight - 12);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(
      pdfSafeText(`VigiaOps · ${companyName} · Documento operativo interno`),
      14,
      pageHeight - 7
    );
    doc.text(`Página ${i} de ${pageCount}`, pageWidth - 14, pageHeight - 7, {
      align: 'right',
    });
  }
}

export interface CreateAttendancePdfInput {
  companyName: string;
  logs: AttendanceLog[];
  summary: AttendanceRangeSummary;
  rangeLabel: string;
  generatedBy?: string;
}

export function createAttendancePdfDocument({
  companyName,
  logs,
  summary,
  rangeLabel,
  generatedBy,
}: CreateAttendancePdfInput): jsPDF {
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  });

  addPdfHeaderAndFooters(
    doc,
    companyName,
    'REPORTE DE ASISTENCIA GPS Y HORAS TRABAJADAS',
    `Periodo: ${rangeLabel}`,
    generatedBy
  );

  // KPI strip
  const pageWidth = doc.internal.pageSize.getWidth();
  const gap = 4;
  const boxW = (pageWidth - 28 - gap * 3) / 4;
  const kpis = [
    { label: 'Fichajes en rango', value: `${summary.totalRecords} (${summary.totalActiveCheckIns} activos)` },
    { label: 'Horas trabajadas', value: `${summary.totalWorkedHours.toFixed(1)} h (${summary.totalWorkedMinutes} min)` },
    { label: 'Fuera de radio GPS', value: `${summary.outOfRadiusCount}` },
    { label: 'Retrasos (>10 min)', value: `${summary.lateArrivalsCount}` },
  ];

  kpis.forEach((kpi, idx) => {
    const x = 14 + idx * (boxW + gap);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(x, 29, boxW, 15, 2, 2, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(pdfSafeText(kpi.label), x + 3, 34.5);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text(pdfSafeText(kpi.value), x + 3, 41);
  });

  let nextStartY = 50;

  if (summary.byWorker.length > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    doc.text('Consolidado de horas por técnico', 14, nextStartY);

    autoTable(doc, {
      startY: nextStartY + 2.5,
      margin: { left: 14, right: 14, bottom: 16 },
      head: [[
        'Técnico',
        'Fichajes',
        'Activos',
        'En Sitio',
        'Fuera Radio',
        'Manual',
        'Retrasos (>10m)',
        'Minutos',
        'Horas Totales',
      ]],
      body: summary.byWorker.map((w) => [
        pdfSafeText(w.userName),
        w.checkInsCount,
        w.activeCount,
        w.inSiteCount,
        w.outOfRadiusCount,
        w.manualCount,
        w.lateArrivalsCount,
        w.totalWorkedMinutes,
        `${w.totalWorkedHours.toFixed(2)} h`,
      ]),
      styles: { fontSize: 8, cellPadding: 2.2, textColor: [30, 41, 59] },
      headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255], fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      columnStyles: {
        1: { halign: 'right' },
        2: { halign: 'right' },
        3: { halign: 'right' },
        4: { halign: 'right' },
        5: { halign: 'right' },
        6: { halign: 'right' },
        7: { halign: 'right' },
        8: { halign: 'right', fontStyle: 'bold' },
      },
    });

    const lastTable = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable;
    nextStartY = (lastTable?.finalY ?? 75) + 8;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text('Detalle cronológico de fichajes GPS', 14, nextStartY);

  autoTable(doc, {
    startY: nextStartY + 2.5,
    margin: { left: 14, right: 14, bottom: 16 },
    head: [[
      'Fecha',
      'Técnico',
      'Tipo',
      'Sede / Obra',
      'Entrada',
      'Salida',
      'Estado GPS',
      'Dist.',
      'Min.',
      'Desvío',
      'Observaciones',
    ]],
    body:
      logs.length === 0
        ? [['-', 'Sin registros en el rango seleccionado', '-', '-', '-', '-', '-', '-', '-', '-', '-']]
        : logs.map((log) => [
            log.date,
            pdfSafeText(log.userName),
            formatAttendanceTypeLabel(log.type),
            pdfSafeText(log.siteName),
            log.checkInTime,
            log.checkOutTime || 'En curso',
            formatGeoStatusLabel(log.geoStatus),
            log.distanceMeters >= 0 ? `${log.distanceMeters} m` : 'Manual',
            `${log.workedMinutes} m`,
            log.delayMinutes > 0 ? `+${log.delayMinutes} m` : '0 m',
            pdfSafeText(log.notes || '-'),
          ]),
    styles: { fontSize: 7.5, cellPadding: 2, textColor: [30, 41, 59] },
    headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      0: { cellWidth: 21 },
      4: { cellWidth: 15, halign: 'center' },
      5: { cellWidth: 17, halign: 'center' },
      7: { cellWidth: 16, halign: 'right' },
      8: { cellWidth: 15, halign: 'right' },
      9: { cellWidth: 15, halign: 'right' },
    },
  });

  stampPdfPageFooters(doc, companyName);
  return doc;
}

export interface CreateAuditPdfInput {
  companyName: string;
  logs: AuditLog[];
  moduleLabel: string;
  rangeLabel: string;
  generatedBy?: string;
}

export function createAuditPdfDocument({
  companyName,
  logs,
  moduleLabel,
  rangeLabel,
  generatedBy,
}: CreateAuditPdfInput): jsPDF {
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  });

  addPdfHeaderAndFooters(
    doc,
    companyName,
    'BITÁCORA INMUTABLE DE AUDITORÍA',
    `Módulo: ${moduleLabel}  ·  Periodo: ${rangeLabel}  ·  Eventos: ${logs.length}`,
    generatedBy
  );

  autoTable(doc, {
    startY: 30,
    margin: { left: 14, right: 14, bottom: 16 },
    head: [['Fecha y Hora', 'Módulo', 'Acción', 'Actor', 'Rol', 'ID Objetivo', 'Detalle / Resumen']],
    body:
      logs.length === 0
        ? [['-', '-', 'Sin eventos registrados para los filtros activos', '-', '-', '-', '-']]
        : logs.map((entry) => [
            pdfSafeText(entry.createdAt),
            pdfSafeText(AUDIT_MODULE_LABELS[entry.module] ?? entry.module),
            pdfSafeText(entry.action),
            pdfSafeText(entry.actorName),
            pdfSafeText(ROLE_LABELS[entry.actorRole] ?? entry.actorRole),
            pdfSafeText(entry.targetId),
            pdfSafeText(entry.summary),
          ]),
    styles: { fontSize: 7.8, cellPadding: 2.2, textColor: [30, 41, 59] },
    headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      0: { cellWidth: 30 },
      1: { cellWidth: 30 },
      2: { cellWidth: 34 },
      3: { cellWidth: 34 },
      4: { cellWidth: 26 },
      5: { cellWidth: 28 },
    },
  });

  stampPdfPageFooters(doc, companyName);
  return doc;
}

export function downloadCsvFile(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function downloadPdfDocument(filename: string, doc: jsPDF): void {
  doc.save(filename);
}

export interface CreateProfitabilityPdfInput {
  companyName: string;
  rows: OrderProfitabilityRow[];
  summary: CompanyProfitabilitySummary;
  filterLabel: string;
  currency: CompanyCurrency;
  generatedBy?: string;
}

export function createProfitabilityPdfDocument({
  companyName,
  rows,
  summary,
  filterLabel,
  currency,
  generatedBy,
}: CreateProfitabilityPdfInput): jsPDF {
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  });

  const fmtMoney = (n: number) => formatCompanyCurrency(n, currency);

  addPdfHeaderAndFooters(
    doc,
    companyName,
    'REPORTE DE RENTABILIDAD POR ORDEN DE TRABAJO',
    `Filtro: ${filterLabel}  ·  OTs: ${rows.length}  ·  Moneda: ${currency}`,
    generatedBy
  );

  const pageWidth = doc.internal.pageSize.getWidth();
  const gap = 4;
  const boxW = (pageWidth - 28 - gap * 3) / 4;
  const kpis = [
    {
      label: 'Ingreso neto cartera',
      value: `${fmtMoney(summary.totalRevenueNet)} (${summary.billedOrdersCount} fact.)`,
    },
    {
      label: 'Mano de obra + Repuestos',
      value: fmtMoney(summary.totalLaborCost + summary.totalPartsCost),
    },
    {
      label: 'Gastos aprobados en obra',
      value: fmtMoney(summary.totalDirectExpenses),
    },
    {
      label: 'Margen operativo real',
      value: `${fmtMoney(summary.totalMargin)} (${summary.avgMarginPercent}%)`,
    },
  ];

  kpis.forEach((kpi, idx) => {
    const x = 14 + idx * (boxW + gap);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(x, 29, boxW, 15, 2, 2, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(pdfSafeText(kpi.label), x + 3, 34.5);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    doc.text(pdfSafeText(kpi.value), x + 3, 41);
  });

  const totals = rows.reduce(
    (acc, r) => ({
      rev: acc.rev + r.revenueNet,
      labor: acc.labor + r.laborCost,
      parts: acc.parts + r.partsCost,
      exp: acc.exp + r.directExpensesApproved,
      cost: acc.cost + r.totalCost,
      margin: acc.margin + r.grossMargin,
    }),
    { rev: 0, labor: 0, parts: 0, exp: 0, cost: 0, margin: 0 }
  );

  autoTable(doc, {
    startY: 49,
    margin: { left: 14, right: 14, bottom: 16 },
    head: [[
      'OT / Folio',
      'Cliente y Sucursal',
      'Estado / Factura',
      'Ingreso Neto',
      'Mano Obra',
      'Repuestos',
      'Gastos OT',
      'Costo Total',
      'Margen Neto',
      'Margen %',
    ]],
    body:
      rows.length === 0
        ? [['-', 'Sin órdenes de trabajo en este filtro', '-', '-', '-', '-', '-', '-', '-', '-']]
        : rows.map((row) => [
            pdfSafeText(row.otFolio ? `${row.code} · OT ${row.otFolio}` : row.code),
            pdfSafeText(`${row.clientName} · ${row.siteName}`),
            pdfSafeText(
              row.invoiceNumber
                ? `${row.invoiceNumber} (${row.invoiceStatus})`
                : `Valor ref. (${row.status})`
            ),
            pdfSafeText(fmtMoney(row.revenueNet)),
            pdfSafeText(fmtMoney(row.laborCost)),
            pdfSafeText(fmtMoney(row.partsCost)),
            pdfSafeText(fmtMoney(row.directExpensesApproved)),
            pdfSafeText(fmtMoney(row.totalCost)),
            pdfSafeText(fmtMoney(row.grossMargin)),
            `${row.marginPercent}%`,
          ]),
    foot:
      rows.length > 0
        ? [[
            'TOTALES FILTRADOS',
            `${rows.length} OT(s)`,
            '',
            pdfSafeText(fmtMoney(totals.rev)),
            pdfSafeText(fmtMoney(totals.labor)),
            pdfSafeText(fmtMoney(totals.parts)),
            pdfSafeText(fmtMoney(totals.exp)),
            pdfSafeText(fmtMoney(totals.cost)),
            pdfSafeText(fmtMoney(totals.margin)),
            totals.rev > 0 ? `${Math.round((totals.margin / totals.rev) * 1000) / 10}%` : '0%',
          ]]
        : undefined,
    styles: { fontSize: 7.5, cellPadding: 2, textColor: [30, 41, 59] },
    headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: 'bold' },
    footStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right' },
      6: { halign: 'right' },
      7: { halign: 'right' },
      8: { halign: 'right', fontStyle: 'bold' },
      9: { halign: 'right', fontStyle: 'bold' },
    },
  });

  stampPdfPageFooters(doc, companyName);
  return doc;
}

export interface CreateStaffRosterPdfInput {
  companyName: string;
  users: UserProfile[];
  crews: CrewTeam[];
  filterLabel?: string;
  generatedBy?: string;
}

export function createStaffRosterPdfDocument({
  companyName,
  users,
  crews,
  filterLabel = 'Todos los registros',
  generatedBy,
}: CreateStaffRosterPdfInput): jsPDF {
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  });

  const crewMap = new Map(crews.map((c) => [c.id, c.name]));
  const activeCount = users.filter((u) => u.status === 'activo').length;
  const withPasswordCount = users.filter((u) => u.hasPasswordConfigured).length;
  const withFixedKitCount = users.filter((u) => (u.fixedInventory?.length ?? 0) > 0).length;

  addPdfHeaderAndFooters(
    doc,
    companyName,
    'PLANILLA OFICIAL DE PERSONAL Y EQUIPAMIENTO',
    `Vista: ${filterLabel}  ·  Registros: ${users.length}`,
    generatedBy
  );

  const pageWidth = doc.internal.pageSize.getWidth();
  const gap = 4;
  const boxW = (pageWidth - 28 - gap * 3) / 4;
  const kpis = [
    { label: 'Total personal listado', value: `${users.length}` },
    { label: 'Cuentas activas', value: `${activeCount}` },
    { label: 'Con clave configurada', value: `${withPasswordCount}` },
    { label: 'Con inventario fijo', value: `${withFixedKitCount}` },
  ];

  kpis.forEach((kpi, idx) => {
    const x = 14 + idx * (boxW + gap);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(x, 29, boxW, 15, 2, 2, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(pdfSafeText(kpi.label), x + 3, 34.5);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text(pdfSafeText(kpi.value), x + 3, 41);
  });

  autoTable(doc, {
    startY: 49,
    margin: { left: 14, right: 14, bottom: 16 },
    head: [[
      'Colaborador y Cargo',
      'RUT',
      'Mutualidad',
      'Usuario',
      'Contacto',
      'Rol',
      'Cuadrilla',
      'Turno',
      'Estado',
      'Kit Fijo',
    ]],
    body:
      users.length === 0
        ? [['Sin colaboradores en este filtro', '-', '-', '-', '-', '-', '-', '-', '-', '-']]
        : users.map((u) => {
            const kit = summarizeFixedInventory(u.fixedInventory);
            const kitText =
              kit.distinctItems > 0
                ? `${kit.distinctItems} ítem(s) (${kit.totalUnits} u.)${
                    kit.attentionCount > 0 ? ` · ${kit.attentionCount} alerta` : ''
                  }`
                : 'Sin kit';
            return [
              pdfSafeText(u.jobTitle ? `${u.displayName}\n${u.jobTitle}` : u.displayName),
              pdfSafeText(u.rut || 'Sin RUT'),
              pdfSafeText(u.mutual || '—'),
              pdfSafeText(u.username ? `@${u.username}` : '-'),
              pdfSafeText([u.email, u.phone].filter(Boolean).join('\n') || '-'),
              pdfSafeText(ROLE_LABELS[u.role] ?? u.role),
              pdfSafeText(u.crewId ? crewMap.get(u.crewId) ?? u.crewId : 'Sin cuadrilla'),
              pdfSafeText(`${u.shiftStart} - ${u.shiftEnd}`),
              pdfSafeText(u.status.toUpperCase()),
              pdfSafeText(kitText),
            ];
          }),
    styles: { fontSize: 7.3, cellPadding: 2, textColor: [30, 41, 59], valign: 'middle' },
    headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      1: { cellWidth: 22 },
      2: { cellWidth: 28 },
      3: { cellWidth: 24 },
      5: { cellWidth: 22 },
      7: { cellWidth: 21, halign: 'center' },
      8: { cellWidth: 19, halign: 'center' },
      9: { cellWidth: 28 },
    },
  });

  stampPdfPageFooters(doc, companyName);
  return doc;
}

export interface CreateWorkPermitPdfInput {
  companyName: string;
  order: WorkOrder;
  site?: SiteLocation;
  crew?: CrewTeam;
  generatedBy?: string;
}

export function createWorkPermitPdfDocument({
  companyName,
  order,
  site,
  crew,
  generatedBy,
}: CreateWorkPermitPdfInput): jsPDF {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  addPdfHeaderAndFooters(
    doc,
    companyName,
    `PERMISO DE TRABAJO EN OBRA · ${order.permit.permitNumber}`,
    `OT ${order.code}${order.otFolio ? ` (Folio N° ${order.otFolio})` : ''}  ·  Estado: ${order.permit.status}`,
    generatedBy
  );

  autoTable(doc, {
    startY: 30,
    margin: { left: 14, right: 14 },
    head: [['Antecedentes Operativos y de Seguridad', 'Detalle Autorizado']],
    body: [
      ['Permiso N° / Estado', pdfSafeText(`${order.permit.permitNumber} · ${order.permit.status}`)],
      [
        'Vigencia y Vencimiento',
        pdfSafeText(
          `Válido desde: ${order.permit.validFrom || order.scheduledDate || 'Emisión'}  ·  VENCE EL: ${order.permit.validUntil || 'A definir en garita'}`
        ),
      ],
      [
        'Tipo de Permiso / Riesgo',
        pdfSafeText(
          `${order.permit.permitType || 'Ingreso General y Garita'}  ·  Riesgo: ${order.permit.riskLevel || 'Normal'}`
        ),
      ],
      ['Orden de Trabajo', pdfSafeText(`${order.code} — ${order.title}`)],
      ['Categoría y Prioridad', pdfSafeText(`${order.category} · Prioridad ${order.priority}`)],
      ['Sucursal / Obra', pdfSafeText(site ? `${site.name} (${site.venueType})` : order.siteId)],
      ['Dirección', pdfSafeText(site?.address || 'Sin dirección registrada')],
      ['Ventana Horaria Autorizada', pdfSafeText(order.permit.scheduledWindow)],
      ['Supervisor del Local / Cliente', pdfSafeText(order.permit.siteSupervisor || 'Por confirmar')],
      [
        'Cuadrilla Ejecutora',
        pdfSafeText(
          crew
            ? `${crew.name} · Líder: ${crew.leadName} (${crew.vehiclePlate})`
            : 'Por asignar'
        ),
      ],
      ['Riesgos / Trabajos Especiales', pdfSafeText(order.permit.workTypeTags.join(' · ') || 'General')],
    ],
    styles: { fontSize: 8.5, cellPadding: 2.4, textColor: [30, 41, 59] },
    headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      0: { cellWidth: 58, fontStyle: 'bold', textColor: [15, 23, 42] },
    },
  });

  const afterMetaY =
    ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? 100) + 7;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text('Lista de verificación de seguridad obligatoria', 14, afterMetaY);

  autoTable(doc, {
    startY: afterMetaY + 2.5,
    margin: { left: 14, right: 14, bottom: 26 },
    head: [['N°', 'Requisito de Seguridad en Terreno', 'Cumplimiento']],
    body: order.permit.checklist.map((item, idx) => [
      `${idx + 1}`,
      pdfSafeText(item.label),
      item.checked ? '[X] Verificado' : '[ ] Pendiente',
    ]),
    styles: { fontSize: 8.5, cellPadding: 2.5, textColor: [30, 41, 59] },
    headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      0: { cellWidth: 12, halign: 'center' },
      2: { cellWidth: 34, halign: 'center', fontStyle: 'bold' },
    },
  });

  const afterChecklistY =
    ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? 170) + 7;

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(14, afterChecklistY, 182, 22, 2, 2, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text('Observaciones y resolución de ingreso:', 18, afterChecklistY + 6);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(51, 65, 85);
  doc.text(
    pdfSafeText(order.permit.notes || 'Sin observaciones adicionales.'),
    18,
    afterChecklistY + 11.5,
    { maxWidth: 174 }
  );
  doc.setFont('helvetica', 'bold');
  doc.text(
    pdfSafeText(
      order.permit.approvedAt
        ? `Aprobado el: ${order.permit.approvedAt}`
        : 'Estado: Pendiente de aprobación formal en sitio'
    ),
    18,
    afterChecklistY + 18.5
  );

  // Signature lines
  const sigY = Math.min(266, afterChecklistY + 38);
  doc.setDrawColor(148, 163, 184);
  doc.line(20, sigY, 92, sigY);
  doc.line(118, sigY, 190, sigY);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text(
    pdfSafeText(`Supervisor del Local: ${order.permit.siteSupervisor || '__________________'}`),
    56,
    sigY + 5,
    { align: 'center' }
  );
  doc.text(
    pdfSafeText(`Líder Cuadrilla: ${crew?.leadName || '__________________'}`),
    154,
    sigY + 5,
    { align: 'center' }
  );

  stampPdfPageFooters(doc, companyName);
  return doc;
}

export interface CreatePurchaseOrderPdfInput {
  companyName: string;
  po: PurchaseOrderRecord;
  currency: CompanyCurrency;
  generatedBy?: string;
}

export function createPurchaseOrderPdfDocument({
  companyName,
  po,
  currency,
  generatedBy,
}: CreatePurchaseOrderPdfInput): jsPDF {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });
  const fmtMoney = (n: number) => formatCompanyCurrency(n, currency);
  const statusLabel =
    po.status === 'recibida'
      ? `Recibida (${po.receivedAt ?? ''})`
      : po.status === 'cancelada'
      ? 'Anulada'
      : 'Emitida · Pendiente recepción';

  addPdfHeaderAndFooters(
    doc,
    companyName,
    `ORDEN DE COMPRA DE REPUESTOS · ${po.poNumber}`,
    `Proveedor: ${po.supplierName}  ·  Estado: ${statusLabel}`,
    generatedBy
  );

  autoTable(doc, {
    startY: 30,
    margin: { left: 14, right: 14 },
    head: [['Datos de la Orden de Compra', 'Detalle']],
    body: [
      ['N° Orden de Compra', pdfSafeText(po.poNumber)],
      ['Proveedor', pdfSafeText(po.supplierName)],
      ['Fecha de emisión', pdfSafeText(po.createdAt)],
      ['Estado actual', pdfSafeText(statusLabel)],
      ...(po.receivedBy ? [['Recepcionado en bodega por', pdfSafeText(po.receivedBy)]] : []),
      ['Notas / Motivo', pdfSafeText(po.notes || 'Reposición de stock bodega')],
    ],
    styles: { fontSize: 8.5, cellPadding: 2.3, textColor: [30, 41, 59] },
    headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      0: { cellWidth: 56, fontStyle: 'bold', textColor: [15, 23, 42] },
    },
  });

  const afterMetaY =
    ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? 85) + 7;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text('Detalle de repuestos e insumos solicitados', 14, afterMetaY);

  autoTable(doc, {
    startY: afterMetaY + 2.5,
    margin: { left: 14, right: 14, bottom: 26 },
    head: [['SKU', 'Descripción del Repuesto / Insumo', 'Cant.', 'Costo Unit.', 'Subtotal']],
    body: po.items.map((item) => [
      pdfSafeText(item.sku),
      pdfSafeText(item.name),
      `${item.qty}`,
      pdfSafeText(fmtMoney(item.unitCost)),
      pdfSafeText(fmtMoney(item.qty * item.unitCost)),
    ]),
    foot: [['', '', '', 'TOTAL OC', pdfSafeText(fmtMoney(po.totalAmount))]],
    styles: { fontSize: 8.5, cellPadding: 2.5, textColor: [30, 41, 59] },
    headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: 'bold' },
    footStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      0: { cellWidth: 28 },
      2: { cellWidth: 16, halign: 'right' },
      3: { cellWidth: 32, halign: 'right' },
      4: { cellWidth: 34, halign: 'right', fontStyle: 'bold' },
    },
  });

  const afterTableY =
    ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? 170) + 20;
  const sigY = Math.min(266, afterTableY);
  doc.setDrawColor(148, 163, 184);
  doc.line(20, sigY, 92, sigY);
  doc.line(118, sigY, 190, sigY);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text('Autorización Compras / Administración', 56, sigY + 5, { align: 'center' });
  doc.text(
    pdfSafeText(`Recepción Bodega${po.receivedBy ? `: ${po.receivedBy}` : ''}`),
    154,
    sigY + 5,
    { align: 'center' }
  );

  stampPdfPageFooters(doc, companyName);
  return doc;
}

export interface CreateInvoicePdfInput {
  companyName: string;
  invoice: InvoiceRecord;
  currency: CompanyCurrency;
  generatedBy?: string;
}

export function createInvoicePdfDocument({
  companyName,
  invoice,
  currency,
  generatedBy,
}: CreateInvoicePdfInput): jsPDF {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });
  const fmtMoney = (n: number) => formatCompanyCurrency(n, currency);
  const totals = calculateInvoiceTotals(invoice);
  const taxPct = Math.round(invoice.taxRate * 100);

  addPdfHeaderAndFooters(
    doc,
    companyName,
    `COMPROBANTE DE FACTURA · ${invoice.number}`,
    `Cliente: ${invoice.clientName}  ·  Estado: ${invoice.status}`,
    generatedBy
  );

  autoTable(doc, {
    startY: 30,
    margin: { left: 14, right: 14 },
    head: [['Identificación Tributaria y Respaldo Comercial', 'Detalle']],
    body: [
      ['N° Documento', pdfSafeText(invoice.number)],
      ['Cliente / Mandante', pdfSafeText(invoice.clientName)],
      ['Estado de cobro', pdfSafeText(invoice.status)],
      ['Fecha emisión / Vencimiento', pdfSafeText(`${invoice.issueDate}  ·  Vence ${invoice.dueDate}`)],
      ...(invoice.purchaseOrderNumber
        ? [['Orden de Compra (OC)', pdfSafeText(invoice.purchaseOrderNumber)]]
        : []),
      ...(invoice.otFolio ? [['Orden de Servicio / OT Folio', pdfSafeText(`OT N° ${invoice.otFolio}`)]] : []),
    ],
    styles: { fontSize: 8.5, cellPadding: 2.3, textColor: [30, 41, 59] },
    headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      0: { cellWidth: 62, fontStyle: 'bold', textColor: [15, 23, 42] },
    },
  });

  const afterMetaY =
    ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? 85) + 7;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text('Detalle de servicios, mano de obra y repuestos facturados', 14, afterMetaY);

  autoTable(doc, {
    startY: afterMetaY + 2.5,
    margin: { left: 14, right: 14, bottom: 26 },
    head: [['N°', 'Descripción del Ítem', 'Cant.', 'Precio Unitario', 'Subtotal Neto']],
    body: invoice.items.map((item, idx) => [
      `${idx + 1}`,
      pdfSafeText(item.description),
      `${item.qty}`,
      pdfSafeText(fmtMoney(item.unitPrice)),
      pdfSafeText(fmtMoney(item.qty * item.unitPrice)),
    ]),
    foot: [
      ['', '', '', 'Subtotal Neto', pdfSafeText(fmtMoney(totals.subtotal))],
      ['', '', '', `IVA (${taxPct}%)`, pdfSafeText(fmtMoney(totals.tax))],
      ['', '', '', 'TOTAL FACTURA', pdfSafeText(fmtMoney(totals.total))],
    ],
    styles: { fontSize: 8.5, cellPadding: 2.5, textColor: [30, 41, 59] },
    headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: 'bold' },
    footStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      0: { cellWidth: 12, halign: 'center' },
      2: { cellWidth: 16, halign: 'right' },
      3: { cellWidth: 34, halign: 'right' },
      4: { cellWidth: 36, halign: 'right', fontStyle: 'bold' },
    },
  });

  stampPdfPageFooters(doc, companyName);
  return doc;
}

