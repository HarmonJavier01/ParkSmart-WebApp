import { useCallback, useState, useEffect, useRef, useMemo } from 'react';
import {
  GoogleMap,
  Marker,
  Circle,
  useJsApiLoader,
  Polygon,
  Polyline,
  InfoWindow
} from '@react-google-maps/api';
import {
  Compass,
  Navigation,
  Layers,
  Route as RouteIcon,
  Car,
  Bike,
  Footprints,
  X,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  RefreshCw,
  AlertCircle,
  LocateFixed
} from 'lucide-react';
import LotMarker from './LotMarker.jsx';
import SlotMarker from './SlotMarker.jsx';
import { manaoagBoundary } from '../../constants/manaoagBoundary.js';
import {
  computeRoute,
  haversineMeters,
  buildGoogleMapsDirectionsUrl
} from '../../services/routesService.js';

const containerStyle = {
  width: '100%',
  height: '100%',
  borderRadius: '0.75rem',
  position: 'relative'
};

const userBlueDotIcon = `data:image/svg+xml;utf8,${encodeURIComponent(`
  <svg xmlns="http://www.w3.org/2000/svg" width="34" height="34" viewBox="0 0 34 34">
    <circle cx="17" cy="17" r="14" fill="#4285F4" fill-opacity="0.25" />
    <circle cx="17" cy="17" r="8" fill="#FFFFFF" />
    <circle cx="17" cy="17" r="6" fill="#4285F4" />
  </svg>
`)}`;

const demoOriginIcon = `data:image/svg+xml;utf8,${encodeURIComponent(`
  <svg xmlns="http://www.w3.org/2000/svg" width="30" height="30" viewBox="0 0 30 30">
    <circle cx="15" cy="15" r="12" fill="#0f766e" fill-opacity="0.2" />
    <circle cx="15" cy="15" r="7" fill="#ffffff" />
    <circle cx="15" cy="15" r="5" fill="#0f766e" />
  </svg>
`)}`;

// Nearby Manaoag town center coordinates used only when user chooses "Preview Route" without GPS
const MANAOAG_PREVIEW_ORIGIN = {
  lat: 16.04295,
  lng: 120.48895,
  label: 'Manaoag Center (Preview)'
};

const TRAVEL_MODES = [
  { id: 'DRIVE', label: 'Drive', icon: Car },
  { id: 'TWO_WHEELER', label: 'Moto', icon: Bike },
  { id: 'WALK', label: 'Walk', icon: Footprints }
];

// Helper to calculate center of boundary polygon
const getPolygonCenter = (coords) => {
  if (!coords || coords.length === 0) return null;
  const sum = coords.reduce(
    (acc, p) => ({ lat: acc.lat + p.lat, lng: acc.lng + p.lng }),
    { lat: 0, lng: 0 }
  );
  return { lat: sum.lat / coords.length, lng: sum.lng / coords.length };
};

// Compound boundary polygon coordinates center
const boundaryCenter = getPolygonCenter(manaoagBoundary) || { lat: 16.04527, lng: 120.49119 };

// Exact custom GPS layout map matching the physical satellite lot arrangement in the schematic diagram
const LCC_SLOT_COORDINATES = {
  // Bottom-Left Entrance (Slots 01 to 04 along west side of entrance lane)
  1: { lat: 16.04478, lng: 120.49122 },
  2: { lat: 16.04486, lng: 120.49122 },
  3: { lat: 16.04494, lng: 120.49122 },
  4: { lat: 16.04502, lng: 120.49122 },

  // Bottom-Right Entrance (Slots 05 to 09 / 10 to 14 along east side below LCC building)
  5: { lat: 16.04478, lng: 120.49134 },
  6: { lat: 16.04486, lng: 120.49134 },
  7: { lat: 16.04494, lng: 120.49134 },
  8: { lat: 16.04502, lng: 120.49134 },
  9: { lat: 16.04510, lng: 120.49134 },

  // Diagonal / Angled Section (Slots 10 to 12 / 15 to 17)
  10: { lat: 16.04513, lng: 120.49117 },
  11: { lat: 16.04521, lng: 120.49111 },
  12: { lat: 16.04529, lng: 120.49105 },

  // Top-Left (Upper West Yard, Slots 13 to 19 / 18 to 27)
  13: { lat: 16.04537, lng: 120.49103 },
  14: { lat: 16.04544, lng: 120.49103 },
  15: { lat: 16.04551, lng: 120.49103 },
  16: { lat: 16.04558, lng: 120.49103 },
  17: { lat: 16.04565, lng: 120.49103 },
  18: { lat: 16.04572, lng: 120.49103 },
  19: { lat: 16.04579, lng: 120.49103 },

  // Top-Right (North of LCC Building, Slots 20 to 25 / 28 to 33)
  20: { lat: 16.04544, lng: 120.49134 },
  21: { lat: 16.04551, lng: 120.49134 },
  22: { lat: 16.04558, lng: 120.49134 },
  23: { lat: 16.04565, lng: 120.49134 },
  24: { lat: 16.04572, lng: 120.49134 },
  25: { lat: 16.04579, lng: 120.49134 },

  // Direct number aliases if slots 26 to 33 are passed
  26: { lat: 16.04572, lng: 120.49103 },
  27: { lat: 16.04579, lng: 120.49103 },
  28: { lat: 16.04544, lng: 120.49134 },
  29: { lat: 16.04551, lng: 120.49134 },
  30: { lat: 16.04558, lng: 120.49134 },
  31: { lat: 16.04565, lng: 120.49134 },
  32: { lat: 16.04572, lng: 120.49134 },
  33: { lat: 16.04579, lng: 120.49134 }
};

