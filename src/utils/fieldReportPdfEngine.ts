import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import QRCode from 'qrcode';
import type {
  ClientAccount,
  CompanyCurrency,
  CompanyProfile,
  CompanyTemplateConfig,
  CrewTeam,
  DigitalSignatureRecord,
  FieldExecutionRecord,
  SiteAsset,
  SiteLocation,
  SparePartMovement,
  SparePartMovementType,
  WorkOrder,
  WorkshopTool,
} from '../types/logistics';
import {
  getCustomOtFieldsForSite,
  summarizeExecutionFindings,
} from './fieldExecutionEngine';
import {
  SERVICE_TYPE_LABELS,
  type AccessRosterDocument,
} from './montelecConfigEngine';
import { resolveSelectedCollagePhotos } from './reportCurationEngine';
import { formatCompanyCurrency } from './technicalClosureEngine';
import type { ClientMonthlyConsolidation } from './clientConsolidationEngine';

export type FieldReportPdfType = 'planilla' | 'informe' | 'ot' | 'completo';

interface RasterizedPdfImage {
  dataUrl: string;
  format: 'JPEG' | 'PNG';
  width: number;
  height: number;
}

const SLATE_900: [number, number, number] = [15, 23, 42];
const SLATE_700: [number, number, number] = [51, 65, 85];
const SLATE_500: [number, number, number] = [100, 116, 139];
const SLATE_200: [number, number, number] = [226, 232, 240];
const SLATE_50: [number, number, number] = [248, 250, 252];
const BLUE_700: [number, number, number] = [29, 78, 216];
const EMERALD_700: [number, number, number] = [4, 120, 87];
const AMBER_700: [number, number, number] = [180, 83, 9];
const RED_700: [number, number, number] = [185, 28, 28];

function getLastAutoTableY(doc: jsPDF, fallback: number): number {
  const lastTable = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable;
  return typeof lastTable?.finalY === 'number' ? lastTable.finalY : fallback;
}

function addPageFooters(doc: jsPDF, footerLeft: string): void {
  const pageCount = doc.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  for (let i = 1; i <= pageCount; i += 1) {
    doc.setPage(i);
    doc.setDrawColor(...SLATE_200);
    doc.setLineWidth(0.2);
    doc.line(14, pageHeight - 12, pageWidth - 14, pageHeight - 12);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...SLATE_500);
    doc.text(footerLeft, 14, pageHeight - 7);
    doc.text(`Página ${i} de ${pageCount}`, pageWidth - 14, pageHeight - 7, { align: 'right' });
  }
}

/**
 * Safely converts a data URL or image URL into a JPEG/PNG payload supported by jsPDF.addImage.
 * Gracefully degrades in Node/test environments without DOM Canvas.
 */
export async function rasterizeImageForPdf(
  url?: string | null,
  maxDimension = 760,
  preservePng = false
): Promise<RasterizedPdfImage | null> {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed) return null;

  // Non-browser environment (e.g. Node unit tests): pass through base64 PNG/JPEG directly
  if (typeof window === 'undefined' || typeof document === 'undefined' || typeof Image === 'undefined') {
    if (trimmed.startsWith('data:image/png;base64,')) {
      return { dataUrl: trimmed, format: 'PNG', width: 320, height: 120 };
    }
    if (trimmed.startsWith('data:image/jpeg;base64,') || trimmed.startsWith('data:image/jpg;base64,')) {
      return { dataUrl: trimmed, format: 'JPEG', width: 480, height: 320 };
    }
    return null;
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timeout = window.setTimeout(() => resolve(null), 4000);

    img.onload = () => {
      window.clearTimeout(timeout);
      try {
        const naturalW = img.naturalWidth || img.width || 320;
        const naturalH = img.naturalHeight || img.height || 200;
        const scale = Math.min(1, maxDimension / Math.max(naturalW, naturalH));
        const width = Math.max(1, Math.round(naturalW * scale));
        const height = Math.max(1, Math.round(naturalH * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        if (preservePng) {
          resolve({ dataUrl: canvas.toDataURL('image/png'), format: 'PNG', width, height });
        } else {
          resolve({ dataUrl: canvas.toDataURL('image/jpeg', 0.78), format: 'JPEG', width, height });
        }
      } catch {
        // Fallback if CORS prevents canvas read but original is already PNG/JPEG dataUrl
        if (trimmed.startsWith('data:image/png;base64,')) {
          resolve({ dataUrl: trimmed, format: 'PNG', width: 320, height: 140 });
        } else if (trimmed.startsWith('data:image/jpeg;base64,')) {
          resolve({ dataUrl: trimmed, format: 'JPEG', width: 480, height: 320 });
        } else {
          resolve(null);
        }
      }
    };

    img.onerror = () => {
      window.clearTimeout(timeout);
      resolve(null);
    };

    img.src = trimmed;
  });
}

function drawDocumentBanner(params: {
  doc: jsPDF;
  companyName: string;
  documentTitle: string;
  subtitle: string;
  folioBadge: string;
  clientLogo?: RasterizedPdfImage | null;
  clientMonogram?: string;
}): number {
  const { doc, companyName, documentTitle, subtitle, folioBadge, clientLogo, clientMonogram } = params;
  const pageWidth = doc.internal.pageSize.getWidth();

  doc.setFillColor(...SLATE_900);
  doc.rect(0, 0, pageWidth, 26, 'F');

  // Optional client logo box on the left
  let textStartX = 14;
  if (clientLogo) {
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(14, 4, 18, 18, 2, 2, 'F');
    try {
      doc.addImage(clientLogo.dataUrl, clientLogo.format, 15.5, 5.5, 15, 15);
      textStartX = 36;
    } catch {
      textStartX = 14;
    }
  } else if (clientMonogram) {
    doc.setFillColor(...BLUE_700);
    doc.roundedRect(14, 5, 16, 16, 2, 2, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(255, 255, 255);
    doc.text(clientMonogram.slice(0, 4).toUpperCase(), 22, 14.5, { align: 'center' });
    textStartX = 34;
  }

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text(documentTitle, textStartX, 11.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(203, 213, 225);
  doc.text(`${companyName} · ${subtitle}`, textStartX, 17.5);

  // Right folio callout
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(255, 255, 255);
  doc.text(folioBadge, pageWidth - 14, 13.5, { align: 'right' });

  doc.setTextColor(...SLATE_900);
  return 32;
}

function drawMetadataStrip(
  doc: jsPDF,
  startY: number,
  entries: Array<{ label: string; value: string }>
): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  const cols = Math.min(4, entries.length);
  const gap = 3;
  const usableW = pageWidth - 28;
  const cardW = (usableW - gap * (cols - 1)) / cols;
  const cardH = 14;
  let cursorY = startY;

  for (let i = 0; i < entries.length; i += cols) {
    const rowItems = entries.slice(i, i + cols);
    rowItems.forEach((item, idx) => {
      const x = 14 + idx * (cardW + gap);
      doc.setFillColor(...SLATE_50);
      doc.setDrawColor(...SLATE_200);
      doc.setLineWidth(0.2);
      doc.roundedRect(x, cursorY, cardW, cardH, 1.5, 1.5, 'FD');

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.5);
      doc.setTextColor(...SLATE_500);
      doc.text(item.label.toUpperCase(), x + 2.5, cursorY + 4.5);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.2);
      doc.setTextColor(...SLATE_900);
      const clipped = doc.splitTextToSize(item.value || '—', cardW - 5)[0] ?? '—';
      doc.text(clipped, x + 2.5, cursorY + 10.5);
    });
    cursorY += cardH + 3;
  }

  return cursorY + 1;
}

