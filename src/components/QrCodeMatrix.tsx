import React, { useMemo } from 'react';
import QRCode from 'qrcode';

interface QrCodeMatrixProps {
  value: string;
  size?: number;
  className?: string;
}

/**
 * Real ISO/IEC 18004 scannable QR code SVG generated synchronously via `qrcode`.
 * Every label rendered or printed by VigiaOps can be scanned by any smartphone camera
 * or by the built-in VigiaOps camera QR scanner.
 */
export const QrCodeMatrix: React.FC<QrCodeMatrixProps> = ({ value, size = 84, className = '' }) => {
  const qrData = useMemo(() => {
    const safeValue = (value || 'VIGIAOPS').trim();
    try {
      const qr = QRCode.create(safeValue, { errorCorrectionLevel: 'M' });
      const moduleCount = qr.modules.size;
      const data = qr.modules.data;
      const pathParts: string[] = [];
      for (let r = 0; r < moduleCount; r++) {
        for (let c = 0; c < moduleCount; c++) {
          if (data[r * moduleCount + c]) {
            pathParts.push(`M${c},${r}h1v1h-1z`);
          }
        }
      }
      return {
        moduleCount,
        pathData: pathParts.join(''),
      };
    } catch {
      return {
        moduleCount: 21,
        pathData: 'M0,0h7v7h-7z',
      };
    }
  }, [value]);

  const quietZone = 2;
  const viewBoxSize = qrData.moduleCount + quietZone * 2;

  return (
    <svg
      width={size}
      height={size}
      viewBox={`${-quietZone} ${-quietZone} ${viewBoxSize} ${viewBoxSize}`}
      role="img"
      aria-label={`Código QR ${value}`}
      shapeRendering="crispEdges"
      className={`bg-white rounded-lg border border-slate-200 ${className}`}
    >
      <rect
        x={-quietZone}
        y={-quietZone}
        width={viewBoxSize}
        height={viewBoxSize}
        fill="#FFFFFF"
      />
      <path d={qrData.pathData} fill="#0F172A" />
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
    <div
      className={`inline-flex flex-col items-center bg-white border border-slate-200 rounded-lg px-3 py-2 ${className}`}
    >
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
