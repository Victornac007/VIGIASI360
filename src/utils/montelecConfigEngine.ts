import type {
  AssetCategory,
  ChecklistTemplateItem,
  ClientAccount,
  CompanyTemplateConfig,
  CrewTeam,
  CurtainTechnicalSpecs,
  CustomOtField,
  ServiceChecklistTemplate,
  ServiceType,
  SiteLocation,
  UserProfile,
  WorkOrder,
} from '../types/logistics';

export const ASSET_CATEGORY_OPTIONS: readonly AssetCategory[] = [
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
  'Sistema Eléctrico',
  'Iluminación',
  'Puerta de Seguridad',
  'Aire Acondicionado',
] as const;

function normalizeCategoryKey(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

export function getAllOperationCategories(
  customCategories: readonly string[] = [],
  current?: AssetCategory
): AssetCategory[] {
  const seen = new Set<string>();
  const result: AssetCategory[] = [];

  const pushUnique = (item?: string | null) => {
    const clean = (item ?? '').trim();
    if (!clean) return;
    const key = normalizeCategoryKey(clean);
    if (seen.has(key)) return;
    seen.add(key);
    result.push(clean as AssetCategory);
  };

  for (const base of ASSET_CATEGORY_OPTIONS) pushUnique(base);
  for (const custom of customCategories) pushUnique(custom);
  if (current) pushUnique(current);

  return result;
}

export function getAssetCategorySelectOptions(
  current?: AssetCategory,
  customCategories: readonly string[] = []
): AssetCategory[] {
  return getAllOperationCategories(customCategories, current);
}

export function resolveCategoryPhotoKey(
  category?: string
): 'emergencyDoor' | 'metalShutter' | 'electricalPanel' | 'hvacUnit' {
  const key = normalizeCategoryKey(category ?? '');
  if (key.includes('aire') || key.includes('hvac') || key.includes('clima')) {
    return 'hvacUnit';
  }
  if (
    key.includes('electric') ||
    key.includes('circuito') ||
    key.includes('tendido') ||
    key.includes('tablero') ||
    key.includes('iluminacion')
  ) {
    return 'electricalPanel';
  }
  if (key.includes('puerta') || key.includes('mampara')) {
    return 'emergencyDoor';
  }
  return 'metalShutter';
}

export const SERVICE_TYPE_LABELS: Record<ServiceType, string> = {
  preventiva_cortinas: 'Mantención Preventiva',
  checklist_cortinas_ac: 'Check List Cortinas Metálicas (30 pts)',
  puertas_emergencia: 'Puertas de Emergencia (13 pts)',
  emergencia: 'Emergencia',
  trabajo_correctivo: 'Trabajo Correctivo',
  instalacion_nueva: 'Instalación Nueva',
  ingenieria_electrica: 'Ingeniería Eléctrica',
  obras_civiles: 'Obras Civiles',
};

const VALID_SERVICE_TYPES: readonly ServiceType[] = [
  'preventiva_cortinas',
  'checklist_cortinas_ac',
  'puertas_emergencia',
  'emergencia',
  'trabajo_correctivo',
  'instalacion_nueva',
  'ingenieria_electrica',
  'obras_civiles',
];

/**
 * Normalizes legacy or unknown serviceType strings (such as pre-existing 'correctiva_emergencia')
 * into one of the current ServiceType values.
 */
export function normalizeServiceType(
  raw?: string | null,
  priority?: WorkOrder['priority']
): ServiceType {
  if (raw && (VALID_SERVICE_TYPES as readonly string[]).includes(raw)) {
    return raw as ServiceType;
  }
  if (raw === 'correctiva_emergencia') {
    return priority === 'Urgente' ? 'emergencia' : 'trabajo_correctivo';
  }
  return priority === 'Urgente' ? 'emergencia' : 'preventiva_cortinas';
}

export function getServiceTypeLabel(
  serviceType?: string | null,
  priority?: WorkOrder['priority']
): string {
  return SERVICE_TYPE_LABELS[normalizeServiceType(serviceType, priority)];
}

/**
 * 22 mandatory inspection points verbatim from AC MONTELEC's preventive curtain sheet.
 * Marked isCore: true so administrators can add/toggle custom items without deleting mandatory base points.
 */
export const CORE_CURTAIN_CHECKLIST_LABELS: readonly string[] = [
  'Lubricados elementos móviles',
  'Revisión y regulación de límites de carrera',
  'Desgaste de transmisión (engranajes manivela y eléctrica)',
  'Buen estado de caja reductora',
  'Buen estado de láminas',
  'Buen estado de topes',
  'Se lubrican guías laterales',
  'Buen estado de freno electromagnético',
  'Buen estado de botonera / llave inversora',
  'Buen estado de circuito eléctrico',
  'Buen estado de engranajes',
  'Buen estado de eje',
  'Buen estado de resortes',
  'Buen estado de pivote de seguridad',
  'Buen estado de cadenas',
  'Buen estado de sistema manual',
  'Buen estado de banderolas',
  'Buen estado de límite de carrera',
  'Buen estado de octógono / eje tubular',
  'Buen estado de zócalo',
  'Buen estado de rodamiento de eje',
  'Buen estado de pernos de sujeción',
] as const;

export const AC_MONTELEC_30PT_CHECKLIST_ITEMS: ReadonlyArray<{
  label: string;
  procedureHint: string;
}> = [
  { label: 'Inspección visual del estado general del Paño de la cortina metálica.', procedureHint: 'Verificación e Indicar' },
  { label: 'Medidas de la cortina (Ancho mm y Alto mm).', procedureHint: 'Verificación e Indicar' },
  { label: '¿La cortina metálica se encuentra funcionando correctamente, sin ruidos molestos o trabas?', procedureHint: 'SI / No' },
  { label: '¿Qué Sistema Motorizado posee la Cortina: Motor Central y/o Motor Lateral? ¿Qué capacidad tiene el motor?', procedureHint: 'Verificación e Indicar · Si / No' },
  { label: '¿El motor se encuentra en buen estado, funcionando correctamente? ¿Pivote de seguridad?', procedureHint: 'Si / No' },
  { label: '¿El Sistema de Eje que posee la cortina es: Eje Central (2", 3") o Lateral (Octogonal / Hexagonal)? ¿El eje se encuentra en buen estado? ¿Con o sin resorte?', procedureHint: 'Verificación e Indicar · Si / No' },
  { label: '¿La estructura de soporte de la cortina metálica se encuentra en buen estado? ¿Los soportes son hechizos y/o galvanizados?', procedureHint: 'SI / No' },
  { label: '¿Los tambores se encuentran en buen estado? ¿Los resortes se encuentran en buen estado?', procedureHint: 'SI / No' },
  { label: '¿Los ganchos se encuentran en buen estado? ¿Los ganchos son hechizos y/o zincados?', procedureHint: 'SI / No' },
  { label: '¿Los pilares se encuentran en buen estado? ¿Qué tipo de pilar posee y cuál es su medida?', procedureHint: 'SI / No' },
  { label: '¿Las guías se encuentran en buen estado? ¿Qué tipo de guías posee y cuál es su medida?', procedureHint: 'SI / No · Verificación e Indicar' },
  { label: '¿El Sistema de banderolas que posee la cortina es de 3" o 5"? ¿Las banderolas se encuentran en buen estado?', procedureHint: 'Verificación e Indicar · Si / No' },
  { label: 'Verificar el estado de los límites de carrera, ajustar si es necesario.', procedureHint: 'SI / No' },
  { label: 'Verificar el funcionamiento y estado de los destrabes manuales.', procedureHint: 'Verificación e Indicar' },
  { label: 'Verificar el estado y funcionamiento de los controles remotos.', procedureHint: 'Verificación e Indicar' },
  { label: '¿La cortina cuenta con central? ¿Qué tipo de central se encuentra instalada?', procedureHint: 'SI / No · Verificación e Indicar' },
  { label: '¿La central se encuentra en buen estado funcionando correctamente?', procedureHint: 'SI / No' },
  { label: 'Verificar el estado de los cables y sistema eléctrico de la cortina.', procedureHint: 'Verificación e Indicar' },
  { label: 'Reponer y reparar los cables en mal estado, con el fin de evitar cortes.', procedureHint: 'SI / No' },
  { label: 'Realizar limpieza de la cortina (paño) y todos sus sistemas.', procedureHint: 'SI / No' },
  { label: 'Engrasar y lubricar todos los elementos móviles (eje, resortes, motor, etc.) y las guías.', procedureHint: 'SI / No' },
  { label: 'Alineación y calibración de las láminas.', procedureHint: 'SI / No' },
  { label: 'Ajuste y reapriete de los pernos de sujeción, tornillos y piezas necesarias, al igual que el afianzamiento de elementos sueltos.', procedureHint: 'SI / No' },
  { label: '¿Las aldabas se encuentran bien alineadas y permiten poner los candados con facilidad?', procedureHint: 'SI / No' },
  { label: '¿Los candados de seguridad de guías se encuentran bien alineados y permiten ser colocados con facilidad?', procedureHint: 'SI / No' },
  { label: '¿Los candados de seguridad de piso se encuentran bien alineados y permiten ser colocados con facilidad?', procedureHint: 'SI / No' },
  { label: '¿Las cortinas cuentan con registro de acceso?', procedureHint: 'SI / No' },
  { label: '¿La cortina cuenta con UPS? ¿La UPS se encuentra funcionando correctamente?', procedureHint: 'SI / No · Verificación e Indicar' },
  { label: '¿Se realizó el retiro de todos los residuos, desechos y materiales generados por el mantenimiento?', procedureHint: 'SI / No' },
  { label: '¿Se realizó adecuadamente la disposición final de los residuos generados?', procedureHint: 'SI / No' },
] as const;

export const CENCO_EMERGENCY_DOOR_13PT_LABELS: readonly string[] = [
  'Revisión y lubricación de barra antipánico.',
  'Revisión de cerradura de manilla externa.',
  'Lubricación de barra seguro externa de barra antipánico.',
  'Marco de puerta.',
  'Revisión y lubricación de pomeles.',
  'Revisión y lubricación de bisagra.',
  'Revisión y ajuste de brazo hidráulico.',
  'Revisión y ajuste de quicios.',
  'Apriete de soporte plásticos de barras antipánico.',
  'Reapriete y lubricación de cerradura.',
  'Revisión de burlete.',
  'Presenta activación de alarma.',
  'Presenta manilla de sujeción.',
] as const;

export function createDefaultCompanyTemplateConfig(
  companyId: string,
  nowIso: string = '2026-12-03T08:30:00Z'
): CompanyTemplateConfig {
  const isMontelec = companyId === 'emp_ac_montelec';

  const preventiveItems: ChecklistTemplateItem[] = CORE_CURTAIN_CHECKLIST_LABELS.map(
    (label, index) => ({
      id: `core-curtain-${String(index + 1).padStart(2, '0')}`,
      label,
      isCore: true,
      active: true,
      requirePhoto: true,
      order: index + 1,
    })
  );

  const acCurtain30Items: ChecklistTemplateItem[] = AC_MONTELEC_30PT_CHECKLIST_ITEMS.map(
    (entry, index) => ({
      id: `acm-chk30-${String(index + 1).padStart(2, '0')}`,
      label: entry.label,
      procedureHint: entry.procedureHint,
      groupLabel: 'Cortinas Metálicas',
      responseMode: 'status4',
      isCore: true,
      active: true,
      requirePhoto: true,
      order: index + 1,
    })
  );

  const emergencyDoor13Items: ChecklistTemplateItem[] = CENCO_EMERGENCY_DOOR_13PT_LABELS.map(
    (label, index) => ({
      id: `cenco-door-${String(index + 1).padStart(2, '0')}`,
      label,
      procedureHint: 'SI / NO · BIEN / REGULAR / MALO',
      groupLabel: 'Puerta de Emergencia',
      responseMode: 'si_no_brm',
      isCore: true,
      active: true,
      requirePhoto: true,
      order: index + 1,
    })
  );

  const templates: ServiceChecklistTemplate[] = [
    {
      serviceType: 'preventiva_cortinas',
      name: 'Planilla Mantención Preventiva Cortinas Metálicas (22 Puntos)',
      photoMode: 'foto_por_item',
      requirePhotoPerItem: true,
      items: preventiveItems,
    },
    {
      serviceType: 'checklist_cortinas_ac',
      name: 'Check List de Inspección y Mantención — Cortinas Metálicas AC Montelec (30 Puntos)',
      photoMode: 'foto_por_item',
      requirePhotoPerItem: true,
      items: acCurtain30Items,
    },
    {
      serviceType: 'puertas_emergencia',
      name: 'Planilla de Mantención Puertas de Emergencia — Grupo Cenco (13 Puntos)',
      photoMode: 'foto_por_item',
      requirePhotoPerItem: true,
      items: emergencyDoor13Items,
    },
    {
      serviceType: 'emergencia',
      name: 'Planilla Atención de Emergencia',
      photoMode: 'antes_durante_despues',
      requirePhotoPerItem: false,
      items: [
        {
          id: 'emg-01',
          label: 'Diagnóstico inmediato, control de riesgos y bloqueo eléctrico (LOTO)',
          isCore: true,
          active: true,
          requirePhoto: true,
          order: 1,
        },
        {
          id: 'emg-02',
          label: 'Contención / desbloqueo seguro de acceso o componente afectado',
          isCore: true,
          active: true,
          requirePhoto: true,
          order: 2,
        },
        {
          id: 'emg-03',
          label: 'Reparación de emergencia o habilitación provisoria operativa',
          isCore: true,
          active: true,
          requirePhoto: true,
          order: 3,
        },
        {
          id: 'emg-04',
          label: 'Pruebas de funcionamiento, cierre seguro y entrega a jefatura',
          isCore: true,
          active: true,
          requirePhoto: true,
          order: 4,
        },
      ],
    },
    {
      serviceType: 'trabajo_correctivo',
      name: 'Planilla Trabajo Correctivo y Reparaciones',
      photoMode: 'antes_durante_despues',
      requirePhotoPerItem: false,
      items: [
        {
          id: 'corr-01',
          label: 'Diagnóstico inicial y bloqueo eléctrico seguro (LOTO)',
          isCore: true,
          active: true,
          requirePhoto: true,
          order: 1,
        },
        {
          id: 'corr-02',
          label: 'Desmontaje de componente dañado o defectuoso',
          isCore: true,
          active: true,
          requirePhoto: true,
          order: 2,
        },
        {
          id: 'corr-03',
          label: 'Instalación de repuesto y regulación mecánica / eléctrica',
          isCore: true,
          active: true,
          requirePhoto: true,
          order: 3,
        },
        {
          id: 'corr-04',
          label: 'Pruebas de apertura, cierre y seguridad operativa',
          isCore: true,
          active: true,
          requirePhoto: true,
          order: 4,
        },
      ],
    },
    {
      serviceType: 'instalacion_nueva',
      name: 'Planilla Instalación y Habilitación Nueva (Cortinas / Puertas / Rampas)',
      photoMode: 'antes_durante_despues',
      requirePhotoPerItem: false,
      items: [
        {
          id: 'inst-01',
          label: 'Verificación de vano, medidas mm y anclajes estructurales',
          isCore: true,
          active: true,
          requirePhoto: true,
          order: 1,
        },
        {
          id: 'inst-02',
          label: 'Montaje de guías laterales, eje, resortes y paño de láminas',
          isCore: true,
          active: true,
          requirePhoto: true,
          order: 2,
        },
        {
          id: 'inst-03',
          label: 'Instalación de motor, botonera, límites de carrera y freno',
          isCore: true,
          active: true,
          requirePhoto: true,
          order: 3,
        },
        {
          id: 'inst-04',
          label: 'Entrega operativa y capacitación básica a encargado del local',
          isCore: true,
          active: true,
          requirePhoto: true,
          order: 4,
        },
      ],
    },
    {
      serviceType: 'ingenieria_electrica',
      name: 'Planilla Trabajos de Ingeniería Eléctrica',
      photoMode: 'antes_durante_despues',
      requirePhotoPerItem: false,
      items: [
        {
          id: 'elec-01',
          label: 'Verificación de protecciones, tablero y ausencia de tensión',
          isCore: true,
          active: true,
          requirePhoto: true,
          order: 1,
        },
        {
          id: 'elec-02',
          label: 'Medición de voltaje, corriente y continuidad de tierra',
          isCore: true,
          active: true,
          requirePhoto: true,
          order: 2,
        },
        {
          id: 'elec-03',
          label: 'Normalización de cableado, contactores y relés térmicos',
          isCore: true,
          active: true,
          requirePhoto: true,
          order: 3,
        },
        {
          id: 'elec-04',
          label: 'Prueba con carga nominal y rotulado de circuitos',
          isCore: true,
          active: true,
          requirePhoto: true,
          order: 4,
        },
      ],
    },
    {
      serviceType: 'obras_civiles',
      name: 'Planilla Obras Civiles y Terminaciones',
      photoMode: 'antes_durante_despues',
      requirePhotoPerItem: false,
      items: [
        {
          id: 'civil-01',
          label: 'Replanteo de área, señalización de seguridad y protección de entorno',
          isCore: true,
          active: true,
          requirePhoto: true,
          order: 1,
        },
        {
          id: 'civil-02',
          label: 'Preparación de superficie, picado, radier o estructura base',
          isCore: true,
          active: true,
          requirePhoto: true,
          order: 2,
        },
        {
          id: 'civil-03',
          label: 'Ejecución de obra civil, albañilería, sellado o anclaje estructural',
          isCore: true,
          active: true,
          requirePhoto: true,
          order: 3,
        },
        {
          id: 'civil-04',
          label: 'Terminaciones, limpieza de zona intervenida y entrega conforme',
          isCore: true,
          active: true,
          requirePhoto: true,
          order: 4,
        },
      ],
    },
  ];

  const customOtFields: CustomOtField[] = isMontelec
    ? [
        {
          id: 'cf-rdm',
          label: 'N° RDM / Solicitud Portal Mandante',
          type: 'text',
          required: false,
          siteId: '',
        },
        {
          id: 'cf-garita',
          label: 'Código Autorización Garita / Mall',
          type: 'text',
          required: false,
          siteId: '',
        },
      ]
    : [];

  return {
    nextOtFolio: isMontelec ? 9419 : 106,
    allowPhysicalFolioPhoto: true,
    allowSecondClientSignature: true,
    allowSkipPlanillaClientSignature: true,
    templates,
    customOtFields,
    customCategories: [],
    updatedAt: nowIso,
  };
}

export function mergeMissingDefaultTemplates(
  config: CompanyTemplateConfig,
  companyId: string
): CompanyTemplateConfig {
  const defaults = createDefaultCompanyTemplateConfig(companyId);
  const legacyCorrective = config.templates.find(
    (t) => (t.serviceType as string) === 'correctiva_emergencia'
  );
  const legacyCustomItems = legacyCorrective
    ? legacyCorrective.items.filter((item) => !item.isCore)
    : [];

  const cleanedTemplates = config.templates.filter((t) =>
    (VALID_SERVICE_TYPES as readonly string[]).includes(t.serviceType as string)
  );
  const existingTypes = new Set(cleanedTemplates.map((t) => t.serviceType));
  const missing = defaults.templates
    .filter((t) => !existingTypes.has(t.serviceType))
    .map((tpl) => {
      if (tpl.serviceType === 'trabajo_correctivo' && legacyCustomItems.length > 0) {
        const baseOrder = tpl.items.reduce((m, i) => Math.max(m, i.order), 0);
        return {
          ...tpl,
          items: [
            ...tpl.items,
            ...legacyCustomItems.map((ci, idx) => ({ ...ci, order: baseOrder + idx + 1 })),
          ],
        };
      }
      return tpl;
    });

  const hasCustomCategories = Array.isArray(config.customCategories);
  const hadLegacyTemplate = Boolean(legacyCorrective);
  if (missing.length === 0 && hasCustomCategories && !hadLegacyTemplate) return config;

  const combined = missing.length > 0 ? [...cleanedTemplates, ...missing] : cleanedTemplates;
  const orderMap = new Map(VALID_SERVICE_TYPES.map((st, idx) => [st, idx]));
  combined.sort(
    (a, b) => (orderMap.get(a.serviceType) ?? 99) - (orderMap.get(b.serviceType) ?? 99)
  );

  return {
    ...config,
    templates: combined,
    customCategories: hasCustomCategories ? config.customCategories : [],
  };
}

export function addCustomOperationCategory(
  config: CompanyTemplateConfig,
  rawLabel: string
): { ok: boolean; config: CompanyTemplateConfig; category?: string; reason?: string } {
  const cleanLabel = rawLabel.replace(/\s+/g, ' ').trim();
  if (cleanLabel.length < 3) {
    return {
      ok: false,
      config,
      reason: 'El nombre de la operación debe tener al menos 3 caracteres.',
    };
  }
  if (cleanLabel.length > 60) {
    return {
      ok: false,
      config,
      reason: 'El nombre de la operación no puede superar los 60 caracteres.',
    };
  }

  const existingCustom = Array.isArray(config.customCategories) ? config.customCategories : [];
  if (existingCustom.length >= 60) {
    return {
      ok: false,
      config,
      reason: 'Se alcanzó el máximo de 60 operaciones personalizadas para la empresa.',
    };
  }

  const targetKey = normalizeCategoryKey(cleanLabel);
  const allExisting = getAllOperationCategories(existingCustom);
  const duplicate = allExisting.some((item) => normalizeCategoryKey(item) === targetKey);
  if (duplicate) {
    return {
      ok: false,
      config,
      reason: `La operación "${cleanLabel}" ya existe en la lista de la empresa.`,
    };
  }

  return {
    ok: true,
    category: cleanLabel,
    config: {
      ...config,
      customCategories: [...existingCustom, cleanLabel],
      updatedAt: new Date().toISOString(),
    },
  };
}

export function removeCustomOperationCategory(
  config: CompanyTemplateConfig,
  categoryLabel: string
): CompanyTemplateConfig {
  const targetKey = normalizeCategoryKey(categoryLabel);
  const existingCustom = Array.isArray(config.customCategories) ? config.customCategories : [];
  return {
    ...config,
    customCategories: existingCustom.filter((item) => normalizeCategoryKey(item) !== targetKey),
    updatedAt: new Date().toISOString(),
  };
}

export function formatOtFolio(folioNumber: number): string {
  const safe = Math.max(1, Math.floor(Number.isFinite(folioNumber) ? folioNumber : 1));
  return String(safe).padStart(5, '0');
}

export function addChecklistItem(
  config: CompanyTemplateConfig,
  serviceType: ServiceType,
  label: string,
  requirePhoto: boolean
): { ok: boolean; config: CompanyTemplateConfig; reason?: string } {
  const cleanLabel = label.trim();
  if (cleanLabel.length < 3) {
    return {
      ok: false,
      config,
      reason: 'El nombre del ítem debe tener al menos 3 caracteres.',
    };
  }

  const targetTemplate = config.templates.find((t) => t.serviceType === serviceType);
  if (!targetTemplate) {
    return { ok: false, config, reason: 'Plantilla de servicio no encontrada.' };
  }

  const duplicate = targetTemplate.items.some(
    (item) => item.label.trim().toLowerCase() === cleanLabel.toLowerCase()
  );
  if (duplicate) {
    return {
      ok: false,
      config,
      reason: `Ya existe un ítem con el nombre "${cleanLabel}" en esta plantilla.`,
    };
  }

  const nextOrder =
    targetTemplate.items.reduce((max, item) => Math.max(max, item.order), 0) + 1;

  const newItem: ChecklistTemplateItem = {
    id: `custom-${serviceType.slice(0, 4)}-${Date.now()}-${nextOrder}`,
    label: cleanLabel,
    isCore: false,
    active: true,
    requirePhoto,
    order: nextOrder,
  };

  return {
    ok: true,
    config: {
      ...config,
      updatedAt: new Date().toISOString(),
      templates: config.templates.map((t) =>
        t.serviceType === serviceType ? { ...t, items: [...t.items, newItem] } : t
      ),
    },
  };
}

export function removeChecklistItem(
  config: CompanyTemplateConfig,
  serviceType: ServiceType,
  itemId: string
): { ok: boolean; config: CompanyTemplateConfig; reason?: string } {
  const targetTemplate = config.templates.find((t) => t.serviceType === serviceType);
  if (!targetTemplate) {
    return { ok: false, config, reason: 'Plantilla no encontrada.' };
  }

  const targetItem = targetTemplate.items.find((i) => i.id === itemId);
  if (!targetItem) {
    return { ok: false, config, reason: 'Ítem no encontrado.' };
  }

  if (targetItem.isCore) {
    return {
      ok: false,
      config,
      reason: 'Los ítems obligatorios base no pueden eliminarse para resguardar la norma técnica.',
    };
  }

  return {
    ok: true,
    config: {
      ...config,
      updatedAt: new Date().toISOString(),
      templates: config.templates.map((t) =>
        t.serviceType === serviceType
          ? { ...t, items: t.items.filter((i) => i.id !== itemId) }
          : t
      ),
    },
  };
}

export function toggleChecklistItemActive(
  config: CompanyTemplateConfig,
  serviceType: ServiceType,
  itemId: string
): { ok: boolean; config: CompanyTemplateConfig; reason?: string } {
  const targetTemplate = config.templates.find((t) => t.serviceType === serviceType);
  if (!targetTemplate) {
    return { ok: false, config, reason: 'Plantilla no encontrada.' };
  }
  const targetItem = targetTemplate.items.find((i) => i.id === itemId);
  if (!targetItem) {
    return { ok: false, config, reason: 'Ítem no encontrado.' };
  }
  if (
    targetItem.isCore &&
    (serviceType === 'preventiva_cortinas' ||
      serviceType === 'checklist_cortinas_ac' ||
      serviceType === 'puertas_emergencia')
  ) {
    return {
      ok: false,
      config,
      reason: 'Los puntos base oficiales de esta planilla son obligatorios y permanecen siempre activos.',
    };
  }

  return {
    ok: true,
    config: {
      ...config,
      updatedAt: new Date().toISOString(),
      templates: config.templates.map((t) =>
        t.serviceType === serviceType
          ? {
              ...t,
              items: t.items.map((i) => (i.id === itemId ? { ...i, active: !i.active } : i)),
            }
          : t
      ),
    },
  };
}

export function addCustomOtField(
  config: CompanyTemplateConfig,
  field: Omit<CustomOtField, 'id'>
): { ok: boolean; config: CompanyTemplateConfig; reason?: string } {
  const cleanLabel = field.label.trim();
  if (cleanLabel.length < 2) {
    return { ok: false, config, reason: 'Ingresa una etiqueta válida para el campo de OT.' };
  }

  const duplicate = config.customOtFields.some(
    (f) =>
      f.label.trim().toLowerCase() === cleanLabel.toLowerCase() &&
      (f.siteId ?? '') === (field.siteId ?? '')
  );
  if (duplicate) {
    return {
      ok: false,
      config,
      reason: `El campo "${cleanLabel}" ya existe para este alcance.`,
    };
  }

  const created: CustomOtField = {
    id: `cf-${Date.now()}-${config.customOtFields.length + 1}`,
    label: cleanLabel,
    type: field.type,
    required: field.required,
    siteId: field.siteId ?? '',
    options: field.options?.map((o) => o.trim()).filter(Boolean),
  };

  return {
    ok: true,
    config: {
      ...config,
      customOtFields: [...config.customOtFields, created],
      updatedAt: new Date().toISOString(),
    },
  };
}

export function removeCustomOtField(
  config: CompanyTemplateConfig,
  fieldId: string
): CompanyTemplateConfig {
  return {
    ...config,
    customOtFields: config.customOtFields.filter((f) => f.id !== fieldId),
    updatedAt: new Date().toISOString(),
  };
}

export function formatCurtainSpecsSummary(specs?: CurtainTechnicalSpecs): string {
  if (!specs) return '';
  const parts: string[] = [specs.operationMode];
  if (specs.widthMm && specs.heightMm) {
    parts.push(`${specs.widthMm} x ${specs.heightMm} mm`);
  }
  if (specs.motorType) {
    parts.push(
      specs.motorCapacityKg ? `${specs.motorType} ${specs.motorCapacityKg} kg` : specs.motorType
    );
  } else if (specs.motorCapacityKg) {
    parts.push(`Motor ${specs.motorCapacityKg} kg`);
  }
  if (specs.springCount && specs.springCount > 0) {
    parts.push(`${specs.springCount} resortes`);
  }
  if (specs.guideProfile) {
    parts.push(`Guía ${specs.guideProfile}`);
  }
  return parts.join(' · ');
}

/**
 * Formats a Chilean RUT or national ID cleanly (e.g. "184219034" -> "18.421.903-4").
 * Accepts empty string as optional.
 */
export function normalizeRut(raw: string): string {
  const cleaned = raw.replace(/[^0-9kK]/g, '').toUpperCase();
  if (cleaned.length < 2) return raw.trim();
  const body = cleaned.slice(0, -1);
  const dv = cleaned.slice(-1);
  const formattedBody = body.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${formattedBody}-${dv}`;
}

export interface AccessRosterTechnician {
  uid: string;
  displayName: string;
  rut: string;
  mutual: string;
  jobTitle: string;
  phone: string;
}

export interface AccessRosterDocument {
  companyName: string;
  clientName: string;
  siteName: string;
  siteCode: string;
  siteAddress: string;
  scheduledDate: string;
  scheduledWindow: string;
  workOrderCode: string;
  purchaseOrderNumber: string;
  serviceLabel: string;
  crewName: string;
  vehiclePlate: string;
  leadDaysRequired: number;
  daysUntilVisit: number;
  needsUrgentSend: boolean;
  technicians: AccessRosterTechnician[];
  missingRutCount: number;
  whatsappMessage: string;
  csvContent: string;
}

function daysBetweenIso(fromIso: string, toIso: string): number {
  const a = new Date(`${fromIso}T00:00:00Z`).getTime();
  const b = new Date(`${toIso}T00:00:00Z`).getTime();
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.round((b - a) / 86_400_000);
}

function escapeCsvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildAccessRosterDocument(params: {
  companyName: string;
  order: WorkOrder;
  site?: SiteLocation;
  client?: ClientAccount;
  crew?: CrewTeam;
  users: UserProfile[];
  referenceDateIso: string;
}): AccessRosterDocument {
  const { companyName, order, site, client, crew, users, referenceDateIso } = params;
  const userById = new Map(users.map((u) => [u.uid, u]));
  const userByName = new Map(users.map((u) => [u.displayName.trim().toLowerCase(), u]));

  const resolvedUids = new Set<string>();
  const technicians: AccessRosterTechnician[] = [];

  const candidateUids = [
    ...(order.assignedMemberUids ?? []),
    ...(crew?.memberUids ?? []),
  ];

  for (const uid of candidateUids) {
    if (resolvedUids.has(uid)) continue;
    const u = userById.get(uid);
    if (u) {
      resolvedUids.add(uid);
      technicians.push({
        uid: u.uid,
        displayName: u.displayName,
        rut: u.rut?.trim() || '',
        mutual: u.mutual?.trim() || '',
        jobTitle: u.jobTitle?.trim() || 'Técnico de Terreno',
        phone: u.phone?.trim() || crew?.phone || '',
      });
    }
  }

  // Fallback by crew member names if UIDs weren't linked
  if (technicians.length === 0 && crew) {
    for (const memberName of crew.members) {
      const matched = userByName.get(memberName.trim().toLowerCase());
      technicians.push({
        uid: matched?.uid ?? `name-${memberName}`,
        displayName: matched?.displayName ?? memberName,
        rut: matched?.rut?.trim() || '',
        mutual: matched?.mutual?.trim() || '',
        jobTitle: matched?.jobTitle?.trim() || 'Técnico de Terreno',
        phone: matched?.phone?.trim() || crew.phone || '',
      });
    }
  }

  const leadDaysRequired = site?.accessLeadDays ?? client?.accessLeadDays ?? 3;
  const daysUntilVisit = daysBetweenIso(referenceDateIso, order.scheduledDate);
  const needsUrgentSend =
    !order.accessRosterSentAt &&
    order.status !== 'Completada' &&
    daysUntilVisit <= leadDaysRequired;

  const clientName = client?.name ?? site?.name ?? 'Cliente Mandante';
  const siteName = site?.name ?? 'Sucursal por definir';
  const siteCode = site?.storeCode ?? site?.code ?? '';
  const siteAddress = site?.address ?? '';
  const serviceLabel = order.serviceType
    ? getServiceTypeLabel(order.serviceType, order.priority)
    : order.category;
  const scheduledWindow = order.permit?.scheduledWindow || order.scheduledTime;
  const crewName = crew?.name ?? 'Cuadrilla por asignar';
  const vehiclePlate = crew?.vehiclePlate ?? 'Sin vehículo asignado';
  const purchaseOrderNumber = order.purchaseOrderNumber?.trim() || 'Por confirmar';

  const techLines =
    technicians.length > 0
      ? technicians.map(
          (t, i) =>
            `${i + 1}. ${t.displayName} — RUT: ${t.rut || 'PENDIENTE'} (${t.jobTitle}${t.mutual ? ` · ${t.mutual}` : ''})`
        )
      : ['(Sin técnicos asignados aún)'];

  const whatsappMessage = [
    `NÓMINA DE ACCESO TÉCNICO — ${companyName.toUpperCase()}`,
    `Mandante: ${clientName}`,
    `Sucursal: ${siteName}${siteCode ? ` (${siteCode})` : ''}`,
    siteAddress ? `Dirección: ${siteAddress}` : null,
    `Fecha visita: ${order.scheduledDate} · Ventana: ${scheduledWindow}`,
    `Servicio: ${serviceLabel} · OT: ${order.code}${order.purchaseOrderNumber ? ` · OC: ${order.purchaseOrderNumber}` : ''}`,
    `Cuadrilla: ${crewName} · Patente vehículo: ${vehiclePlate}`,
    '',
    'Personal acreditado con Cédula de Identidad:',
    ...techLines,
    '',
    'Se solicita confirmar autorización de ingreso en portería / administración.',
  ]
    .filter((line): line is string => line !== null)
    .join('\n');

  const csvHeader = [
    'Empresa Contratista',
    'Cliente Mandante',
    'Sucursal',
    'Fecha Visita',
    'Ventana',
    'OT',
    'OC',
    'Patente Vehículo',
    'Nombre Técnico',
    'RUT / Carnet',
    'Mutualidad',
    'Cargo',
    'Teléfono',
  ];

  const csvRows = (technicians.length > 0
    ? technicians
    : [{ uid: 'empty', displayName: 'Sin asignar', rut: '', mutual: '', jobTitle: '', phone: '' }]
  ).map((t) =>
    [
      companyName,
      clientName,
      siteName,
      order.scheduledDate,
      scheduledWindow,
      order.code,
      purchaseOrderNumber,
      vehiclePlate,
      t.displayName,
      t.rut || 'PENDIENTE',
      t.mutual || '',
      t.jobTitle,
      t.phone,
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  const csvContent = [csvHeader.map(escapeCsvCell).join(','), ...csvRows].join('\n');

  return {
    companyName,
    clientName,
    siteName,
    siteCode,
    siteAddress,
    scheduledDate: order.scheduledDate,
    scheduledWindow,
    workOrderCode: order.code,
    purchaseOrderNumber,
    serviceLabel,
    crewName,
    vehiclePlate,
    leadDaysRequired,
    daysUntilVisit,
    needsUrgentSend,
    technicians,
    missingRutCount: technicians.filter((t) => !t.rut).length,
    whatsappMessage,
    csvContent,
  };
}