async function drawSignaturesSection(params: {
  doc: jsPDF;
  startY: number;
  report: FieldExecutionRecord;
  leftTitle?: string;
  rightTitle?: string;
}): Promise<number> {
  const {
    doc,
    report,
    leftTitle = 'Supervisor / Técnico Responsable',
    rightTitle = 'Recibe Conforme — Cliente / Mandante',
  } = params;
  let y = params.startY;
  const pageHeight = doc.internal.pageSize.getHeight();
  const pageWidth = doc.internal.pageSize.getWidth();

  if (y > pageHeight - 58) {
    doc.addPage();
    y = 18;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...SLATE_900);
  doc.text('Firmas Digitales y Recepción Conforme', 14, y);
  y += 4;

  const boxes: Array<{
    title: string;
    record?: DigitalSignatureRecord;
    fallbackNote?: string;
  }> = [
    {
      title: leftTitle,
      record: report.supervisorSignature,
      fallbackNote: 'Firma pendiente de registro',
    },
    {
      title: rightTitle,
      record: report.clientSignaturePrimary,
      fallbackNote: report.closedWithoutClientSignature
        ? `Cierre sin firma: ${report.noClientSignatureReason || 'Horario nocturno / sin encargado'}`
        : 'Firma pendiente de recepción',
    },
  ];

  if (report.clientSignatureSecondary?.signatureDataUrl) {
    boxes.push({
      title: 'Segunda Firma / Timbre Sucursal',
      record: report.clientSignatureSecondary,
    });
  }

  const gap = 4;
  const boxW = (pageWidth - 28 - gap * (boxes.length - 1)) / boxes.length;
  const boxH = 38;

  for (let i = 0; i < boxes.length; i += 1) {
    const b = boxes[i];
    const x = 14 + i * (boxW + gap);
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...SLATE_200);
    doc.setLineWidth(0.25);
    doc.roundedRect(x, y, boxW, boxH, 2, 2, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(...SLATE_500);
    doc.text(b.title.toUpperCase(), x + 3, y + 5);

    if (b.record?.signatureDataUrl) {
      const sigImg = await rasterizeImageForPdf(b.record.signatureDataUrl, 480, true);
      if (sigImg) {
        try {
          doc.addImage(sigImg.dataUrl, sigImg.format, x + 4, y + 7, boxW - 8, 17);
        } catch {
          // Ignore malformed signature image
        }
      }
      doc.setDrawColor(...SLATE_200);
      doc.line(x + 3, y + 25.5, x + boxW - 3, y + 25.5);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(...SLATE_900);
      doc.text(b.record.signerName || 'Firmante', x + 3, y + 30);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7);
      doc.setTextColor(...SLATE_700);
      const roleLine = [
        b.record.signerRole,
        b.record.signerRut ? `RUT ${b.record.signerRut}` : '',
      ]
        .filter(Boolean)
        .join(' · ');
      doc.text(doc.splitTextToSize(roleLine, boxW - 6)[0] ?? '', x + 3, y + 34.5);
    } else {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(7.5);
      doc.setTextColor(...SLATE_500);
      const wrapped = doc.splitTextToSize(b.fallbackNote ?? 'Sin firma registrada', boxW - 6);
      doc.text(wrapped, x + 3, y + 18);
    }
  }

  return y + boxH + 6;
}

