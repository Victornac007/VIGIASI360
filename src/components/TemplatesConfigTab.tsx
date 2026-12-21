import React, { useMemo, useState } from 'react';
import {
  Camera,
  Check,
  FileText,
  Lock,
  Plus,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import type {
  CompanyTemplateConfig,
  CustomOtField,
  ServiceType,
  SiteLocation,
} from '../types/logistics';
import {
  addChecklistItem,
  addCustomOperationCategory,
  addCustomOtField,
  ASSET_CATEGORY_OPTIONS,
  formatOtFolio,
  removeChecklistItem,
  removeCustomOperationCategory,
  removeCustomOtField,
  SERVICE_TYPE_LABELS,
  toggleChecklistItemActive,
} from '../utils/montelecConfigEngine';

interface TemplatesConfigTabProps {
  companyName: string;
  templateConfig: CompanyTemplateConfig;
  sites: SiteLocation[];
  onUpdateTemplateConfig: (nextConfig: CompanyTemplateConfig, summary: string) => void;
  onNotice: (message: string) => void;
}

const SERVICE_TYPES: ServiceType[] = [
  'preventiva_cortinas',
  'checklist_cortinas_ac',
  'puertas_emergencia',
  'emergencia',
  'trabajo_correctivo',
  'instalacion_nueva',
  'ingenieria_electrica',
  'obras_civiles',
];

export const TemplatesConfigTab: React.FC<TemplatesConfigTabProps> = ({
  companyName,
  templateConfig,
  sites,
  onUpdateTemplateConfig,
  onNotice,
}) => {
  const [selectedService, setSelectedService] = useState<ServiceType>('preventiva_cortinas');

  // Add checklist item form
  const [newItemLabel, setNewItemLabel] = useState('');
  const [newItemPhoto, setNewItemPhoto] = useState(true);
  const [itemError, setItemError] = useState<string | null>(null);

  // Folio editor
  const [folioDraft, setFolioDraft] = useState(String(templateConfig.nextOtFolio));

  // Add custom OT field form
  const [fieldLabel, setFieldLabel] = useState('');
  const [fieldType, setFieldType] = useState<CustomOtField['type']>('text');
  const [fieldRequired, setFieldRequired] = useState(false);
  const [fieldSiteId, setFieldSiteId] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);

  // Add custom operation category form
  const [newOperationLabel, setNewOperationLabel] = useState('');
  const [operationError, setOperationError] = useState<string | null>(null);

  const siteMap = useMemo(() => new Map(sites.map((s) => [s.id, s.name])), [sites]);
  const customCategories = templateConfig.customCategories ?? [];

  const activeTemplate = useMemo(
    () =>
      templateConfig.templates.find((t) => t.serviceType === selectedService) ??
      templateConfig.templates[0],
    [templateConfig.templates, selectedService]
  );

  const handlePhotoModeChange = (photoMode: 'foto_por_item' | 'antes_durante_despues') => {
    const next: CompanyTemplateConfig = {
      ...templateConfig,
      updatedAt: new Date().toISOString(),
      templates: templateConfig.templates.map((t) =>
        t.serviceType === selectedService
          ? {
              ...t,
              photoMode,
              requirePhotoPerItem: photoMode === 'foto_por_item',
            }
          : t
      ),
    };
    onUpdateTemplateConfig(
      next,
      `Modo fotográfico de ${SERVICE_TYPE_LABELS[selectedService]} actualizado a ${
        photoMode === 'foto_por_item' ? 'foto obligatoria por cada ítem' : 'Antes / Durante / Después'
      }.`
    );
    onNotice('Modo de evidencia fotográfica actualizado.');
  };

  const handleAddChecklistItem = (e: React.FormEvent) => {
    e.preventDefault();
    setItemError(null);
    const res = addChecklistItem(templateConfig, selectedService, newItemLabel, newItemPhoto);
    if (!res.ok) {
      setItemError(res.reason ?? 'No se pudo agregar el ítem.');
      return;
    }
    onUpdateTemplateConfig(
      res.config,
      `Ítem "${newItemLabel.trim()}" añadido a ${SERVICE_TYPE_LABELS[selectedService]}.`
    );
    setNewItemLabel('');
    onNotice(`Ítem "${newItemLabel.trim()}" agregado a la plantilla.`);
  };

  const handleToggleItem = (itemId: string) => {
    const res = toggleChecklistItemActive(templateConfig, selectedService, itemId);
    if (!res.ok) {
      onNotice(res.reason ?? 'No se pudo cambiar el estado del ítem.');
      return;
    }
    onUpdateTemplateConfig(
      res.config,
      `Estado de ítem actualizado en ${SERVICE_TYPE_LABELS[selectedService]}.`
    );
  };

  const handleRemoveItem = (itemId: string, label: string) => {
    const res = removeChecklistItem(templateConfig, selectedService, itemId);
    if (!res.ok) {
      onNotice(res.reason ?? 'Los ítems obligatorios base no pueden eliminarse.');
      return;
    }
    onUpdateTemplateConfig(
      res.config,
      `Ítem personalizado "${label}" eliminado de ${SERVICE_TYPE_LABELS[selectedService]}.`
    );
    onNotice(`Ítem "${label}" eliminado.`);
  };

  const handleSaveFolio = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = Math.max(1, parseInt(folioDraft, 10) || templateConfig.nextOtFolio);
    const next: CompanyTemplateConfig = {
      ...templateConfig,
      nextOtFolio: parsed,
      updatedAt: new Date().toISOString(),
    };
    setFolioDraft(String(parsed));
    onUpdateTemplateConfig(next, `Próximo folio correlativo digital OT ajustado a N° ${formatOtFolio(parsed)}.`);
    onNotice(`Folio correlativo OT actualizado a N° ${formatOtFolio(parsed)}.`);
  };

  const handleToggleFlag = (
    key:
      | 'allowPhysicalFolioPhoto'
      | 'allowSecondClientSignature'
      | 'allowSkipPlanillaClientSignature',
    label: string
  ) => {
    const nextVal = !templateConfig[key];
    const next: CompanyTemplateConfig = {
      ...templateConfig,
      [key]: nextVal,
      updatedAt: new Date().toISOString(),
    };
    onUpdateTemplateConfig(next, `${label}: ${nextVal ? 'Activado' : 'Desactivado'}.`);
    onNotice(`${label} ${nextVal ? 'habilitado' : 'deshabilitado'}.`);
  };

  const handleAddOtField = (e: React.FormEvent) => {
    e.preventDefault();
    setFieldError(null);
    const res = addCustomOtField(templateConfig, {
      label: fieldLabel,
      type: fieldType,
      required: fieldRequired,
      siteId: fieldSiteId,
    });
    if (!res.ok) {
      setFieldError(res.reason ?? 'No se pudo agregar el campo.');
      return;
    }
    const scopeLabel = fieldSiteId ? (siteMap.get(fieldSiteId) ?? 'Sucursal') : 'Todas las sucursales';
    onUpdateTemplateConfig(
      res.config,
      `Campo OT "${fieldLabel.trim()}" añadido (${scopeLabel}).`
    );
    setFieldLabel('');
    setFieldRequired(false);
    onNotice(`Campo de OT "${fieldLabel.trim()}" agregado.`);
  };

  const handleRemoveOtField = (fieldId: string, label: string) => {
    const next = removeCustomOtField(templateConfig, fieldId);
    onUpdateTemplateConfig(next, `Campo personalizado OT "${label}" eliminado.`);
    onNotice(`Campo "${label}" eliminado.`);
  };

  const handleAddOperationCategory = (e: React.FormEvent) => {
    e.preventDefault();
    setOperationError(null);
    const res = addCustomOperationCategory(templateConfig, newOperationLabel);
    if (!res.ok) {
      setOperationError(res.reason ?? 'No se pudo añadir la operación.');
      return;
    }
    onUpdateTemplateConfig(
      res.config,
      `Operación / especialidad "${res.category}" añadida al catálogo de la empresa.`
    );
    setNewOperationLabel('');
    onNotice(`Operación "${res.category}" añadida y disponible en toda la plataforma.`);
  };

  const handleRemoveOperationCategory = (label: string) => {
    const next = removeCustomOperationCategory(templateConfig, label);
    onUpdateTemplateConfig(next, `Operación personalizada "${label}" eliminada.`);
    onNotice(`Operación "${label}" eliminada.`);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h2 className="text-base font-bold text-slate-900">
          Plantillas técnicas, folio digital OT y campos por local · {companyName}
        </h2>
        <p className="text-xs text-slate-500 mt-0.5">
          Configura los puntos de inspección por tipo de servicio (los 22 puntos base de cortinas están protegidos) y los campos adicionales de la Orden de Trabajo digital.
        </p>
      </div>

      {/* SECTION 1: SERVICE CHECKLIST TEMPLATES */}
      <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-4 sm:px-5 py-4 border-b border-slate-200 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-blue-700 shrink-0" aria-hidden="true" />
              <h3 className="text-sm font-bold text-slate-900">
                Plantillas de inspección por tipo de servicio
              </h3>
            </div>
            {activeTemplate && (
              <span className="text-xs font-mono tabular-nums text-slate-500">
                {activeTemplate.items.filter((i) => i.active).length} activos de{' '}
                {activeTemplate.items.length} puntos
              </span>
            )}
          </div>

          {/* Segmented Service Type Switcher */}
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl overflow-x-auto">
            {SERVICE_TYPES.map((st) => {
              const active = selectedService === st;
              const tpl = templateConfig.templates.find((t) => t.serviceType === st);
              return (
                <button
                  key={st}
                  type="button"
                  onClick={() => {
                    setSelectedService(st);
                    setItemError(null);
                  }}
                  className={`min-h-[38px] px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                    active
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <span>{SERVICE_TYPE_LABELS[st]}</span>
                  <span className="font-mono tabular-nums text-xs text-slate-500">
                    {tpl?.items.length ?? 0}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {activeTemplate && (
          <div className="p-4 sm:p-5 space-y-4">
            {/* Photo Requirement Mode Bar */}
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <Camera className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <p className="text-xs font-bold text-slate-900">
                    Exigencia de evidencia fotográfica en terreno
                  </p>
                  <p className="text-xs text-slate-500">
                    {activeTemplate.photoMode === 'foto_por_item'
                      ? 'Obliga al técnico a adjuntar foto en cada punto para armar el collage del informe.'
                      : 'Solicita secuencia fotográfica general de Antes, Durante y Después del trabajo.'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1 p-1 bg-white border border-slate-200 rounded-xl shrink-0">
                <button
                  type="button"
                  onClick={() => handlePhotoModeChange('foto_por_item')}
                  className={`min-h-[34px] px-2.5 py-1 text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer ${
                    activeTemplate.photoMode === 'foto_por_item'
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Foto por cada ítem
                </button>
                <button
                  type="button"
                  onClick={() => handlePhotoModeChange('antes_durante_despues')}
                  className={`min-h-[34px] px-2.5 py-1 text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer ${
                    activeTemplate.photoMode === 'antes_durante_despues'
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Antes / Durante / Después
                </button>
              </div>
            </div>

            {/* Add Custom Checklist Item Form */}
            <form
              onSubmit={handleAddChecklistItem}
              className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5"
            >
              <input
                type="text"
                value={newItemLabel}
                onChange={(e) => setNewItemLabel(e.target.value)}
                placeholder="Agregar ítem personalizado a esta plantilla (ej. Revisión sensor fotocelda peatonal)"
                aria-label="Nombre del nuevo ítem de inspección"
                className="flex-1 min-h-[42px] px-3.5 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
              <label className="inline-flex items-center gap-2 px-3 min-h-[42px] bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-700 whitespace-nowrap cursor-pointer">
                <input
                  type="checkbox"
                  checked={newItemPhoto}
                  onChange={(e) => setNewItemPhoto(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-blue-700"
                />
                <span>Foto obligatoria</span>
              </label>
              <button
                type="submit"
                className="min-h-[42px] px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                Agregar ítem
              </button>
            </form>

            {itemError && (
              <p role="alert" className="text-xs text-red-700">
                {itemError}
              </p>
            )}

            {/* Numbered Checklist Items Table/List */}
            <div className="border border-slate-200 rounded-xl divide-y divide-slate-100">
              {activeTemplate.items.map((item, idx) => {
                const lockedPreventiveCore =
                  item.isCore &&
                  (selectedService === 'preventiva_cortinas' ||
                    selectedService === 'checklist_cortinas_ac' ||
                    selectedService === 'puertas_emergencia');

                return (
                  <div
                    key={item.id}
                    className={`px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs ${
                      !item.active ? 'bg-slate-50/70 opacity-65' : ''
                    }`}
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <span className="font-mono tabular-nums text-xs font-semibold text-slate-400 w-6 shrink-0 pt-0.5">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <div className="min-w-0">
                        <p className="font-medium text-slate-900">{item.label}</p>
                        <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500 mt-0.5">
                          {item.isCore ? (
                            <span className="inline-flex items-center gap-1 font-medium text-slate-700">
                              <Lock className="w-3 h-3 text-slate-500" aria-hidden="true" />
                              Obligatorio base
                            </span>
                          ) : (
                            <span className="font-medium text-blue-700">Personalizado</span>
                          )}
                          <span aria-hidden="true">·</span>
                          <span>
                            {item.requirePhoto ? 'Foto requerida' : 'Foto opcional'}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>Estados: OK / R / X / N/A</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 pl-8 sm:pl-0">
                      {!lockedPreventiveCore && (
                        <button
                          type="button"
                          onClick={() => handleToggleItem(item.id)}
                          className={`min-h-[34px] px-2.5 py-1 rounded-lg border text-xs font-medium whitespace-nowrap cursor-pointer ${
                            item.active
                              ? 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                              : 'bg-slate-900 border-slate-900 text-white'
                          }`}
                        >
                          {item.active ? 'Desactivar' : 'Activar'}
                        </button>
                      )}
                      {!item.isCore && (
                        <button
                          type="button"
                          onClick={() => handleRemoveItem(item.id, item.label)}
                          aria-label={`Eliminar ítem ${item.label}`}
                          className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg border border-red-200 text-red-700 hover:bg-red-50 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* SECTION 2: DIGITAL OT FOLIO, TRANSITION & CUSTOM OT FIELDS */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Folio & Signatures Policy Card */}
        <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
          <div className="flex items-center gap-2">
            <FileText className="w-4 h-4 text-blue-700" aria-hidden="true" />
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Folio correlativo OT digital y firmas en terreno
              </h3>
              <p className="text-xs text-slate-500">
                Reemplaza el talonario físico con numeración automática y foto de respaldo durante la transición.
              </p>
            </div>
          </div>

          <form
            onSubmit={handleSaveFolio}
            className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-end justify-between gap-3"
          >
            <label className="block space-y-1 text-xs font-medium text-slate-700 flex-1">
              <span>Próximo N° de folio OT digital</span>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={1}
                  max={999999}
                  value={folioDraft}
                  onChange={(e) => setFolioDraft(e.target.value)}
                  className="w-36 min-h-[40px] px-3 py-1.5 bg-white border border-slate-200 rounded-xl font-mono text-sm font-bold text-slate-900 tabular-nums"
                />
                <span className="text-xs font-mono text-slate-600 whitespace-nowrap">
                  Vista previa: <strong className="text-slate-900">N° {formatOtFolio(Number(folioDraft) || templateConfig.nextOtFolio)}</strong>
                </span>
              </div>
            </label>
            <button
              type="submit"
              className="min-h-[40px] px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" aria-hidden="true" />
              Aplicar folio
            </button>
          </form>

          <div className="space-y-2.5 text-xs">
            <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 cursor-pointer hover:bg-slate-50/70">
              <input
                type="checkbox"
                checked={templateConfig.allowPhysicalFolioPhoto}
                onChange={() =>
                  handleToggleFlag(
                    'allowPhysicalFolioPhoto',
                    'Evidencia fotográfica de folio físico (transición)'
                  )
                }
                className="mt-0.5 w-4 h-4 rounded border-slate-300 text-blue-700"
              />
              <span>
                <strong className="block text-slate-900">
                  Permitir foto de folio físico en transición
                </strong>
                <span className="text-slate-500">
                  Habilita un campo fotográfico opcional para respaldar talonarios de papel mientras se migra 100% a digital.
                </span>
              </span>
            </label>

            <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 cursor-pointer hover:bg-slate-50/70">
              <input
                type="checkbox"
                checked={templateConfig.allowSecondClientSignature}
                onChange={() =>
                  handleToggleFlag(
                    'allowSecondClientSignature',
                    'Segunda firma de cliente en recepción conforme'
                  )
                }
                className="mt-0.5 w-4 h-4 rounded border-slate-300 text-blue-700"
              />
              <span>
                <strong className="block text-slate-900">
                  Habilitar 2da firma de recepción del cliente
                </strong>
                <span className="text-slate-500">
                  Permite registrar firma adicional (ej. Encargado de Mantención + Jefe de Ventas o Jefe de Local).
                </span>
              </span>
            </label>

            <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 cursor-pointer hover:bg-slate-50/70">
              <input
                type="checkbox"
                checked={templateConfig.allowSkipPlanillaClientSignature}
                onChange={() =>
                  handleToggleFlag(
                    'allowSkipPlanillaClientSignature',
                    'Permitir omitir firma del cliente en planilla'
                  )
                }
                className="mt-0.5 w-4 h-4 rounded border-slate-300 text-blue-700"
              />
              <span>
                <strong className="block text-slate-900">
                  Permitir cierre de planilla sin firma del cliente (ej. horario nocturno)
                </strong>
                <span className="text-slate-500">
                  Deja constancia en la planilla cuando el encargado no está disponible al término del trabajo.
                </span>
              </span>
            </label>
          </div>
        </section>

        {/* Custom OT Fields (Global or per Branch) */}
        <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Campos adicionales de Orden de Trabajo (OT)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              El campo en desuso &quot;CO / Reporte / Mail&quot; ya fue retirado. Añade aquí campos extra globales o exclusivos de una sucursal.
            </p>
          </div>

          <form onSubmit={handleAddOtField} className="space-y-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="block space-y-1 text-xs font-medium text-slate-700 sm:col-span-2">
                <span>Nombre del campo OT *</span>
                <input
                  type="text"
                  value={fieldLabel}
                  onChange={(e) => setFieldLabel(e.target.value)}
                  placeholder="Ej. N° Permiso Mall / Ticket Zonal"
                  className="w-full min-h-[40px] px-3 py-1.5 bg-white border border-slate-200 rounded-xl text-xs text-slate-900"
                />
              </label>

              <label className="block space-y-1 text-xs font-medium text-slate-700">
                <span>Tipo de dato</span>
                <select
                  value={fieldType}
                  onChange={(e) => setFieldType(e.target.value as CustomOtField['type'])}
                  className="w-full min-h-[40px] px-3 py-1.5 bg-white border border-slate-200 rounded-xl text-xs text-slate-900"
                >
                  <option value="text">Texto libre</option>
                  <option value="number">Numérico</option>
                  <option value="select">Lista desplegable</option>
                </select>
              </label>

              <label className="block space-y-1 text-xs font-medium text-slate-700">
                <span>Alcance (sucursal)</span>
                <select
                  value={fieldSiteId}
                  onChange={(e) => setFieldSiteId(e.target.value)}
                  className="w-full min-h-[40px] px-3 py-1.5 bg-white border border-slate-200 rounded-xl text-xs text-slate-900"
                >
                  <option value="">Todas las sucursales (Global)</option>
                  {sites.map((s) => (
                    <option key={s.id} value={s.id}>
                      Solo {s.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={fieldRequired}
                  onChange={(e) => setFieldRequired(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-blue-700"
                />
                <span>Campo obligatorio al cerrar OT</span>
              </label>
              <button
                type="submit"
                className="min-h-[38px] px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                Agregar campo OT
              </button>
            </div>

            {fieldError && (
              <p role="alert" className="text-xs text-red-700">
                {fieldError}
              </p>
            )}
          </form>

          {templateConfig.customOtFields.length === 0 ? (
            <p className="text-xs text-slate-500 text-center py-4">
              Sin campos adicionales configurados.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl">
              {templateConfig.customOtFields.map((field) => (
                <div
                  key={field.id}
                  className="px-3.5 py-3 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900">{field.label}</p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {field.type === 'text'
                        ? 'Texto'
                        : field.type === 'number'
                        ? 'Numérico'
                        : 'Selección'}{' '}
                      · {field.required ? 'Obligatorio' : 'Opcional'} ·{' '}
                      {field.siteId ? (siteMap.get(field.siteId) ?? 'Sucursal') : 'Global'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveOtField(field.id, field.label)}
                    aria-label={`Eliminar campo OT ${field.label}`}
                    className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg border border-red-200 text-red-700 hover:bg-red-50 shrink-0 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* SECTION 4: COMPANY OPERATIONS & SPECIALTIES CATALOG */}
      <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Operaciones y Especialidades que realiza {companyName}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Estas opciones aparecen al crear órdenes de trabajo, actividades del Cuadro de Mando, activos QR, cuadrillas y repuestos.
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-600 shrink-0">
            {ASSET_CATEGORY_OPTIONS.length + customCategories.length} operaciones activas
          </span>
        </div>

        <form
          onSubmit={handleAddOperationCategory}
          className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2.5"
        >
          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <input
              type="text"
              value={newOperationLabel}
              onChange={(e) => setNewOperationLabel(e.target.value)}
              placeholder="Añadir nueva operación o especialidad (ej. Portones Automáticos, Gasfitería Mayor)..."
              maxLength={60}
              className="flex-1 min-h-[40px] px-3 py-1.5 bg-white border border-slate-200 rounded-xl text-xs text-slate-900"
            />
            <button
              type="submit"
              className="min-h-[40px] px-4 py-1.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              Añadir operación
            </button>
          </div>
          {operationError && (
            <p role="alert" className="text-xs text-red-700">
              {operationError}
            </p>
          )}
        </form>

        <div className="space-y-3">
          {customCategories.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-xs font-bold uppercase tracking-wider text-blue-800">
                Añadidas por administración ({customCategories.length})
              </p>
              <div className="flex flex-wrap gap-2">
                {customCategories.map((cat) => (
                  <span
                    key={cat}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-50 border border-blue-200 text-xs font-semibold text-blue-950"
                  >
                    <span>{cat}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveOperationCategory(cat)}
                      aria-label={`Eliminar operación ${cat}`}
                      className="p-0.5 rounded text-blue-700 hover:text-red-700 hover:bg-white cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </span>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Catálogo base de operaciones ({ASSET_CATEGORY_OPTIONS.length})
            </p>
            <div className="flex flex-wrap gap-1.5">
              {ASSET_CATEGORY_OPTIONS.map((cat) => (
                <span
                  key={cat}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-200 text-xs text-slate-800"
                >
                  <Check className="w-3 h-3 text-emerald-700 shrink-0" aria-hidden="true" />
                  <span>{cat}</span>
                </span>
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