// Helper to calculate coordinate of each slot inside a parking row line
const getSlotCoordinates = (lot, slot, index, totalSlots) => {
  const isLCC = lot?.name && (lot.name.includes('Los Caballeros') || lot.name.includes('LCC'));

  if (isLCC) {
    let slotNum = index + 1;
    if (slot?.slotNumber) {
      const match = String(slot.slotNumber).match(/\d+/);
      if (match) slotNum = parseInt(match[0], 10);
    }
    if (LCC_SLOT_COORDINATES[slotNum]) {
      return LCC_SLOT_COORDINATES[slotNum];
    }
  }

  let latSpacing = 0.000006;
  let lngSpacing = 0.000018;

  const baseLat = isLCC ? boundaryCenter.lat : lot?.lat || boundaryCenter.lat;
  const baseLng = isLCC ? boundaryCenter.lng : lot?.lng || boundaryCenter.lng;

  if (lot?.name && lot.name.includes('Church')) {
    latSpacing = 0.000010;
    lngSpacing = 0.000004;
  } else if (lot?.name && lot.name.includes('Market')) {
    latSpacing = 0.000002;
    lngSpacing = 0.000015;
  }

  const startLatOffset = -((totalSlots - 1) / 2) * latSpacing;
  const startLngOffset = -((totalSlots - 1) / 2) * lngSpacing;

  return {
    lat: baseLat + startLatOffset + index * latSpacing,
    lng: baseLng + startLngOffset + index * lngSpacing
  };
};

const getLotDestination = (lot) => {
  if (!lot) return null;
  const isLCC = lot?.name && (lot.name.includes('Los Caballeros') || lot.name.includes('LCC'));
  if (isLCC) {
    return {
      lat: lot.lat || boundaryCenter.lat,
      lng: lot.lng || boundaryCenter.lng
    };
  }
  return {
    lat: lot.lat || boundaryCenter.lat,
    lng: lot.lng || boundaryCenter.lng
  };
};