function appendPlanillaContent(params: {
  doc: jsPDF;
  startY: number;
  report: FieldExecutionRecord;
}): number {
  const { doc, report } = params;
  let y = params.startY;
  const pageHeight = doc.internal.pageSize.getHeight();

  const statusTextMap: Record<string, string> = {
    OK: 'OK (Bueno)',
    R: 'R (Reparar)',
    X: 'X (Crítico)',
    NA: 'N/A',
  };

  report.sheets.forEach((sheet, sheetIdx) => {
    if (sheetIdx > 0 && y > pageHeight - 80) {
      doc.addPage();
      y = 18;
    }

    const isEmergencyDoor =
      report.serviceType === 'puertas_emergencia' || sheet.sheetKind === 'puerta_emergencia';
    const isChecklist30 = report.serviceType === 'checklist_cortinas_ac';

    if (isEmergencyDoor) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.setTextColor(...SLATE_900);
      doc.text(`Puerta de Emergencia: ${sheet.curtainLabel}`, 14, y);
      y += 4;

      autoTable(doc, {
        startY: y,
        margin: { left: 14, right: 14, bottom: 18 },
        head: [['PUERTA DE EMERGENCIA.', 'SI', 'NO', 'BIEN', 'REGULAR', 'MALO']],
        body: sheet.items.map((item) => {
          const yesNo =
            item.yesNo ?? (item.status === 'OK' ? 'SI' : item.status === 'X' ? 'NO' : null);
          const scale =
            item.doorScale ??
            (item.status === 'OK'
              ? 'BIEN'
              : item.status === 'R'
              ? 'REGULAR'
              : item.status === 'X'
              ? 'MALO'
              : null);
          const labelParts = [item.label];
          if (item.note?.trim()) labelParts.push(`Obs: ${item.note.trim()}`);
          if (item.photoDataUrl) labelParts.push('[Foto adjunta]');
          return [
            labelParts.join(' — '),
            yesNo === 'SI' ? 'X' : '',
            yesNo === 'NO' ? 'X' : '',
            scale === 'BIEN' ? 'X' : '',
            scale === 'REGULAR' ? 'X' : '',
            scale === 'MALO' ? 'X' : '',
          ];
        }),
        styles: { fontSize: 7.5, cellPadding: 2, textColor: SLATE_900, lineColor: SLATE_900, lineWidth: 0.2 },
        headStyles: { fillColor: SLATE_900, textColor: [255, 255, 255], fontStyle: 'bold', halign: 'center' },
        alternateRowStyles: { fillColor: SLATE_50 },
        columnStyles: {
          0: { cellWidth: 'auto', halign: 'left' },
          1: { cellWidth: 11, halign: 'center', fontStyle: 'bold' },
          2: { cellWidth: 11, halign: 'center', fontStyle: 'bold' },
          3: { cellWidth: 14, halign: 'center', fontStyle: 'bold' },
          4: { cellWidth: 18, halign: 'center', fontStyle: 'bold' },
          5: { cellWidth: 14, halign: 'center', fontStyle: 'bold' },
        },
        didParseCell(hookData) {
          if (hookData.section === 'body' && hookData.column.index >= 1) {
            if (hookData.cell.raw === 'X') {
              if (hookData.column.index === 1 || hookData.column.index === 3) {
                hookData.cell.styles.textColor = EMERALD_700;
              } else if (hookData.column.index === 4) {
                hookData.cell.styles.textColor = AMBER_700;
              } else {
                hookData.cell.styles.textColor = RED_700;
              }
            }
          }
        },
      });

      y = getLastAutoTableY(doc, y + 30) + 5;
      const openingText =
        sheet.doorOpening === 'DERECHA'
          ? 'DERECHA [X]   IZQUIERDA [ ]'
          : sheet.doorOpening === 'IZQUIERDA'
          ? 'DERECHA [ ]   IZQUIERDA [X]'
          : 'DERECHA [ ]   IZQUIERDA [ ]';
      const detailRows = [
        ['Tipo de apertura:', openingText],
        ['Tipo de puerta (Materiales):', sheet.doorMaterial?.trim() || '—'],
        ['Tipo de cierre:', sheet.doorClosureType?.trim() || '—'],
        ['Ubicación de la puerta:', sheet.locationZone?.trim() || '—'],
      ];
      autoTable(doc, {
        startY: y,
        margin: { left: 14, right: 14, bottom: 18 },
        body: detailRows,
        styles: { fontSize: 7.8, cellPadding: 2, textColor: SLATE_900, lineColor: SLATE_700, lineWidth: 0.2 },
        columnStyles: {
          0: { cellWidth: 48, fontStyle: 'bold', fillColor: SLATE_50 },
          1: { cellWidth: 'auto' },
        },
      });
      y = getLastAutoTableY(doc, y + 20) + 4;

      if (sheet.observations?.trim()) {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8);
        doc.setTextColor(...SLATE_900);
        doc.text('Observaciones:', 14, y);
        y += 3.5;
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.8);
        doc.setTextColor(...SLATE_700);
        const obsLines = doc.splitTextToSize(sheet.observations.trim(), 180);
        doc.text(obsLines, 14, y);
        y += obsLines.length * 3.8 + 4;
      }
      return;
    }

    if (isChecklist30) {
      const dims =
        sheet.widthMm && sheet.heightMm ? `${sheet.widthMm} x ${sheet.heightMm} mm` : 'Por relevar';
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.setTextColor(...SLATE_900);
      doc.text(
        `Nro. De Cortinas: ${sheet.curtainLabel} (${sheetIdx + 1}/${report.sheets.length}) · ${dims}`,
        14,
        y
      );
      y += 4;

      autoTable(doc, {
        startY: y,
        margin: { left: 14, right: 14, bottom: 18 },
        head: [['N°', 'SUBTAREAS (Grupo/Parte: Cortinas Metálicas)', 'Procedimiento', 'Resultado']],
        body: sheet.items.map((item, idx) => {
          const resultLabel =
            item.status === 'OK'
              ? 'SI / Conforme'
              : item.status === 'X'
              ? 'NO / Hallazgo'
              : item.status === 'R'
              ? 'Requiere cambio (R)'
              : item.status === 'NA'
              ? 'N/A'
              : 'Pendiente';
          const resultDetail = [
            resultLabel,
            item.note?.trim() || '',
            item.photoDataUrl ? '[Foto adjunta]' : '',
          ]
            .filter(Boolean)
            .join('\n');
          return [
            String(idx + 1).padStart(2, '0'),
            item.label,
            item.procedureHint || 'SI / No',
            resultDetail,
          ];
        }),
        styles: { fontSize: 6.9, cellPadding: 1.5, textColor: SLATE_900, lineColor: SLATE_700, lineWidth: 0.15 },
        headStyles: { fillColor: SLATE_900, textColor: [255, 255, 255], fontStyle: 'bold' },
        alternateRowStyles: { fillColor: SLATE_50 },
        columnStyles: {
          0: { cellWidth: 9, halign: 'center' },
          1: { cellWidth: 92 },
          2: { cellWidth: 30, halign: 'center' },
          3: { cellWidth: 'auto', fontStyle: 'bold' },
        },
        didParseCell(hookData) {
          if (hookData.section === 'body' && hookData.column.index === 3) {
            const raw = String(hookData.cell.raw ?? '');
            if (raw.startsWith('SI')) hookData.cell.styles.textColor = EMERALD_700;
            else if (raw.startsWith('Requiere')) hookData.cell.styles.textColor = AMBER_700;
            else if (raw.startsWith('NO')) hookData.cell.styles.textColor = RED_700;
            else hookData.cell.styles.textColor = SLATE_500;
          }
        },
      });

      y = getLastAutoTableY(doc, y + 30) + 4;
      if (y > pageHeight - 40) {
        doc.addPage();
        y = 18;
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.8);
      doc.setTextColor(...SLATE_900);
      doc.text('Observaciones (comentarios acerca de lo encontrado en el mantenimiento):', 14, y);
      y += 3.5;
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(...SLATE_700);
      const obs1 = doc.splitTextToSize(
        sheet.observations?.trim() || 'Sin observaciones registradas.',
        180
      );
      doc.text(obs1, 14, y);
      y += obs1.length * 3.6 + 3.5;

      if (sheet.extraObservations?.trim()) {
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(...SLATE_900);
        doc.text('Observaciones:', 14, y);
        y += 3.5;
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(...SLATE_700);
        const obs2 = doc.splitTextToSize(sheet.extraObservations.trim(), 180);
        doc.text(obs2, 14, y);
        y += obs2.length * 3.6 + 3.5;
      }
      return;
    }

    const dims =
      sheet.widthMm && sheet.heightMm ? `${sheet.widthMm} × ${sheet.heightMm} mm` : 'Medidas estándar';
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(...SLATE_900);
    doc.text(
      `Equipo ${sheetIdx + 1}: ${sheet.curtainLabel} (${sheet.operationMode} · ${dims})`,
      14,
      y
    );
    y += 4;
    if (sheet.locationZone || sheet.motorSpecs) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(...SLATE_500);
      doc.text(
        [sheet.locationZone, sheet.motorSpecs].filter(Boolean).join(' · '),
        14,
        y
      );
      y += 4;
    }

    autoTable(doc, {
      startY: y,
      margin: { left: 14, right: 14, bottom: 18 },
      head: [['N°', 'Punto de Inspección (Planilla Técnica)', 'Estado', 'Observaciones']],
      body: sheet.items.map((item, idx) => [
        String(idx + 1).padStart(2, '0'),
        item.label,
        item.status ? (statusTextMap[item.status] ?? item.status) : 'Pendiente',
        item.note?.trim() || (item.photoDataUrl ? 'Con evidencia fotográfica' : '—'),
      ]),
      styles: { fontSize: 7.4, cellPadding: 1.8, textColor: SLATE_900 },
      headStyles: { fillColor: SLATE_900, textColor: [255, 255, 255], fontStyle: 'bold' },
      alternateRowStyles: { fillColor: SLATE_50 },
      columnStyles: {
        0: { cellWidth: 10, halign: 'center' },
        1: { cellWidth: 82 },
        2: { cellWidth: 26, halign: 'center', fontStyle: 'bold' },
        3: { cellWidth: 'auto' },
      },
      didParseCell(hookData) {
        if (hookData.section === 'body' && hookData.column.index === 2) {
          const raw = String(hookData.cell.raw ?? '');
          if (raw.startsWith('OK')) hookData.cell.styles.textColor = EMERALD_700;
          else if (raw.startsWith('R')) hookData.cell.styles.textColor = AMBER_700;
          else if (raw.startsWith('X')) hookData.cell.styles.textColor = RED_700;
          else hookData.cell.styles.textColor = SLATE_500;
        }
      },
    });

    y = getLastAutoTableY(doc, y + 30) + 5;
    if (sheet.observations?.trim()) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.8);
      doc.setTextColor(...SLATE_700);
      const obsLines = doc.splitTextToSize(`Obs. equipo: ${sheet.observations.trim()}`, 180);
      doc.text(obsLines, 14, y);
      y += obsLines.length * 3.8 + 4;
    }
  });

  if (report.generalObservations?.trim()) {
    if (y > pageHeight - 36) {
      doc.addPage();
      y = 18;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(...SLATE_900);
    doc.text('Observaciones Generales de Terreno', 14, y);
    y += 4;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...SLATE_700);
    const lines = doc.splitTextToSize(report.generalObservations.trim(), 182);
    doc.text(lines, 14, y);
    y += lines.length * 4 + 4;
  }

  return y;
}

