import type { CompanyAccent } from '../types/logistics';

export interface CompanyAccentStyle {
  badgeBg: string;
  iconBg: string;
  border: string;
  navActiveBg: string;
  mobileActiveText: string;
  dotBg: string;
}

export const COMPANY_ACCENT_STYLES: Record<CompanyAccent, CompanyAccentStyle> = {
  crimson: {
    badgeBg: 'bg-red-50 text-red-800',
    iconBg: 'bg-red-700',
    border: 'border-red-300',
    navActiveBg: 'bg-red-700',
    mobileActiveText: 'text-red-700',
    dotBg: 'bg-red-600',
  },
  slate: {
    badgeBg: 'bg-slate-100 text-slate-800',
    iconBg: 'bg-slate-900',
    border: 'border-slate-300',
    navActiveBg: 'bg-slate-900',
    mobileActiveText: 'text-blue-700',
    dotBg: 'bg-slate-700',
  },
  blue: {
    badgeBg: 'bg-blue-50 text-blue-800',
    iconBg: 'bg-blue-700',
    border: 'border-blue-300',
    navActiveBg: 'bg-blue-700',
    mobileActiveText: 'text-blue-700',
    dotBg: 'bg-blue-600',
  },
  emerald: {
    badgeBg: 'bg-emerald-50 text-emerald-800',
    iconBg: 'bg-emerald-700',
    border: 'border-emerald-300',
    navActiveBg: 'bg-emerald-700',
    mobileActiveText: 'text-emerald-700',
    dotBg: 'bg-emerald-600',
  },
  indigo: {
    badgeBg: 'bg-indigo-50 text-indigo-800',
    iconBg: 'bg-indigo-700',
    border: 'border-indigo-300',
    navActiveBg: 'bg-indigo-700',
    mobileActiveText: 'text-indigo-700',
    dotBg: 'bg-indigo-600',
  },
  amber: {
    badgeBg: 'bg-amber-50 text-amber-800',
    iconBg: 'bg-amber-600',
    border: 'border-amber-300',
    navActiveBg: 'bg-amber-700',
    mobileActiveText: 'text-amber-700',
    dotBg: 'bg-amber-500',
  },
};
