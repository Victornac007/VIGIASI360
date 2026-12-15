import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type {
  AttendanceLog,
  AuditLog,
  CrewTeam,
  InvoiceRecord,
  PurchaseOrderRecord,
  SiteLocation,
  UserProfile,
  WorkOrder,
} from '../types/logistics';
import {
  buildAttendanceCsv,
  buildAuditCsv,
  createAttendancePdfDocument,
  createAuditPdfDocument,
  createInvoicePdfDocument,
  createProfitabilityPdfDocument,
  createPurchaseOrderPdfDocument,
  createStaffRosterPdfDocument,
  createWorkPermitPdfDocument,
  filterAttendanceLogs,
  filterAuditLogs,
  formatDateRangeLabel,
  shiftIsoDateDays,
  summarizeAttendanceRange,
} from './reportingExportEngine';

const SAMPLE_ATTENDANCE: AttendanceLog[] = [
  {
    id: 'a1',
    userId: 'u1',
    userName: 'Rodrigo Contreras',
    crewId: 'c1',
    workOrderId: 'wo-1',
    siteName: 'Easy Ochagavía',
    type: 'obra',
    date: '2026-12-01',
    checkInTime: '08:30',
    checkOutTime: '12:30',
    geoStatus: 'en_sitio',
    distanceMeters: 18,
    workedMinutes: 240,
    delayMinutes: 0,
    notes: 'Preventivo cortina',
  },
  {
    id: 'a2',
    userId: 'u1',
    userName: 'Rodrigo Contreras',
    crewId: 'c1',
    workOrderId: 'wo-2',
    siteName: 'Jumbo La Florida',
    type: 'obra',
    date: '2026-12-03',
    checkInTime: '09:15',
    checkOutTime: '',
    geoStatus: 'fuera_de_radio',
    distanceMeters: 620,
    workedMinutes: 90,
    delayMinutes: 15,
    notes: '=SUM(A1:A2) ajuste ingreso',
  },
  {
    id: 'a3',
    userId: 'u2',
    userName: 'Cristián Muñoz',
    crewId: 'c2',
    workOrderId: '',
    siteName: 'Taller Central',
    type: 'jornada',
    date: '2026-12-03',
    checkInTime: '08:00',
    checkOutTime: '14:00',
    geoStatus: 'manual',
    distanceMeters: -1,
    workedMinutes: 360,
    delayMinutes: 5,
    notes: 'Salida a ruta sur',
  },
];

const SAMPLE_AUDIT: AuditLog[] = [
  {
    id: 'aud1',
    actorUid: 'u-admin',
    actorName: 'Claudio Morales',
    actorRole: 'supervisor',
    module: 'operaciones',
    action: 'Orden despachada',
    targetId: 'acm-wo-9367',
    summary: 'OT asignada a Cuadrilla 01',
    createdAt: '2026-12-02 10:15',
  },
  {
    id: 'aud2',
    actorUid: 'u1',
    actorName: 'Rodrigo Contreras',
    actorRole: 'operario',
    module: 'asistencia',
    action: 'Fichaje GPS',
    targetId: 'a2',
    summary: '+cmd|calc ingreso fuera de radio',
    createdAt: '2026-12-03 09:15',
  },
];

