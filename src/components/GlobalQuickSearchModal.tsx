import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  Building2,
  ClipboardList,
  Compass,
  MapPin,
  QrCode,
  Search,
  Users,
  X,
} from 'lucide-react';
import type { NavTab, SiteAsset, SiteLocation, UserProfile, WorkOrder } from '../types/logistics';
import { ROLE_LABELS } from '../utils/governanceEngine';

export interface QuickSearchNavItem {
  id: NavTab;
  label: string;
  description: string;
}

interface GlobalQuickSearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  navItems: QuickSearchNavItem[];
  workOrders: WorkOrder[];
  sites: SiteLocation[];
  assets: SiteAsset[];
  users: UserProfile[];
  canManageUsers: boolean;
  onSelectTab: (tab: NavTab) => void;
  onOpenWorkOrder: (order: WorkOrder) => void;
  onSelectSiteOnMap: (siteId: string) => void;
  onOpenAssetsTab: () => void;
  onOpenStaffTab: () => void;
}

interface SearchResultEntry {
  id: string;
  group: 'Módulos' | 'Actividades / OT' | 'Tiendas / Sedes' | 'Equipos / QR' | 'Personal';
  title: string;
  subtitle: string;
  meta?: string;
  onSelect: () => void;
}

const MAX_PER_GROUP = 5;

