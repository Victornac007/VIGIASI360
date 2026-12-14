import React, { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import {
  AlertCircle,
  Camera,
  ImageUp,
  Keyboard,
  ScanLine,
  VideoOff,
  X,
} from 'lucide-react';

export interface QrQuickOption {
  code: string;
  label: string;
  sublabel?: string;
}

interface QrCameraScannerProps {
  title: string;
  subtitle?: string;
  placeholder?: string;
  quickOptions?: QrQuickOption[];
  errorMessage?: string | null;
  onClearError?: () => void;
  onDetected: (rawCode: string) => void;
  onClose: () => void;
}

/**
 * Real-time QR code scanner supporting:
 * 1. Live rear camera stream decoded via `jsQR` (works across Chrome, Android, iOS Safari, Firefox)
 * 2. Photo capture / image upload QR decoding (reliable fallback in restricted iframes or low light)
 * 3. Direct manual code input + quick-pick chips for damaged labels
 */
export const QrCameraScanner: React.FC<QrCameraScannerProps> = ({
  title,
  subtitle,
  placeholder = 'Ej. QR-ACM-E643-01',
  quickOptions = [],
  errorMessage,
  onClearError,
  onDetected,
  onClose,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastScanTsRef = useRef<number>(0);

  const [cameraState, setCameraState] = useState<'idle' | 'starting' | 'active' | 'unavailable'>('idle');
  const [cameraHint, setCameraHint] = useState<string | null>(null);
  const [manualInput, setManualInput] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  const [decodingPhoto, setDecodingPhoto] = useState(false);

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const handleResolvedCode = useCallback(
    (code: string) => {
      const clean = code.trim();
      if (!clean) return;
      stopCamera();
      setLocalError(null);
      onDetected(clean);
    },
    [onDetected, stopCamera]
  );

  const startCamera = useCallback(async () => {
    setLocalError(null);
    onClearError?.();

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      setCameraState('unavailable');
      setCameraHint(
        'La cámara en vivo no está disponible en este navegador. Puedes subir una foto del código QR o ingresarlo manualmente.'
      );
      return;
    }

    stopCamera();
    setCameraState('starting');
    setCameraHint(null);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });
      streamRef.current = stream;

      const video = videoRef.current;
      if (!video) {
        stopCamera();
        setCameraState('idle');
        return;
      }

      video.srcObject = stream;
      video.setAttribute('playsinline', 'true');
      await video.play();
      setCameraState('active');

      const scanFrame = (timestamp: number) => {
        if (!streamRef.current || !videoRef.current) return;
        // Scan at ~8 fps to preserve battery on field phones
        if (timestamp - lastScanTsRef.current >= 120) {
          lastScanTsRef.current = timestamp;
          const v = videoRef.current;
          const canvas = canvasRef.current;
          if (canvas && v.readyState >= 2 && v.videoWidth > 0 && v.videoHeight > 0) {
            const targetW = Math.min(640, v.videoWidth);
            const targetH = Math.round((v.videoHeight / v.videoWidth) * targetW);
            canvas.width = targetW;
            canvas.height = targetH;
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(v, 0, 0, targetW, targetH);
              const imgData = ctx.getImageData(0, 0, targetW, targetH);
              const decoded = jsQR(imgData.data, imgData.width, imgData.height, {
                inversionAttempts: 'dontInvert',
              });
              if (decoded?.data) {
                handleResolvedCode(decoded.data);
                return;
              }
            }
          }
        }
        rafRef.current = window.requestAnimationFrame(scanFrame);
      };

      rafRef.current = window.requestAnimationFrame(scanFrame);
    } catch {
      stopCamera();
      setCameraState('unavailable');
      setCameraHint(
        'No se pudo acceder a la cámara (permiso denegado o dispositivo sin cámara). Puedes fotografiar la etiqueta QR o escribir el código.'
      );
    }
  }, [handleResolvedCode, onClearError, stopCamera]);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  const handleDecodePhotoFile = async (file: File) => {
    setDecodingPhoto(true);
    setLocalError(null);
    onClearError?.();

    try {
      const bitmapUrl = URL.createObjectURL(file);
      try {
        const img = new Image();
        await new Promise<void>((resolve, reject) => {
          img.onload = () => resolve();
          img.onerror = () => reject(new Error('No se pudo leer la imagen.'));
          img.src = bitmapUrl;
        });

        const canvas = canvasRef.current ?? document.createElement('canvas');
        const maxSide = 1200;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) throw new Error('No se pudo inicializar el decodificador.');

        ctx.drawImage(img, 0, 0, w, h);
        const imgData = ctx.getImageData(0, 0, w, h);
        const decoded = jsQR(imgData.data, imgData.width, imgData.height, {
          inversionAttempts: 'attemptBoth',
        });

        if (decoded?.data) {
          handleResolvedCode(decoded.data);
        } else {
          setLocalError(
            'No se detectó un código QR legible en la imagen. Acerca la cámara a la etiqueta o ingresa el código manual.'
          );
        }
      } finally {
        URL.revokeObjectURL(bitmapUrl);
      }
    } catch {
      setLocalError('No se pudo procesar la fotografía de la etiqueta QR.');
    } finally {
      setDecodingPhoto(false);
    }
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualInput.trim()) {
      setLocalError('Ingresa o escanea un código QR para buscar.');
      return;
    }
    handleResolvedCode(manualInput);
  };

  const activeError = errorMessage || localError;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="qr-camera-scanner-title"
    >
      <div className="bg-white w-full sm:max-w-lg max-h-[92vh] rounded-t-3xl sm:rounded-2xl border border-slate-200 flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2
              id="qr-camera-scanner-title"
              className="text-base font-bold text-slate-900 flex items-center gap-2"
            >
              <ScanLine className="w-4 h-4 text-blue-700 shrink-0" aria-hidden="true" />
              {title}
            </h2>
            {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            aria-label="Cerrar escáner QR"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          {/* Camera viewport / trigger */}
          <div className="rounded-2xl border border-slate-200 bg-slate-950 overflow-hidden relative">
            <video
              ref={videoRef}
              muted
              playsInline
              className={`w-full aspect-16/10 object-cover ${
                cameraState === 'active' ? 'block' : 'hidden'
              }`}
            />
            <canvas ref={canvasRef} className="hidden" />

            {cameraState === 'active' ? (
              <>
                {/* Crisp scan viewfinder reticle */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 flex items-center justify-center"
                >
                  <div className="w-44 h-44 rounded-2xl border-2 border-emerald-400/90 shadow-[0_0_0_9999px_rgba(15,23,42,0.45)]" />
                </div>
                <div className="absolute bottom-3 inset-x-3 flex items-center justify-between gap-2">
                  <span className="px-2.5 py-1 rounded-lg bg-slate-900/80 text-white text-[11px] font-medium">
                    Apunta a la etiqueta QR de la cortina
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      stopCamera();
                      setCameraState('idle');
                    }}
                    className="min-h-[34px] px-2.5 py-1 rounded-lg bg-white/90 hover:bg-white text-slate-900 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <VideoOff className="w-3.5 h-3.5" aria-hidden="true" />
                    Detener
                  </button>
                </div>
              </>
            ) : (
              <div className="px-4 py-6 text-center space-y-3 bg-slate-900 text-white">
                <div className="w-11 h-11 rounded-2xl bg-blue-600/20 border border-blue-400/30 text-blue-300 flex items-center justify-center mx-auto">
                  <Camera className="w-5 h-5" aria-hidden="true" />
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-semibold">
                    {cameraState === 'starting'
                      ? 'Activando cámara trasera...'
                      : 'Escaneo en tiempo real con cámara'}
                  </p>
                  <p className="text-xs text-slate-300 max-w-xs mx-auto">
                    {cameraHint ||
                      'Escanea la etiqueta adhesiva pegada en la guía o motor de la cortina para abrir su ficha al instante.'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={cameraState === 'starting'}
                    onClick={() => void startCamera()}
                    className="min-h-[42px] px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Camera className="w-4 h-4" aria-hidden="true" />
                    {cameraState === 'starting' ? 'Iniciando...' : 'Activar cámara QR'}
                  </button>
                  <label className="min-h-[42px] px-3.5 py-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 cursor-pointer">
                    <ImageUp className="w-4 h-4" aria-hidden="true" />
                    {decodingPhoto ? 'Leyendo QR...' : 'Leer desde foto'}
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) void handleDecodePhotoFile(file);
                        e.target.value = '';
                      }}
                    />
                  </label>
                </div>
              </div>
            )}
          </div>

          {activeError && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" aria-hidden="true" />
              <span>{activeError}</span>
            </div>
          )}

          {/* Manual entry fallback */}
          <form onSubmit={handleManualSubmit} className="space-y-2">
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5">
                <Keyboard className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                Ingreso manual (si la etiqueta está dañada)
              </span>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={manualInput}
                  onChange={(e) => {
                    setManualInput(e.target.value);
                    setLocalError(null);
                    onClearError?.();
                  }}
                  placeholder={placeholder}
                  className="flex-1 min-h-[44px] px-3.5 py-2 text-sm font-mono bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
                />
                <button
                  type="submit"
                  className="min-h-[44px] px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-xl cursor-pointer whitespace-nowrap"
                >
                  Buscar
                </button>
              </div>
            </label>
          </form>

          {/* Quick-select codes */}
          {quickOptions.length > 0 && (
            <div className="space-y-1.5 pt-1 border-t border-slate-100">
              <p className="text-[11px] font-medium text-slate-500">
                Etiquetas registradas (selección rápida):
              </p>
              <div className="flex flex-wrap gap-1.5">
                {quickOptions.slice(0, 8).map((opt) => (
                  <button
                    key={opt.code}
                    type="button"
                    onClick={() => handleResolvedCode(opt.code)}
                    className="min-h-[34px] px-2.5 py-1 bg-slate-100 hover:bg-blue-50 hover:text-blue-800 border border-transparent hover:border-blue-200 text-slate-700 font-mono text-[11px] rounded-lg transition-colors cursor-pointer text-left"
                    title={opt.sublabel ? `${opt.label} · ${opt.sublabel}` : opt.label}
                  >
                    <span className="font-bold">{opt.code}</span>
                    <span className="font-sans text-slate-500 ml-1.5">{opt.label}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