const ParkingMap = ({
  lots = [],
  slots = null,
  center = { lat: 16.04527, lng: 120.49119 },
  zoom = 15,
  searchedPlace = null,
  hoveredLotId = null,
  selectedRouteLotId = null,
  routeRequestNonce = 0,
  enableDirections = true
}) => {
  const { isLoaded, loadError } = useJsApiLoader({
    googleMapsApiKey: import.meta.env.VITE_MAPS_API_KEY
  });

  const [map, setMap] = useState(null);
  const [userPos, setUserPos] = useState(null);
  const [demoOrigin, setDemoOrigin] = useState(null);
  const [geoStatus, setGeoStatus] = useState('idle');
  const [geoError, setGeoError] = useState(null);

  const [isNavigating, setIsNavigating] = useState(false);
  const [showRoute, setShowRoute] = useState(false);
  const [routeLotId, setRouteLotId] = useState(selectedRouteLotId);
  const [travelMode, setTravelMode] = useState('DRIVE');
  const [routeData, setRouteData] = useState(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [routeError, setRouteError] = useState(null);
  const [showSteps, setShowSteps] = useState(false);
  const [routeRefreshKey, setRouteRefreshKey] = useState(0);

  const [is3D, setIs3D] = useState(false);
  const [mapTypeId, setMapTypeId] = useState('hybrid');

  const mapRef = useRef(null);
  const watchIdRef = useRef(null);
  const isNavigatingRef = useRef(false);
  const userPosRef = useRef(null);
  const routeAbortRef = useRef(null);
  const hasFittedRouteRef = useRef(false);
  const lastRoutedRef = useRef({
    origin: null,
    originSource: null,
    destinationKey: null,
    travelMode: null,
    refreshKey: 0,
    hasRoute: false,
    timestamp: 0
  });

  useEffect(() => {
    isNavigatingRef.current = isNavigating;
  }, [isNavigating]);

  useEffect(() => {
    userPosRef.current = userPos;
  }, [userPos]);

  // Handle parent-triggered route requests (e.g. "Get Directions" button on LotCard or LotDetailPage)
  useEffect(() => {
    if (!enableDirections || routeRequestNonce <= 0) return;
    if (selectedRouteLotId) {
      setRouteLotId(selectedRouteLotId);
    }
    hasFittedRouteRef.current = false;
    setShowRoute(true);
  }, [routeRequestNonce, selectedRouteLotId, enableDirections]);

  const requestCurrentLocation = useCallback((shouldCenter = false) => {
    if (!navigator.geolocation) {
      setGeoStatus('unavailable');
      setGeoError('Geolocation is not supported by your browser.');
      return;
    }

    setGeoStatus('locating');
    setGeoError(null);

    navigator.geolocation.getCurrentPosition(
      (position) => {
        const pos = {
          lat: position.coords.latitude,
          lng: position.coords.longitude
        };
        setUserPos(pos);
        setDemoOrigin(null);
        setGeoStatus('ready');
        setGeoError(null);
        if (shouldCenter && mapRef.current) {
          mapRef.current.panTo(pos);
        }
      },
      (error) => {
        console.warn('Geolocation error:', error.message);
        setGeoStatus(error.code === 1 ? 'denied' : 'unavailable');
        setGeoError(
          error.code === 1
            ? 'Location access denied. Allow GPS or preview a route from Manaoag Center.'
            : 'Unable to detect your GPS location right now.'
        );
      },
      { enableHighAccuracy: true, timeout: 7000, maximumAge: 5000 }
    );
  }, []);

  // Fetch user location automatically on mount
  useEffect(() => {
    requestCurrentLocation(false);
  }, [requestCurrentLocation]);

  // Handle device orientation to rotate the map during compass navigation
  const handleOrientation = useCallback((event) => {
    if (!mapRef.current) return;

    let heading = 0;
    if (event.webkitCompassHeading !== undefined) {
      heading = event.webkitCompassHeading;
    } else if (event.alpha !== undefined && event.alpha !== null) {
      heading = 360 - event.alpha;
    }

    mapRef.current.setHeading(heading);
  }, []);

  // Continuous live GPS watch whenever routing or navigation mode is active
  useEffect(() => {
    if (!showRoute && !isNavigating) {
      if (watchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
      return;
    }

    if (!navigator.geolocation) return;

    if (watchIdRef.current === null) {
      watchIdRef.current = navigator.geolocation.watchPosition(
        (position) => {
          const pos = {
            lat: position.coords.latitude,
            lng: position.coords.longitude
          };
          setUserPos(pos);
          setDemoOrigin(null);
          setGeoStatus('ready');
          setGeoError(null);

          if (isNavigatingRef.current && mapRef.current) {
            mapRef.current.panTo(pos);
          }
        },
        (error) => {
          console.warn('Geolocation watch error:', error.message);
          if (!userPosRef.current) {
            setGeoStatus(error.code === 1 ? 'denied' : 'unavailable');
            setGeoError(
              error.code === 1
                ? 'Location access denied. Allow GPS or preview a route from Manaoag Center.'
                : 'Live GPS signal unavailable.'
            );
          }
        },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 2000 }
      );
    }

    return () => {
      if (watchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
    };
  }, [showRoute, isNavigating]);

  // Clean up orientation listeners and pending route requests on unmount
  useEffect(() => {
    return () => {
      if (watchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
      window.removeEventListener('deviceorientation', handleOrientation, true);
      window.removeEventListener('deviceorientationabsolute', handleOrientation, true);
      routeAbortRef.current?.abort();
    };
  }, [handleOrientation]);

  const activeRouteLot = useMemo(() => {
    if (!lots || lots.length === 0) return null;
    if (routeLotId) {
      const matched = lots.find((l) => String(l._id) === String(routeLotId));
      if (matched) return matched;
    }
    if (hoveredLotId) {
      const hovered = lots.find((l) => String(l._id) === String(hoveredLotId));
      if (hovered) return hovered;
    }
    return lots[0];
  }, [lots, routeLotId, hoveredLotId]);

  const routeDestination = useMemo(() => getLotDestination(activeRouteLot), [activeRouteLot]);
  const effectiveOrigin = userPos || demoOrigin;
  const originSource = userPos ? 'gps' : demoOrigin ? 'demo' : null;

  // Compute and dynamically refresh live route via Google Routes API v2
  useEffect(() => {
    if (!enableDirections || (!showRoute && !isNavigating)) {
      routeAbortRef.current?.abort();
      setRouteData(null);
      setRouteError(null);
      setRouteLoading(false);
      lastRoutedRef.current = {
        origin: null,
        originSource: null,
        destinationKey: null,
        travelMode: null,
        refreshKey: 0,
        hasRoute: false,
        timestamp: 0
      };
      return;
    }

    if (!effectiveOrigin || !routeDestination) {
      return;
    }

    const destinationKey = `${activeRouteLot?._id || activeRouteLot?.name || 'lot'}:${routeDestination.lat}:${routeDestination.lng}`;
    const movedMeters = haversineMeters(lastRoutedRef.current.origin, effectiveOrigin);
    const elapsedMs = Date.now() - lastRoutedRef.current.timestamp;
    const modeChanged = lastRoutedRef.current.travelMode !== travelMode;
    const destChanged = lastRoutedRef.current.destinationKey !== destinationKey;
    const sourceChanged = lastRoutedRef.current.originSource !== originSource;
    const refreshRequested = lastRoutedRef.current.refreshKey !== routeRefreshKey;

    const shouldFetch =
      !lastRoutedRef.current.hasRoute ||
      modeChanged ||
      destChanged ||
      sourceChanged ||
      refreshRequested ||
      (movedMeters >= 25 && elapsedMs >= 8000);

    if (!shouldFetch) return;

    routeAbortRef.current?.abort();
    const controller = new AbortController();
    routeAbortRef.current = controller;

    let cancelled = false;
    setRouteLoading(true);
    setRouteError(null);

    computeRoute({
      origin: effectiveOrigin,
      destination: routeDestination,
      travelMode,
      signal: controller.signal
    })
      .then((result) => {
        if (cancelled) return;
        lastRoutedRef.current = {
          origin: { lat: effectiveOrigin.lat, lng: effectiveOrigin.lng },
          originSource,
          destinationKey,
          travelMode,
          refreshKey: routeRefreshKey,
          hasRoute: true,
          timestamp: Date.now()
        };
        setRouteData(result);
        setRouteError(null);

        if (
          !hasFittedRouteRef.current &&
          mapRef.current &&
          window.google?.maps &&
          !isNavigatingRef.current
        ) {
          const bounds = new window.google.maps.LatLngBounds();
          bounds.extend(effectiveOrigin);
          bounds.extend(routeDestination);
          result.path.forEach((pt) => bounds.extend(pt));
          mapRef.current.fitBounds(bounds, { top: 72, right: 64, bottom: 72, left: 64 });
          hasFittedRouteRef.current = true;
        }
      })
      .catch((err) => {
        if (cancelled || err.name === 'AbortError') return;
        console.error('Google Routes API error:', err);
        setRouteError(err.message || 'Failed to calculate route.');
      })
      .finally(() => {
        if (!cancelled) setRouteLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    enableDirections,
    showRoute,
    isNavigating,
    effectiveOrigin?.lat,
    effectiveOrigin?.lng,
    originSource,
    routeDestination?.lat,
    routeDestination?.lng,
    activeRouteLot?._id,
    activeRouteLot?.name,
    travelMode,
    routeRefreshKey
  ]);

  const onLoad = useCallback((mapInstance) => {
    mapRef.current = mapInstance;
    setMap(mapInstance);
  }, []);

  const onUnmount = useCallback(() => {
    mapRef.current = null;
    setMap(null);
  }, []);

  const handleOpenDirectionsForLot = useCallback((lot) => {
    if (lot?._id) {
      setRouteLotId(lot._id);
    }
    hasFittedRouteRef.current = false;
    setShowRoute(true);
    if (mapRef.current && lot?.lat && lot?.lng) {
      mapRef.current.panTo({ lat: lot.lat, lng: lot.lng });
    }
  }, []);

  const handleToggleRoutePanel = () => {
    if (showRoute) {
      setShowRoute(false);
      setShowSteps(false);
    } else {
      hasFittedRouteRef.current = false;
      setShowRoute(true);
      if (!userPos && !demoOrigin) {
        requestCurrentLocation(false);
      }
    }
  };

  // Geolocation & Compass Navigation Toggle
  const toggleNavigationMode = async () => {
    if (!map) return;

    if (isNavigating) {
      setIsNavigating(false);
      window.removeEventListener('deviceorientation', handleOrientation, true);
      window.removeEventListener('deviceorientationabsolute', handleOrientation, true);

      map.setHeading(0);
      map.setTilt(0);
      setIs3D(false);
    } else {
      if (!navigator.geolocation) {
        alert('Geolocation is not supported by your browser');
        return;
      }

      setIsNavigating(true);
      if (enableDirections) {
        setShowRoute(true);
      }

      if (userPos) {
        map.panTo(userPos);
      }

      map.setTilt(45);
      setIs3D(true);

      if (
        typeof DeviceOrientationEvent !== 'undefined' &&
        typeof DeviceOrientationEvent.requestPermission === 'function'
      ) {
        try {
          const permission = await DeviceOrientationEvent.requestPermission();
          if (permission === 'granted') {
            window.addEventListener('deviceorientation', handleOrientation, true);
          } else {
            console.warn('Device orientation permission denied');
          }
        } catch (e) {
          console.error('Error requesting orientation permission:', e);
        }
      } else {
        if ('ondeviceorientationabsolute' in window) {
          window.addEventListener('deviceorientationabsolute', handleOrientation, true);
        } else {
          window.addEventListener('deviceorientation', handleOrientation, true);
        }
      }
    }
  };

  // Toggle between Roadmap, Terrain, and Hybrid map types
  const toggleMapType = () => {
    if (mapTypeId === 'roadmap') setMapTypeId('terrain');
    else if (mapTypeId === 'terrain') setMapTypeId('hybrid');
    else setMapTypeId('roadmap');
  };

  if (loadError) {
    return (
      <div className="w-full h-full rounded-xl flex items-center justify-center bg-gray-100 text-red-500">
        <p>Error loading Google Maps</p>
      </div>
    );
  }

  if (!isLoaded) {
    return (
      <div className="w-full h-full rounded-xl flex items-center justify-center bg-gray-100">
        <div className="flex flex-col items-center gap-2">
          <div className="w-8 h-8 border-4 border-teal-500 border-t-transparent rounded-full animate-spin" />
          <p className="text-sm text-gray-500 font-outfit">Loading map…</p>
        </div>
      </div>
    );
  }

  const routeActive = enableDirections && (showRoute || isNavigating);

  return (
    <div className="relative w-full h-full">
      <GoogleMap
        mapContainerStyle={containerStyle}
        center={center}
        zoom={zoom}
        onLoad={onLoad}
        onUnmount={onUnmount}
        mapTypeId={mapTypeId}
        options={{
          disableDefaultUI: false,
          zoomControl: true,
          rotateControl: true,
          tiltControl: true,
          mapTypeControl: false,
          streetViewControl: false,
          fullscreenControl: true,
          gestureHandling: 'greedy',
          styles: [
            {
              featureType: 'poi',
              elementType: 'labels',
              stylers: [{ visibility: 'off' }]
            }
          ]
        }}
      >
        {/* Draw the administrative boundary polygon outline of Manaoag, Pangasinan */}
        {manaoagBoundary && manaoagBoundary.length > 0 && (
          <Polygon
            paths={manaoagBoundary}
            options={{
              strokeColor: '#0f766e',
              strokeOpacity: 0.8,
              strokeWeight: 3.5,
              fillColor: '#0f766e',
              fillOpacity: 0.06,
              clickable: false,
              zIndex: 1
            }}
          />
        )}

        {/* Draw circle boundary scope for every parking lot on the map */}
        {lots.map((lot) => {
          const isLCC = lot?.name && (lot.name.includes('Los Caballeros') || lot.name.includes('LCC'));
          const circleCenter = isLCC
            ? boundaryCenter
            : { lat: lot.lat || boundaryCenter.lat, lng: lot.lng || boundaryCenter.lng };
          return (
            <Circle
              key={`boundary-${lot._id}`}
              center={circleCenter}
              radius={lots.length === 1 ? 42 : 50}
              options={{
                strokeColor: '#0d9488',
                strokeOpacity: 0.7,
                strokeWeight: 2,
                fillColor: '#0d9488',
                fillOpacity: 0.1,
                clickable: false,
                zIndex: -1
              }}
            />
          );
        })}

        {/* Render Google Routes API v2 Polyline */}
        {routeActive && routeData?.path?.length > 1 && (
          <>
            <Polyline
              path={routeData.path}
              options={{
                strokeColor: '#064e3b',
                strokeOpacity: 0.9,
                strokeWeight: 8,
                geodesic: true,
                zIndex: 9
              }}
            />
            <Polyline
              path={routeData.path}
              options={{
                strokeColor: '#14b8a6',
                strokeOpacity: 1,
                strokeWeight: 5,
                geodesic: true,
                zIndex: 10
              }}
            />
          </>
        )}

        {slots && slots.length > 0 ? (
          // Slot-level detail view: render individual slots as red/green circular markers
          slots.map((slot, index) => {
            const pos = getSlotCoordinates(lots[0], slot, index, slots.length);
            return <SlotMarker key={slot._id || index} slot={slot} position={pos} />;
          })
        ) : (
          // General view: render standard lot markers
          lots.map((lot) => (
            <LotMarker
              key={lot._id}
              lot={lot}
              isHovered={hoveredLotId === lot._id}
              onGetDirections={() => handleOpenDirectionsForLot(lot)}
            />
          ))
        )}

        {/* Searched Place Marker */}
        {searchedPlace && (
          <Marker
            position={searchedPlace}
            icon={{
              url: 'https://maps.google.com/mapfiles/ms/icons/blue-dot.png',
              scaledSize: { width: 40, height: 40 }
            }}
            animation={1}
          />
        )}

        {/* Preview Demo Origin Marker when GPS is unavailable */}
        {!userPos && demoOrigin && routeActive && (
          <Marker
            position={{ lat: demoOrigin.lat, lng: demoOrigin.lng }}
            title={demoOrigin.label}
            icon={{
              url: demoOriginIcon,
              scaledSize: new window.google.maps.Size(30, 30),
              anchor: new window.google.maps.Point(15, 15)
            }}
          />
        )}

        {/* User Geolocation Pulse Marker */}
        {userPos && (
          <>
            <Marker
              position={userPos}
              icon={{
                url: userBlueDotIcon,
                scaledSize: new window.google.maps.Size(34, 34),
                anchor: new window.google.maps.Point(17, 17)
              }}
            />
            {isNavigating && (
              <InfoWindow
                position={userPos}
                options={{
                  pixelOffset: new window.google.maps.Size(0, -20),
                  disableAutoPan: true
                }}
              >
                <div className="px-2 py-0.5 font-outfit text-[10px] font-bold text-gray-700 bg-white rounded-md shadow-sm border border-gray-100">
                  Your location
                </div>
              </InfoWindow>
            )}
          </>
        )}
      </GoogleMap>

      {/* Live Google Routes API HUD Panel */}
      {routeActive && activeRouteLot && (
        <div className="absolute top-4 left-4 z-20 w-72 sm:w-80 max-w-[calc(100%-2rem)] bg-white/95 backdrop-blur-md rounded-2xl shadow-xl border border-teal-500/20 font-outfit overflow-hidden">
          {/* Header */}
          <div className="px-4 py-3 bg-gradient-to-r from-[#063b31] to-teal-700 text-white flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
                <span className="text-[10px] font-bold uppercase tracking-wider text-teal-100">
                  Live Routes API
                </span>
              </div>
              <h4 className="font-bold text-sm truncate mt-0.5">{activeRouteLot.name}</h4>
            </div>
            <button
              onClick={() => {
                setShowRoute(false);
                setShowSteps(false);
                if (isNavigating) {
                  toggleNavigationMode();
                }
              }}
              className="p-1 rounded-full hover:bg-white/15 text-teal-100 hover:text-white transition shrink-0"
              title="Close Directions"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Travel Mode Switcher */}
          <div className="px-3 pt-2.5 pb-2 border-b border-gray-100 flex items-center gap-1.5 bg-gray-50/70">
            {TRAVEL_MODES.map((mode) => {
              const Icon = mode.icon;
              const isSelected = travelMode === mode.id;
              return (
                <button
                  key={mode.id}
                  onClick={() => {
                    hasFittedRouteRef.current = false;
                    setTravelMode(mode.id);
                  }}
                  className={`flex-1 flex items-center justify-center gap-1 py-1.5 px-2 rounded-xl text-xs font-bold transition ${
                    isSelected
                      ? 'bg-teal-600 text-white shadow-sm'
                      : 'bg-white text-gray-600 hover:bg-gray-100 border border-gray-200/70'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{mode.label}</span>
                </button>
              );
            })}
          </div>

          {/* Body */}
          <div className="p-3.5 space-y-3">
            {!effectiveOrigin ? (
              <div className="space-y-2.5 text-xs">
                <div className="flex items-start gap-2 text-amber-700 bg-amber-50 border border-amber-200/70 rounded-xl p-2.5">
                  <LocateFixed className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                  <p className="leading-snug font-medium">
                    {geoStatus === 'locating'
                      ? 'Detecting your live GPS location…'
                      : geoError || 'Enable GPS location to calculate a real-time route.'}
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={() => requestCurrentLocation(true)}
                    className="flex-1 py-2 px-3 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-bold text-xs transition flex items-center justify-center gap-1"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Retry GPS</span>
                  </button>
                  <button
                    onClick={() => {
                      hasFittedRouteRef.current = false;
                      setDemoOrigin(MANAOAG_PREVIEW_ORIGIN);
                    }}
                    className="flex-1 py-2 px-3 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold text-xs transition"
                  >
                    Preview Route
                  </button>
                </div>
              </div>
            ) : routeLoading && !routeData ? (
              <div className="flex items-center gap-2.5 py-2 text-xs text-gray-600 font-semibold">
                <div className="w-4 h-4 border-2 border-teal-600 border-t-transparent rounded-full animate-spin shrink-0" />
                <span>Computing live traffic route…</span>
              </div>
            ) : routeError ? (
              <div className="space-y-2.5 text-xs">
                <div className="flex items-start gap-2 text-red-700 bg-red-50 border border-red-200 rounded-xl p-2.5">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                  <p className="leading-snug font-medium">{routeError}</p>
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={() => {
                      hasFittedRouteRef.current = false;
                      setRouteRefreshKey((k) => k + 1);
                    }}
                    className="flex-1 py-2 px-3 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-bold text-xs transition flex items-center justify-center gap-1"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Retry</span>
                  </button>
                  {routeDestination && (
                    <a
                      href={buildGoogleMapsDirectionsUrl(effectiveOrigin, routeDestination, travelMode)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex-1 py-2 px-3 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold text-xs transition flex items-center justify-center gap-1"
                    >
                      <span>Google Maps</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              </div>
            ) : routeData ? (
              <>
                {/* ETA & Distance */}
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="flex items-baseline gap-2">
                      <span className="text-xl font-black text-[#063b31]">
                        {routeData.durationText}
                      </span>
                      <span className="text-xs font-bold text-gray-500">
                        ({routeData.distanceText})
                      </span>
                    </div>
                    <p className="text-[11px] font-semibold text-gray-500 flex items-center gap-1.5 mt-0.5">
                      {demoOrigin && !userPos ? (
                        <>
                          <span className="text-amber-600 font-bold">Preview origin</span>
                          <button
                            onClick={() => requestCurrentLocation(false)}
                            className="text-teal-600 hover:underline font-bold"
                          >
                            Use GPS
                          </button>
                        </>
                      ) : (
                        <>
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              routeLoading ? 'bg-amber-400 animate-ping' : 'bg-emerald-500'
                            }`}
                          />
                          <span>
                            {routeData.hasTrafficDelay
                              ? 'Traffic-aware ETA • Heavy traffic'
                              : travelMode === 'WALK'
                                ? 'Live GPS walking route'
                                : 'Traffic-aware live ETA'}
                          </span>
                        </>
                      )}
                    </p>
                  </div>

                  <button
                    onClick={() => {
                      hasFittedRouteRef.current = false;
                      setRouteRefreshKey((k) => k + 1);
                    }}
                    title="Refresh live route"
                    className="p-2 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-600 transition shrink-0"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${routeLoading ? 'animate-spin' : ''}`} />
                  </button>
                </div>

                {/* Next Turn Instruction */}
                {routeData.steps.length > 0 && (
                  <div className="bg-teal-50/70 border border-teal-100 rounded-xl p-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-extrabold uppercase tracking-wider text-teal-700">
                        Next step • {routeData.steps[0].distanceText}
                      </span>
                      {routeData.steps.length > 1 && (
                        <button
                          onClick={() => setShowSteps((prev) => !prev)}
                          className="text-[11px] font-bold text-teal-700 hover:text-teal-900 flex items-center gap-0.5"
                        >
                          <span>
                            {showSteps ? 'Hide' : `Steps (${routeData.steps.length})`}
                          </span>
                          {showSteps ? (
                            <ChevronUp className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                        </button>
                      )}
                    </div>
                    <p className="text-gray-800 font-semibold mt-1 leading-snug">
                      {routeData.steps[0].instruction}
                    </p>
                  </div>
                )}

                {/* Expandable Turn-by-Turn List */}
                {showSteps && routeData.steps.length > 1 && (
                  <div className="max-h-40 overflow-y-auto divide-y divide-gray-100 border border-gray-100 rounded-xl bg-white px-2.5">
                    {routeData.steps.map((step, idx) => (
                      <div key={step.id} className="py-2 text-xs flex items-start gap-2">
                        <span className="w-4 h-4 rounded-full bg-teal-100 text-teal-700 font-bold text-[10px] flex items-center justify-center shrink-0 mt-0.5">
                          {idx + 1}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-gray-700 font-medium leading-snug">{step.instruction}</p>
                          <span className="text-[10px] text-gray-400 font-semibold">
                            {step.distanceText} • {step.durationText}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Actions */}
                <div className="flex gap-2 pt-0.5">
                  <button
                    onClick={toggleNavigationMode}
                    className={`flex-1 py-2 px-3 rounded-xl font-bold text-xs transition flex items-center justify-center gap-1.5 ${
                      isNavigating
                        ? 'bg-red-500 hover:bg-red-600 text-white'
                        : 'bg-[#063b31] hover:bg-[#042c25] text-white'
                    }`}
                  >
                    <Navigation className="w-3.5 h-3.5" />
                    <span>{isNavigating ? 'Stop Nav' : 'Live Nav'}</span>
                  </button>
                  {routeDestination && (
                    <a
                      href={buildGoogleMapsDirectionsUrl(effectiveOrigin, routeDestination, travelMode)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="py-2 px-3 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold text-xs transition flex items-center justify-center gap-1"
                      title="Open in Google Maps"
                    >
                      <span>Maps</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              </>
            ) : null}
          </div>
        </div>
      )}

      {/* Floating Navigation & Perspective HUD Panel */}
      <div className="absolute bottom-6 right-16 z-10 flex flex-col gap-3">
        {/* Toggle Map Type button */}
        <button
          onClick={toggleMapType}
          title="Change Map Style (Roadmap / Terrain / Hybrid)"
          className="relative w-12 h-12 bg-white/95 backdrop-blur shadow-lg border border-gray-100 rounded-2xl flex items-center justify-center transition-all duration-300 hover:scale-105 active:scale-95 text-gray-600 hover:text-gray-800"
        >
          <Layers className="w-5 h-5" />
          <span className="absolute -top-1.5 -right-1.5 text-[7px] font-extrabold px-1 py-0.5 rounded-full bg-teal-600 text-white uppercase tracking-tighter leading-none scale-90">
            {mapTypeId === 'hybrid' ? 'Sat' : mapTypeId === 'terrain' ? 'Terr' : 'Map'}
          </span>
        </button>

        {/* Toggle Live Routes API Directions button */}
        {enableDirections && activeRouteLot && (
          <button
            onClick={handleToggleRoutePanel}
            title={showRoute ? 'Hide Live Route' : 'Show Live Route (Routes API)'}
            className={`relative w-12 h-12 bg-white/95 backdrop-blur shadow-lg border rounded-2xl flex items-center justify-center transition-all duration-300 hover:scale-105 active:scale-95 ${
              showRoute
                ? 'text-teal-700 border-teal-400 bg-teal-50'
                : 'text-gray-600 hover:text-gray-800 border-gray-100'
            }`}
          >
            <RouteIcon className="w-5 h-5" />
            <span className="absolute -top-1.5 -right-1.5 text-[7px] font-extrabold px-1.5 py-0.5 rounded-full bg-teal-600 text-white uppercase tracking-tighter leading-none">
              {showRoute && routeData ? routeData.durationText.replace(' mins', 'm').replace(' min', 'm') : 'Go'}
            </span>
          </button>
        )}

        {/* Dynamic Orientation Compass Navigation button */}
        <button
          onClick={toggleNavigationMode}
          title="Toggle Rotation Compass Navigation"
          className={`relative w-12 h-12 bg-white/95 backdrop-blur shadow-lg border border-gray-100 rounded-2xl flex items-center justify-center transition-all duration-300 hover:scale-105 active:scale-95 ${
            isNavigating
              ? 'text-parking-primary border-parking-primary/30 bg-teal-50 animate-pulse'
              : 'text-gray-600 hover:text-gray-800'
          }`}
        >
          {isNavigating ? (
            <Navigation className="w-5 h-5 rotate-45 text-parking-primary fill-parking-primary" />
          ) : (
            <Compass className="w-5 h-5 text-gray-600" />
          )}
        </button>
      </div>
    </div>
  );
};

export default ParkingMap;
