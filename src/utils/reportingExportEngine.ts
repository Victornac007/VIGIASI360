import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type {
  AttendanceGeoStatus,
  AttendanceLog,
  AuditLog,
  AuditModule,
} from '../types/logistics';
import { ROLE_LABELS } from './governanceEngine';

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
