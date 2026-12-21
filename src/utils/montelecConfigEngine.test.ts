import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addChecklistItem,
  addCustomOperationCategory,
  addCustomOtField,
  ASSET_CATEGORY_OPTIONS,
  buildAccessRosterDocument,
  CORE_CURTAIN_CHECKLIST_LABELS,
  createDefaultCompanyTemplateConfig,
  formatCurtainSpecsSummary,
  formatOtFolio,
  getAllOperationCategories,
  mergeMissingDefaultTemplates,
  normalizeRut,
  normalizeServiceType,
  removeChecklistItem,
  removeCustomOperationCategory,
  removeCustomOtField,
  SERVICE_TYPE_LABELS,
  toggleChecklistItemActive,
} from './montelecConfigEngine';
import type { ClientAccount, CrewTeam, SiteLocation, UserProfile, WorkOrder } from '../types/logistics';

test('default AC MONTELEC template seeds all 22 mandatory preventive curtain items and folio 09419', () => {
  const cfg = createDefaultCompanyTemplateConfig('emp_ac_montelec');
  assert.equal(cfg.nextOtFolio, 9419);
  assert.equal(formatOtFolio(cfg.nextOtFolio), '09419');
  assert.equal(cfg.templates.length, 8);
  assert.ok(cfg.templates.some((t) => t.serviceType === 'checklist_cortinas_ac'));
  assert.ok(cfg.templates.some((t) => t.serviceType === 'puertas_emergencia'));
  assert.ok(cfg.templates.some((t) => t.serviceType === 'emergencia'));
  assert.ok(cfg.templates.some((t) => t.serviceType === 'trabajo_correctivo'));
  assert.ok(cfg.templates.some((t) => t.serviceType === 'obras_civiles'));
  assert.equal(SERVICE_TYPE_LABELS.emergencia, 'Emergencia');
  assert.equal(SERVICE_TYPE_LABELS.trabajo_correctivo, 'Trabajo Correctivo');
  assert.ok(
    !Object.values(SERVICE_TYPE_LABELS).some((label) =>
      label.toLowerCase().includes('mantención correctiva / emergencia')
    )
  );
  assert.equal(normalizeServiceType('correctiva_emergencia', 'Urgente'), 'emergencia');
  assert.equal(normalizeServiceType('correctiva_emergencia', 'Normal'), 'trabajo_correctivo');

  const preventive = cfg.templates.find((t) => t.serviceType === 'preventiva_cortinas');
  assert.ok(preventive);
  assert.equal(preventive.items.length, 22);
  assert.equal(CORE_CURTAIN_CHECKLIST_LABELS.length, 22);
  assert.equal(preventive.requirePhotoPerItem, true);
  assert.ok(preventive.items.every((item) => item.isCore && item.active && item.requirePhoto));
});

test('core preventive curtain items cannot be deleted or deactivated, while custom items can', () => {
  const cfg = createDefaultCompanyTemplateConfig('emp_ac_montelec');
  const firstCoreId = cfg.templates[0].items[0].id;

  const delCore = removeChecklistItem(cfg, 'preventiva_cortinas', firstCoreId);
  assert.equal(delCore.ok, false);

  const toggleCore = toggleChecklistItemActive(cfg, 'preventiva_cortinas', firstCoreId);
  assert.equal(toggleCore.ok, false);

  const added = addChecklistItem(cfg, 'preventiva_cortinas', 'Revisión sensor fotocelda peatonal', true);
  assert.equal(added.ok, true);
  const prevTemplate = added.config.templates.find((t) => t.serviceType === 'preventiva_cortinas')!;
  assert.equal(prevTemplate.items.length, 23);

  const customItem = prevTemplate.items[22];
  assert.equal(customItem.isCore, false);

  // Duplicate rejected
  const dup = addChecklistItem(added.config, 'preventiva_cortinas', 'revisión sensor fotocelda peatonal', true);
  assert.equal(dup.ok, false);

  // Toggle and delete custom item succeed
  const toggled = toggleChecklistItemActive(added.config, 'preventiva_cortinas', customItem.id);
  assert.equal(toggled.ok, true);
  assert.equal(
    toggled.config.templates[0].items.find((i) => i.id === customItem.id)?.active,
    false
  );

  const removed = removeChecklistItem(toggled.config, 'preventiva_cortinas', customItem.id);
  assert.equal(removed.ok, true);
  assert.equal(removed.config.templates[0].items.length, 22);
});

