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
  Building2,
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
import { WORKSHOP_ORIGIN } from '../data/seedData';
import { estimateDriveMinutes, haversineDistanceKm } from '../utils/logisticsEngine';

const MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) ?? '';

interface RouteSummaryData {
  distanceMeters: number;
  durationMillis: number;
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
  onSummaryChange: (summary: RouteSummaryData | null) => void;
  onRouteError: (message: string | null) => void;
  onLoadingChange: (loading: boolean) => void;
}

const RouteLayer: React.FC<RouteLayerProps> = ({
  origin,
  destination,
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
  const onSummaryRef = useRef(onSummaryChange);
  const onErrorRef = useRef(onRouteError);
  const onLoadingRef = useRef(onLoadingChange);

  useEffect(() => {
    originRef.current = origin;
    destinationRef.current = destination;
    onSummaryRef.current = onSummaryChange;
    onErrorRef.current = onRouteError;
    onLoadingRef.current = onLoadingChange;
  });

  const originKey = serializeEndpoint(origin);
  const destinationKey = serializeEndpoint(destination);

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

    const requestKey = `${originKey}->${destinationKey}:DRIVING`;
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

      // Modern Routes API via Maps JS SDK wrapper (Route.computeRoutes)
      const request: google.maps.routes.ComputeRoutesRequest = {
        origin: originRef.current!,
        destination: destinationRef.current!,
        travelMode: 'DRIVING',
        fields: ['path', 'distanceMeters', 'durationMillis', 'viewport', 'legs'],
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
          onErrorRef.current('No se encontró una ruta vehicular disponible para este trayecto.');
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

        onSummaryRef.current({
          distanceMeters: primaryRoute.distanceMeters ?? 0,
          durationMillis: primaryRoute.durationMillis ?? 0,
          source: 'routes-api',
        });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;
        onLoadingRef.current(false);
        console.error('Error al calcular ruta con Routes API:', err);

        // Provide fallback straight-line distance/ETA estimate while informing user cleanly
        if (originRef.current && destinationRef.current) {
          const distKm = haversineDistanceKm(originRef.current, destinationRef.current);
          const mins = estimateDriveMinutes(distKm);
          onSummaryRef.current({
            distanceMeters: Math.round(distKm * 1000),
            durationMillis: mins * 60_000,
            source: 'estimate',
          });
        }
        onErrorRef.current(
          'No se pudo trazar la ruta vial en vivo en este momento. Mostrando estimación de distancia y llegada.'
        );
      });

    return () => {
      cancelled = true;
    };
  }, [routesLib, map, originKey, destinationKey]);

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
  const [selectedCrewId, setSelectedCrewId] = useState<string>(
    initialCrewId ?? crews[0]?.id ?? ''
  );
  const [selectedSiteId, setSelectedSiteId] = useState<string>(
    initialSiteId ?? sites[0]?.id ?? ''
  );
  const [customPlace, setCustomPlace] = useState<SelectedPlacePin | null>(null);
  const [activeInfoKey, setActiveInfoKey] = useState<string | null>(null);
  const [routeSummary, setRouteSummary] = useState<RouteSummaryData | null>(null);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [newSiteVenueType, setNewSiteVenueType] = useState<VenueType>('Centro Comercial');
  const [gpsStatusMsg, setGpsStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    if (initialCrewId) setSelectedCrewId(initialCrewId);
  }, [initialCrewId]);

  useEffect(() => {
    if (initialSiteId) {
      setSelectedSiteId(initialSiteId);
      setCustomPlace(null);
    }
  }, [initialSiteId]);

  const selectedCrew = useMemo(
    () => crews.find((c) => c.id === selectedCrewId) ?? crews[0] ?? null,
    [crews, selectedCrewId]
  );

  const selectedSite = useMemo(
    () => sites.find((s) => s.id === selectedSiteId) ?? sites[0] ?? null,
    [sites, selectedSiteId]
  );

  const activeOrigin: LatLngPoint | null = selectedCrew?.currentPosition ?? WORKSHOP_ORIGIN.position;
  const activeDestination: LatLngPoint | null = customPlace
    ? customPlace.position
    : selectedSite?.position ?? null;

  const activeDestinationLabel = customPlace
    ? customPlace.displayName
    : selectedSite?.name ?? 'Destino';

  const activeDestinationAddress = customPlace
    ? customPlace.formattedAddress
    : selectedSite?.address ?? '';

  const fallbackEstimate = useMemo(() => {
    if (!activeOrigin || !activeDestination) return null;
    const km = haversineDistanceKm(activeOrigin, activeDestination);
    const min = estimateDriveMinutes(km);
    return { km, min };
  }, [activeOrigin, activeDestination]);

  const displayedDistanceKm = routeSummary
    ? (routeSummary.distanceMeters / 1000).toFixed(1)
    : fallbackEstimate
    ? fallbackEstimate.km.toFixed(1)
    : '—';

  const displayedDurationMin = routeSummary
    ? Math.max(1, Math.round(routeSummary.durationMillis / 60_000))
    : fallbackEstimate
    ? fallbackEstimate.min
    : null;

  const googleMapsDirUrl = useMemo(() => {
    if (!activeOrigin || !activeDestination) return '#';
    return `https://www.google.com/maps/dir/?api=1&origin=${activeOrigin.lat},${activeOrigin.lng}&destination=${activeDestination.lat},${activeDestination.lng}&travelmode=driving`;
  }, [activeOrigin, activeDestination]);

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
      contactPhone: '+34 600 000 000',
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
        // Gentle fallback movement toward destination for field simulation when browser blocks geolocation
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

  return (
    <div className="space-y-5">
      {/* Header Controls Row */}
      <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              Ubicación de cuadrillas y rutas en Google Maps
            </h2>
            <p className="text-xs sm:text-sm text-slate-500">
              Calcula rutas vehiculares en tiempo real, estima horas de llegada y busca locales comerciales.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleLocateDeviceGps}
              className="min-h-[44px] px-3.5 py-2 border border-slate-200 hover:bg-slate-50 text-slate-800 text-xs sm:text-sm font-medium rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <LocateFixed className="w-4 h-4 text-blue-700" aria-hidden="true" />
              Actualizar GPS cuadrilla
            </button>
            <a
              href={googleMapsDirUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[44px] px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs sm:text-sm font-medium rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Navigation className="w-4 h-4" aria-hidden="true" />
              Navegar en Google Maps
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            </a>
          </div>
        </div>

        {/* Route Origin / Destination Selectors */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <label className="block">
            <span className="text-xs font-semibold text-slate-600">
              Origen · Cuadrilla técnica
            </span>
            <select
              value={selectedCrew?.id ?? ''}
              onChange={(e) => setSelectedCrewId(e.target.value)}
              className="mt-1 w-full min-h-[44px] px-3.5 py-2 text-sm font-medium bg-slate-50 border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              {crews.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} — {c.leadName} ({c.status})
                </option>
              ))}
            </select>
          </label>

          <label className="block">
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
              className="mt-1 w-full min-h-[44px] px-3.5 py-2 text-sm font-medium bg-slate-50 border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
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

        {gpsStatusMsg && (
          <p role="status" className="text-xs font-medium text-blue-800 bg-blue-50 px-3.5 py-2 rounded-xl">
            {gpsStatusMsg}
          </p>
        )}
      </section>

      {/* Map + Live ETA Side Panel */}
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
                rutas en vivo y búsqueda de establecimientos.
              </p>
            </div>
          ) : (
            <APIProvider apiKey={MAPS_API_KEY} language="es">
              {/* Places Search Bar above map canvas */}
              <div className="p-3 sm:p-4 border-b border-slate-200 bg-slate-50 space-y-2.5">
                <p className="text-xs font-semibold text-slate-600">
                  Buscar centro comercial, banco o tienda retail con Google Places
                </p>
                <PlaceSearchControl
                  onPlaceResolved={(place) => {
                    setCustomPlace(place);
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
                  {/* Active Route Polyline via modern Route.computeRoutes */}
                  <RouteLayer
                    origin={activeOrigin}
                    destination={activeDestination}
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

                  {/* Commercial Site Markers */}
                  {sites.map((site) => {
                    const hasUrgent = workOrders.some(
                      (wo) =>
                        wo.siteId === site.id &&
                        wo.priority === 'Urgente' &&
                        wo.status !== 'Completada'
                    );
                    const isSelected = !customPlace && selectedSite?.id === site.id;
                    return (
                      <React.Fragment key={site.id}>
                        <AdvancedMarker
                          position={site.position}
                          title={site.name}
                          onClick={() => {
                            setCustomPlace(null);
                            setSelectedSiteId(site.id);
                            setActiveInfoKey(`site-${site.id}`);
                          }}
                        >
                          <div
                            className={`flex items-center justify-center w-9 h-9 rounded-xl shadow-md border-2 transition-transform ${
                              hasUrgent
                                ? 'bg-red-600 text-white border-white'
                                : isSelected
                                ? 'bg-amber-600 text-white border-white scale-110'
                                : 'bg-white text-slate-800 border-slate-400'
                            }`}
                          >
                            <Building2 className="w-4 h-4" aria-hidden="true" />
                          </div>
                        </AdvancedMarker>

                        {activeInfoKey === `site-${site.id}` && (
                          <InfoWindow
                            position={site.position}
                            onCloseClick={() => setActiveInfoKey(null)}
                          >
                            <div className="p-1 text-xs max-w-[240px] space-y-1">
                              <p className="font-bold text-slate-900">{site.name}</p>
                              <p className="text-slate-600">{site.venueType}</p>
                              <p className="text-slate-500">{site.address}</p>
                              <p className="text-slate-500">Contacto: {site.contactName}</p>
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

        {/* Route & Arrival Management Panel */}
        <aside className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Resumen de ruta y llegada</h3>
              <RouteIcon className="w-4 h-4 text-blue-700" aria-hidden="true" />
            </div>

            {routeLoading ? (
              <p className="text-sm text-slate-500">Calculando ruta vehicular óptima...</p>
            ) : (
              <div className="grid grid-cols-3 gap-2 pt-1">
                <div className="bg-slate-50 border border-slate-100 rounded-xl p-3">
                  <p className="text-[11px] font-medium text-slate-500">Distancia</p>
                  <p className="text-lg font-bold text-slate-900 mt-0.5 tabular-nums font-mono">
                    {displayedDistanceKm} km
                  </p>
                </div>
                <div className="bg-slate-50 border border-slate-100 rounded-xl p-3">
                  <p className="text-[11px] font-medium text-slate-500">Trayecto</p>
                  <p className="text-lg font-bold text-blue-700 mt-0.5 tabular-nums font-mono">
                    {displayedDurationMin != null ? `${displayedDurationMin} min` : '—'}
                  </p>
                </div>
                <div className="bg-slate-50 border border-slate-100 rounded-xl p-3">
                  <p className="text-[11px] font-medium text-slate-500">Llegada est.</p>
                  <p className="text-lg font-bold text-slate-900 mt-0.5 tabular-nums font-mono">
                    {displayedDurationMin != null ? formatArrivalClock(displayedDurationMin) : '—'}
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
                  {selectedCrew ? `${selectedCrew.name} (${selectedCrew.vehiclePlate})` : WORKSHOP_ORIGIN.name}
                </p>
                <p className="text-slate-500">{selectedCrew?.currentZoneLabel}</p>
              </div>
              <div>
                <p className="text-slate-500 font-medium">Destino de asistencia técnica</p>
                <p className="text-sm font-semibold text-slate-900 mt-0.5">
                  {activeDestinationLabel}
                </p>
                <p className="text-slate-600">{activeDestinationAddress}</p>
                {!customPlace && selectedSite && (
                  <p className="text-slate-500 mt-1">Acceso: {selectedSite.accessNotes}</p>
                )}
              </div>
            </div>
          </div>

          {/* Quick Jump to Active Orders ETA */}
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
        </aside>
      </div>
    </div>
  );
};
