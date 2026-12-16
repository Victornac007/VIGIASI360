import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { CrewTeam, SiteLocation, UserProfile, WorkOrder } from '../types/logistics';
import {
  buildMonthlyOccupancyGrid,
  buildTechnicianDirectory,
  detectIndividualTechnicianConflicts,
  evaluateTechnicianDayAvailability,
  findSuggestedFreeTimeSlotsForTechnicians,
  isWorkOrderScheduled,
  resolveOrderAssignedTechnicians,
} from './schedulingAvailabilityEngine';

const SAMPLE_SITES: SiteLocation[] = [
  {
    id: 'site-1',
    code: 'E643',
    storeCode: 'E643',
    name: 'Easy Ochagavía',
    venueType: 'Tienda Retail',
    sector: 'Zona 3',
    address: 'Av. José Joaquín Prieto Vial 4500',
    contactName: 'Luis Vargas',
    contactPhone: '+56 9 1111 1111',
    accessNotes: 'Ingreso patio constructor',
    position: { lat: -33.51, lng: -70.68 },
  },
  {
    id: 'site-2',
    code: 'E513',
    storeCode: 'E513',
    name: 'Easy El Llano',
    venueType: 'Tienda Retail',
    sector: 'Zona 3',
    address: 'Av. El Llano Subercaseaux 3519',
    contactName: 'María Soto',
    contactPhone: '+56 9 2222 2222',
    accessNotes: 'Portón carga',
    position: { lat: -33.49, lng: -70.65 },
  },
];

const SAMPLE_CREWS: CrewTeam[] = [
  {
    id: 'crew-1',
    name: 'Cuadrilla Cortinas 1',
    leadUid: 'tech-rodrigo',
    leadName: 'Rodrigo Contreras',
    memberUids: ['tech-rodrigo', 'tech-felipe'],
    members: ['Rodrigo Contreras', 'Felipe Araya'],
    vehiclePlate: 'KRPL-42',
    specialties: ['Cortina Metálica'],
    status: 'Disponible',
    shiftStart: '08:00',
    shiftEnd: '18:00',
    currentPosition: { lat: -33.5, lng: -70.66 },
    currentZoneLabel: 'Zona Sur',
    phone: '+56 9 3333 3333',
  },
  {
    id: 'crew-2',
    name: 'Cuadrilla Eléctrica 2',
    leadUid: 'tech-cristian',
    leadName: 'Cristián Muñoz',
    memberUids: ['tech-cristian'],
    members: ['Cristián Muñoz', 'Matías Rojas'],
    vehiclePlate: 'GHTY-88',
    specialties: ['Sistema Eléctrico'],
    status: 'Disponible',
    shiftStart: '08:00',
    shiftEnd: '18:00',
    currentPosition: { lat: -33.45, lng: -70.62 },
    currentZoneLabel: 'Zona Oriente',
    phone: '+56 9 4444 4444',
  },
];