async function appendInformeAndCollageContent(params: {
  doc: jsPDF;
  startY: number;
  report: FieldExecutionRecord;
}): Promise<number> {
  const { doc, report } = params;
  let y = params.startY;
  const pageHeight = doc.internal.pageSize.getHeight();
  const pageWidth = doc.internal.pageSize.getWidth();

  const findings = summarizeExecutionFindings(report);
  const collage = resolveSelectedCollagePhotos(report);

  // KPI strip
  y = drawMetadataStrip(doc, y, [
    { label: 'Equipos Inspeccionados', value: String(report.sheets.length) },
    { label: 'Puntos Conforme (OK)', value: String(findings.okCount) },
    { label: 'Reparación Requerida (R)', value: String(findings.repairCount) },
    { label: 'Hallazgos Críticos (X)', value: String(findings.damagedCount) },
  ]);

  // Office Review stamp if approved
  if (report.officeReview?.status === 'Aprobado Oficina') {
    doc.setFillColor(236, 253, 245);
    doc.setDrawColor(167, 243, 208);
    doc.roundedRect(14, y, pageWidth - 28, 12, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(...EMERALD_700);
    doc.text(
      `VISADO OFICINA TÉCNICA · Aprobado por ${report.officeReview.reviewedByName ?? 'Supervisor'} (${report.officeReview.reviewedAt?.slice(0, 10) ?? report.executionDate})`,
      17,
      y + 7.5
    );
    y += 16;
  }

  // Findings table
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...SLATE_900);
  doc.text('Hallazgos Prioritarios y Desviaciones Detectadas (X / R)', 14, y);
  y += 3.5;

  if (findings.criticalFindings.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...EMERALD_700);
    doc.text('No se detectaron hallazgos críticos ni reparaciones pendientes durante la intervención.', 14, y + 4);
    y += 10;
  } else {
    autoTable(doc, {
      startY: y,
      margin: { left: 14, right: 14, bottom: 18 },
      head: [['Prioridad', 'Equipo / Cortina', 'N°', 'Punto Evaluado', 'Diagnóstico Técnico']],
      body: findings.criticalFindings.map((f) => [
        f.status === 'X' ? 'CRÍTICO (X)' : 'REPARAR (R)',
        f.sheetLabel,
        String(f.itemNumber).padStart(2, '0'),
        f.itemLabel,
        f.note?.trim() || (f.status === 'X' ? 'Daño o ausencia crítica' : 'Desgaste / reparación sugerida'),
      ]),
      styles: { fontSize: 7.5, cellPadding: 2, textColor: SLATE_900 },
      headStyles: { fillColor: SLATE_900, textColor: [255, 255, 255], fontStyle: 'bold' },
      alternateRowStyles: { fillColor: SLATE_50 },
      columnStyles: {
        0: { cellWidth: 24, fontStyle: 'bold' },
        1: { cellWidth: 42 },
        2: { cellWidth: 10, halign: 'center' },
        3: { cellWidth: 50 },
        4: { cellWidth: 'auto' },
      },
      didParseCell(hookData) {
        if (hookData.section === 'body' && hookData.column.index === 0) {
          const val = String(hookData.cell.raw ?? '');
          hookData.cell.styles.textColor = val.includes('CRÍTICO') ? RED_700 : AMBER_700;
        }
      },
    });
    y = getLastAutoTableY(doc, y + 24) + 6;
  }

  // Technical observations & recommendations
  if (report.generalObservations?.trim() || report.recommendations?.trim()) {
    if (y > pageHeight - 40) {
      doc.addPage();
      y = 18;
    }
    if (report.generalObservations?.trim()) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.8);
      doc.setTextColor(...SLATE_900);
      doc.text('Resumen Ejecutivo de Terreno', 14, y);
      y += 4;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(...SLATE_700);
      const lines = doc.splitTextToSize(report.generalObservations.trim(), pageWidth - 28);
      doc.text(lines, 14, y);
      y += lines.length * 4 + 4;
    }
    if (report.recommendations?.trim()) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.8);
      doc.setTextColor(...SLATE_900);
      doc.text('Recomendaciones Técnicas y Acciones Sugeridas', 14, y);
      y += 4;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(...SLATE_700);
      const lines = doc.splitTextToSize(report.recommendations.trim(), pageWidth - 28);
      doc.text(lines, 14, y);
      y += lines.length * 4 + 5;
    }
  }

  // Curated Photographic Collage (2 columns)
  const collagePhotos = collage.selectedCandidates.slice(0, 12);
  if (collagePhotos.length > 0) {
    if (y > pageHeight - 75) {
      doc.addPage();
      y = 18;
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(...SLATE_900);
    doc.text(
      `Respaldo Fotográfico Seleccionado (${collagePhotos.length} ${
        collagePhotos.length === 1 ? 'evidencia' : 'evidencias'
      })`,
      14,
      y
    );
    y += 5;

    const colGap = 5;
    const cardW = (pageWidth - 28 - colGap) / 2;
    const imgH = 44;
    const cardH = imgH + 15;

    for (let i = 0; i < collagePhotos.length; i += 2) {
      if (y + cardH > pageHeight - 18) {
        doc.addPage();
        y = 18;
      }

      const pair = collagePhotos.slice(i, i + 2);
      for (let colIdx = 0; colIdx < pair.length; colIdx += 1) {
        const photo = pair[colIdx];
        const x = 14 + colIdx * (cardW + colGap);

        doc.setFillColor(255, 255, 255);
        doc.setDrawColor(...SLATE_200);
        doc.setLineWidth(0.25);
        doc.roundedRect(x, y, cardW, cardH, 2, 2, 'FD');

        const raster = await rasterizeImageForPdf(photo.imageUrl, 640, false);
        if (raster) {
          try {
            doc.addImage(raster.dataUrl, raster.format, x + 2, y + 2, cardW - 4, imgH);
          } catch {
            doc.setFillColor(...SLATE_50);
            doc.rect(x + 2, y + 2, cardW - 4, imgH, 'F');
          }
        } else {
          doc.setFillColor(...SLATE_50);
          doc.rect(x + 2, y + 2, cardW - 4, imgH, 'F');
          doc.setFont('helvetica', 'italic');
          doc.setFontSize(7);
          doc.setTextColor(...SLATE_500);
          doc.text('Evidencia fotográfica adjunta', x + cardW / 2, y + imgH / 2 + 2, {
            align: 'center',
          });
        }

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.2);
        doc.setTextColor(
          ...(photo.status === 'X'
            ? RED_700
            : photo.status === 'R'
            ? AMBER_700
            : SLATE_900)
        );
        const titleLine = doc.splitTextToSize(
          `${photo.badgeLabel}${photo.status ? ` [${photo.status}]` : ''}`,
          cardW - 5
        )[0];
        doc.text(titleLine ?? photo.badgeLabel, x + 2.5, y + imgH + 6.5);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.8);
        doc.setTextColor(...SLATE_700);
        const captionLine = doc.splitTextToSize(
          photo.note?.trim() || photo.title,
          cardW - 5
        )[0];
        doc.text(captionLine ?? photo.title, x + 2.5, y + imgH + 11.5);
      }

      y += cardH + 4;
    }
  }

  return y;
}

function appendOrdenTrabajoContent(params: {
  doc: jsPDF;
  startY: number;
  order: WorkOrder;
  report: FieldExecutionRecord;
  templateConfig?: CompanyTemplateConfig;
  currency: CompanyCurrency;
}): number {
  const { doc, order, report, templateConfig, currency } = params;
  let y = params.startY;
  const pageHeight = doc.internal.pageSize.getHeight();

  // Custom OT fields if configured
  const customFields = templateConfig ? getCustomOtFieldsForSite(templateConfig, report.siteId) : [];
  const populatedCustomFields = customFields.filter((f) => Boolean(report.customFieldValues?.[f.id]?.trim()));
  if (populatedCustomFields.length > 0) {
    autoTable(doc, {
      startY: y,
      margin: { left: 14, right: 14, bottom: 18 },
      head: [['Campo Operativo OT', 'Valor Registrado']],
      body: populatedCustomFields.map((f) => [f.label, report.customFieldValues[f.id] ?? '—']),
      styles: { fontSize: 7.8, cellPadding: 2, textColor: SLATE_900 },
      headStyles: { fillColor: SLATE_700, textColor: [255, 255, 255], fontStyle: 'bold' },
      alternateRowStyles: { fillColor: SLATE_50 },
      columnStyles: { 0: { cellWidth: 68, fontStyle: 'bold' }, 1: { cellWidth: 'auto' } },
    });
    y = getLastAutoTableY(doc, y + 16) + 5;
  }

  // Service description
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(...SLATE_900);
  doc.text('Detalle del Servicio Ejecutado', 14, y);
  y += 4;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...SLATE_700);
  const descLines = doc.splitTextToSize(order.description || order.title, 182);
  doc.text(descLines, 14, y);
  y += descLines.length * 4 + 4;

  // Supplies & repair line items
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(...SLATE_900);
  doc.text('Suministros, Repuestos y Trabajos Realizados', 14, y);
  y += 3.5;

  const lineItems = report.lineItems ?? [];
  autoTable(doc, {
    startY: y,
    margin: { left: 14, right: 14, bottom: 18 },
    head: [['Tipo', 'SKU', 'Descripción', 'Cant.', 'Unidad', 'Valor Ref.']],
    body:
      lineItems.length > 0
        ? lineItems.map((li) => [
            li.kind,
            li.sku || '—',
            li.description,
            String(li.quantity),
            li.unit,
            li.unitCost ? formatCompanyCurrency(li.quantity * li.unitCost, currency) : 'Incluido',
          ])
        : [['Servicio', '—', order.title, '1', 'Servicio', 'Según contrato / OC']],
    styles: { fontSize: 7.6, cellPadding: 2, textColor: SLATE_900 },
    headStyles: { fillColor: SLATE_900, textColor: [255, 255, 255], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: SLATE_50 },
    columnStyles: {
      0: { cellWidth: 24 },
      1: { cellWidth: 24 },
      2: { cellWidth: 'auto' },
      3: { cellWidth: 14, halign: 'right' },
      4: { cellWidth: 20 },
      5: { cellWidth: 28, halign: 'right' },
    },
  });
  y = getLastAutoTableY(doc, y + 20) + 6;

  // Crew attendance & RUTs
  if (y > pageHeight - 55) {
    doc.addPage();
    y = 18;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(...SLATE_900);
  doc.text('Personal Técnico en Obra y Horario de Ejecución', 14, y);
  y += 3.5;

  const presentCrew = (report.technicianAttendance ?? []).filter((t) => t.present);
  autoTable(doc, {
    startY: y,
    margin: { left: 14, right: 14, bottom: 18 },
    head: [['Técnico', 'RUT / Identificación', 'Cargo', 'Ingreso', 'Salida']],
    body:
      presentCrew.length > 0
        ? presentCrew.map((t) => [
            t.displayName,
            t.rut || '—',
            t.jobTitle || 'Técnico de Terreno',
            t.checkInTime || report.startTime || '—',
            t.checkOutTime || report.endTime || '—',
          ])
        : [['Cuadrilla asignada', '—', 'Servicio Técnico', report.startTime || '—', report.endTime || '—']],
    styles: { fontSize: 7.6, cellPadding: 2, textColor: SLATE_900 },
    headStyles: { fillColor: SLATE_700, textColor: [255, 255, 255], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: SLATE_50 },
  });

  return getLastAutoTableY(doc, y + 18) + 6;
}