test('custom OT fields can be added and removed without duplicates', () => {
  const cfg = createDefaultCompanyTemplateConfig('emp_ac_montelec');
  const initialCount = cfg.customOtFields.length;

  const added = addCustomOtField(cfg, {
    label: 'N° Permiso Mall',
    type: 'text',
    required: true,
    siteId: 'acm-site-1',
  });
  assert.equal(added.ok, true);
  assert.equal(added.config.customOtFields.length, initialCount + 1);

  const dup = addCustomOtField(added.config, {
    label: 'N° Permiso Mall',
    type: 'text',
    required: false,
    siteId: 'acm-site-1',
  });
  assert.equal(dup.ok, false);

  const addedId = added.config.customOtFields[added.config.customOtFields.length - 1].id;
  const cleaned = removeCustomOtField(added.config, addedId);
  assert.equal(cleaned.customOtFields.length, initialCount);
});

test('curtain specs summary and RUT normalization format industrial specs cleanly', () => {
  const summary = formatCurtainSpecsSummary({
    operationMode: 'Automatizada',
    widthMm: 10000,
    heightMm: 4300,
    motorType: 'Motor Lateral',
    motorCapacityKg: 600,
    springCount: 6,
    guideProfile: 'U 75x45',
  });
  assert.equal(
    summary,
    'Automatizada · 10000 x 4300 mm · Motor Lateral 600 kg · 6 resortes · Guía U 75x45'
  );
  assert.equal(normalizeRut('184219034'), '18.421.903-4');
  assert.equal(normalizeRut('17.902.114-k'), '17.902.114-K');
});

