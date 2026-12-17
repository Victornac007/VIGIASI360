import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Building2, Check, MapPin, Pencil, Phone, Search, ShieldCheck, Sparkles, X } from 'lucide-react';
import type { ClientAccount, SiteAsset, SiteLocation } from '../types/logistics';
import { formatSiteLabel, searchSitesSmart } from '../utils/siteSearchEngine';

interface SmartSiteSelectorProps {
  sites: SiteLocation[];
  clients: ClientAccount[];
  assets?: SiteAsset[];
  value: string;
  onChange: (siteId: string, site: SiteLocation) => void;
  onUpdateSiteAddress?: (siteId: string, newAddress: string) => void;
  label?: string;
  inputId?: string;
  required?: boolean;
}

export const SmartSiteSelector: React.FC<SmartSiteSelectorProps> = ({
  sites,
  clients,
  assets = [],
  value,
  onChange,
  onUpdateSiteAddress,
  label = 'Local / Obra (busca por código o nombre) *',
  inputId = 'smart-site-search',
  required = true,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const selectedSite = useMemo(
    () => sites.find((s) => s.id === value) ?? sites[0] ?? null,
    [sites, value]
  );

  const clientMap = useMemo(
    () => new Map(clients.map((c) => [c.id, c])),
    [clients]
  );

  const [query, setQuery] = useState<string>(() =>
    selectedSite ? formatSiteLabel(selectedSite) : ''
  );
  const [isEditingQuery, setIsEditingQuery] = useState<boolean>(false);
  const [isOpen, setIsOpen] = useState<boolean>(false);
  const [highlightedIdx, setHighlightedIdx] = useState<number>(0);
  const [autoMatchedReason, setAutoMatchedReason] = useState<string | null>(null);
  const [isEditingAddress, setIsEditingAddress] = useState<boolean>(false);
  const [draftAddress, setDraftAddress] = useState<string>('');
  const [addressSavedFeedback, setAddressSavedFeedback] = useState<boolean>(false);

  // Sync display text when external value changes while user isn't actively typing
  useEffect(() => {
    if (!isEditingQuery && selectedSite) {
      setQuery(formatSiteLabel(selectedSite));
    }
  }, [selectedSite, isEditingQuery]);

  // Reset inline address editor when switching to another store
  useEffect(() => {
    setIsEditingAddress(false);
    setAddressSavedFeedback(false);
  }, [selectedSite?.id]);

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
        setIsEditingQuery(false);
        if (selectedSite) {
          setQuery(formatSiteLabel(selectedSite));
        }
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [selectedSite]);

  const effectiveSearchQuery = isEditingQuery ? query : '';
  const matches = useMemo(
    () => searchSitesSmart(sites, effectiveSearchQuery, clients).slice(0, 12),
    [sites, effectiveSearchQuery, clients]
  );

  const selectedClient = selectedSite?.clientId ? clientMap.get(selectedSite.clientId) : undefined;
  const selectedSiteAssets = useMemo(
    () => (selectedSite ? assets.filter((a) => a.siteId === selectedSite.id) : []),
    [assets, selectedSite]
  );

  const commitSelection = (site: SiteLocation, reason: string | null = null) => {
    onChange(site.id, site);
    setQuery(formatSiteLabel(site));
    setIsEditingQuery(false);
    setIsOpen(false);
    setHighlightedIdx(0);
    setAutoMatchedReason(reason);
  };

  const handleInputFocus = () => {
    setIsOpen(true);
    if (!isEditingQuery) {
      // Select text so typing immediately searches, while showing all available sites
      requestAnimationFrame(() => {
        inputRef.current?.select();
      });
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextQuery = e.target.value;
    setQuery(nextQuery);
    setIsEditingQuery(true);
    setIsOpen(true);
    setHighlightedIdx(0);

    const ranked = searchSitesSmart(sites, nextQuery, clients);
    if (ranked.length > 0 && nextQuery.trim().length > 0) {
      const best = ranked[0];
      setAutoMatchedReason(best.matchReason);
      if (best.site.id !== value) {
        onChange(best.site.id, best.site);
      }
    } else if (nextQuery.trim().length === 0) {
      setAutoMatchedReason(null);
    }
  };

  const handleClearSearch = () => {
    setQuery('');
    setIsEditingQuery(true);
    setIsOpen(true);
    setHighlightedIdx(0);
    setAutoMatchedReason(null);
    inputRef.current?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!isOpen && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      setIsOpen(true);
      return;
    }
    if (!isOpen) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIdx((prev) => (matches.length > 0 ? (prev + 1) % matches.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIdx((prev) =>
        matches.length > 0 ? (prev - 1 + matches.length) % matches.length : 0
      );
    } else if (e.key === 'Enter') {
      if (matches.length > 0) {
        e.preventDefault();
        const chosen = matches[highlightedIdx] ?? matches[0];
        commitSelection(chosen.site, isEditingQuery ? chosen.matchReason : null);
      }
    } else if (e.key === 'Tab' && isEditingQuery && matches.length > 0) {
      const chosen = matches[highlightedIdx] ?? matches[0];
      commitSelection(chosen.site, chosen.matchReason);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setIsOpen(false);
      setIsEditingQuery(false);
      if (selectedSite) {
        setQuery(formatSiteLabel(selectedSite));
      }
    }
  };

  return (
    <div ref={containerRef} className="space-y-2 relative">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={inputId} className="text-xs font-semibold text-slate-700">
          {label}
        </label>
        {autoMatchedReason && selectedSite && (
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700">
            <Sparkles className="w-3 h-3 shrink-0" aria-hidden="true" />
            Autocompletado · {autoMatchedReason}
          </span>
        )}
      </div>

      <div className="relative">
        <Search
          className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
          aria-hidden="true"
        />
        <input
          ref={inputRef}
          id={inputId}
          type="text"
          role="combobox"
          aria-expanded={isOpen}
          aria-autocomplete="list"
          aria-controls={`${inputId}-listbox`}
          required={required}
          value={query}
          onFocus={handleInputFocus}
          onChange={handleInputChange}
          onKeyDown={handleKeyDown}
          placeholder="Escribe código (ej. E643, J599, N517, P502) o local (Easy, Jumbo, SISA, Paris)..."
          className="w-full min-h-[44px] pl-10 pr-10 py-2 text-sm bg-white border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
        />
        {query && (
          <button
            type="button"
            onClick={handleClearSearch}
            aria-label="Limpiar búsqueda de local"
            className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        )}

        {/* Smart ranked autocomplete dropdown */}
        {isOpen && (
          <div
            id={`${inputId}-listbox`}
            role="listbox"
            className="absolute left-0 right-0 top-full mt-1.5 z-40 bg-white border border-slate-200 rounded-xl shadow-lg max-h-64 overflow-y-auto divide-y divide-slate-100"
          >
            {matches.length === 0 ? (
              <div className="p-3.5 text-xs text-slate-500">
                No se encontraron locales que coincidan con "{query}". Prueba con el código (ej.{' '}
                <span className="font-mono font-semibold text-slate-700">E643</span>) o parte de la comuna.
              </div>
            ) : (
              matches.map((item, idx) => {
                const isSelected = item.site.id === value;
                const isHighlighted = idx === highlightedIdx;
                return (
                  <button
                    key={item.site.id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onMouseEnter={() => setHighlightedIdx(idx)}
                    onClick={() =>
                      commitSelection(item.site, isEditingQuery ? item.matchReason : null)
                    }
                    className={`w-full text-left px-3.5 py-2.5 transition-colors flex items-start justify-between gap-3 cursor-pointer ${
                      isHighlighted ? 'bg-blue-50/90' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono text-xs font-bold text-slate-900 bg-slate-100 px-1.5 py-0.5 rounded">
                          {item.site.storeCode || item.site.code}
                        </span>
                        <span className="text-xs font-semibold text-slate-900 truncate">
                          {item.site.name}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 truncate">
                        {item.client ? `${item.client.name} · ` : ''}
                        {item.site.address}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0 pt-0.5">
                      {isEditingQuery && idx === 0 && (
                        <span className="text-[10px] font-semibold text-blue-700 whitespace-nowrap">
                          Más cercano
                        </span>
                      )}
                      {isSelected && (
                        <Check className="w-4 h-4 text-blue-700 shrink-0" aria-hidden="true" />
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        )}
      </div>

      {/* Auto-filled Local Information Card */}
      {selectedSite && (
        <div className="rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-xs space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0 flex-wrap">
              <Building2 className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
              <span className="font-semibold text-slate-900 truncate">{selectedSite.name}</span>
              <span className="font-mono text-[11px] font-semibold text-slate-700">
                {selectedSite.code}
                {selectedSite.storeCode ? ` · Local ${selectedSite.storeCode}` : ''}
              </span>
            </div>
            {selectedClient && (
              <span className="text-[11px] font-semibold text-slate-700 whitespace-nowrap">
                Mandante: {selectedClient.name}
              </span>
            )}
          </div>

          {(() => {
            const rawAddress = (selectedSite.address ?? '').trim();
            const isPlaceholderAddress =
              !rawAddress ||
              /pendiente|por completar|por definir|sin direcci[oó]n/i.test(rawAddress);

            const startAddressEdit = () => {
              setDraftAddress(isPlaceholderAddress ? '' : rawAddress);
              setIsEditingAddress(true);
              setAddressSavedFeedback(false);
            };

            const commitAddressEdit = () => {
              const cleaned = draftAddress.trim().slice(0, 240);
              if (!cleaned || !onUpdateSiteAddress) return;
              onUpdateSiteAddress(selectedSite.id, cleaned);
              setIsEditingAddress(false);
              setAddressSavedFeedback(true);
            };

            return (
              <div className="space-y-1.5">
                {isEditingAddress ? (
                  <div className="rounded-lg bg-white border border-blue-300 p-2.5 space-y-2">
                    <label className="block space-y-1">
                      <span className="text-[11px] font-semibold text-blue-900">
                        Dirección de la tienda ({selectedSite.name})
                      </span>
                      <input
                        type="text"
                        value={draftAddress}
                        maxLength={240}
                        autoFocus
                        onChange={(e) => setDraftAddress(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            e.stopPropagation();
                            commitAddressEdit();
                          } else if (e.key === 'Escape') {
                            e.preventDefault();
                            e.stopPropagation();
                            setIsEditingAddress(false);
                          }
                        }}
                        placeholder="Ej. Av. Vicuña Mackenna 7110, La Florida"
                        className="w-full min-h-[38px] px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </label>
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => setIsEditingAddress(false)}
                        className="min-h-[34px] px-2.5 py-1 text-[11px] font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        disabled={!draftAddress.trim()}
                        onClick={commitAddressEdit}
                        className="min-h-[34px] px-3 py-1 text-[11px] font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:bg-slate-300 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                        Guardar dirección
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-600 min-w-0">
                      <span
                        className={`inline-flex items-center gap-1 min-w-0 ${
                          isPlaceholderAddress ? 'text-amber-800 font-semibold' : ''
                        }`}
                      >
                        <MapPin className="w-3 h-3 text-slate-400 shrink-0" aria-hidden="true" />
                        <span className="truncate">
                          {isPlaceholderAddress
                            ? 'Sin dirección registrada'
                            : selectedSite.address}
                        </span>
                      </span>
                      {addressSavedFeedback && (
                        <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold whitespace-nowrap">
                          <Check className="w-3 h-3" aria-hidden="true" />
                          Dirección guardada
                        </span>
                      )}
                    </div>
                    {onUpdateSiteAddress && (
                      <button
                        type="button"
                        onClick={startAddressEdit}
                        className="min-h-[30px] px-2.5 py-1 rounded-lg bg-white border border-slate-300 hover:border-blue-400 hover:text-blue-800 text-[11px] font-semibold text-slate-700 inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Pencil className="w-3 h-3" aria-hidden="true" />
                        {isPlaceholderAddress ? 'Agregar dirección' : 'Editar dirección'}
                      </button>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-600">
                  {(selectedSite.contactName || selectedSite.contactPhone) && (
                    <span className="inline-flex items-center gap-1 whitespace-nowrap">
                      <Phone className="w-3 h-3 text-slate-400 shrink-0" aria-hidden="true" />
                      <span>
                        {selectedSite.contactName}
                        {selectedSite.contactPhone ? ` (${selectedSite.contactPhone})` : ''}
                      </span>
                    </span>
                  )}
                  {selectedSiteAssets.length > 0 && (
                    <span className="inline-flex items-center gap-1 font-medium text-slate-700 whitespace-nowrap">
                      <ShieldCheck className="w-3 h-3 text-emerald-700 shrink-0" aria-hidden="true" />
                      {selectedSiteAssets.length}{' '}
                      {selectedSiteAssets.length === 1 ? 'equipo registrado' : 'equipos registrados'}
                    </span>
                  )}
                </div>
              </div>
            );
          })()}

          {selectedSite.accessNotes && (
            <p className="text-[11px] text-slate-600 leading-snug pt-0.5 border-t border-slate-200/70">
              <strong className="font-semibold text-slate-700">Ingreso / Portería:</strong>{' '}
              {selectedSite.accessNotes}
            </p>
          )}
        </div>
      )}
    </div>
  );
};
