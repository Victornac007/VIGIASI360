import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  FileCheck2,
  Filter,
  PlusCircle,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import type { ClientAccount, SiteLocation, WorkOrder, WorkOrderPriority, WorkPermit } from '../types/logistics';
import {
  evaluatePermitExpiration,
  renewWorkPermit,
  summarizePermits,
  COMMON_PERMIT_TYPES,
} from '../utils/permitManagementEngine';
import { REFERENCE_DATE_ISO } from '../data/seedData';

interface PermitsManagementModalProps {
  isOpen: boolean;
  onClose: () => void;
  workOrders: WorkOrder[];
  sites: SiteLocation[];
  clients: ClientAccount[];
  referenceDateIso?: string;
  onUpdateWorkOrder: (order: WorkOrder) => void;
  onSelectOrderToView?: (orderId: string) => void;
  onDownloadPermitPdf?: (order: WorkOrder) => void;
}

type PermitTabFilter = 'todos' | 'vencidos' | 'criticos' | 'pendientes' | 'vigentes';

export const PermitsManagementModal: React.FC<PermitsManagementModalProps> = ({
  isOpen,
  onClose,
  workOrders,
  sites,
  clients,
  referenceDateIso = REFERENCE_DATE_ISO,
  onUpdateWorkOrder,
  onSelectOrderToView,
  onDownloadPermitPdf,
}) => {
  const [activeFilter, setActiveFilter] = useState<PermitTabFilter>('todos');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedClientId, setSelectedClientId] = useState<string>('all');
  const [feedbackBanner, setFeedbackBanner] = useState<string | null>(null);

  // Renewal sub-modal state
  const [renewingOrderId, setRenewingOrderId] = useState<string | null>(null);
  const [renewDays, setRenewDays] = useState<number>(3);
  const [renewNotes, setRenewNotes] = useState<string>('');
  const [renewSupervisor, setRenewSupervisor] = useState<string>('');

  const siteMap = useMemo(() => new Map(sites.map((s) => [s.id, s])), [sites]);
  const clientMap = useMemo(() => new Map(clients.map((c) => [c.id, c])), [clients]);

  // Aggregate summary
  const summary = useMemo(
    () => summarizePermits(workOrders, referenceDateIso),
    [workOrders, referenceDateIso]
  );

  // Evaluated list of orders with permits
  const evaluatedOrders = useMemo(() => {
    return workOrders.map((order) => {
      const site = siteMap.get(order.siteId);
      const client = site?.clientId ? clientMap.get(site.clientId) : undefined;
      const evalRes = evaluatePermitExpiration(
        order.permit,
        {
          scheduledDate: order.scheduledDate,
          status: order.status,
          priority: order.priority,
        },
        referenceDateIso
      );
      return {
        order,
        site,
        client,
        evalRes,
      };
    });
  }, [workOrders, siteMap, clientMap, referenceDateIso]);

  // Filtered list
  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return evaluatedOrders.filter(({ order, site, client, evalRes }) => {
      if (selectedClientId !== 'all' && site?.clientId !== selectedClientId) {
        return false;
      }

      if (activeFilter === 'vencidos' && evalRes.status !== 'vencido') return false;
      if (
        activeFilter === 'criticos' &&
        evalRes.status !== 'vencido' &&
        evalRes.status !== 'vence_hoy' &&
        evalRes.status !== 'por_vencer_urgente'
      ) {
        return false;
      }
      if (activeFilter === 'pendientes' && evalRes.status !== 'pendiente_aprobacion') return false;
      if (activeFilter === 'vigentes' && evalRes.status !== 'vigente' && evalRes.status !== 'por_vencer_proximo') {
        return false;
      }

      if (!q) return true;
      return (
        order.code.toLowerCase().includes(q) ||
        (order.otFolio ?? '').toLowerCase().includes(q) ||
        order.title.toLowerCase().includes(q) ||
        order.permit.permitNumber.toLowerCase().includes(q) ||
        (order.permit.siteSupervisor ?? '').toLowerCase().includes(q) ||
        (site?.name ?? '').toLowerCase().includes(q) ||
        (site?.storeCode ?? '').toLowerCase().includes(q) ||
        (client?.name ?? '').toLowerCase().includes(q)
      );
    });
  }, [evaluatedOrders, activeFilter, selectedClientId, searchQuery]);

  if (!isOpen) return null;

  const handleEscalatePriority = (order: WorkOrder, targetPriority: WorkOrderPriority = 'Urgente') => {
    const updated: WorkOrder = {
      ...order,
      priority: targetPriority,
      description: order.description.includes('Prioridad elevada por riesgo de vencimiento de permiso')
        ? order.description
        : `${order.description}\n[ALERTA PERMISO]: Prioridad elevada a ${targetPriority} para ejecutar faena antes de la expiración del permiso de obra.`,
    };
    onUpdateWorkOrder(updated);
    setFeedbackBanner(`Prioridad de ${order.code} elevada a "${targetPriority}" exitosamente.`);
    setTimeout(() => setFeedbackBanner(null), 4000);
  };

  const handleEscalateAllAtRisk = () => {
    let count = 0;
    evaluatedOrders.forEach(({ order, evalRes }) => {
      if (evalRes.requiresPriorityEscalation && order.status !== 'Completada') {
        handleEscalatePriority(order, 'Urgente');
        count += 1;
      }
    });
    setFeedbackBanner(`Se elevaron ${count} órdenes afectadas a prioridad Urgente.`);
    setTimeout(() => setFeedbackBanner(null), 5000);
  };

  const handleOpenRenewModal = (order: WorkOrder) => {
    setRenewingOrderId(order.id);
    setRenewDays(3);
    setRenewNotes('');
    setRenewSupervisor(order.permit.siteSupervisor || '');
  };

  const handleConfirmRenewal = () => {
    if (!renewingOrderId) return;
    const item = evaluatedOrders.find((x) => x.order.id === renewingOrderId);
    if (!item) return;

    const renewedPermit = renewWorkPermit(
      {
        ...item.order.permit,
        siteSupervisor: renewSupervisor.trim() || item.order.permit.siteSupervisor,
      },
      renewDays,
      renewNotes.trim(),
      'Administración',
      referenceDateIso
    );

    const updatedOrder: WorkOrder = {
      ...item.order,
      permit: renewedPermit,
    };

    onUpdateWorkOrder(updatedOrder);
    setRenewingOrderId(null);
    setFeedbackBanner(
      `Permiso ${renewedPermit.permitNumber} renovado hasta ${renewedPermit.validUntil} (+${renewDays} días).`
    );
    setTimeout(() => setFeedbackBanner(null), 4500);
  };

  const handleQuickApprovePermit = (order: WorkOrder) => {
    const updatedPermit: WorkPermit = {
      ...order.permit,
      status: 'Aprobado',
      approvedAt: `${referenceDateIso} ${new Date().toTimeString().slice(0, 5)}`,
      validFrom: order.permit.validFrom || referenceDateIso,
      validUntil: order.permit.validUntil || referenceDateIso,
    };
    const updatedOrder: WorkOrder = {
      ...order,
      permit: updatedPermit,
    };
    onUpdateWorkOrder(updatedOrder);
    setFeedbackBanner(`Permiso ${order.permit.permitNumber} visado y aprobado.`);
    setTimeout(() => setFeedbackBanner(null), 3500);
  };

  const renewingItem = renewingOrderId
    ? evaluatedOrders.find((x) => x.order.id === renewingOrderId)
    : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="permits-modal-title"
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl max-h-[92vh] flex flex-col bg-white rounded-2xl sm:rounded-3xl shadow-2xl border border-slate-200 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 sm:px-6 bg-slate-900 text-white flex items-start justify-between gap-4 shrink-0">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="p-1.5 rounded-lg bg-blue-600/30 text-blue-300">
                <ShieldCheck className="w-5 h-5" aria-hidden="true" />
              </span>
              <h2 id="permits-modal-title" className="text-base sm:text-lg font-bold tracking-tight">
                Control y Gestión de Permisos de Obra
              </h2>
              <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-slate-800 text-slate-300">
                Fecha Ref: {referenceDateIso}
              </span>
            </div>
            <p className="text-xs text-slate-300">
              Monitoreo preventivo de vigencias, advertencia anticipada de vencimiento y priorización antes de que se conviertan en emergencias en terreno.
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar panel de permisos"
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white cursor-pointer transition-colors"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Feedback Alert */}
        {feedbackBanner && (
          <div className="bg-emerald-50 border-b border-emerald-200 px-5 py-2.5 text-xs font-semibold text-emerald-900 flex items-center gap-2 shrink-0">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
            <span>{feedbackBanner}</span>
          </div>
        )}

        {/* Proactive Risk Alert Banner */}
        {summary.atRiskCount > 0 && (
          <div className="bg-rose-50 border-b border-rose-200 px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
            <div className="flex items-start gap-2.5 text-xs text-rose-950">
              <AlertTriangle className="w-5 h-5 text-rose-700 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <strong className="font-bold text-rose-900">
                  {summary.expiredCount > 0
                    ? `¡Atención! ${summary.expiredCount} permiso${summary.expiredCount === 1 ? '' : 's'} vencido${summary.expiredCount === 1 ? '' : 's'} y ${summary.expiringSoonCount + summary.expiringTodayCount} por vencer.`
                    : `Hay ${summary.expiringSoonCount + summary.expiringTodayCount} permisos con vencimiento próximo (<48h).`}
                </strong>
                <p className="text-rose-800 text-[11px] leading-snug">
                  Las cuadrillas podrían ser rebotadas en garita si los permisos caducan antes de la faena.
                </p>
              </div>
            </div>

            {summary.needsPriorityCount > 0 && (
              <button
                type="button"
                onClick={handleEscalateAllAtRisk}
                className="min-h-[36px] px-3.5 py-1.5 bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold rounded-xl inline-flex items-center gap-1.5 shrink-0 shadow-xs cursor-pointer transition-colors"
              >
                <Zap className="w-3.5 h-3.5" aria-hidden="true" />
                Elevar {summary.needsPriorityCount} OTs a Urgente
              </button>
            )}
          </div>
        )}

        {/* KPI Cards / Tabs */}
        <div className="p-4 sm:p-5 border-b border-slate-100 bg-slate-50/70 shrink-0 space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 sm:gap-3">
            <button
              type="button"
              onClick={() => setActiveFilter('todos')}
              className={`p-3 rounded-xl border text-left cursor-pointer transition-all ${
                activeFilter === 'todos'
                  ? 'bg-white border-blue-600 shadow-sm ring-1 ring-blue-600'
                  : 'bg-white/80 border-slate-200 hover:bg-white'
              }`}
            >
              <span className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                Total Obras
              </span>
              <span className="text-lg font-mono font-bold text-slate-900">{summary.total}</span>
              <span className="block text-[10px] text-slate-500 mt-0.5">Todas las faenas</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveFilter('vencidos')}
              className={`p-3 rounded-xl border text-left cursor-pointer transition-all ${
                activeFilter === 'vencidos'
                  ? 'bg-rose-50 border-rose-600 shadow-sm ring-1 ring-rose-600'
                  : 'bg-white/80 border-slate-200 hover:bg-rose-50/50'
              }`}
            >
              <span className="block text-[11px] font-semibold text-rose-700 uppercase tracking-wider flex items-center gap-1">
                <ShieldAlert className="w-3 h-3" aria-hidden="true" />
                Vencidos
              </span>
              <span className="text-lg font-mono font-bold text-rose-800">{summary.expiredCount}</span>
              <span className="block text-[10px] text-rose-600 mt-0.5">Acceso bloqueado</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveFilter('criticos')}
              className={`p-3 rounded-xl border text-left cursor-pointer transition-all ${
                activeFilter === 'criticos'
                  ? 'bg-amber-50 border-amber-600 shadow-sm ring-1 ring-amber-600'
                  : 'bg-white/80 border-slate-200 hover:bg-amber-50/50'
              }`}
            >
              <span className="block text-[11px] font-semibold text-amber-800 uppercase tracking-wider flex items-center gap-1">
                <Clock className="w-3 h-3" aria-hidden="true" />
                Vence &lt; 48h
              </span>
              <span className="text-lg font-mono font-bold text-amber-900">
                {summary.expiringTodayCount + summary.expiringSoonCount}
              </span>
              <span className="block text-[10px] text-amber-700 mt-0.5">Riesgo inminente</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveFilter('pendientes')}
              className={`p-3 rounded-xl border text-left cursor-pointer transition-all ${
                activeFilter === 'pendientes'
                  ? 'bg-yellow-50 border-yellow-600 shadow-sm ring-1 ring-yellow-600'
                  : 'bg-white/80 border-slate-200 hover:bg-yellow-50/50'
              }`}
            >
              <span className="block text-[11px] font-semibold text-yellow-800 uppercase tracking-wider flex items-center gap-1">
                <AlertCircle className="w-3 h-3" aria-hidden="true" />
                Pend. Firma
              </span>
              <span className="text-lg font-mono font-bold text-yellow-900">
                {summary.pendingApprovalCount}
              </span>
              <span className="block text-[10px] text-yellow-700 mt-0.5">Por visar local</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveFilter('vigentes')}
              className={`p-3 rounded-xl border text-left cursor-pointer transition-all ${
                activeFilter === 'vigentes'
                  ? 'bg-emerald-50 border-emerald-600 shadow-sm ring-1 ring-emerald-600'
                  : 'bg-white/80 border-slate-200 hover:bg-emerald-50/50'
              }`}
            >
              <span className="block text-[11px] font-semibold text-emerald-700 uppercase tracking-wider flex items-center gap-1">
                <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                Vigentes
              </span>
              <span className="text-lg font-mono font-bold text-emerald-800">{summary.validCount}</span>
              <span className="block text-[10px] text-emerald-600 mt-0.5">En regla</span>
            </button>
          </div>

          {/* Search & Filters */}
          <div className="flex flex-col sm:flex-row items-center gap-2.5">
            <div className="relative flex-1 w-full">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar por OT, N° Permiso, local (ej. Easy Ochagavía), supervisor..."
                className="w-full min-h-[38px] pl-9 pr-3 text-xs bg-white border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="w-full sm:w-auto flex items-center gap-2">
              <Filter className="w-3.5 h-3.5 text-slate-400 shrink-0 hidden sm:block" />
              <select
                aria-label="Filtrar por Mandante"
                value={selectedClientId}
                onChange={(e) => setSelectedClientId(e.target.value)}
                className="w-full sm:w-auto min-h-[38px] px-3 text-xs bg-white border border-slate-200 rounded-xl text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="all">Todos los mandantes</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.code})
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Order Permits List */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 divide-y divide-slate-100 space-y-3">
          {filteredOrders.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <ShieldCheck className="w-8 h-8 text-slate-300 mx-auto" aria-hidden="true" />
              <p className="text-sm font-semibold text-slate-800">
                No hay permisos para el criterio seleccionado
              </p>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                No se encontraron órdenes activas que coincidan con el filtro "{activeFilter}" o la búsqueda actual.
              </p>
            </div>
          ) : (
            filteredOrders.map(({ order, site, client, evalRes }) => {
              const isUrgent = order.priority === 'Urgente';

              return (
                <div
                  key={order.id}
                  className={`pt-3.5 pb-4 px-3 sm:px-4 rounded-2xl border transition-all ${
                    evalRes.status === 'vencido'
                      ? 'bg-rose-50/40 border-rose-200 shadow-xs'
                      : evalRes.status === 'vence_hoy'
                      ? 'bg-orange-50/40 border-orange-200 shadow-xs'
                      : evalRes.status === 'por_vencer_urgente'
                      ? 'bg-amber-50/40 border-amber-200'
                      : 'bg-white border-slate-200/80 hover:border-slate-300'
                  }`}
                >
                  <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                    {/* Left: OT info + Local */}
                    <div className="min-w-0 space-y-1.5 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold text-slate-900 bg-slate-100 px-2 py-0.5 rounded">
                          {order.code}
                        </span>
                        {order.otFolio && (
                          <span className="font-mono text-[11px] text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded">
                            Folio {order.otFolio}
                          </span>
                        )}
                        {order.purchaseOrderNumber && (
                          <span className="font-mono text-[11px] text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded">
                            {order.purchaseOrderNumber}
                          </span>
                        )}
                        <span
                          className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                            isUrgent
                              ? 'bg-rose-100 text-rose-800'
                              : order.priority === 'Alta'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          Prioridad: {order.priority}
                        </span>
                        <span className="text-xs text-slate-500">
                          Estado OT: <strong className="text-slate-800">{order.status}</strong>
                        </span>
                      </div>

                      <h3 className="text-sm font-bold text-slate-900">{order.title}</h3>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                        <span className="inline-flex items-center gap-1 font-semibold text-slate-800">
                          <Building2 className="w-3.5 h-3.5 text-slate-400" />
                          {site ? site.name : order.siteId}
                          {site?.storeCode ? ` (${site.storeCode})` : ''}
                        </span>
                        {client && (
                          <span className="text-[11px] font-medium text-slate-600">
                            Mandante: {client.name}
                          </span>
                        )}
                        {site?.address && (
                          <span className="text-[11px] text-slate-500 truncate max-w-xs">
                            {site.address}
                          </span>
                        )}
                      </div>

                      {/* Permit Details Bar */}
                      <div className="pt-2 border-t border-slate-200/60 mt-2 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                          <span className="font-mono font-bold text-slate-900 inline-flex items-center gap-1">
                            <FileCheck2 className="w-3.5 h-3.5 text-blue-600" />
                            Permiso {order.permit.permitNumber}
                          </span>
                          <span className="text-slate-600">
                            Tipo: <strong className="text-slate-900">{evalRes.permitType}</strong>
                          </span>
                          <span className="text-slate-600">
                            Riesgo:{' '}
                            <strong
                              className={
                                evalRes.riskLevel === 'Crítico' || evalRes.riskLevel === 'Alto'
                                  ? 'text-rose-700'
                                  : 'text-slate-800'
                              }
                            >
                              {evalRes.riskLevel}
                            </strong>
                          </span>
                          {order.permit.siteSupervisor && (
                            <span className="text-slate-600 truncate">
                              Supervisor:{' '}
                              <strong className="text-slate-800">{order.permit.siteSupervisor}</strong>
                            </span>
                          )}
                        </div>

                        {/* Validity Dates and Countdown Bar */}
                        <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 px-3 py-2 rounded-xl border border-slate-200/80">
                          <div className="flex items-center gap-2 text-xs">
                            <Calendar className="w-3.5 h-3.5 text-slate-500" />
                            <span className="text-slate-600">
                              Válido desde:{' '}
                              <strong className="font-mono text-slate-900">{evalRes.validFrom}</strong>
                            </span>
                            <span className="text-slate-400">➔</span>
                            <span className="text-slate-600">
                              Vence:{' '}
                              <strong
                                className={`font-mono ${
                                  evalRes.isExpired ? 'text-rose-700 font-bold' : 'text-slate-900'
                                }`}
                              >
                                {evalRes.validUntil}
                              </strong>
                            </span>
                          </div>

                          <div className="flex items-center gap-2">
                            <span
                              className={`text-xs px-2.5 py-0.5 rounded-full border ${evalRes.badgeClass}`}
                            >
                              {evalRes.badgeLabel}
                            </span>
                          </div>
                        </div>

                        {/* Recommendation Note */}
                        <p className="text-[11px] text-slate-600 flex items-center gap-1.5 pt-0.5">
                          <span className="w-1.5 h-1.5 rounded-full bg-blue-600 shrink-0" />
                          <span>{evalRes.recommendation}</span>
                        </p>
                      </div>
                    </div>

                    {/* Right: Actions */}
                    <div className="flex lg:flex-col items-center lg:items-end gap-1.5 shrink-0 pt-2 lg:pt-0">
                      {/* Priority Escalation button */}
                      {evalRes.requiresPriorityEscalation && !isUrgent && (
                        <button
                          type="button"
                          onClick={() => handleEscalatePriority(order, 'Urgente')}
                          title="Elevar prioridad para atender antes del vencimiento"
                          className="min-h-[34px] px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold rounded-xl inline-flex items-center gap-1.5 cursor-pointer shadow-xs transition-colors"
                        >
                          <Zap className="w-3.5 h-3.5" aria-hidden="true" />
                          Elevar a Urgente
                        </button>
                      )}

                      {/* Renewal / Extension Button */}
                      <button
                        type="button"
                        onClick={() => handleOpenRenewModal(order)}
                        className="min-h-[34px] px-3 py-1.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                        Renovar / Prórroga
                      </button>

                      {/* Approve if pending */}
                      {order.permit.status !== 'Aprobado' && (
                        <button
                          type="button"
                          onClick={() => handleQuickApprovePermit(order)}
                          className="min-h-[34px] px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-medium rounded-xl inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                          Visar Permiso
                        </button>
                      )}

                      {/* PDF download */}
                      {onDownloadPermitPdf && (
                        <button
                          type="button"
                          onClick={() => onDownloadPermitPdf(order)}
                          className="min-h-[34px] px-3 py-1.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-medium rounded-xl inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                        >
                          <Download className="w-3.5 h-3.5" aria-hidden="true" />
                          PDF Permiso
                        </button>
                      )}

                      {/* View order in operations */}
                      {onSelectOrderToView && (
                        <button
                          type="button"
                          onClick={() => {
                            onSelectOrderToView(order.id);
                            onClose();
                          }}
                          className="min-h-[34px] px-3 py-1.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-medium rounded-xl inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                        >
                          <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                          Ver OT
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500 shrink-0">
          <div className="flex items-center gap-4">
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-rose-500 inline-block" />
              Rojo: Vencido
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-orange-500 inline-block" />
              Naranja: Vence hoy / &lt;48h
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" />
              Verde: Vigente
            </span>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="min-h-[36px] px-4 py-1.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium rounded-xl cursor-pointer"
          >
            Cerrar control de permisos
          </button>
        </div>
      </div>

      {/* Sub-Modal: Quick Renewal / Prórroga */}
      {renewingItem && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-60 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3"
          onClick={() => setRenewingOrderId(null)}
        >
          <div
            className="w-full max-w-lg bg-white rounded-2xl border border-slate-200 p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <RefreshCw className="w-4 h-4 text-blue-700" />
                  Renovar Permiso {renewingItem.order.permit.permitNumber}
                </h3>
                <p className="text-xs text-slate-500">
                  Extender vigencia para OT {renewingItem.order.code} · {renewingItem.site?.name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRenewingOrderId(null)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1.5">
                  Extensión de vigencia:
                </label>
                <div className="grid grid-cols-4 gap-2">
                  {[1, 3, 7, 15].map((days) => (
                    <button
                      key={days}
                      type="button"
                      onClick={() => setRenewDays(days)}
                      className={`py-2 px-3 rounded-xl border text-center font-bold cursor-pointer transition-colors ${
                        renewDays === days
                          ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      +{days} día{days === 1 ? '' : 's'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="p-3 bg-blue-50/70 rounded-xl border border-blue-200 text-blue-900 space-y-1">
                <span className="font-semibold block">Nueva fecha límite estimada:</span>
                <p className="text-sm font-mono font-bold">
                  {new Date(
                    Date.now() + renewDays * 24 * 60 * 60 * 1000
                  ).toISOString().slice(0, 10)}{' '}
                  (calculada desde la fecha actual)
                </p>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Supervisor del local / Prevención autorizante:
                </label>
                <input
                  type="text"
                  value={renewSupervisor}
                  onChange={(e) => setRenewSupervisor(e.target.value)}
                  placeholder="Nombre de quien autoriza la prórroga"
                  className="w-full min-h-[40px] px-3 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Motivo de prórroga / Observaciones:
                </label>
                <textarea
                  value={renewNotes}
                  onChange={(e) => setRenewNotes(e.target.value)}
                  rows={2}
                  placeholder="Ej. Coordinada reprogramación con Prevención de Riesgos Cencosud por lluvia."
                  className="w-full p-2.5 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setRenewingOrderId(null)}
                className="min-h-[38px] px-3.5 py-1.5 border border-slate-200 text-slate-700 hover:bg-slate-50 text-xs font-semibold rounded-xl cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmRenewal}
                className="min-h-[38px] px-4 py-1.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold rounded-xl inline-flex items-center gap-1.5 shadow-xs cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                Confirmar y Extender Permiso
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
