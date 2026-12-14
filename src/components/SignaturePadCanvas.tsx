import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Eraser, PenTool } from 'lucide-react';
import type { DigitalSignatureRecord } from '../types/logistics';
import { normalizeRut } from '../utils/montelecConfigEngine';

interface SignaturePadCanvasProps {
  title: string;
  subtitle?: string;
  defaultName?: string;
  defaultRut?: string;
  defaultRole?: string;
  value?: DigitalSignatureRecord;
  onChange: (record: DigitalSignatureRecord | undefined) => void;
  testIdPrefix?: string;
}

export const SignaturePadCanvas: React.FC<SignaturePadCanvasProps> = ({
  title,
  subtitle,
  defaultName = '',
  defaultRut = '',
  defaultRole = '',
  value,
  onChange,
  testIdPrefix,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const hasStrokeRef = useRef(Boolean(value?.signatureDataUrl));

  const [signerName, setSignerName] = useState(value?.signerName ?? defaultName);
  const [signerRut, setSignerRut] = useState(value?.signerRut ?? defaultRut);
  const [signerRole, setSignerRole] = useState(value?.signerRole ?? defaultRole);
  const [editingCanvas, setEditingCanvas] = useState(!value?.signatureDataUrl);

  useEffect(() => {
    if (!editingCanvas) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = 480;
    const height = 140;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(dpr, dpr);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = '#0f172a';
  }, [editingCanvas]);

  const emitUpdatedMeta = (name: string, rut: string, role: string, dataUrl?: string) => {
    const resolvedUrl = dataUrl ?? value?.signatureDataUrl;
    if (!resolvedUrl) return;
    onChange({
      signerName: name.trim() || 'Sin nombre',
      signerRut: rut.trim() || undefined,
      signerRole: role.trim() || defaultRole || 'Firmante',
      signatureDataUrl: resolvedUrl,
      signedAt: value?.signedAt ?? new Date().toISOString(),
    });
  };

  const getPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const scaleX = 480 / rect.width;
    const scaleY = 140 / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    canvas.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    hasStrokeRef.current = true;
    const pt = getPoint(e);
    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const pt = getPoint(e);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    const canvas = canvasRef.current;
    if (canvas) {
      try {
        canvas.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer already released
      }
      const dataUrl = canvas.toDataURL('image/png');
      emitUpdatedMeta(signerName, signerRut, signerRole, dataUrl);
    }
  };

  const handleClear = () => {
    hasStrokeRef.current = false;
    setEditingCanvas(true);
    const canvas = canvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      ctx?.clearRect(0, 0, canvas.width, canvas.height);
    }
    onChange(undefined);
  };

  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h4 className="text-sm font-bold text-slate-900">{title}</h4>
          {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
        </div>
        {value?.signatureDataUrl ? (
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 whitespace-nowrap">
            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
            Firmado
          </span>
        ) : (
          <span className="text-xs font-medium text-amber-700 whitespace-nowrap">Pendiente</span>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        <label className="block space-y-1">
          <span className="text-[11px] font-medium text-slate-600">Nombre completo *</span>
          <input
            type="text"
            value={signerName}
            onChange={(e) => {
              setSignerName(e.target.value);
              emitUpdatedMeta(e.target.value, signerRut, signerRole);
            }}
            placeholder="Ej. Luis Vargas Arcos"
            className="w-full min-h-[40px] px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
          />
        </label>

        <label className="block space-y-1">
          <span className="text-[11px] font-medium text-slate-600">RUT / Carnet</span>
          <input
            type="text"
            value={signerRut}
            onChange={(e) => {
              setSignerRut(e.target.value);
              emitUpdatedMeta(signerName, e.target.value, signerRole);
            }}
            onBlur={() => {
              const norm = normalizeRut(signerRut);
              setSignerRut(norm);
              emitUpdatedMeta(signerName, norm, signerRole);
            }}
            placeholder="Ej. 15.612.840-2"
            className="w-full min-h-[40px] px-3 py-1.5 text-xs font-mono bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
          />
        </label>

        <label className="block space-y-1">
          <span className="text-[11px] font-medium text-slate-600">Cargo / Rol</span>
          <input
            type="text"
            value={signerRole}
            onChange={(e) => {
              setSignerRole(e.target.value);
              emitUpdatedMeta(signerName, signerRut, e.target.value);
            }}
            placeholder="Ej. Encargado Mantención"
            className="w-full min-h-[40px] px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
          />
        </label>
      </div>

      {/* Signature Canvas or Saved Preview */}
      {!editingCanvas && value?.signatureDataUrl ? (
        <div className="border border-slate-200 rounded-xl bg-slate-50 p-3 flex flex-col sm:flex-row items-center justify-between gap-3">
          <img
            src={value.signatureDataUrl}
            alt={`Firma de ${signerName || title}`}
            className="h-20 max-w-[260px] object-contain"
          />
          <button
            type="button"
            onClick={handleClear}
            className="min-h-[40px] px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Eraser className="w-3.5 h-3.5" aria-hidden="true" />
            Volver a firmar
          </button>
        </div>
      ) : (
        <div className="space-y-1.5">
          <div className="relative border border-dashed border-slate-300 rounded-xl bg-slate-50 overflow-hidden">
            <canvas
              ref={canvasRef}
              data-testid={testIdPrefix ? `${testIdPrefix}-canvas` : undefined}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              className="w-full h-[140px] block touch-none cursor-crosshair bg-white"
            />
            <div className="pointer-events-none absolute inset-x-6 bottom-5 border-b border-dotted border-slate-300" />
            <span className="pointer-events-none absolute right-3 bottom-1.5 text-[10px] text-slate-400 inline-flex items-center gap-1">
              <PenTool className="w-3 h-3" aria-hidden="true" />
              Firma táctil o con mouse
            </span>
          </div>
          <div className="flex items-center justify-between text-[11px] text-slate-500">
            <span>Traza la firma dentro del recuadro blanco.</span>
            <button
              type="button"
              onClick={handleClear}
              className="text-slate-600 hover:text-slate-900 font-medium inline-flex items-center gap-1 cursor-pointer"
            >
              <Eraser className="w-3 h-3" aria-hidden="true" />
              Limpiar
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
