import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  ArrowDownUp,
  Building2,
  Calendar,
  Clock,
  ExternalLink,
  LocateFixed,
  MapPin,
  Navigation,
  Plus,
  Route as RouteIcon,
  Truck,
  Wrench,
} from 'lucide-react';
import type { CrewTeam, LatLngPoint, SiteLocation, VenueType, WorkOrder } from '../types/logistics';
import { REFERENCE_DATE_ISO, WORKSHOP_ORIGIN } from '../data/seedData';
import {
  buildDailyCrewRoutePlan,
  buildGoogleMapsMultiStopUrl,
  estimateDriveMinutes,
  getCrewScheduledDatesSummary,
  haversineDistanceKm,
  type DailyRouteOrderStrategy,
  type DailyRouteStop,
} from '../utils/logisticsEngine';

const MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) ?? '';

type MapRouteMode = 'crew-day' | 'point-to-point';

interface RouteLegSummary {
  distanceMeters: number;
  durationMillis: number;
}

interface RouteSummaryData {
  distanceMeters: number;
  durationMillis: number;
  legs: RouteLegSummary[];
  source: 'routes-api' | 'estimate';
}

interface SelectedPlacePin {
  displayName: string;
  formattedAddress: string;
  position: LatLngPoint;
  placeId?: string;
}

interface MapLogisticsViewProps {
  crews: CrewTeam[];
  sites: SiteLocation[];
  workOrders: WorkOrder[];
  initialCrewId: string | null;
  initialSiteId: string | null;
  onAddSite: (site: SiteLocation) => void;
  onUpdateCrewPosition: (crewId: string, pos: LatLngPoint, label: string) => void;
}

function serializeEndpoint(point: LatLngPoint | null): string {
  if (!point) return '';
  return `${point.lat.toFixed(6)},${point.lng.toFixed(6)}`;
}

function formatArrivalClock(durationMinutes: number): string {
  const now = new Date();
  const arrival = new Date(now.getTime() + durationMinutes * 60_000);
  return arrival.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
}

