import React, { useMemo } from 'react';

interface QrCodeMatrixProps {
  value: string;
  size?: number;
  className?: string;
}

/**
 * Deterministic visual QR matrix SVG derived from an asset or tool code.
 * Includes the 3 standard finder patterns and deterministic data modules.
 */
export const QrCodeMatrix: React.FC<QrCodeMatrixProps> = ({ value, size = 84, className = '' }) => {
  const cells = useMemo(() => {
    const gridSize = 21;
    const matrix: boolean[][] = Array.from({ length: gridSize }, () =>
      Array.from({ length: gridSize }, () => false)
    );

    const drawFinder = (r0: number, c0: number) => {
      for (let r = 0; r < 7; r++) {
        for (let c = 0; c < 7; c++) {
          const isOuter = r === 0 || r === 6 || c === 0 || c === 6;
          const isInner = r >= 2 && r <= 4 && c >= 2 && c <= 4;
          matrix[r0 + r][c0 + c] = isOuter || isInner;
        }
      }
    };

    drawFinder(0, 0);
    drawFinder(0, gridSize - 7);
    drawFinder(gridSize - 7, 0);

    // Deterministic hash stream from code string
    let seed = 2166136261;
    for (let i = 0; i < value.length; i++) {
      seed ^= value.charCodeAt(i);
      seed = Math.imul(seed, 16777619);
    }

    const isReserved = (r: number, c: number) => {
      const topLeft = r < 8 && c < 8;
      const topRight = r < 8 && c >= gridSize - 8;
      const bottomLeft = r >= gridSize - 8 && c < 8;
      return topLeft || topRight || bottomLeft;
    };

    for (let r = 0; r < gridSize; r++) {
      for (let c = 0; c < gridSize; c++) {
        if (isReserved(r, c)) continue;
        if (r === 6 || c === 6) {
          matrix[r][c] = (r + c) % 2 === 0;
          continue;
        }
        seed ^= seed << 13;
        seed ^= seed >>> 17;
        seed ^= seed << 5;
        matrix[r][c] = (seed & 1) === 1;
      }
    }

    const rects: Array<{ x: number; y: number }> = [];
    for (let r = 0; r < gridSize; r++) {
      for (let c = 0; c < gridSize; c++) {
        if (matrix[r][c]) rects.push({ x: c, y: r });
      }
    }
    return rects;
  }, [value]);

  return (
    <svg
      width={size}
      height={size}
      viewBox="-1 -1 23 23"
      role="img"
      aria-label={`Código QR ${value}`}
      className={`bg-white rounded-lg border border-slate-200 ${className}`}
    >
      <rect x="-1" y="-1" width="23" height="23" fill="#FFFFFF" />
      {cells.map((cell, i) => (
        <rect key={i} x={cell.x} y={cell.y} width="1" height="1" fill="#0F172A" />
      ))}
    </svg>
  );
};

interface BarcodeStripProps {
  value: string;
  className?: string;
}

export const BarcodeStrip: React.FC<BarcodeStripProps> = ({ value, className = '' }) => {
  const bars = useMemo(() => {
    const out: Array<{ x: number; w: number }> = [];
    let x = 2;
    for (let i = 0; i < value.length; i++) {
      const code = value.charCodeAt(i);
      const w1 = (code % 2) + 1;
      const g1 = ((code >> 1) % 2) + 1;
      const w2 = ((code >> 2) % 3) + 1;
      const g2 = ((code >> 4) % 2) + 1;
      out.push({ x, w: w1 });
      x += w1 + g1;
      out.push({ x, w: w2 });
      x += w2 + g2;
    }
    return { bars: out, totalWidth: Math.max(120, x + 2) };
  }, [value]);

  return (
    <div className={`inline-flex flex-col items-center bg-white border border-slate-200 rounded-lg px-3 py-2 ${className}`}>
      <svg
        width="100%"
        height="34"
        viewBox={`0 0 ${bars.totalWidth} 34`}
        preserveAspectRatio="none"
        role="img"
        aria-label={`Código de barras ${value}`}
      >
        {bars.bars.map((b, idx) => (
          <rect key={idx} x={b.x} y="0" width={b.w} height="34" fill="#0F172A" />
        ))}
      </svg>
      <span className="font-mono text-[11px] tracking-widest text-slate-700 mt-1 tabular-nums">
        {value}
      </span>
    </div>
  );
};