/**
 * Generates an official binary PDF document for:
 * - 'planilla': 22-Point Preventive Inspection Planilla
 * - 'informe': Executive Technical Report + Curated Photo Collage
 * - 'ot': Digital Work Order (OT) + Supplies + Technician Attendance
 * - 'completo': Official Combined PDF Package (OT + Technical Report + Collage) for Gmail Closure
 */
export async function createFieldReportPdfDocument(params: {
  docType: FieldReportPdfType;
  company: CompanyProfile;
  order: WorkOrder;
  site?: SiteLocation;
  client?: ClientAccount;
  crew?: CrewTeam;
  templateConfig?: CompanyTemplateConfig;
  report: FieldExecutionRecord;
}): Promise<jsPDF> {
  const { docType, company, order, site, client, crew, templateConfig, report } = params;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const serviceLabel = SERVICE_TYPE_LABELS[report.serviceType] ?? order.category;
  const clientLogo = client?.logoUrl ? await rasterizeImageForPdf(client.logoUrl, 220, true) : null;
  const clientMonogram = client?.code || client?.name?.slice(0, 3) || company.codePrefix;

  const titleByType: Record<FieldReportPdfType, string> = {
    planilla:
      report.serviceType === 'puertas_emergencia'
        ? 'Planilla de Mantención — Puerta de Emergencia'
        : report.serviceType === 'checklist_cortinas_ac'
        ? 'Check List de Inspección y Mantención — Cortinas Metálicas'
        : 'Planilla de Inspección Técnica (22 Puntos)',
    informe: 'Informe Técnico Ejecutivo + Respaldo Fotográfico',
    ot: 'Orden de Trabajo Digital (OT)',
    completo: 'Dossier Oficial de Cierre Técnico (OT + Informe)',
  };

  let y = drawDocumentBanner({
    doc,
    companyName: company.name,
    documentTitle: titleByType[docType],
    subtitle: `${serviceLabel} · ${client?.name ?? site?.name ?? 'Cliente Mandante'}`,
    folioBadge: `OT N° ${report.otFolio}`,
    clientLogo,
    clientMonogram,
  });

  y = drawMetadataStrip(doc, y, [
    { label: 'Cliente / Mandante', value: client?.name ?? site?.name ?? 'Cliente' },
    { label: 'Sucursal / Local', value: site ? `${site.name}${site.storeCode ? ` (${site.storeCode})` : ''}` : 'Sucursal' },
    { label: 'Fecha y Horario', value: `${report.executionDate} · ${report.startTime}–${report.endTime}` },
    { label: 'OC / Cotización', value: [report.purchaseOrderNumber || order.purchaseOrderNumber, report.quoteNumber || order.quoteNumber].filter(Boolean).join(' · ') || 'Sin OC previa' },
    { label: 'Código OT', value: order.code },
    { label: 'Dirección', value: site?.address ?? '—' },
    { label: 'Solicitó / Cuadrilla', value: [report.requestedBy, crew?.name].filter(Boolean).join(' · ') || '—' },
    { label: 'Estado Informe', value: report.officeReview?.status === 'Aprobado Oficina' ? 'Visado Oficina' : report.status },
  ]);

  if (docType === 'planilla') {
    y = appendPlanillaContent({ doc, startY: y, report });
    await drawSignaturesSection({
      doc,
      startY: y,
      report,
      leftTitle:
        report.serviceType === 'puertas_emergencia'
          ? 'Supervisor'
          : report.serviceType === 'checklist_cortinas_ac'
          ? 'Técnico Responsable · Rut. y Firma'
          : 'Supervisor / Técnico Responsable',
      rightTitle:
        report.serviceType === 'puertas_emergencia'
          ? 'Recibe Conforme Rut. Y Firma'
          : report.serviceType === 'checklist_cortinas_ac'
          ? 'Recibe Conforme · Rut., Firma y Timbre'
          : 'Recibe Conforme — Cliente / Mandante',
    });
  } else if (docType === 'informe') {
    y = await appendInformeAndCollageContent({ doc, startY: y, report });
    await drawSignaturesSection({ doc, startY: y, report });
  } else if (docType === 'ot') {
    y = appendOrdenTrabajoContent({
      doc,
      startY: y,
      order,
      report,
      templateConfig,
      currency: company.currency,
    });
    await drawSignaturesSection({ doc, startY: y, report });
  } else {
    // 'completo': OT + Informe + Collage + Signatures (official Gmail attachment)
    y = appendOrdenTrabajoContent({
      doc,
      startY: y,
      order,
      report,
      templateConfig,
      currency: company.currency,
    });
    doc.addPage();
    y = drawDocumentBanner({
      doc,
      companyName: company.name,
      documentTitle: 'Informe Técnico Ejecutivo + Collage Fotográfico',
      subtitle: `${serviceLabel} · ${site?.name ?? 'Sucursal'}`,
      folioBadge: `OT N° ${report.otFolio}`,
      clientLogo,
      clientMonogram,
    });
    y = await appendInformeAndCollageContent({ doc, startY: y, report });
    await drawSignaturesSection({ doc, startY: y, report });
  }

  // Compact QR verification stamp on the last page so clients can confirm report integrity
  try {
    const officeStatus = report.officeReview?.status ?? 'Pendiente Revisión';
    const checksumSeed = `${company.id}|${report.id}|${report.otFolio}|${report.executionDate}|${report.status}|${officeStatus}|${report.sheets.length}|${report.lineItems.length}`;
    let h = 0x811c9dc5;
    for (let i = 0; i < checksumSeed.length; i += 1) {
      h ^= checksumSeed.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    const verificationCode = `VO-${report.otFolio}-${(h >>> 0).toString(16).toUpperCase().padStart(8, '0')}`;
    const qrPayload = [
      `VIGIAOPS|${verificationCode}`,
      `EMP:${company.name.slice(0, 40)}`,
      `OT:${report.otFolio}`,
      `FECHA:${report.executionDate}`,
      `SEDE:${(site?.name ?? 'Sucursal').slice(0, 40)}`,
      `ESTADO:${officeStatus}`,
    ].join('\n');

    const qrDataUrl = await QRCode.toDataURL(qrPayload, {
      errorCorrectionLevel: 'M',
      margin: 1,
      width: 160,
      color: { dark: '#0F172A', light: '#FFFFFF' },
    });

    const lastPage = doc.getNumberOfPages();
    doc.setPage(lastPage);
    const pw = doc.internal.pageSize.getWidth();
    const ph = doc.internal.pageSize.getHeight();
    const boxW = 68;
    const boxH = 20;
    const boxX = pw - 14 - boxW;
    const boxY = ph - 12 - boxH;

    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(boxX, boxY, boxW, boxH, 2, 2, 'FD');
    doc.addImage(qrDataUrl, 'PNG', boxX + 2, boxY + 2, 16, 16);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(15, 23, 42);
    doc.text('VERIFICACIÓN DIGITAL', boxX + 20, boxY + 6);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6);
    doc.setTextColor(71, 85, 105);
    doc.text(`Código: ${verificationCode}`, boxX + 20, boxY + 10);
    doc.text(`Visado: ${officeStatus}`, boxX + 20, boxY + 13.8);
    doc.text(`Fecha: ${report.executionDate}`, boxX + 20, boxY + 17.3);
  } catch {
    // Non-fatal: continue exporting PDF without QR stamp if QR generation fails
  }

  addPageFooters(
    doc,
    `${company.name} · Documento oficial generado desde plataforma operativa · OT N° ${report.otFolio}`
  );
  return doc;
}