test('access roster builder generates RUT list, lead-time warning, WhatsApp text, and CSV', () => {
  const client: ClientAccount = {
    id: 'acm-cli-cencosud',
    name: 'Cencosud',
    code: 'CENC',
    accentColor: 'amber',
    primaryContactName: 'Luis Vargas',
    primaryContactEmail: 'mantencion@cencosud.cl',
    primaryContactPhone: '+56 2 2480 6430',
    requiresAccessRoster: true,
    accessLeadDays: 4,
    status: 'activo',
    createdAt: '2026-02-01T00:00:00Z',
    updatedAt: '2026-02-01T00:00:00Z',
  };
  const site: SiteLocation = {
    id: 'acm-site-1',
    clientId: 'acm-cli-cencosud',
    code: 'EASY-E643',
    storeCode: 'E643',
    name: 'Easy (E643) Sucursal Ochagavía',
    venueType: 'Tienda Retail',
    sector: 'Pedro Aguirre Cerda',
    address: 'Av. José Joaquín Prieto Vial 6400',
    contactName: 'Luis Vargas',
    contactPhone: '+56 2 2480 6430',
    accessLeadDays: 4,
    accessNotes: 'Ingreso por Patio Constructor',
    position: { lat: -33.5042, lng: -70.6698 },
  };
  const crew: CrewTeam = {
    id: 'acm-crew-1',
    name: 'Cuadrilla Cortinas 01',
    leadUid: 'u1',
    leadName: 'Rodrigo Contreras',
    memberUids: ['u1', 'u2'],
    members: ['Rodrigo Contreras', 'Felipe Araya'],
    vehiclePlate: 'RT-KP-42',
    specialties: ['Cortina Metálica'],
    status: 'En Obra',
    shiftStart: '07:30',
    shiftEnd: '17:30',
    currentPosition: { lat: -33.5, lng: -70.66 },
    currentZoneLabel: 'Ochagavía',
    phone: '+56 9 8412 1001',
  };
  const users: UserProfile[] = [
    {
      uid: 'u1',
      displayName: 'Rodrigo Contreras',
      rut: '18.421.903-4',
      jobTitle: 'Técnico Líder Cortinas',
      phone: '+56 9 8412 1001',
      role: 'operario',
      status: 'activo',
      isPermanentCreator: false,
      crewId: 'acm-crew-1',
      specialties: ['Cortina Metálica'],
      shiftStart: '07:30',
      shiftEnd: '17:30',
      createdAt: '2026-02-01T00:00:00Z',
      updatedAt: '2026-02-01T00:00:00Z',
    },
    {
      uid: 'u2',
      displayName: 'Felipe Araya',
      rut: '19.305.412-K',
      jobTitle: 'Técnico Mantención',
      phone: '+56 9 8412 1011',
      role: 'operario',
      status: 'activo',
      isPermanentCreator: false,
      crewId: 'acm-crew-1',
      specialties: ['Cortina Metálica'],
      shiftStart: '07:30',
      shiftEnd: '17:30',
      createdAt: '2026-02-01T00:00:00Z',
      updatedAt: '2026-02-01T00:00:00Z',
    },
  ];
  const order: WorkOrder = {
    id: 'acm-wo-9367',
    code: 'ACM-2026-09367',
    otFolio: '09367',
    purchaseOrderNumber: 'OC. 587691',
    serviceType: 'preventiva_cortinas',
    title: 'Mantención preventiva 4 cortinas',
    description: 'Preventivo integral',
    siteId: 'acm-site-1',
    category: 'Cortina Metálica',
    priority: 'Alta',
    status: 'Pendiente',
    assignedCrewId: 'acm-crew-1',
    assignedMemberUids: ['u1', 'u2'],
    assignmentMode: 'Manual',
    scheduledDate: '2026-12-05',
    scheduledTime: '09:00',
    estimatedDurationMin: 180,
    createdAt: '2026-12-03T07:45:00Z',
    photos: [],
    permit: {
      permitNumber: 'PT-1',
      status: 'Aprobado',
      siteSupervisor: 'Luis Vargas',
      scheduledWindow: '09:00 – 12:00',
      workTypeTags: [],
      checklist: [],
      notes: '',
    },
    laborCost: 480000,
    partsCost: 0,
  };

  const doc = buildAccessRosterDocument({
    companyName: 'AC MONTELEC',
    order,
    site,
    client,
    crew,
    users,
    referenceDateIso: '2026-12-03',
  });

  assert.equal(doc.technicians.length, 2);
  assert.equal(doc.missingRutCount, 0);
  assert.equal(doc.daysUntilVisit, 2);
  assert.equal(doc.needsUrgentSend, true);
  assert.ok(doc.whatsappMessage.includes('18.421.903-4'));
  assert.ok(doc.whatsappMessage.includes('RT-KP-42'));
  assert.ok(doc.csvContent.includes('19.305.412-K'));
});