function formatMinutesAsHoursMinutes(totalMinutes: number): string {
  const rounded = Math.max(0, Math.round(totalMinutes));
  if (rounded < 60) return `${rounded} min`;
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

interface PlaceSearchControlProps {
  onPlaceResolved: (place: SelectedPlacePin) => void;
}

const PlaceSearchControl: React.FC<PlaceSearchControlProps> = ({ onPlaceResolved }) => {
  const map = useMap();
  const placesLib = useMapsLibrary('places');
  const containerRef = useRef<HTMLDivElement>(null);
  const callbackRef = useRef(onPlaceResolved);

  useEffect(() => {
    callbackRef.current = onPlaceResolved;
  });

  useEffect(() => {
    if (!placesLib || !containerRef.current) return;

    // Programmatically mount modern PlaceAutocompleteElement (Places API New)
    const autocomplete = new placesLib.PlaceAutocompleteElement();
    autocomplete.style.width = '100%';
    containerRef.current.innerHTML = '';
    containerRef.current.appendChild(autocomplete);

    let boundsListener: google.maps.MapsEventListener | null = null;
    if (map) {
      const syncBounds = () => {
        const bounds = map.getBounds();
        if (bounds) {
          autocomplete.locationBias = bounds.toJSON();
        }
      };
      syncBounds();
      boundsListener = map.addListener('bounds_changed', syncBounds);
    }

    const handleSelect = (ev: Event) => {
      const event = ev as google.maps.places.PlacePredictionSelectEvent;
      if (!event.placePrediction) return;
      const place = event.placePrediction.toPlace();
      void place
        .fetchFields({
          fields: ['location', 'viewport', 'displayName', 'formattedAddress', 'id'],
        })
        .then(() => {
          const loc = place.location;
          if (!loc) return;
          const coords: LatLngPoint = { lat: loc.lat(), lng: loc.lng() };
          if (map) {
            if (place.viewport) {
              map.fitBounds(place.viewport);
            } else {
              map.panTo(coords);
              map.setZoom(15);
            }
          }
          callbackRef.current({
            displayName: place.displayName ?? 'Local seleccionado',
            formattedAddress: place.formattedAddress ?? 'Dirección verificada en Google Maps',
            position: coords,
            placeId: place.id,
          });
        })
        .catch((err: unknown) => {
          console.error('Error al consultar detalles del lugar:', err);
        });
    };

    autocomplete.addEventListener('gmp-select', handleSelect);

    return () => {
      if (boundsListener) google.maps.event.removeListener(boundsListener);
      autocomplete.removeEventListener('gmp-select', handleSelect);
      if (containerRef.current) {
        containerRef.current.innerHTML = '';
      }
    };
  }, [map, placesLib]);

  return (
    <div className="w-full">
      <div
        ref={containerRef}
        aria-label="Buscador de locales con Google Places"
        className="w-full min-h-[44px] rounded-xl overflow-hidden border border-slate-200 bg-white"
      />
    </div>
  );
};

interface RouteLayerProps {
  origin: LatLngPoint | null;
  destination: LatLngPoint | null;
  intermediates?: LatLngPoint[];
  onSummaryChange: (summary: RouteSummaryData | null) => void;
  onRouteError: (message: string | null) => void;
  onLoadingChange: (loading: boolean) => void;
}

const RouteLayer: React.FC<RouteLayerProps> = ({
  origin,
  destination,
  intermediates = [],
  onSummaryChange,
  onRouteError,
  onLoadingChange,
}) => {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const inFlightRef = useRef<{
    key: string;
    promise: ReturnType<typeof google.maps.routes.Route.computeRoutes>;
  } | null>(null);

  const originRef = useRef(origin);
  const destinationRef = useRef(destination);
  const intermediatesRef = useRef(intermediates);
  const onSummaryRef = useRef(onSummaryChange);
  const onErrorRef = useRef(onRouteError);
  const onLoadingRef = useRef(onLoadingChange);

  useEffect(() => {
    originRef.current = origin;
    destinationRef.current = destination;
    intermediatesRef.current = intermediates;
    onSummaryRef.current = onSummaryChange;
    onErrorRef.current = onRouteError;
    onLoadingRef.current = onLoadingChange;
  });

  // Extract primitive keys only to prevent infinite useEffect request loops
  const limitedIntermediates = intermediates.slice(0, 25);
  const originKey = serializeEndpoint(origin);
  const destinationKey = serializeEndpoint(destination);
  const intermediatesKey = limitedIntermediates.map(serializeEndpoint).join('|');

  useEffect(() => {
    if (!originKey || !destinationKey) {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      lastFetchedKeyRef.current = null;
      inFlightRef.current = null;
      onSummaryRef.current(null);
      onErrorRef.current(null);
      onLoadingRef.current(false);
      return;
    }

    if (!routesLib || !map) {
      return;
    }

    const requestKey = `${originKey}|${intermediatesKey}->${destinationKey}:DRIVING`;
    if (lastFetchedKeyRef.current === requestKey) {
      polylinesRef.current.forEach((p) => {
        if (p.getMap() !== map) p.setMap(map);
      });
      onLoadingRef.current(false);
      return;
    }

    let cancelled = false;
    let activePromise: ReturnType<typeof google.maps.routes.Route.computeRoutes>;

    if (inFlightRef.current?.key === requestKey) {
      activePromise = inFlightRef.current.promise;
    } else {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      lastFetchedKeyRef.current = null;

      const waypointList = intermediatesRef.current.slice(0, 25);

      // Modern Routes API via Maps JS SDK wrapper (Route.computeRoutes)
      const request: google.maps.routes.ComputeRoutesRequest = {
        origin: originRef.current!,
        destination: destinationRef.current!,
        travelMode: 'DRIVING',
        fields: ['path', 'distanceMeters', 'durationMillis', 'viewport', 'legs'],
        ...(waypointList.length > 0
          ? { intermediates: waypointList.map((pt) => ({ location: pt })) }
          : {}),
      };

      activePromise = routesLib.Route.computeRoutes(request);
      inFlightRef.current = { key: requestKey, promise: activePromise };
    }

    onErrorRef.current(null);
    onLoadingRef.current(true);

    activePromise
      .then(({ routes }) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;
        onLoadingRef.current(false);

        if (!routes || routes.length === 0) {
          onErrorRef.current('No se encontró una ruta vehicular disponible para este recorrido.');
          return;
        }

        const primaryRoute = routes[0];
        const newPolylines = primaryRoute.createPolylines();
        newPolylines.forEach((polyline: google.maps.Polyline) => {
          polyline.setOptions({
            strokeColor: '#1D4ED8',
            strokeOpacity: 0.92,
            strokeWeight: 5,
          });
          polyline.setMap(map);
        });
        polylinesRef.current = newPolylines;

        if (primaryRoute.viewport) {
          map.fitBounds(primaryRoute.viewport, 64);
        }

        const legs: RouteLegSummary[] = (primaryRoute.legs ?? []).map((leg) => ({
          distanceMeters: leg.distanceMeters ?? 0,
          durationMillis: leg.durationMillis ?? 0,
        }));

        onSummaryRef.current({
          distanceMeters: primaryRoute.distanceMeters ?? 0,
          durationMillis: primaryRoute.durationMillis ?? 0,
          legs,
          source: 'routes-api',
        });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        // Latch request key and do NOT auto-retry on errors/quota
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;
        onLoadingRef.current(false);
        console.error('Error al calcular ruta con Routes API:', err);

        if (originRef.current && destinationRef.current) {
          const chain = [
            originRef.current,
            ...intermediatesRef.current.slice(0, 25),
            destinationRef.current,
          ];
          const fallbackLegs: RouteLegSummary[] = [];
          let totalDistMeters = 0;
          let totalDurMillis = 0;

          for (let i = 0; i < chain.length - 1; i += 1) {
            const legKm = haversineDistanceKm(chain[i], chain[i + 1]);
            const legMin = legKm < 0.05 ? 0 : estimateDriveMinutes(legKm);
            const distMeters = Math.round(legKm * 1000);
            const durMillis = legMin * 60_000;
            fallbackLegs.push({ distanceMeters: distMeters, durationMillis: durMillis });
            totalDistMeters += distMeters;
            totalDurMillis += durMillis;
          }

          onSummaryRef.current({
            distanceMeters: totalDistMeters,
            durationMillis: totalDurMillis,
            legs: fallbackLegs,
            source: 'estimate',
          });
        }
        onErrorRef.current(
          'No se pudo trazar la ruta vial en vivo en este momento. Mostrando estimación por tramo.'
        );
      });

    return () => {
      cancelled = true;
    };
  }, [routesLib, map, originKey, destinationKey, intermediatesKey]);

  useEffect(() => {
    return () => {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };
  }, []);

  return null;
};