/**
 * Converts a jsPDF instance to a raw base64 string (without data URI prefix)
 * suitable for Gmail MIME `application/pdf` attachments.
 */
export function pdfDocumentToBase64(doc: jsPDF): string {
  const dataUri = doc.output('datauristring');
  const commaIdx = dataUri.indexOf(',');
  return commaIdx >= 0 ? dataUri.slice(commaIdx + 1) : dataUri;
}

/**
 * Generates a formal portrait A4 PDF for a Site Access Roster (Nómina de Acceso).
 */
export function createAccessRosterPdfDocument(roster: AccessRosterDocument): jsPDF {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  let y = drawDocumentBanner({
    doc,
    companyName: roster.companyName,
    documentTitle: 'Nómina Oficial de Acceso de Personal Técnico',
    subtitle: `${roster.clientName} · ${roster.siteName}`,
    folioBadge: roster.workOrderCode,
    clientMonogram: roster.siteCode || roster.clientName.slice(0, 3),
  });

  y = drawMetadataStrip(doc, y, [
    { label: 'Mandante', value: roster.clientName },
    { label: 'Sucursal / Local', value: `${roster.siteName}${roster.siteCode ? ` (${roster.siteCode})` : ''}` },
    { label: 'Fecha y Ventana', value: `${roster.scheduledDate} · ${roster.scheduledWindow}` },
    { label: 'Orden de Compra', value: roster.purchaseOrderNumber || 'Pendiente / Contrato' },
    { label: 'Dirección', value: roster.siteAddress || '—' },
    { label: 'Tipo de Servicio', value: roster.serviceLabel },
    { label: 'Cuadrilla Asignada', value: roster.crewName },
    { label: 'Patente Vehículo', value: roster.vehiclePlate || 'Sin vehículo' },
  ]);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...SLATE_900);
  doc.text(`Personal Técnico Acreditado (${roster.technicians.length})`, 14, y);
  y += 4;

  autoTable(doc, {
    startY: y,
    margin: { left: 14, right: 14, bottom: 22 },
    head: [['#', 'Nombre Completo', 'RUT / Documento', 'Mutualidad', 'Cargo / Especialidad', 'Teléfono']],
    body:
      roster.technicians.length > 0
        ? roster.technicians.map((t, idx) => [
            String(idx + 1),
            t.displayName,
            t.rut || 'POR COMPLETAR',
            t.mutual || '—',
            t.jobTitle || 'Técnico de Terreno',
            t.phone || '—',
          ])
        : [['—', 'Sin técnicos asignados a la cuadrilla', '—', '—', '—', '—']],
    styles: { fontSize: 7.8, cellPadding: 2.2, textColor: SLATE_900 },
    headStyles: { fillColor: SLATE_900, textColor: [255, 255, 255], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: SLATE_50 },
    columnStyles: {
      0: { cellWidth: 9, halign: 'center' },
      1: { cellWidth: 42, fontStyle: 'bold' },
      2: { cellWidth: 28 },
      3: { cellWidth: 34 },
      4: { cellWidth: 44 },
      5: { cellWidth: 'auto' },
    },
  });

  const endY = getLastAutoTableY(doc, y + 32) + 8;
  doc.setFillColor(...SLATE_50);
  doc.setDrawColor(...SLATE_200);
  doc.roundedRect(14, endY, 182, 22, 2, 2, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...SLATE_900);
  doc.text('Declaración de Cumplimiento para Portería / Seguridad del Recinto', 18, endY + 6);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(...SLATE_700);
  doc.text(
    doc.splitTextToSize(
      `El personal listado pertenece a ${roster.companyName}, cuenta con credencial identificatoria, EPP completo y seguro laboral vigente. Plazo de aviso requerido por recinto: ${roster.leadDaysRequired} días previos.`,
      174
    ),
    18,
    endY + 11.5
  );

  addPageFooters(
    doc,
    `${roster.companyName} · Nómina de Acceso · ${roster.workOrderCode} · ${roster.scheduledDate}`
  );
  return doc;
}

/**
 * Draws a crisp vector ISO/IEC 18004 QR code directly into jsPDF using `QRCode.create`.
 * Zero canvas dependency — works identically in browser & Node tests at infinite print DPI.
 */
function drawVectorQrCode(
  doc: jsPDF,
  value: string,
  x: number,
  y: number,
  sizeMm: number
): void {
  const safeVal = (value || 'VIGIAOPS').trim();
  const qr = QRCode.create(safeVal, { errorCorrectionLevel: 'M' });
  const count = qr.modules.size;
  const quiet = 1;
  const totalModules = count + quiet * 2;
  const cellSize = sizeMm / totalModules;

  // White background box
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(...SLATE_200);
  doc.setLineWidth(0.2);
  doc.rect(x, y, sizeMm, sizeMm, 'FD');

  doc.setFillColor(...SLATE_900);
  for (let r = 0; r < count; r += 1) {
    for (let c = 0; c < count; c += 1) {
      if (qr.modules.data[r * count + c]) {
        doc.rect(
          x + (c + quiet) * cellSize,
          y + (r + quiet) * cellSize,
          cellSize + 0.04,
          cellSize + 0.04,
          'F'
        );
      }
    }
  }
}

interface QrLabelCardData {
  code: string;
  title: string;
  subtitle: string;
  metaLine: string;
  badge: string;
}

