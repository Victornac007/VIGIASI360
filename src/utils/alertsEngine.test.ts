import assert from 'node:assert/strict';
import test from 'node:test';
import { buildOperationalAlerts } from './alertsEngine';
import type { FieldExecutionRecord, SiteAsset, SiteLocation, SparePartItem, WorkOrder } from '../types/logistics';

const baseSite: SiteLocation = {
  id: 'site_1',
  code: 'S-01',
  name: 'Mall Plaza',
  venueType: 'Centro Comercial',
  sector: 'Centro',
  address: 'Av. Principal 100',
  contactName: 'Encargado',
  contactPhone: '+56911112222',
  accessNotes: 'Ingreso por muelle',
  position: { lat: -33.4, lng: -70.6 },
};

test('buildOperationalAlerts prioritizes critical overdue OTs, expiring permits, zero stock, and pending reviews', () => {
  const now = new Date('2026-12-25T12:00:00Z');
  const workOrders: WorkOrder[] = [
    {
      id: 'wo_1',
      code: 'OT-001',
      title: 'Cortina trabada',
      description: 'Urgente',
      siteId: 'site_1',
      category: 'Cortinas Metálicas',
      priority: 'Urgente',
      status: 'En Sitio',
      assignedCrewId: 'c1',
      scheduledDate: '2026-12-20',
      scheduledTime: '09:00',
      estimatedDurationMin: 120,
      estimatedArrivalMin: 15,
      photos: [],
      permit: {
        permitNumber: 'PT-99',
        status: 'Aprobado',
        siteSupervisor: 'Juan Pérez',
        scheduledWindow: '09:00 - 11:00',
        workTypeTags: ['Trabajo en Altura'],
        checklist: [],
        notes: '',
        validUntil: '2026-12-24',
      },
      laborCost: 100,
      partsCost: 50,
      assignmentMode: 'Manual',
      createdAt: '2026-12-19T10:00:00Z',
    },
  ];

  const fieldReports: FieldExecutionRecord[] = [
    {
      id: 'rep_1',
      workOrderId: 'wo_1',
      siteId: 'site_1',
      serviceType: 'puertas_emergencia',
      otFolio: '09500',
      executionDate: '2026-12-24',
      startTime: '09:00',
      endTime: '10:00',
      requestedBy: 'Admin',
      customFieldValues: {},
      technicianAttendance: [],
      sheets: [
        {
          id: 'sh_1',
          curtainLabel: 'Puerta 1',
          locationZone: 'Salida Norte',
          operationMode: 'Manual',
          observations: '',
          items: [
            {
              itemId: 'i1',
              label: 'Barra antipánico',
              isCore: true,
              requirePhoto: true,
              status: 'X',
              doorScale: 'MALO',
            },
          ],
        },
      ],
      lineItems: [],
      stagePhotos: [],
      generalObservations: '',
      recommendations: '',
      closedWithoutClientSignature: false,
      status: 'Cerrado Técnico',
      createdAt: '2026-12-24T10:00:00Z',
      updatedAt: '2026-12-24T10:00:00Z',
    },
  ];

  const spareParts: SparePartItem[] = [
    {
      id: 'sp_1',
      sku: 'MOT-1',
      name: 'Motor tubular',
      category: 'Cortinas Metálicas',
      quantity: 0,
      minStock: 2,
      unit: 'und',
      unitCost: 120000,
      warehouseBin: 'A-1',
    },
  ];

  const assets: SiteAsset[] = [
    {
      id: 'a_1',
      qrCode: 'QR-01',
      barcode: '780000000001',
      photoUrl: '',
      siteId: 'site_1',
      name: 'Cortina Acceso 1',
      category: 'Cortinas Metálicas',
      zoneInsideStore: 'Acceso',
      brandModel: 'AC',
      serialNumber: '123',
      inspectionIntervalDays: 30,
      lastInspectionDate: '2026-11-25',
      nextInspectionDate: '2026-12-28',
      criticality: 'Alto',
      history: [],
    },
  ];

  const summary = buildOperationalAlerts({
    workOrders,
    fieldReports,
    spareParts,
    assets,
    sites: [baseSite],
    canReviewReports: true,
    now,
  });

  assert.equal(summary.total, 6);
  assert.equal(summary.criticalCount, 3);
  assert.equal(summary.alerts[0].severity, 'critical');
  assert.ok(summary.alerts.some((a) => a.category === 'supervisor_review'));
  assert.ok(summary.alerts.some((a) => a.category === 'critical_finding'));
  assert.ok(summary.alerts.some((a) => a.category === 'low_stock'));
  assert.ok(summary.alerts.some((a) => a.category === 'asset_inspection'));

  const opSummary = buildOperationalAlerts({
    workOrders,
    fieldReports,
    spareParts: [],
    assets,
    sites: [baseSite],
    canReviewReports: false,
    now,
  });
  assert.ok(!opSummary.alerts.some((a) => a.category === 'supervisor_review'));
});