export const MapLogisticsView: React.FC<MapLogisticsViewProps> = ({
  crews,
  sites,
  workOrders,
  initialCrewId,
  initialSiteId,
  onAddSite,
  onUpdateCrewPosition,
}) => {
  const defaultCrewId = useMemo(() => {
    if (initialCrewId) return initialCrewId;
    const crewWithStops = crews.find((crew) =>
      workOrders.some(
        (wo) =>
          wo.assignedCrewId === crew.id &&
          wo.scheduledDate === REFERENCE_DATE_ISO &&
          wo.status !== 'Completada'
      )
    );
    return crewWithStops?.id ?? crews[0]?.id ?? '';
  }, [initialCrewId, crews, workOrders]);

  const [routeMode, setRouteMode] = useState<MapRouteMode>('crew-day');
  const [selectedCrewId, setSelectedCrewId] = useState<string>(defaultCrewId);
  const [selectedSiteId, setSelectedSiteId] = useState<string>(
    initialSiteId ?? sites[0]?.id ?? ''
  );
  const [routeDate, setRouteDate] = useState<string>(REFERENCE_DATE_ISO);
  const [orderStrategy, setOrderStrategy] = useState<DailyRouteOrderStrategy>('horario');
  const [includeCompleted, setIncludeCompleted] = useState<boolean>(false);

  const [customPlace, setCustomPlace] = useState<SelectedPlacePin | null>(null);
  const [activeInfoKey, setActiveInfoKey] = useState<string | null>(null);
  const [routeSummary, setRouteSummary] = useState<RouteSummaryData | null>(null);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [newSiteVenueType, setNewSiteVenueType] = useState<VenueType>('Centro Comercial');
  const [gpsStatusMsg, setGpsStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    if (initialCrewId) {
      setSelectedCrewId(initialCrewId);
    }
  }, [initialCrewId]);

  useEffect(() => {
    if (!initialSiteId) return;
    setSelectedSiteId(initialSiteId);
    setCustomPlace(null);

    const targetCrew = initialCrewId ?? selectedCrewId;
    const matchingOrder = workOrders.find(
      (wo) =>
        wo.siteId === initialSiteId &&
        (targetCrew ? wo.assignedCrewId === targetCrew : Boolean(wo.assignedCrewId))
    );

    if (matchingOrder && matchingOrder.assignedCrewId) {
      setSelectedCrewId(matchingOrder.assignedCrewId);
      setRouteDate(matchingOrder.scheduledDate);
      if (matchingOrder.status === 'Completada') {
        setIncludeCompleted(true);
      }
      setRouteMode('crew-day');
      setActiveInfoKey(`site-${initialSiteId}`);
    } else {
      setRouteMode('point-to-point');
      setActiveInfoKey(`site-${initialSiteId}`);
    }
  }, [initialSiteId, initialCrewId]);

  const selectedCrew = useMemo(
    () => crews.find((c) => c.id === selectedCrewId) ?? crews[0] ?? null,
    [crews, selectedCrewId]
  );

  const selectedSite = useMemo(
    () => sites.find((s) => s.id === selectedSiteId) ?? sites[0] ?? null,
    [sites, selectedSiteId]
  );

  const dailyPlan = useMemo(
    () =>
      buildDailyCrewRoutePlan({
        crew: selectedCrew,
        workOrders,
        sites,
        dateIso: routeDate,
        originFallback: WORKSHOP_ORIGIN.position,
        originFallbackLabel: WORKSHOP_ORIGIN.name,
        includeCompleted,
        orderStrategy,
      }),
    [selectedCrew, workOrders, sites, routeDate, includeCompleted, orderStrategy]
  );

  const completedCountOnDay = useMemo(() => {
    if (!selectedCrew) return 0;
    return workOrders.filter(
      (wo) =>
        wo.assignedCrewId === selectedCrew.id &&
        wo.scheduledDate === routeDate &&
        wo.status === 'Completada'
    ).length;
  }, [selectedCrew, workOrders, routeDate]);

  const crewDateOptions = useMemo(
    () => getCrewScheduledDatesSummary(workOrders, selectedCrew?.id, true),
    [workOrders, selectedCrew]
  );

  // Dictionary of stop lists per site (Record avoids shadowing global Map constructor)
  const stopsBySiteId = useMemo(() => {
    const mapBySite: Record<string, DailyRouteStop[]> = {};
    if (routeMode !== 'crew-day') return mapBySite;
    for (const stop of dailyPlan.stops) {
      const existing = mapBySite[stop.site.id] ?? [];
      existing.push(stop);
      mapBySite[stop.site.id] = existing;
    }
    return mapBySite;
  }, [dailyPlan.stops, routeMode]);

  const activeOrigin: LatLngPoint | null =
    selectedCrew?.currentPosition ?? WORKSHOP_ORIGIN.position;

  const activeIntermediates: LatLngPoint[] = useMemo(() => {
    if (routeMode !== 'crew-day') return [];
    return dailyPlan.intermediateWaypoints;
  }, [routeMode, dailyPlan.intermediateWaypoints]);

  const activeDestination: LatLngPoint | null = useMemo(() => {
    if (routeMode === 'crew-day') {
      return dailyPlan.destination;
    }
    return customPlace ? customPlace.position : selectedSite?.position ?? null;
  }, [routeMode, dailyPlan.destination, customPlace, selectedSite]);

  const activeDestinationLabel = useMemo(() => {
    if (routeMode === 'crew-day') {
      const lastStop = dailyPlan.stops[dailyPlan.stops.length - 1];
      return lastStop ? lastStop.site.name : 'Sin paradas asignadas';
    }
    return customPlace ? customPlace.displayName : selectedSite?.name ?? 'Destino';
  }, [routeMode, dailyPlan.stops, customPlace, selectedSite]);

  const activeDestinationAddress = useMemo(() => {
    if (routeMode === 'crew-day') {
      const lastStop = dailyPlan.stops[dailyPlan.stops.length - 1];
      return lastStop ? lastStop.site.address : '';
    }
    return customPlace ? customPlace.formattedAddress : selectedSite?.address ?? '';
  }, [routeMode, dailyPlan.stops, customPlace, selectedSite]);

  const fallbackEstimate = useMemo(() => {
    if (routeMode === 'crew-day') {
      if (dailyPlan.stops.length === 0) return null;
      return { km: dailyPlan.totalDistanceKm, min: dailyPlan.totalDriveMinutes };
    }
    if (!activeOrigin || !activeDestination) return null;
    const km = haversineDistanceKm(activeOrigin, activeDestination);
    const min = estimateDriveMinutes(km);
    return { km, min };
  }, [
    routeMode,
    dailyPlan.stops.length,
    dailyPlan.totalDistanceKm,
    dailyPlan.totalDriveMinutes,
    activeOrigin,
    activeDestination,
  ]);

  const displayedDistanceKm = routeSummary
    ? (routeSummary.distanceMeters / 1000).toFixed(1)
    : fallbackEstimate
    ? fallbackEstimate.km.toFixed(1)
    : '—';

  const displayedDurationMin = routeSummary
    ? Math.max(0, Math.round(routeSummary.durationMillis / 60_000))
    : fallbackEstimate
    ? fallbackEstimate.min
    : null;

  const googleMapsDirUrl = useMemo(() => {
    if (routeMode === 'crew-day') {
      return buildGoogleMapsMultiStopUrl(
        activeOrigin,
        dailyPlan.stops.map((s) => s.site.position)
      );
    }
    if (!activeOrigin || !activeDestination) return '#';
    return buildGoogleMapsMultiStopUrl(activeOrigin, [activeDestination]);
  }, [routeMode, activeOrigin, activeDestination, dailyPlan.stops]);

  const handleSaveCustomPlaceAsSite = () => {
    if (!customPlace) return;
    const newSite: SiteLocation = {
      id: `site-${Date.now()}`,
      code: `LOC-GP${String(sites.length + 1).padStart(2, '0')}`,
      name: customPlace.displayName,
      venueType: newSiteVenueType,
      sector: 'Alta verificada con Google Maps',
      address: customPlace.formattedAddress,
      contactName: 'Administración del Local',
      contactPhone: '+56 9 0000 0000',
      accessNotes: 'Verificar ventana de acceso técnico al llegar.',
      position: customPlace.position,
      placeId: customPlace.placeId,
    };
    onAddSite(newSite);
    setSelectedSiteId(newSite.id);
    setCustomPlace(null);
    setGpsStatusMsg(`Local "${newSite.name}" agregado al directorio de obras.`);
  };

  const handleLocateDeviceGps = () => {
    if (!selectedCrew) return;
    if (!('geolocation' in navigator)) {
      setGpsStatusMsg('Geolocalización no disponible en este navegador.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        onUpdateCrewPosition(selectedCrew.id, coords, 'Ubicación GPS actualizada en tiempo real');
        setGpsStatusMsg(`Posición GPS de ${selectedCrew.name} actualizada.`);
      },
      () => {
        if (activeOrigin && activeDestination) {
          const nudged = {
            lat: activeOrigin.lat + (activeDestination.lat - activeOrigin.lat) * 0.25,
            lng: activeOrigin.lng + (activeDestination.lng - activeOrigin.lng) * 0.25,
          };
          onUpdateCrewPosition(
            selectedCrew.id,
            nudged,
            `En tránsito hacia ${activeDestinationLabel}`
          );
          setGpsStatusMsg(
            `Avance de ruta actualizado para ${selectedCrew.name} hacia ${activeDestinationLabel}.`
          );
        }
      },
      { timeout: 4000 }
    );
  };

  const canNavigateExternal = googleMapsDirUrl !== '#';

  return (
    <div className="space-y-5">
      {/* Header & Route Mode Controls */}
      <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              Rutas diarias por cuadrilla y Google Maps
            </h2>
            <p className="text-xs sm:text-sm text-slate-500">
              Traza la secuencia multi-parada del día, compara distancia por horario o cercanía y busca locales.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0 w-full lg:w-auto">
            <div
              role="group"
              aria-label="Modo de cálculo de ruta"
              className="grid grid-cols-2 sm:inline-flex items-center gap-1 p-1 bg-slate-100 rounded-xl w-full sm:w-auto"
            >
              <button
                type="button"
                onClick={() => setRouteMode('crew-day')}
                className={`min-h-[40px] px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  routeMode === 'crew-day'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Ruta diaria multi-parada
              </button>
              <button
                type="button"
                onClick={() => setRouteMode('point-to-point')}
                className={`min-h-[40px] px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  routeMode === 'point-to-point'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Trayecto puntual
              </button>
            </div>

            <button
              type="button"
              onClick={handleLocateDeviceGps}
              className="min-h-[42px] px-3 py-2 border border-slate-200 hover:bg-slate-50 text-slate-800 text-xs font-medium rounded-xl inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer flex-1 sm:flex-initial"
            >
              <LocateFixed className="w-4 h-4 text-blue-700" aria-hidden="true" />
              Actualizar GPS
            </button>

            <a
              href={googleMapsDirUrl}
              target={canNavigateExternal ? '_blank' : undefined}
              rel={canNavigateExternal ? 'noopener noreferrer' : undefined}
              aria-disabled={!canNavigateExternal}
              onClick={(e) => {
                if (!canNavigateExternal) e.preventDefault();
              }}
              className={`min-h-[42px] px-3.5 py-2 text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors flex-1 sm:flex-initial ${
                canNavigateExternal
                  ? 'bg-blue-700 hover:bg-blue-800 text-white'
                  : 'bg-slate-200 text-slate-500 cursor-not-allowed'
              }`}
            >
              <Navigation className="w-4 h-4" aria-hidden="true" />
              {routeMode === 'crew-day'
                ? `Navegar ruta (${dailyPlan.stops.length})`
                : 'Navegar en Maps'}
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            </a>
          </div>
        </div>

        {/* Dynamic Selectors based on Route Mode */}
        {routeMode === 'crew-day' ? (
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
            <label className="block md:col-span-5 min-w-0">
              <span className="text-xs font-semibold text-slate-600">
                Cuadrilla técnica (origen móvil)
              </span>
              <select
                value={selectedCrew?.id ?? ''}
                onChange={(e) => setSelectedCrewId(e.target.value)}
                className="mt-1 w-full max-w-full min-w-0 min-h-[44px] px-3.5 py-2 text-sm font-medium bg-slate-50 border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {crews.map((c) => {
                  const dayCount = workOrders.filter(
                    (w) =>
                      w.assignedCrewId === c.id &&
                      w.scheduledDate === routeDate &&
                      (includeCompleted || w.status !== 'Completada')
                  ).length;
                  return (
                    <option key={c.id} value={c.id}>
                      {c.name} — {dayCount} {dayCount === 1 ? 'parada' : 'paradas'} ({c.status})
                    </option>
                  );
                })}
              </select>
            </label>

            <div className="md:col-span-3 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="map-route-date"
                  className="text-xs font-semibold text-slate-600 inline-flex items-center gap-1"
                >
                  <Calendar className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                  Fecha de jornada
                </label>
                {routeDate !== REFERENCE_DATE_ISO && (
                  <button
                    type="button"
                    onClick={() => setRouteDate(REFERENCE_DATE_ISO)}
                    className="text-[11px] font-semibold text-blue-700 hover:text-blue-800 cursor-pointer"
                  >
                    Ir a hoy
                  </button>
                )}
              </div>
              <input
                id="map-route-date"
                type="date"
                value={routeDate}
                onChange={(e) => setRouteDate(e.target.value)}
                className="mt-1 w-full max-w-full min-w-0 min-h-[44px] px-3 py-2 text-sm font-medium bg-slate-50 border border-slate-200 rounded-xl text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="md:col-span-4 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 min-w-0">
              <div
                role="group"
                aria-label="Orden de paradas"
                className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl w-full sm:w-auto"
              >
                <button
                  type="button"
                  onClick={() => setOrderStrategy('horario')}
                  className={`flex-1 sm:flex-initial px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                    orderStrategy === 'horario'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Por horario
                </button>
                <button
                  type="button"
                  onClick={() => setOrderStrategy('cercania')}
                  className={`flex-1 sm:flex-initial px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors inline-flex items-center justify-center gap-1 whitespace-nowrap ${
                    orderStrategy === 'cercania'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <ArrowDownUp className="w-3 h-3" aria-hidden="true" />
                  Por cercanía
                </button>
              </div>

              <label className="inline-flex items-center gap-2 min-h-[40px] px-2.5 text-xs font-medium text-slate-700 cursor-pointer select-none whitespace-nowrap shrink-0">
                <input
                  type="checkbox"
                  checked={includeCompleted}
                  onChange={(e) => setIncludeCompleted(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                />
                <span>Completadas ({completedCountOnDay})</span>
              </label>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <label className="block min-w-0">
              <span className="text-xs font-semibold text-slate-600">
                Origen · Cuadrilla técnica
              </span>
              <select
                value={selectedCrew?.id ?? ''}
                onChange={(e) => setSelectedCrewId(e.target.value)}
                className="mt-1 w-full max-w-full min-w-0 min-h-[44px] px-3.5 py-2 text-sm font-medium bg-slate-50 border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {crews.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} — {c.leadName} ({c.status})
                  </option>
                ))}
              </select>
            </label>

            <label className="block min-w-0">
              <span className="text-xs font-semibold text-slate-600">
                Destino · Local comercial / Obra
              </span>
              <select
                value={customPlace ? '__custom__' : selectedSite?.id ?? ''}
                onChange={(e) => {
                  if (e.target.value !== '__custom__') {
                    setCustomPlace(null);
                    setSelectedSiteId(e.target.value);
                  }
                }}
                className="mt-1 w-full max-w-full min-w-0 min-h-[44px] px-3.5 py-2 text-sm font-medium bg-slate-50 border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {customPlace && (
                  <option value="__custom__">
                    Búsqueda Google Maps: {customPlace.displayName}
                  </option>
                )}
                {sites.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.venueType})
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}

        {gpsStatusMsg && (
          <p role="status" className="text-xs font-medium text-blue-800 bg-blue-50 px-3.5 py-2 rounded-xl">
            {gpsStatusMsg}
          </p>
        )}
      </section>

      {/* Map + Live Multi-Stop Itinerary Side Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-2xl overflow-hidden">
          {!MAPS_API_KEY ? (
            <div className="h-[420px] lg:h-[580px] flex flex-col items-center justify-center p-6 text-center bg-slate-50">
              <MapPin className="w-8 h-8 text-slate-400 mb-2" aria-hidden="true" />
              <p className="text-sm font-semibold text-slate-800">
                Clave de Google Maps Platform no configurada
              </p>
              <p className="text-xs text-slate-500 max-w-sm mt-1">
                Configura la variable VITE_GOOGLE_MAPS_API_KEY para activar el mapa interactivo,
                rutas multi-parada en vivo y búsqueda de establecimientos.
              </p>
            </div>
          ) : (
            <APIProvider apiKey={MAPS_API_KEY} language="es">
              {/* Places Search Bar above map canvas */}
              <div className="p-3 sm:p-4 border-b border-slate-200 bg-slate-50 space-y-2.5">
                <p className="text-xs font-semibold text-slate-600">
                  Buscar centro comercial, tienda o sucursal con Google Places
                </p>
                <PlaceSearchControl
                  onPlaceResolved={(place) => {
                    setCustomPlace(place);
                    setRouteMode('point-to-point');
                    setActiveInfoKey('custom-place');
                  }}
                />
                {customPlace && (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1 text-xs">
                    <div className="min-w-0">
                      <span className="font-semibold text-slate-900">
                        {customPlace.displayName}
                      </span>
                      <span className="text-slate-500"> · {customPlace.formattedAddress}</span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <select
                        aria-label="Tipo de establecimiento"
                        value={newSiteVenueType}
                        onChange={(e) => setNewSiteVenueType(e.target.value as VenueType)}
                        className="min-h-[36px] px-2.5 py-1 text-xs border border-slate-200 rounded-lg bg-white"
                      >
                        <option value="Centro Comercial">Centro Comercial</option>
                        <option value="Banco">Banco</option>
                        <option value="Tienda Retail">Tienda Retail</option>
                        <option value="Edificio Corporativo">Edificio Corporativo</option>
                      </select>
                      <button
                        type="button"
                        onClick={handleSaveCustomPlaceAsSite}
                        className="min-h-[36px] px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white font-medium rounded-lg inline-flex items-center gap-1 whitespace-nowrap"
                      >
                        <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                        Guardar local
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Explicit height required by Google Maps Platform (CF2) */}
              <div className="w-full h-[420px] lg:h-[560px] relative" data-testid="google-map-container">
                <GoogleMap
                  defaultCenter={WORKSHOP_ORIGIN.position}
                  defaultZoom={12}
                  mapId="DEMO_MAP_ID"
                  gestureHandling="greedy"
                  streetViewControl={false}
                  mapTypeControl={false}
                  internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                  className="w-full h-full"
                >
                  {/* Active Multi-Stop or Point-to-Point Route Polyline via modern Route.computeRoutes */}
                  <RouteLayer
                    origin={activeOrigin}
                    destination={activeDestination}
                    intermediates={activeIntermediates}
                    onSummaryChange={setRouteSummary}
                    onRouteError={setRouteError}
                    onLoadingChange={setRouteLoading}
                  />

                  {/* Workshop Marker */}
                  <AdvancedMarker
                    position={WORKSHOP_ORIGIN.position}
                    title={WORKSHOP_ORIGIN.name}
                    onClick={() => setActiveInfoKey('workshop')}
                  >
                    <div className="flex items-center justify-center w-9 h-9 rounded-full bg-slate-900 text-white border-2 border-white shadow-md">
                      <Wrench className="w-4 h-4" aria-hidden="true" />
                    </div>
                  </AdvancedMarker>

                  {activeInfoKey === 'workshop' && (
                    <InfoWindow
                      position={WORKSHOP_ORIGIN.position}
                      onCloseClick={() => setActiveInfoKey(null)}
                    >
                      <div className="p-1 text-xs max-w-[220px]">
                        <p className="font-bold text-slate-900">{WORKSHOP_ORIGIN.name}</p>
                        <p className="text-slate-600 mt-0.5">{WORKSHOP_ORIGIN.address}</p>
                      </div>
                    </InfoWindow>
                  )}

                  {/* Crew Markers */}
                  {crews.map((crew) => {
                    const isSelected = selectedCrew?.id === crew.id;
                    return (
                      <React.Fragment key={crew.id}>
                        <AdvancedMarker
                          position={crew.currentPosition}
                          title={`${crew.name} — ${crew.leadName}`}
                          onClick={() => {
                            setSelectedCrewId(crew.id);
                            setActiveInfoKey(`crew-${crew.id}`);
                          }}
                        >
                          <div
                            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-xs font-semibold shadow-md border-2 transition-transform ${
                              isSelected
                                ? 'bg-blue-700 text-white border-white scale-110'
                                : 'bg-white text-slate-900 border-blue-700'
                            }`}
                          >
                            <Truck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            <span>{crew.name.replace('Cuadrilla ', '')}</span>
                          </div>
                        </AdvancedMarker>

                        {activeInfoKey === `crew-${crew.id}` && (
                          <InfoWindow
                            position={crew.currentPosition}
                            onCloseClick={() => setActiveInfoKey(null)}
                          >
                            <div className="p-1 text-xs max-w-[230px] space-y-1">
                              <p className="font-bold text-slate-900">{crew.name}</p>
                              <p className="text-slate-600">
                                Líder: {crew.leadName} · {crew.vehiclePlate}
                              </p>
                              <p className="text-slate-500">{crew.currentZoneLabel}</p>
                            </div>
                          </InfoWindow>
                        )}
                      </React.Fragment>
                    );
                  })}

                  {/* Commercial Site Markers & Numbered Route Stops */}
                  {sites.map((site) => {
                    const siteStops = stopsBySiteId[site.id] ?? [];
                    const isRouteStop = routeMode === 'crew-day' && siteStops.length > 0;
                    const hasUrgent = workOrders.some(
                      (wo) =>
                        wo.siteId === site.id &&
                        wo.priority === 'Urgente' &&
                        wo.status !== 'Completada'
                    );
                    const isSelectedPoint =
                      routeMode === 'point-to-point' && !customPlace && selectedSite?.id === site.id;

                    return (
                      <React.Fragment key={site.id}>
                        <AdvancedMarker
                          position={site.position}
                          title={
                            isRouteStop
                              ? `Parada ${siteStops.map((s) => s.stopNumber).join(', ')}: ${site.name}`
                              : site.name
                          }
                          onClick={() => {
                            if (routeMode === 'point-to-point') {
                              setCustomPlace(null);
                              setSelectedSiteId(site.id);
                            }
                            setActiveInfoKey(`site-${site.id}`);
                          }}
                        >
                          {isRouteStop ? (
                            <div
                              className={`flex items-center justify-center min-w-[36px] h-9 px-2 rounded-full font-mono text-xs font-bold shadow-md border-2 border-white transition-transform ${
                                hasUrgent
                                  ? 'bg-red-600 text-white scale-110'
                                  : 'bg-blue-700 text-white scale-105'
                              }`}
                            >
                              {siteStops.map((s) => s.stopNumber).join('·')}
                            </div>
                          ) : (
                            <div
                              className={`flex items-center justify-center w-9 h-9 rounded-xl shadow-md border-2 transition-transform ${
                                hasUrgent
                                  ? 'bg-red-600 text-white border-white'
                                  : isSelectedPoint
                                  ? 'bg-amber-600 text-white border-white scale-110'
                                  : 'bg-white text-slate-700 border-slate-300 opacity-85'
                              }`}
                            >
                              <Building2 className="w-4 h-4" aria-hidden="true" />
                            </div>
                          )}
                        </AdvancedMarker>

                        {activeInfoKey === `site-${site.id}` && (
                          <InfoWindow
                            position={site.position}
                            onCloseClick={() => setActiveInfoKey(null)}
                          >
                            <div className="p-1 text-xs max-w-[260px] space-y-1.5">
                              <p className="font-bold text-slate-900">{site.name}</p>
                              <p className="text-slate-600">
                                {site.venueType} · {site.address}
                              </p>
                              {isRouteStop ? (
                                <div className="border-t border-slate-100 pt-1.5 space-y-1">
                                  {siteStops.map((stop) => {
                                    const apiLeg = routeSummary?.legs[stop.stopNumber - 1];
                                    const kmLabel = apiLeg
                                      ? (apiLeg.distanceMeters / 1000).toFixed(1)
                                      : stop.legDistanceKm.toFixed(1);
                                    const minLabel = apiLeg
                                      ? Math.max(1, Math.round(apiLeg.durationMillis / 60_000))
                                      : stop.legDriveMin;
                                    return (
                                      <div key={stop.workOrder.id} className="text-[11px]">
                                        <p className="font-semibold text-blue-800">
                                          Parada {stop.stopNumber} · {stop.workOrder.scheduledTime} –{' '}
                                          {stop.scheduledEndTime}
                                        </p>
                                        <p className="text-slate-600">
                                          OT {stop.workOrder.otFolio ?? stop.workOrder.code} · {stop.workOrder.status} · +{kmLabel} km ({minLabel} min)
                                        </p>
                                      </div>
                                    );
                                  })}
                                </div>
                              ) : (
                                <p className="text-slate-500">Contacto: {site.contactName}</p>
                              )}
                            </div>
                          </InfoWindow>
                        )}
                      </React.Fragment>
                    );
                  })}

                  {/* Custom Place Marker from Places Autocomplete */}
                  {customPlace && (
                    <React.Fragment>
                      <AdvancedMarker
                        position={customPlace.position}
                        title={customPlace.displayName}
                        onClick={() => setActiveInfoKey('custom-place')}
                      >
                        <div className="flex items-center justify-center w-10 h-10 rounded-full bg-emerald-700 text-white border-2 border-white shadow-lg">
                          <MapPin className="w-5 h-5" aria-hidden="true" />
                        </div>
                      </AdvancedMarker>

                      {activeInfoKey === 'custom-place' && (
                        <InfoWindow
                          position={customPlace.position}
                          onCloseClick={() => setActiveInfoKey(null)}
                        >
                          <div className="p-1 text-xs max-w-[240px] space-y-1">
                            <p className="font-bold text-slate-900">{customPlace.displayName}</p>
                            <p className="text-slate-600">{customPlace.formattedAddress}</p>
                          </div>
                        </InfoWindow>
                      )}
                    </React.Fragment>
                  )}
                </GoogleMap>
              </div>
            </APIProvider>
          )}
        </div>

        {/* Route Summary & Multi-Stop Itinerary Side Panel */}
        <aside className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-slate-900 truncate">
                  {routeMode === 'crew-day'
                    ? 'Resumen de recorrido diario'
                    : 'Resumen de trayecto puntual'}
                </h3>
                {routeSummary && (
                  <p className="text-[11px] text-slate-500">
                    {routeSummary.source === 'routes-api'
                      ? 'Calculado con Google Routes API'
                      : 'Estimación por distancia entre puntos'}
                  </p>
                )}
              </div>
              <RouteIcon className="w-4 h-4 text-blue-700 shrink-0" aria-hidden="true" />
            </div>

            {routeLoading ? (
              <p className="text-sm text-slate-500">Calculando ruta vehicular multi-parada...</p>
            ) : (
              <div className="grid grid-cols-3 gap-2 pt-1">
                <div className="bg-slate-50 border border-slate-100 rounded-xl p-3">
                  <p className="text-[11px] font-medium text-slate-500">Distancia</p>
                  <p className="text-base sm:text-lg font-bold text-slate-900 mt-0.5 tabular-nums font-mono">
                    {displayedDistanceKm} km
                  </p>
                </div>
                <div className="bg-slate-50 border border-slate-100 rounded-xl p-3">
                  <p className="text-[11px] font-medium text-slate-500">Traslado</p>
                  <p className="text-base sm:text-lg font-bold text-blue-700 mt-0.5 tabular-nums font-mono">
                    {displayedDurationMin != null
                      ? formatMinutesAsHoursMinutes(displayedDurationMin)
                      : '—'}
                  </p>
                </div>
                <div className="bg-slate-50 border border-slate-100 rounded-xl p-3">
                  <p className="text-[11px] font-medium text-slate-500">
                    {routeMode === 'crew-day' ? 'En obra' : 'Llegada est.'}
                  </p>
                  <p className="text-base sm:text-lg font-bold text-slate-900 mt-0.5 tabular-nums font-mono">
                    {routeMode === 'crew-day'
                      ? dailyPlan.stops.length > 0
                        ? formatMinutesAsHoursMinutes(dailyPlan.totalServiceMinutes)
                        : '—'
                      : displayedDurationMin != null
                      ? formatArrivalClock(displayedDurationMin)
                      : '—'}
                  </p>
                </div>
              </div>
            )}

            {routeError && (
              <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-3 leading-snug">
                {routeError}
              </p>
            )}

            <div className="space-y-3 pt-2 border-t border-slate-100 text-xs">
              <div>
                <p className="text-slate-500 font-medium">Punto de partida</p>
                <p className="text-sm font-semibold text-slate-900 mt-0.5">
                  {selectedCrew
                    ? `${selectedCrew.name} (${selectedCrew.vehiclePlate})`
                    : WORKSHOP_ORIGIN.name}
                </p>
                <p className="text-slate-500">{selectedCrew?.currentZoneLabel}</p>
              </div>
              {routeMode === 'point-to-point' && (
                <div>
                  <p className="text-slate-500 font-medium">Destino seleccionado</p>
                  <p className="text-sm font-semibold text-slate-900 mt-0.5">
                    {activeDestinationLabel}
                  </p>
                  <p className="text-slate-600">{activeDestinationAddress}</p>
                  {!customPlace && selectedSite && (
                    <p className="text-slate-500 mt-1">Acceso: {selectedSite.accessNotes}</p>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Daily Multi-Stop Itinerary Card */}
          {routeMode === 'crew-day' ? (
            <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
              <div className="px-4 py-3.5 border-b border-slate-100 flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Itinerario de paradas ({dailyPlan.stops.length})
                  </h3>
                  <p className="text-[11px] text-slate-500 tabular-nums">
                    {routeDate} · Orden {orderStrategy === 'horario' ? 'cronológico' : 'por cercanía'}
                  </p>
                </div>
              </div>

              {dailyPlan.stops.length === 0 ? (
                <div className="p-5 text-center space-y-3">
                  <p className="text-xs text-slate-600">
                    {selectedCrew?.name ?? 'La cuadrilla'} no tiene visitas{' '}
                    {includeCompleted ? 'programadas' : 'pendientes o en curso'} el{' '}
                    <span className="font-mono font-semibold">{routeDate}</span>.
                  </p>

                  {!includeCompleted && completedCountOnDay > 0 && (
                    <button
                      type="button"
                      onClick={() => setIncludeCompleted(true)}
                      className="w-full min-h-[40px] px-3 py-2 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-xl transition-colors"
                    >
                      Incluir completadas del día ({completedCountOnDay})
                    </button>
                  )}

                  {crewDateOptions.length > 0 && (
                    <div className="pt-2 border-t border-slate-100 space-y-2 text-left">
                      <p className="text-[11px] font-semibold text-slate-500">
                        Jornadas con despachos de esta cuadrilla
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {crewDateOptions.map((d) => (
                          <button
                            key={d.dateIso}
                            type="button"
                            onClick={() => {
                              setRouteDate(d.dateIso);
                              if (d.pendingCount === 0 && d.count > 0) {
                                setIncludeCompleted(true);
                              }
                            }}
                            className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border tabular-nums transition-colors ${
                              d.dateIso === routeDate
                                ? 'bg-slate-900 text-white border-slate-900'
                                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                            }`}
                          >
                            {d.dateIso} ({d.count})
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {dailyPlan.stops.map((stop) => {
                    const apiLeg = routeSummary?.legs[stop.stopNumber - 1];
                    const legKm = apiLeg
                      ? (apiLeg.distanceMeters / 1000).toFixed(1)
                      : stop.legDistanceKm.toFixed(1);
                    const legMin = apiLeg
                      ? Math.max(0, Math.round(apiLeg.durationMillis / 60_000))
                      : stop.legDriveMin;
                    const folioOrCode = stop.workOrder.otFolio
                      ? `OT ${stop.workOrder.otFolio}`
                      : stop.workOrder.code;

                    return (
                      <button
                        key={stop.workOrder.id}
                        type="button"
                        onClick={() => setActiveInfoKey(`site-${stop.site.id}`)}
                        className="w-full text-left px-4 py-3 hover:bg-slate-50 transition-colors flex items-start gap-3"
                      >
                        <span
                          className={`mt-0.5 w-6 h-6 rounded-full font-mono text-xs font-bold flex items-center justify-center shrink-0 ${
                            stop.workOrder.priority === 'Urgente' &&
                            stop.workOrder.status !== 'Completada'
                              ? 'bg-red-600 text-white'
                              : stop.workOrder.status === 'Completada'
                              ? 'bg-emerald-700 text-white'
                              : 'bg-blue-700 text-white'
                          }`}
                        >
                          {stop.stopNumber}
                        </span>
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-mono font-semibold text-slate-700">
                              {stop.workOrder.scheduledTime} – {stop.scheduledEndTime}
                            </span>
                            <span className="text-[11px] font-medium text-slate-500 tabular-nums shrink-0">
                              +{legKm} km · {legMin} min
                            </span>
                          </div>
                          <p className="text-xs font-semibold text-slate-900 truncate">
                            {stop.site.name}
                          </p>
                          <p className="text-[11px] text-slate-500 truncate">
                            {folioOrCode} · {stop.workOrder.status} · {stop.workOrder.category}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            /* Quick Jump to Active Orders ETA in Point-to-Point mode */
            <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
              <div className="px-4 py-3.5 border-b border-slate-100">
                <h3 className="text-sm font-bold text-slate-900">Despachos activos por destino</h3>
              </div>
              <div className="divide-y divide-slate-100">
                {workOrders
                  .filter((wo) => wo.status !== 'Completada')
                  .map((wo) => {
                    const site = sites.find((s) => s.id === wo.siteId);
                    const crew = crews.find((c) => c.id === wo.assignedCrewId);
                    return (
                      <button
                        key={wo.id}
                        type="button"
                        onClick={() => {
                          setCustomPlace(null);
                          setSelectedSiteId(wo.siteId);
                          if (wo.assignedCrewId) setSelectedCrewId(wo.assignedCrewId);
                        }}
                        className="w-full text-left px-4 py-3 hover:bg-slate-50 transition-colors min-h-[56px]"
                      >
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-mono font-semibold text-slate-800">{wo.code}</span>
                          <span
                            className={`font-semibold tabular-nums inline-flex items-center gap-1 ${
                              wo.priority === 'Urgente' ? 'text-red-700' : 'text-blue-700'
                            }`}
                          >
                            <Clock className="w-3 h-3" aria-hidden="true" />
                            {wo.scheduledTime}
                          </span>
                        </div>
                        <p className="text-xs font-semibold text-slate-900 mt-0.5 truncate">
                          {site?.name}
                        </p>
                        <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                          {crew ? crew.name : 'Sin cuadrilla'} · {wo.category}
                        </p>
                      </button>
                    );
                  })}
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
};