function createQrLabelsGridPdf(params: {
  companyName: string;
  sheetTitle: string;
  density: 'standard' | 'compact';
  cards: QrLabelCardData[];
}): jsPDF {
  const { companyName, sheetTitle, density, cards } = params;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const cols = density === 'compact' ? 3 : 2;
  const rowsPerPage = density === 'compact' ? 5 : 4;
  const perPage = cols * rowsPerPage;
  const marginX = 12;
  const startY = 24;
  const gapX = 4;
  const gapY = 4;
  const cardW = (pageWidth - marginX * 2 - gapX * (cols - 1)) / cols;
  const cardH = density === 'compact' ? 48 : 60;
  const qrSize = density === 'compact' ? 22 : 30;

  const drawHeader = () => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(...SLATE_900);
    doc.text(`${companyName} — ${sheetTitle}`, marginX, 13);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(...SLATE_500);
    doc.text(
      `Total etiquetas: ${cards.length} · Formato ${density === 'compact' ? 'Compacto (3 col)' : 'Estándar (2 col)'} · Escaneable desde móvil`,
      marginX,
      18
    );
    doc.setDrawColor(...SLATE_200);
    doc.line(marginX, 20.5, pageWidth - marginX, 20.5);
  };

  drawHeader();

  cards.forEach((card, idx) => {
    const pageIndex = Math.floor(idx / perPage);
    const localIdx = idx % perPage;
    if (localIdx === 0 && pageIndex > 0) {
      doc.addPage();
      drawHeader();
    }

    const col = localIdx % cols;
    const row = Math.floor(localIdx / cols);
    const x = marginX + col * (cardW + gapX);
    const y = startY + row * (cardH + gapY);

    // Card frame with dashed-like light border
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(148, 163, 184);
    doc.setLineWidth(0.25);
    doc.roundedRect(x, y, cardW, cardH, 2, 2, 'FD');

    // Top dark strip
    doc.setFillColor(...SLATE_900);
    doc.rect(x, y, cardW, 6.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(255, 255, 255);
    doc.text(companyName.slice(0, 26), x + 2.5, y + 4.3);
    doc.text(card.badge.slice(0, 18), x + cardW - 2.5, y + 4.3, { align: 'right' });

    // Vector QR
    const qrX = x + 3;
    const qrY = y + 9.5;
    drawVectorQrCode(doc, card.code, qrX, qrY, qrSize);

    // Text block to the right of QR
    const textX = qrX + qrSize + 3;
    const textW = cardW - qrSize - 8;

    doc.setFont('courier', 'bold');
    doc.setFontSize(density === 'compact' ? 7.5 : 9);
    doc.setTextColor(...SLATE_900);
    doc.text(doc.splitTextToSize(card.code, textW)[0] ?? card.code, textX, qrY + 4.5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(density === 'compact' ? 6.8 : 8.2);
    const titleLines = doc.splitTextToSize(card.title, textW).slice(0, 3);
    doc.text(titleLines, textX, qrY + 9.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(density === 'compact' ? 6 : 7);
    doc.setTextColor(...SLATE_700);
    const subLines = doc.splitTextToSize(card.subtitle, textW).slice(0, 2);
    doc.text(subLines, textX, qrY + 9.5 + titleLines.length * (density === 'compact' ? 3 : 3.8) + 1.5);

    // Footer metadata line inside card
    doc.setDrawColor(...SLATE_200);
    doc.line(x + 2.5, y + cardH - 6.5, x + cardW - 2.5, y + cardH - 6.5);
    doc.setFont('courier', 'normal');
    doc.setFontSize(6.2);
    doc.setTextColor(...SLATE_500);
    doc.text(doc.splitTextToSize(card.metaLine, cardW - 5)[0] ?? '', x + 2.5, y + cardH - 2.5);
  });

  addPageFooters(doc, `${companyName} · Pliego de Etiquetas QR · ${sheetTitle}`);
  return doc;
}

export function createAssetQrLabelsPdfDocument(params: {
  companyName: string;
  assets: SiteAsset[];
  sites: SiteLocation[];
  density?: 'standard' | 'compact';
}): jsPDF {
  const siteMap = new Map(params.sites.map((s) => [s.id, s]));
  const cards: QrLabelCardData[] = params.assets.map((asset) => {
    const site = siteMap.get(asset.siteId);
    const dims =
      asset.shutterSpecs?.widthMm && asset.shutterSpecs?.heightMm
        ? `${asset.shutterSpecs.widthMm}x${asset.shutterSpecs.heightMm}mm`
        : asset.brandModel;
    return {
      code: asset.qrCode,
      title: asset.name,
      subtitle: `${site?.name ?? 'Sucursal'} · ${asset.zoneInsideStore}`,
      metaLine: `Serie: ${asset.serialNumber || 'N/A'} · ${dims || asset.category}`,
      badge: asset.category,
    };
  });

  return createQrLabelsGridPdf({
    companyName: params.companyName,
    sheetTitle: 'Etiquetas QR de Activos y Cortinas',
    density: params.density ?? 'standard',
    cards,
  });
}

export function createToolQrLabelsPdfDocument(params: {
  companyName: string;
  tools: WorkshopTool[];
  density?: 'standard' | 'compact';
}): jsPDF {
  const cards: QrLabelCardData[] = params.tools.map((tool) => ({
    code: tool.qrCode,
    title: tool.name,
    subtitle: `${tool.category} · Estado: ${tool.status}`,
    metaLine: `Serie: ${tool.serialNumber || 'N/A'} · Control de custodia Taller QR`,
    badge: 'TALLER QR',
  }));

  return createQrLabelsGridPdf({
    companyName: params.companyName,
    sheetTitle: 'Etiquetas QR de Herramientas de Taller',
    density: params.density ?? 'standard',
    cards,
  });
}

/**
 * Generates an executive monthly consolidated PDF per Client / Mandante.
 */
export function createClientMonthlyReportPdfDocument(params: {
  companyName: string;
  consolidation: ClientMonthlyConsolidation;
  generatedBy?: string;
}): jsPDF {
  const { companyName, consolidation, generatedBy } = params;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageHeight = doc.internal.pageSize.getHeight();

  let y = drawDocumentBanner({
    doc,
    companyName,
    documentTitle: 'Consolidado Mensual de Mantención por Cliente',
    subtitle: `${consolidation.client.name} · ${consolidation.siteFilterLabel}`,
    folioBadge: consolidation.periodLabel,
    clientMonogram: consolidation.client.code || consolidation.client.name.slice(0, 3),
  });

  y = drawMetadataStrip(doc, y, [
    { label: 'Sucursales', value: String(consolidation.kpis.totalSites) },
    { label: 'Equipos / Atendidos', value: `${consolidation.kpis.servicedAssetsCount} / ${consolidation.kpis.totalAssets}` },
    { label: 'Informes Visados', value: String(consolidation.kpis.visadoReportsCount) },
    { label: 'Hallazgos Pendientes', value: `${consolidation.kpis.pendingFindingsCount} (${consolidation.kpis.criticalFindingsCount} crít.)` },
    { label: 'OTs Correctivas', value: String(consolidation.kpis.correctiveOrdersCount) },
    { label: 'Equipos Vencidos', value: String(consolidation.kpis.overdueAssetsCount) },
    { label: 'Próx. Preventivos', value: String(consolidation.kpis.upcomingPreventiveCount) },
    { label: 'Contacto Mandante', value: consolidation.client.primaryContactName || '—' },
  ]);

  // 1. Serviced & Monitored Assets
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...SLATE_900);
  doc.text('1. Estado de Cortinas y Equipos Monitoreados', 14, y);
  y += 3.5;

  autoTable(doc, {
    startY: y,
    margin: { left: 14, right: 14, bottom: 18 },
    head: [['Código QR', 'Sucursal', 'Equipo / Cortina', 'Últ. Mant.', 'Próx. Ciclo', 'Estado', 'OT / Hall.']],
    body:
      consolidation.servicedAssets.length > 0
        ? consolidation.servicedAssets.map((a) => [
            a.qrCode,
            a.siteName,
            a.assetName,
            a.lastInspectionDate,
            a.nextInspectionDate,
            a.maintenanceStatus,
            `${a.latestOtFolio ? `OT ${a.latestOtFolio}` : '—'}${a.findingsCount > 0 ? ` · ${a.findingsCount} hall.` : ''}`,
          ])
        : [['—', 'Sin equipos registrados para este filtro', '—', '—', '—', '—', '—']],
    styles: { fontSize: 7.2, cellPadding: 1.8, textColor: SLATE_900 },
    headStyles: { fillColor: SLATE_900, textColor: [255, 255, 255], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: SLATE_50 },
    didParseCell(hookData) {
      if (hookData.section === 'body' && hookData.column.index === 5) {
        const val = String(hookData.cell.raw ?? '');
        if (val === 'Vencido') hookData.cell.styles.textColor = RED_700;
        else if (val === 'Próximo') hookData.cell.styles.textColor = AMBER_700;
        else hookData.cell.styles.textColor = EMERALD_700;
      }
    },
  });
  y = getLastAutoTableY(doc, y + 24) + 6;

  // 2. Pending Findings (X / R)
  if (y > pageHeight - 55) {
    doc.addPage();
    y = 18;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...SLATE_900);
  doc.text(`2. Hallazgos Técnicos Pendientes (${consolidation.pendingFindings.length})`, 14, y);
  y += 3.5;

  if (consolidation.pendingFindings.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...EMERALD_700);
    doc.text('Sin hallazgos críticos ni reparaciones pendientes en el periodo consultado.', 14, y + 4);
    y += 10;
  } else {
    autoTable(doc, {
      startY: y,
      margin: { left: 14, right: 14, bottom: 18 },
      head: [['Sev.', 'Sucursal', 'Equipo', 'OT', 'Punto / Diagnóstico', 'OT Correctiva']],
      body: consolidation.pendingFindings.map((f) => [
        f.status === 'X' ? 'CRÍTICO' : 'REPARAR',
        f.siteName,
        f.curtainLabel,
        `N° ${f.otFolio}`,
        `${f.itemLabel}: ${f.note}`,
        f.linkedCorrectiveOrderCode || 'Por programar',
      ]),
      styles: { fontSize: 7.2, cellPadding: 1.8, textColor: SLATE_900 },
      headStyles: { fillColor: SLATE_700, textColor: [255, 255, 255], fontStyle: 'bold' },
      alternateRowStyles: { fillColor: SLATE_50 },
      didParseCell(hookData) {
        if (hookData.section === 'body' && hookData.column.index === 0) {
          hookData.cell.styles.textColor = String(hookData.cell.raw).includes('CRÍTICO')
            ? RED_700
            : AMBER_700;
          hookData.cell.styles.fontStyle = 'bold';
        }
      },
    });
    y = getLastAutoTableY(doc, y + 24) + 6;
  }

  // 3. Corrective Work Orders Generated
  if (y > pageHeight - 50) {
    doc.addPage();
    y = 18;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...SLATE_900);
  doc.text(`3. Órdenes Correctivas y Emergencias (${consolidation.correctiveOrders.length})`, 14, y);
  y += 3.5;

  if (consolidation.correctiveOrders.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...SLATE_500);
    doc.text('No se registran órdenes correctivas o de emergencia en el periodo seleccionado.', 14, y + 4);
  } else {
    autoTable(doc, {
      startY: y,
      margin: { left: 14, right: 14, bottom: 18 },
      head: [['Código OT', 'Fecha', 'Sucursal', 'Trabajo Correctivo', 'Prioridad', 'Estado']],
      body: consolidation.correctiveOrders.map((o) => [
        o.code,
        o.scheduledDate,
        o.siteName,
        o.title,
        o.priority,
        o.status,
      ]),
      styles: { fontSize: 7.4, cellPadding: 1.8, textColor: SLATE_900 },
      headStyles: { fillColor: SLATE_900, textColor: [255, 255, 255], fontStyle: 'bold' },
      alternateRowStyles: { fillColor: SLATE_50 },
    });
  }

  addPageFooters(
    doc,
    `${companyName} · Consolidado Cliente ${consolidation.client.name} · ${consolidation.periodLabel}${
      generatedBy ? ` · Emitido por ${generatedBy}` : ''
    }`
  );
  return doc;
}