const SAMPLE_USERS: UserProfile[] = [
  {
    uid: 'admin-1',
    displayName: 'Administrador General',
    role: 'admin',
    status: 'activo',
    isPermanentCreator: false,
    crewId: '',
    specialties: [],
    shiftStart: '08:00',
    shiftEnd: '18:00',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
  {
    uid: 'tech-rodrigo',
    displayName: 'Rodrigo Contreras',
    role: 'operario',
    status: 'activo',
    isPermanentCreator: false,
    crewId: 'crew-1',
    specialties: ['Cortina Metálica'],
    shiftStart: '08:00',
    shiftEnd: '18:00',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
  {
    uid: 'tech-felipe',
    displayName: 'Felipe Araya',
    role: 'operario',
    status: 'activo',
    isPermanentCreator: false,
    crewId: 'crew-1',
    specialties: ['Cortina Metálica'],
    shiftStart: '08:00',
    shiftEnd: '18:00',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
  {
    uid: 'tech-cristian',
    displayName: 'Cristián Muñoz',
    role: 'operario',
    status: 'activo',
    isPermanentCreator: false,
    crewId: 'crew-2',
    specialties: ['Sistema Eléctrico'],
    shiftStart: '08:00',
    shiftEnd: '18:00',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
];

function makeOrder(overrides: Partial<WorkOrder>): WorkOrder {
  return {
    id: 'wo-1',
    code: 'ACM-2026-09430',
    otFolio: '09430',
    serviceType: 'preventiva_cortinas',
    purchaseOrderNumber: 'OC-588001',
    title: 'Mantención preventiva cortina principal',
    description: 'Revisión integral',
    siteId: 'site-1',
    category: 'Cortina Metálica',
    priority: 'Normal',
    status: 'Pendiente',
    assignedCrewId: null,
    assignedMemberUids: [],
    assignmentMode: 'Sin asignar',
    scheduledDate: '2026-12-16',
    scheduledTime: '09:00',
    estimatedDurationMin: 120,
    createdAt: '2026-12-15T10:00:00Z',
    photos: [],
    permit: {
      permitNumber: 'PT-2026-901',
      status: 'Pendiente Firma',
      siteSupervisor: 'Luis Vargas',
      scheduledWindow: '09:00 – 11:00',
      workTypeTags: ['Cortina Metálica'],
      checklist: [],
      notes: '',
    },
    laborCost: 185000,
    partsCost: 0,
    ...overrides,
  };
}

describe('schedulingAvailabilityEngine', () => {
  it('deduplicates registered technicians and crew-only members cleanly', () => {
    const directory = buildTechnicianDirectory(SAMPLE_USERS, SAMPLE_CREWS);
    // Should exclude admin-1, include Rodrigo, Felipe, Cristián, and synthetic Matías Rojas
    assert.equal(directory.length, 4);
    assert.ok(directory.some((t) => t.id === 'tech-rodrigo'));
    assert.ok(directory.some((t) => t.displayName === 'Matías Rojas' && t.crewId === 'crew-2'));
    assert.ok(!directory.some((t) => t.id === 'admin-1'));
  });

  it('distinguishes unscheduled ("Por programar") from scheduled orders', () => {
    assert.equal(isWorkOrderScheduled({ scheduledDate: '' }), false);
    assert.equal(isWorkOrderScheduled({ scheduledDate: '   ' }), false);
    assert.equal(isWorkOrderScheduled({ scheduledDate: '2026-12-18' }), true);
  });

  it('evaluates individual technician availability: libre_dia, libre_franja, ocupado_franja', () => {
    const directory = buildTechnicianDirectory(SAMPLE_USERS, SAMPLE_CREWS);
    const existingOrders = [
      makeOrder({
        id: 'wo-morning',
        code: 'ACM-2026-09431',
        assignedMemberUids: ['tech-rodrigo'],
        scheduledDate: '2026-12-16',
        scheduledTime: '09:00',
        estimatedDurationMin: 120, // 09:00 - 11:00
      }),
      makeOrder({
        id: 'wo-afternoon',
        code: 'ACM-2026-09432',
        siteId: 'site-2',
        assignedMemberUids: ['tech-felipe'],
        scheduledDate: '2026-12-16',
        scheduledTime: '14:00',
        estimatedDurationMin: 120, // 14:00 - 16:00
      }),
    ];

    const availability = evaluateTechnicianDayAvailability({
      dateIso: '2026-12-16',
      startTime: '10:00',
      durationMin: 90, // 10:00 - 11:30 overlaps Rodrigo, does NOT overlap Felipe, Cristián is free all day
      workOrders: existingOrders,
      directory,
      crews: SAMPLE_CREWS,
      sites: SAMPLE_SITES,
    });

    const rodrigo = availability.find((a) => a.technician.id === 'tech-rodrigo')!;
    const felipe = availability.find((a) => a.technician.id === 'tech-felipe')!;
    const cristian = availability.find((a) => a.technician.id === 'tech-cristian')!;

    assert.equal(rodrigo.status, 'ocupado_franja');
    assert.equal(rodrigo.isAvailableForSlot, false);
    assert.equal(rodrigo.conflictingCommitments.length, 1);
    assert.ok(rodrigo.nextFreeWindowLabel);

    assert.equal(felipe.status, 'libre_franja');
    assert.equal(felipe.isAvailableForSlot, true);
    assert.equal(felipe.commitments.length, 1);

    assert.equal(cristian.status, 'libre_dia');
    assert.equal(cristian.isAvailableForSlot, true);
    assert.equal(cristian.commitments.length, 0);
  });

  it('detects individual technician overlap conflicts even without assignedCrewId', () => {
    const directory = buildTechnicianDirectory(SAMPLE_USERS, SAMPLE_CREWS);
    const orders = [
      makeOrder({
        id: 'wo-a',
        code: 'ACM-01',
        assignedCrewId: null,
        assignedMemberUids: ['tech-rodrigo', 'tech-cristian'],
        scheduledDate: '2026-12-17',
        scheduledTime: '09:00',
        estimatedDurationMin: 120,
      }),
      makeOrder({
        id: 'wo-b',
        code: 'ACM-02',
        assignedCrewId: null,
        assignedMemberUids: ['tech-cristian'],
        scheduledDate: '2026-12-17',
        scheduledTime: '10:30',
        estimatedDurationMin: 60,
      }),
    ];

    const conflicts = detectIndividualTechnicianConflicts(
      orders,
      directory,
      SAMPLE_CREWS,
      '2026-12-17'
    );
    assert.equal(conflicts.length, 1);
    assert.equal(conflicts[0].technicianId, 'tech-cristian');
  });

  it('builds a Monday-first monthly occupancy grid with accurate busy/free technician counts', () => {
    const directory = buildTechnicianDirectory(SAMPLE_USERS, SAMPLE_CREWS);
    const orders = [
      // 1 of 4 techs busy on Dec 16 -> 'disponible'
      makeOrder({
        id: 'wo-dec16',
        assignedMemberUids: ['tech-rodrigo'],
        scheduledDate: '2026-12-16',
        scheduledTime: '09:00',
      }),
      // 3 of 4 techs busy on Dec 17 (75% >= 60%) -> 'alta'
      makeOrder({
        id: 'wo-dec17',
        assignedMemberUids: ['tech-rodrigo', 'tech-felipe', 'tech-cristian'],
        scheduledDate: '2026-12-17',
        scheduledTime: '09:00',
      }),
      // Unscheduled order should not appear on any calendar day
      makeOrder({
        id: 'wo-unscheduled',
        scheduledDate: '',
        scheduledTime: '',
      }),
    ];

    const cells = buildMonthlyOccupancyGrid({
      year: 2026,
      monthIndex: 11, // December 2026
      workOrders: orders,
      directory,
      crews: SAMPLE_CREWS,
      sites: SAMPLE_SITES,
    });

    assert.equal(cells.length % 7, 0);
    const dec15 = cells.find((c) => c.dateIso === '2026-12-15')!;
    const dec16 = cells.find((c) => c.dateIso === '2026-12-16')!;
    const dec17 = cells.find((c) => c.dateIso === '2026-12-17')!;

    assert.equal(dec15.occupancyLevel, 'libre');
    assert.equal(dec15.freeTechniciansCount, 4);

    assert.equal(dec16.occupancyLevel, 'disponible');
    assert.equal(dec16.busyTechniciansCount, 1);
    assert.equal(dec16.freeTechniciansCount, 3);

    assert.equal(dec17.occupancyLevel, 'alta');
    assert.equal(dec17.busyTechniciansCount, 3);
    assert.equal(dec17.freeTechniciansCount, 1);
  });

  it('suggests free time slots when a pair of selected technicians have staggered commitments', () => {
    const directory = buildTechnicianDirectory(SAMPLE_USERS, SAMPLE_CREWS);
    const orders = [
      makeOrder({
        id: 'wo-busy-early',
        assignedMemberUids: ['tech-rodrigo'],
        scheduledDate: '2026-12-18',
        scheduledTime: '08:00',
        estimatedDurationMin: 120, // busy 08:00-10:00
      }),
    ];

    const slots = findSuggestedFreeTimeSlotsForTechnicians({
      dateIso: '2026-12-18',
      durationMin: 90,
      technicianIds: ['tech-rodrigo', 'tech-felipe'],
      workOrders: orders,
      directory,
      crews: SAMPLE_CREWS,
      sites: SAMPLE_SITES,
    });

    assert.ok(slots.length > 0);
    assert.equal(slots[0], '10:00');
  });

  it('falls back to crew members when an order only specifies assignedCrewId', () => {
    const directory = buildTechnicianDirectory(SAMPLE_USERS, SAMPLE_CREWS);
    const crewOnlyOrder = makeOrder({
      assignedCrewId: 'crew-1',
      assignedMemberUids: [],
    });

    const resolved = resolveOrderAssignedTechnicians(crewOnlyOrder, directory, SAMPLE_CREWS);
    assert.equal(resolved.length, 2);
    assert.ok(resolved.some((t) => t.id === 'tech-rodrigo'));
    assert.ok(resolved.some((t) => t.id === 'tech-felipe'));
  });
});