describe('reportingExportEngine', () => {
  it('calculates shifted ISO dates and date range labels cleanly', () => {
    assert.equal(shiftIsoDateDays('2026-12-03', -6), '2026-11-27');
    assert.equal(formatDateRangeLabel('2026-11-27', '2026-12-03'), '2026-11-27 al 2026-12-03');
    assert.equal(formatDateRangeLabel('2026-12-03', '2026-12-03'), '2026-12-03');
    assert.equal(formatDateRangeLabel('', ''), 'Todo el historial');
  });

  it('filters attendance by date range, geo status and search query', () => {
    const byRange = filterAttendanceLogs(SAMPLE_ATTENDANCE, {
      fromDate: '2026-12-02',
      toDate: '2026-12-03',
    });
    assert.equal(byRange.length, 2);

    const byGeo = filterAttendanceLogs(SAMPLE_ATTENDANCE, {
      fromDate: '2026-12-01',
      toDate: '2026-12-03',
      geoStatus: 'fuera_de_radio',
    });
    assert.equal(byGeo.length, 1);
    assert.equal(byGeo[0].id, 'a2');

    const byQuery = filterAttendanceLogs(SAMPLE_ATTENDANCE, {
      query: 'ochagavía',
    });
    assert.equal(byQuery.length, 1);
    assert.equal(byQuery[0].id, 'a1');
  });

  it('aggregates range summary and hours by technician', () => {
    const summary = summarizeAttendanceRange(SAMPLE_ATTENDANCE);
    assert.equal(summary.totalRecords, 3);
    assert.equal(summary.totalActiveCheckIns, 1);
    assert.equal(summary.totalWorkedMinutes, 690);
    assert.equal(summary.totalWorkedHours, 11.5);
    assert.equal(summary.outOfRadiusCount, 1);
    assert.equal(summary.lateArrivalsCount, 1);

    assert.equal(summary.byWorker.length, 2);
    const cristian = summary.byWorker.find((w) => w.userId === 'u2');
    assert.ok(cristian);
    assert.equal(cristian.totalWorkedHours, 6);

    const rodrigo = summary.byWorker.find((w) => w.userId === 'u1');
    assert.ok(rodrigo);
    assert.equal(rodrigo.checkInsCount, 2);
    assert.equal(rodrigo.totalWorkedMinutes, 330);
    assert.equal(rodrigo.totalWorkedHours, 5.5);
  });

  it('filters audit logs by module, date bounds and keyword', () => {
    const filtered = filterAuditLogs(SAMPLE_AUDIT, {
      moduleFilter: 'asistencia',
      fromDate: '2026-12-03',
      toDate: '2026-12-03',
      query: 'rodrigo',
    });
    assert.equal(filtered.length, 1);
    assert.equal(filtered[0].id, 'aud2');
  });

  it('neutralizes CSV formula injection and includes UTF-8 BOM', () => {
    const summary = summarizeAttendanceRange(SAMPLE_ATTENDANCE);
    const attCsv = buildAttendanceCsv(
      'AC MONTELEC',
      SAMPLE_ATTENDANCE,
      summary,
      '2026-12-01 al 2026-12-03'
    );
    assert.ok(attCsv.startsWith('\uFEFF'));
    assert.ok(attCsv.includes('"\'=SUM(A1:A2) ajuste ingreso"'));

    const auditCsv = buildAuditCsv('AC MONTELEC', SAMPLE_AUDIT, 'Todo el historial');
    assert.ok(auditCsv.startsWith('\uFEFF'));
    assert.ok(auditCsv.includes('"\'+cmd|calc ingreso fuera de radio"'));
  });

  it('generates valid binary PDF documents for both attendance and audit', () => {
    const summary = summarizeAttendanceRange(SAMPLE_ATTENDANCE);
    const attDoc = createAttendancePdfDocument({
      companyName: 'AC MONTELEC',
      logs: SAMPLE_ATTENDANCE,
      summary,
      rangeLabel: '2026-12-01 al 2026-12-03',
      generatedBy: 'Claudio Morales',
    });
    const attBytes = new Uint8Array(attDoc.output('arraybuffer'));
    assert.equal(String.fromCharCode(...attBytes.slice(0, 5)), '%PDF-');
    assert.ok(attBytes.byteLength > 1500);

    const audDoc = createAuditPdfDocument({
      companyName: 'AC MONTELEC',
      logs: SAMPLE_AUDIT,
      moduleLabel: 'Todos los módulos',
      rangeLabel: '2026-12-02 al 2026-12-03',
      generatedBy: 'Claudio Morales',
    });
    const audBytes = new Uint8Array(audDoc.output('arraybuffer'));
    assert.equal(String.fromCharCode(...audBytes.slice(0, 5)), '%PDF-');
    assert.ok(audBytes.byteLength > 1500);
  });

  it('generates valid binary PDFs for profitability, staff roster, work permit, purchase order, and invoice', () => {
    const assertValidPdf = (bytes: Uint8Array) => {
      assert.equal(String.fromCharCode(...bytes.slice(0, 5)), '%PDF-');
      assert.ok(bytes.byteLength > 1400);
    };

    const profDoc = createProfitabilityPdfDocument({
      companyName: 'AC MONTELEC',
      currency: 'CLP',
      filterLabel: 'Todas las OT',
      rows: [
        {
          workOrderId: 'wo-1',
          code: 'ACM-2026-09367',
          otFolio: '09367',
          title: 'Mantención cortinas Easy Ochagavía',
          status: 'Completada',
          scheduledDate: '2026-12-03',
          siteName: 'Easy Ochagavía',
          clientName: 'Cencosud',
          invoiceNumber: 'FAC-9367',
          invoiceStatus: 'Emitida',
          isBilled: true,
          revenueNet: 480000,
          laborCost: 140000,
          partsCost: 65000,
          directExpensesApproved: 18000,
          directExpensesPending: 0,
          totalCost: 223000,
          grossMargin: 257000,
          marginPercent: 53.5,
        },
      ],
      summary: {
        totalOrders: 1,
        billedOrdersCount: 1,
        totalRevenueNet: 480000,
        billedRevenueNet: 480000,
        totalLaborCost: 140000,
        totalPartsCost: 65000,
        totalDirectExpenses: 18000,
        unassignedExpenses: 0,
        pendingExpensesTotal: 0,
        totalCost: 223000,
        totalMargin: 257000,
        avgMarginPercent: 53.5,
        lowMarginCount: 0,
      },
    });
    assertValidPdf(new Uint8Array(profDoc.output('arraybuffer')));

    const sampleUsers: UserProfile[] = [
      {
        uid: 'u1',
        displayName: 'Rodrigo Contreras',
        username: 'rcontreras',
        rut: '16.420.111-3',
        jobTitle: 'Técnico Senior Cortinas',
        email: 'rodrigo@montelec.cl',
        phone: '+56984121001',
        role: 'operario',
        crewId: 'c1',
        specialties: ['Cortina Metálica'],
        shiftStart: '07:30',
        shiftEnd: '17:30',
        status: 'activo',
        isPermanentCreator: false,
        createdAt: '2026-01-10',
        updatedAt: '2026-01-10',
      },
    ];
    const sampleCrews: CrewTeam[] = [
      {
        id: 'c1',
        name: 'Cuadrilla Cortinas 01',
        leadName: 'Rodrigo Contreras',
        members: ['Rodrigo Contreras'],
        phone: '+56984121001',
        vehiclePlate: 'RT-KP-42',
        status: 'En Obra',
        currentPosition: { lat: -33.5, lng: -70.6 },
        currentZoneLabel: 'Zona Sur',
        specialties: ['Cortina Metálica'],
        shiftStart: '07:30',
        shiftEnd: '17:30',
      },
    ];
    const rosterDoc = createStaffRosterPdfDocument({
      companyName: 'AC MONTELEC',
      users: sampleUsers,
      crews: sampleCrews,
    });
    assertValidPdf(new Uint8Array(rosterDoc.output('arraybuffer')));

    const sampleOrder: WorkOrder = {
      id: 'wo-1',
      code: 'ACM-2026-09411',
      otFolio: '09411',
      title: 'Mantención cortina principal',
      description: 'Preventivo semestral',
      category: 'Cortina Metálica',
      priority: 'Urgente',
      status: 'Pendiente',
      siteId: 'site-1',
      assignedCrewId: 'c1',
      assignmentMode: 'Manual',
      scheduledDate: '2026-12-03',
      scheduledTime: '14:00',
      estimatedDurationMin: 120,
      createdAt: '2026-12-03',
      laborCost: 120000,
      partsCost: 0,
      photos: [],
      permit: {
        permitNumber: 'PT-9411',
        status: 'Aprobado',
        workTypeTags: ['Trabajo en altura', 'Bloqueo eléctrico'],
        scheduledWindow: '14:00 - 16:00',
        siteSupervisor: 'Jefe Local Easy',
        notes: 'Uso obligatorio de arnés.',
        checklist: [
          { id: 'chk1', label: 'Bloqueo tablero eléctrico LOTO', checked: true },
          { id: 'chk2', label: 'Delimitar perímetro con conos', checked: true },
        ],
        approvedAt: '2026-12-03 13:50',
      },
    };
    const sampleSite: SiteLocation = {
      id: 'site-1',
      code: 'E512',
      name: 'Easy El Llano',
      venueType: 'Tienda Retail',
      sector: 'San Miguel',
      address: 'Gran Avenida 3840',
      contactName: 'Encargado Turno',
      contactPhone: '+56911112222',
      accessNotes: 'Ingreso por patio de carga',
      position: { lat: -33.48, lng: -70.65 },
    };
    const permitDoc = createWorkPermitPdfDocument({
      companyName: 'AC MONTELEC',
      order: sampleOrder,
      site: sampleSite,
      crew: sampleCrews[0],
    });
    assertValidPdf(new Uint8Array(permitDoc.output('arraybuffer')));

    const samplePo: PurchaseOrderRecord = {
      id: 'po-1',
      companyId: 'comp-ac-montelec',
      poNumber: 'OC-REP-2026-01',
      supplierName: 'Automatismos Industriales SpA',
      createdAt: '2026-12-03',
      status: 'emitida',
      totalAmount: 180000,
      items: [
        {
          sparePartId: 'sp-1',
          sku: 'REP-COR-01',
          name: 'Switch fin de carrera',
          qty: 4,
          unitCost: 45000,
        },
      ],
    };
    const poDoc = createPurchaseOrderPdfDocument({
      companyName: 'AC MONTELEC',
      po: samplePo,
      currency: 'CLP',
    });
    assertValidPdf(new Uint8Array(poDoc.output('arraybuffer')));

    const sampleInvoice: InvoiceRecord = {
      id: 'inv-1',
      number: 'FAC-2026-101',
      workOrderId: 'wo-1',
      siteId: 'site-1',
      clientName: 'Cencosud Retail S.A.',
      issueDate: '2026-12-03',
      dueDate: '2027-01-02',
      status: 'Emitida',
      taxRate: 0.19,
      purchaseOrderNumber: 'OC 587691',
      otFolio: '09367',
      items: [
        { id: 'i1', description: 'Mantención preventiva 4 cortinas', qty: 1, unitPrice: 380000 },
      ],
    };
    const invDoc = createInvoicePdfDocument({
      companyName: 'AC MONTELEC',
      invoice: sampleInvoice,
      currency: 'CLP',
    });
    assertValidPdf(new Uint8Array(invDoc.output('arraybuffer')));
  });
});