export const KARDEX_MOVEMENT_LABELS: Record<SparePartMovementType, string> = {
  salida_ot: 'Salida a OT',
  devolucion_ot: 'Devolución OT',
  entrada_oc: 'Entrada OC Proveedor',
  ajuste_manual: 'Ajuste Manual Bodega',
};

function escapeCsvCell(val: string | number | undefined): string {
  const raw = val === undefined || val === null ? '' : String(val);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function buildKardexCsv(params: {
  companyName: string;
  movements: SparePartMovement[];
}): string {
  const header = [
    'Fecha',
    'Tipo Movimiento',
    'SKU',
    'Repuesto',
    'Variación',
    'Stock Resultante',
    'Costo Unitario',
    'Valor Movimiento',
    'OT / OC Referencia',
    'Técnico / Responsable',
    'Observaciones',
  ];
  const rows = params.movements.map((m) => [
    m.date,
    KARDEX_MOVEMENT_LABELS[m.type],
    m.sku,
    m.partName,
    m.quantityDelta > 0 ? `+${m.quantityDelta}` : String(m.quantityDelta),
    String(m.resultingStock),
    String(m.unitCost),
    String(Math.abs(m.quantityDelta) * m.unitCost),
    m.otFolio ? `OT N° ${m.otFolio}` : m.purchaseOrderNumber || m.workOrderCode || '—',
    m.technicianName,
    m.notes ?? '',
  ]);
  return [
    `# Kardex de Movimientos de Repuestos - ${params.companyName}`,
    header.map(escapeCsvCell).join(','),
    ...rows.map((r) => r.map(escapeCsvCell).join(',')),
  ].join('\n');
}

export function createKardexPdfDocument(params: {
  companyName: string;
  currency: CompanyCurrency;
  movements: SparePartMovement[];
  filterLabel?: string;
}): jsPDF {
  const { companyName, currency, movements, filterLabel = 'Todos los movimientos' } = params;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });

  const totalIn = movements
    .filter((m) => m.quantityDelta > 0)
    .reduce((sum, m) => sum + m.quantityDelta, 0);
  const totalOut = movements
    .filter((m) => m.quantityDelta < 0)
    .reduce((sum, m) => sum + Math.abs(m.quantityDelta), 0);
  const totalValue = movements.reduce(
    (sum, m) => sum + Math.abs(m.quantityDelta) * m.unitCost,
    0
  );

  let y = drawDocumentBanner({
    doc,
    companyName,
    documentTitle: 'Kardex de Movimientos de Repuestos e Insumos',
    subtitle: filterLabel,
    folioBadge: `${movements.length} mov.`,
  });

  y = drawMetadataStrip(doc, y, [
    { label: 'Movimientos Registrados', value: String(movements.length) },
    { label: 'Total Entradas (+)', value: `+${totalIn} und` },
    { label: 'Total Salidas (-)', value: `-${totalOut} und` },
    { label: 'Volumen Valorizado', value: formatCompanyCurrency(totalValue, currency) },
  ]);

  autoTable(doc, {
    startY: y,
    margin: { left: 14, right: 14, bottom: 18 },
    head: [
      [
        'Fecha',
        'Tipo',
        'SKU',
        'Repuesto',
        'Var.',
        'Stock',
        'Valorizado',
        'Referencia OT / OC',
        'Responsable',
        'Detalle',
      ],
    ],
    body:
      movements.length > 0
        ? movements.map((m) => [
            m.date,
            KARDEX_MOVEMENT_LABELS[m.type],
            m.sku,
            m.partName,
            m.quantityDelta > 0 ? `+${m.quantityDelta}` : String(m.quantityDelta),
            String(m.resultingStock),
            formatCompanyCurrency(Math.abs(m.quantityDelta) * m.unitCost, currency),
            m.otFolio ? `OT N° ${m.otFolio}` : m.purchaseOrderNumber || m.workOrderCode || '—',
            m.technicianName,
            m.notes ?? '—',
          ])
        : [['—', 'Sin movimientos registrados', '—', '—', '—', '—', '—', '—', '—', '—']],
    styles: { fontSize: 7.4, cellPadding: 1.8, textColor: SLATE_900 },
    headStyles: { fillColor: SLATE_900, textColor: [255, 255, 255], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: SLATE_50 },
    didParseCell(hookData) {
      if (hookData.section === 'body' && hookData.column.index === 4) {
        const raw = String(hookData.cell.raw ?? '');
        hookData.cell.styles.fontStyle = 'bold';
        hookData.cell.styles.textColor = raw.startsWith('+') ? EMERALD_700 : RED_700;
      }
    },
  });

  addPageFooters(doc, `${companyName} · Kardex de Bodega · ${filterLabel}`);
  return doc;
}