export const GlobalQuickSearchModal: React.FC<GlobalQuickSearchModalProps> = ({
  isOpen,
  onClose,
  navItems,
  workOrders,
  sites,
  assets,
  users,
  canManageUsers,
  onSelectTab,
  onOpenWorkOrder,
  onSelectSiteOnMap,
  onOpenAssetsTab,
  onOpenStaffTab,
}) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const resultsContainerRef = useRef<HTMLDivElement | null>(null);

  const siteById = useMemo(() => new Map(sites.map((s) => [s.id, s])), [sites]);

  useEffect(() => {
    if (!isOpen) return;
    setQuery('');
    setActiveIndex(0);
    const id = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => window.clearTimeout(id);
  }, [isOpen]);

  const results = useMemo<SearchResultEntry[]>(() => {
    const q = query.trim().toLowerCase();
    const list: SearchResultEntry[] = [];

    // 1. Modules
    navItems
      .filter((item) => !q || `${item.label} ${item.description}`.toLowerCase().includes(q))
      .slice(0, q ? MAX_PER_GROUP : 6)
      .forEach((item) => {
        list.push({
          id: `nav:${item.id}`,
          group: 'Módulos',
          title: item.label,
          subtitle: item.description,
          onSelect: () => {
            onSelectTab(item.id);
            onClose();
          },
        });
      });

    if (q.length >= 1) {
      // 2. Work orders (OT / OC / title / site)
      workOrders
        .filter((wo) => {
          const site = siteById.get(wo.siteId);
          const haystack = `${wo.code} ${wo.otFolio ?? ''} ${wo.purchaseOrderNumber ?? ''} ${wo.title} ${wo.category} ${site?.name ?? ''} ${site?.storeCode ?? site?.code ?? ''}`.toLowerCase();
          return haystack.includes(q);
        })
        .slice(0, MAX_PER_GROUP)
        .forEach((wo) => {
          const site = siteById.get(wo.siteId);
          list.push({
            id: `wo:${wo.id}`,
            group: 'Actividades / OT',
            title: `${wo.otFolio ? `OT ${wo.otFolio}` : wo.code} · ${site?.name ?? 'Local'}`,
            subtitle: wo.title,
            meta: wo.status,
            onSelect: () => {
              onOpenWorkOrder(wo);
              onClose();
            },
          });
        });

      // 3. Sites / Stores
      sites
        .filter((s) =>
          `${s.name} ${s.storeCode ?? ''} ${s.code ?? ''} ${s.sector ?? ''} ${s.address ?? ''}`
            .toLowerCase()
            .includes(q)
        )
        .slice(0, MAX_PER_GROUP)
        .forEach((s) => {
          list.push({
            id: `site:${s.id}`,
            group: 'Tiendas / Sedes',
            title: `${s.name}${s.storeCode || s.code ? ` (${s.storeCode ?? s.code})` : ''}`,
            subtitle: s.address || s.sector || 'Ver ubicación en mapa',
            meta: 'Ver mapa',
            onSelect: () => {
              onSelectSiteOnMap(s.id);
              onClose();
            },
          });
        });

      // 4. Assets / QR
      assets
        .filter((a) => {
          const site = siteById.get(a.siteId);
          return `${a.name} ${a.qrCode ?? ''} ${a.barcode ?? ''} ${a.category} ${a.zoneInsideStore ?? ''} ${site?.name ?? ''}`
            .toLowerCase()
            .includes(q);
        })
        .slice(0, MAX_PER_GROUP)
        .forEach((a) => {
          const site = siteById.get(a.siteId);
          list.push({
            id: `asset:${a.id}`,
            group: 'Equipos / QR',
            title: a.name,
            subtitle: `${site?.name ?? 'Sede'} · ${a.category}${a.qrCode ? ` · ${a.qrCode}` : ''}`,
            meta: a.criticality,
            onSelect: () => {
              onOpenAssetsTab();
              onClose();
            },
          });
        });

      // 5. Staff (if user has management permission)
      if (canManageUsers) {
        users
          .filter((u) =>
            `${u.displayName} ${u.email ?? ''} ${u.role} ${u.jobTitle ?? ''}`
              .toLowerCase()
              .includes(q)
          )
          .slice(0, MAX_PER_GROUP)
          .forEach((u) => {
            list.push({
              id: `user:${u.uid}`,
              group: 'Personal',
              title: u.displayName,
              subtitle: `${ROLE_LABELS[u.role]}${u.jobTitle ? ` · ${u.jobTitle}` : ''}${u.email ? ` · ${u.email}` : ''}`,
              onSelect: () => {
                onOpenStaffTab();
                onClose();
              },
            });
          });
      }
    }

    return list;
  }, [
    query,
    navItems,
    workOrders,
    sites,
    assets,
    users,
    canManageUsers,
    siteById,
    onSelectTab,
    onOpenWorkOrder,
    onSelectSiteOnMap,
    onOpenAssetsTab,
    onOpenStaffTab,
    onClose,
  ]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!isOpen) return;
    const activeEl = resultsContainerRef.current?.querySelector<HTMLElement>(
      `[data-quick-search-idx="${activeIndex}"]`
    );
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, isOpen, results.length]);

  if (!isOpen) return null;

  const grouped = results.reduce<Record<string, Array<{ entry: SearchResultEntry; idx: number }>>>(
    (acc, entry, idx) => {
      if (!acc[entry.group]) acc[entry.group] = [];
      acc[entry.group].push({ entry, idx });
      return acc;
    },
    {}
  );

  const renderGroupIcon = (group: SearchResultEntry['group']) => {
    switch (group) {
      case 'Módulos':
        return <Compass className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />;
      case 'Actividades / OT':
        return <ClipboardList className="w-3.5 h-3.5 text-blue-700" aria-hidden="true" />;
      case 'Tiendas / Sedes':
        return <MapPin className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />;
      case 'Equipos / QR':
        return <QrCode className="w-3.5 h-3.5 text-indigo-700" aria-hidden="true" />;
      case 'Personal':
        return <Users className="w-3.5 h-3.5 text-amber-700" aria-hidden="true" />;
    }
  };

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (results.length === 0) return;
      setActiveIndex((prev) => (prev + 1) % results.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (results.length === 0) return;
      setActiveIndex((prev) => (prev - 1 + results.length) % results.length);
    } else if (event.key === 'Enter' && results[activeIndex]) {
      event.preventDefault();
      results[activeIndex].onSelect();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose();
    }
  };

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-label="Búsqueda rápida global"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.16, ease: 'easeOut' }}
      className="no-print fixed inset-0 z-[75] bg-slate-950/50 backdrop-blur-[6px] flex items-start justify-center pt-[8vh] sm:pt-[12vh] px-3 sm:px-4"
      onClick={onClose}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: -8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.19, ease: [0.22, 1, 0.36, 1] }}
        className="w-full max-w-xl bg-white border border-slate-200 rounded-2xl shadow-[var(--shadow-modal)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-slate-200">
          <Search className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Ir a módulo o buscar OT, OC, tienda (ej. E643), equipo QR o técnico..."
            aria-label="Buscar en toda la aplicación"
            className="flex-1 text-sm text-slate-900 placeholder:text-slate-400 bg-transparent focus:outline-none min-w-0"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar búsqueda rápida"
            className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div ref={resultsContainerRef} className="max-h-[58vh] overflow-y-auto p-2 space-y-2">
          {results.length === 0 ? (
            <div className="py-10 px-4 text-center space-y-1">
              <Building2 className="w-6 h-6 text-slate-300 mx-auto" aria-hidden="true" />
              <p className="text-sm font-semibold text-slate-700">Sin resultados para "{query}"</p>
              <p className="text-xs text-slate-500">
                Prueba con un número de OT, código de tienda, nombre de equipo o módulo.
              </p>
            </div>
          ) : (
            Object.entries(grouped).map(([groupName, entries]) => (
              <div key={groupName} className="space-y-0.5">
                <div className="px-2.5 pt-1.5 pb-1 flex items-center gap-1.5 text-xs font-bold text-slate-500">
                  {renderGroupIcon(groupName as SearchResultEntry['group'])}
                  <span>{groupName}</span>
                </div>
                {entries.map(({ entry, idx }) => {
                  const active = idx === activeIndex;
                  return (
                    <button
                      key={entry.id}
                      type="button"
                      data-quick-search-idx={idx}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={entry.onSelect}
                      className={`w-full text-left px-3 py-2.5 rounded-xl flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                        active ? 'bg-blue-50 text-blue-950' : 'text-slate-900 hover:bg-slate-50'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold truncate">{entry.title}</p>
                        <p className="text-xs text-slate-500 truncate">{entry.subtitle}</p>
                      </div>
                      {entry.meta && (
                        <span className="text-xs font-mono font-semibold text-slate-500 whitespace-nowrap shrink-0">
                          {entry.meta}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>

        <div className="hidden sm:flex items-center justify-between px-4 py-2 bg-slate-50 border-t border-slate-200 text-xs text-slate-500">
          <span>Usa ↑ ↓ para elegir y Enter para abrir</span>
          <span className="font-mono">Esc para cerrar</span>
        </div>
      </motion.div>
    </motion.div>
  );
};
