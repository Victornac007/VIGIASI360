import React from 'react';

interface ShowMoreButtonProps {
  remaining: number;
  label?: string;
  onClick: () => void;
  className?: string;
}

export const ShowMoreButton: React.FC<ShowMoreButtonProps> = ({
  remaining,
  label = 'Mostrar más',
  onClick,
  className = '',
}) => {
  if (remaining <= 0) return null;

  return (
    <div className={`pt-2 pb-1 flex justify-center ${className}`}>
      <button
        type="button"
        onClick={onClick}
        className="min-h-[40px] px-4 py-2 bg-white hover:bg-slate-50 border border-slate-300 text-slate-800 text-xs font-semibold rounded-xl cursor-pointer transition-colors"
      >
        {label} ({remaining} {remaining === 1 ? 'restante' : 'restantes'})
      </button>
    </div>
  );
};