test('company operation categories include all 14 new specialties and allow admins to add/remove custom ones', () => {
  const requiredOps = [
    'Cortina Metálica',
    'Rampas Niveladoras de andén',
    'Puertas de Salida de emergencias',
    'Puertas alto impacto',
    'Puertas de Acceso',
    'Obras Civiles',
    'Filtraciones de tuberías',
    'Filtraciones de accesorios de baño',
    'Puerta Mampara de vidrio con quisio',
    'Puerta Mampara con marco de aluminio',
    'Puerta Mampara Giratoria',
    'Circuitos Eléctricos',
    'Tendido Eléctrico',
    'Tablero Eléctrico',
    'Techumbre',
  ];
  for (const op of requiredOps) {
    assert.ok(ASSET_CATEGORY_OPTIONS.includes(op), `Missing operation option: ${op}`);
  }

  const cfg = createDefaultCompanyTemplateConfig('emp_ac_montelec');

  // Accent/case-insensitive duplicate rejected (e.g. "Filtraciones de tuberias" vs "Filtraciones de tuberías")
  const dupBuiltIn = addCustomOperationCategory(cfg, 'Filtraciones de tuberias');
  assert.equal(dupBuiltIn.ok, false);

  const dupCircuitos = addCustomOperationCategory(cfg, 'circuitos electricos');
  assert.equal(dupCircuitos.ok, false);

  // Add new custom operation
  const added = addCustomOperationCategory(cfg, 'Portones Automáticos Correderos');
  assert.equal(added.ok, true);
  assert.equal(added.category, 'Portones Automáticos Correderos');

  const merged = getAllOperationCategories(added.config.customCategories);
  assert.ok(merged.includes('Portones Automáticos Correderos'));

  // Remove custom operation
  const cleaned = removeCustomOperationCategory(added.config, 'Portones Automáticos Correderos');
  assert.equal(cleaned.customCategories?.length, 0);

  // mergeMissingDefaultTemplates upgrades legacy configs (including legacy correctiva_emergencia -> emergencia + trabajo_correctivo)
  const legacyCfg = {
    ...cfg,
    templates: [
      ...cfg.templates.filter(
        (t) =>
          t.serviceType !== 'obras_civiles' &&
          t.serviceType !== 'emergencia' &&
          t.serviceType !== 'trabajo_correctivo'
      ),
      {
        serviceType: 'correctiva_emergencia' as unknown as (typeof cfg.templates)[number]['serviceType'],
        name: 'Legacy Correctiva',
        photoMode: 'antes_durante_despues' as const,
        requirePhotoPerItem: false,
        items: [
          {
            id: 'custom-legacy-1',
            label: 'Verificación personalizada heredada',
            isCore: false,
            active: true,
            requirePhoto: false,
            order: 99,
          },
        ],
      },
    ],
    customCategories: undefined,
  };
  const upgraded = mergeMissingDefaultTemplates(legacyCfg, 'emp_ac_montelec');
  assert.equal(upgraded.templates.length, 8);
  assert.ok(upgraded.templates.some((t) => t.serviceType === 'checklist_cortinas_ac'));
  assert.ok(upgraded.templates.some((t) => t.serviceType === 'puertas_emergencia'));
  assert.ok(upgraded.templates.some((t) => t.serviceType === 'emergencia'));
  assert.ok(upgraded.templates.some((t) => t.serviceType === 'trabajo_correctivo'));
  assert.ok(upgraded.templates.some((t) => t.serviceType === 'obras_civiles'));
  assert.ok(!upgraded.templates.some((t) => (t.serviceType as string) === 'correctiva_emergencia'));
  const corrTpl = upgraded.templates.find((t) => t.serviceType === 'trabajo_correctivo');
  assert.ok(corrTpl?.items.some((i) => i.id === 'custom-legacy-1'));
  assert.deepEqual(upgraded.customCategories, []);
});

test('AC Montelec 30-pt Cortinas and Cenco Malls 13-pt Puertas Emergencia enforce photo-per-item and lock core items', () => {
  const cfg = createDefaultCompanyTemplateConfig('emp_ac_montelec');

  const checklist30 = cfg.templates.find((t) => t.serviceType === 'checklist_cortinas_ac');
  assert.ok(checklist30);
  assert.equal(checklist30.items.length, 30);
  assert.equal(checklist30.requirePhotoPerItem, true);
  assert.ok(checklist30.items.every((i) => i.isCore && i.requirePhoto && i.procedureHint));
  assert.equal(toggleChecklistItemActive(cfg, 'checklist_cortinas_ac', checklist30.items[0].id).ok, false);

  const doors13 = cfg.templates.find((t) => t.serviceType === 'puertas_emergencia');
  assert.ok(doors13);
  assert.equal(doors13.items.length, 13);
  assert.equal(doors13.requirePhotoPerItem, true);
  assert.ok(doors13.items.every((i) => i.isCore && i.requirePhoto && i.responseMode === 'si_no_brm'));
  assert.equal(toggleChecklistItemActive(cfg, 'puertas_emergencia', doors13.items[0].id).ok, false);
});

