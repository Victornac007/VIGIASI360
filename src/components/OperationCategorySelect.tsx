import React, { useState } from 'react';
import { Plus, X } from 'lucide-react';
import type { AssetCategory } from '../types/logistics';
import { getAssetCategorySelectOptions } from '../utils/montelecConfigEngine';

interface OperationCategorySelectProps {
  label: string;
  value: AssetCategory;
  onChange: (next: AssetCategory) => void;
  customCategories?: string[];
  onAddCustomCategory?: (
    label: string
  ) => { ok: boolean; category?: string; reason?: string };
  selectClassName?: string;
  labelClassName?: string;
}

export const OperationCategorySelect: React.FC<OperationCategorySelectProps> = ({
  label,
  value,
  onChange,
  customCategories = [],
  onAddCustomCategory,
  selectClassName = 'mt-1 w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white text-slate-900',
  labelClassName = 'text-xs font-semibold text-slate-700',
}) => {
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);

  const options = getAssetCategorySelectOptions(value, customCategories);

  const handleSaveCustom = () => {
    if (!onAddCustomCategory) return;
    setError(null);
    const res = onAddCustomCategory(draft);
    if (!res.ok) {
      setError(res.reason ?? 'No se pudo añadir la operación.');
      return;
    }
    if (res.category) {
      onChange(res.category as AssetCategory);
    }
    setDraft('');
    setAdding(false);
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className={labelClassName}>{label}</span>
        {onAddCustomCategory && !adding && (
          <button
            type="button"
            onClick={() => {
              setAdding(true);
              setError(null);
            }}
            className="text-[11px] font-bold text-blue-700 hover:text-blue-900 inline-flex items-center gap-0.5 cursor-pointer"
          >
            <Plus className="w-3 h-3" aria-hidden="true" />
            Añadir otra
          </button>
        )}
      </div>

      <select
        value={value}
        onChange={(e) => onChange(e.target.value as AssetCategory)}
        className={selectClassName.replace(/^mt-1\s*/, '')}
      >
        {options.map((cat) => (
          <option key={cat} value={cat}>
            {cat}
          </option>
        ))}
      </select>

      {adding && onAddCustomCategory && (
        <div className="p-2.5 bg-blue-50/70 border border-blue-200 rounded-xl space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-blue-950">
              Nueva operación / especialidad (disponible para toda la empresa)
            </span>
            <button
              type="button"
              onClick={() => {
                setAdding(false);
                setDraft('');
                setError(null);
              }}
              aria-label="Cancelar nueva operación"
              className="p-1 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleSaveCustom();
                }
              }}
              placeholder="Ej. Portones Automáticos / Cerrajería"
              maxLength={60}
              className="flex-1 min-h-[38px] px-2.5 py-1.5 text-xs bg-white border border-blue-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            <button
              type="button"
              onClick={handleSaveCustom}
              className="min-h-[38px] px-3 py-1.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold rounded-lg cursor-pointer shrink-0"
            >
              Añadir
            </button>
          </div>
          {error && <p className="text-[11px] font-medium text-red-700">{error}</p>}
        </div>
      )}
    </div>
  );
};
