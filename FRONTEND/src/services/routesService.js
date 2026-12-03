const ROUTES_API_ENDPOINT = 'https://routes.googleapis.com/directions/v2:computeRoutes';

const FIELD_MASK = [
  'routes.duration',
  'routes.staticDuration',
  'routes.distanceMeters',
  'routes.polyline.encodedPolyline',
  'routes.legs.duration',
  'routes.legs.distanceMeters',
  'routes.legs.steps.distanceMeters',
  'routes.legs.steps.staticDuration',
  'routes.legs.steps.navigationInstruction'
].join(',');

/**
 * Decode a Google Encoded Polyline string into an array of { lat, lng } points.
 */
export const decodePolyline = (encoded) => {
  if (!encoded || typeof encoded !== 'string') return [];

  const points = [];
  let index = 0;
  let lat = 0;
  let lng = 0;

  while (index < encoded.length) {
    let result = 0;
    let shift = 0;
    let byte;

    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index < encoded.length);

    const deltaLat = result & 1 ? ~(result >> 1) : result >> 1;
    lat += deltaLat;

    result = 0;
    shift = 0;

    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index < encoded.length);

    const deltaLng = result & 1 ? ~(result >> 1) : result >> 1;
    lng += deltaLng;

    points.push({
      lat: lat / 1e5,
      lng: lng / 1e5
    });
  }

  return points;
};

/**
 * Parse Google Routes API protobuf Duration string (e.g. "342s") into whole seconds.
 */
export const parseDurationSeconds = (durationStr) => {
  if (!durationStr) return 0;
  const parsed = parseFloat(String(durationStr).replace('s', ''));
  return Number.isFinite(parsed) ? Math.round(parsed) : 0;
};

export const formatDuration = (seconds) => {
  if (!seconds || seconds < 60) return '< 1 min';
  const totalMinutes = Math.round(seconds / 60);
  if (totalMinutes < 60) {
    return `${totalMinutes} ${totalMinutes === 1 ? 'min' : 'mins'}`;
  }
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (mins === 0) return `${hours} ${hours === 1 ? 'hr' : 'hrs'}`;
  return `${hours} ${hours === 1 ? 'hr' : 'hrs'} ${mins} ${mins === 1 ? 'min' : 'mins'}`;
};

export const formatDistance = (meters) => {
  if (!Number.isFinite(meters) || meters <= 0) return '0 m';
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
};

/**
 * Calculate great-circle distance in meters between two { lat, lng } coordinates.
 */
export const haversineMeters = (a, b) => {
  if (!a || !b) return Infinity;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);

  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
};

export const buildGoogleMapsDirectionsUrl = (origin, destination, travelMode = 'DRIVE') => {
  const modeMap = {
    DRIVE: 'driving',
    TWO_WHEELER: 'two-wheeler',
    WALK: 'walking'
  };
  const params = new URLSearchParams({
    api: '1',
    destination: `${destination.lat},${destination.lng}`,
    travelmode: modeMap[travelMode] || 'driving'
  });
  if (origin?.lat != null && origin?.lng != null) {
    params.set('origin', `${origin.lat},${origin.lng}`);
  }
  return `https://www.google.com/maps/dir/?${params.toString()}`;
};

/**
 * Compute a real-time route using the Google Maps Platform Routes API v2.
 */
export const computeRoute = async ({
  origin,
  destination,
  travelMode = 'DRIVE',
  signal
}) => {
  const apiKey = import.meta.env.VITE_MAPS_API_KEY;
  if (!apiKey) {
    throw new Error('Google Maps API key (VITE_MAPS_API_KEY) is not configured.');
  }
  if (
    origin?.lat == null ||
    origin?.lng == null ||
    destination?.lat == null ||
    destination?.lng == null
  ) {
    throw new Error('Valid origin and destination coordinates are required.');
  }

  const requestBody = {
    origin: {
      location: {
        latLng: {
          latitude: Number(origin.lat),
          longitude: Number(origin.lng)
        }
      }
    },
    destination: {
      location: {
        latLng: {
          latitude: Number(destination.lat),
          longitude: Number(destination.lng)
        }
      }
    },
    travelMode,
    computeAlternativeRoutes: false,
    languageCode: 'en-US',
    units: 'METRIC'
  };

  if (travelMode === 'DRIVE' || travelMode === 'TWO_WHEELER') {
    requestBody.routingPreference = 'TRAFFIC_AWARE';
  }

  const response = await fetch(ROUTES_API_ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': apiKey,
      'X-Goog-FieldMask': FIELD_MASK
    },
    body: JSON.stringify(requestBody),
    signal
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    const apiMessage = data?.error?.message || `Routes API request failed (${response.status})`;
    if (response.status === 403) {
      throw new Error(
        `${apiMessage} — Make sure the "Routes API" is enabled for your API key in Google Cloud Console.`
      );
    }
    throw new Error(apiMessage);
  }

  const primaryRoute = data?.routes?.[0];
  if (!primaryRoute) {
    throw new Error('No route found between your location and this parking lot.');
  }

  const leg = primaryRoute.legs?.[0];
  const durationSeconds = parseDurationSeconds(primaryRoute.duration || leg?.duration);
  const staticDurationSeconds = parseDurationSeconds(primaryRoute.staticDuration);
  const distanceMeters = primaryRoute.distanceMeters ?? leg?.distanceMeters ?? 0;
  const path = decodePolyline(primaryRoute.polyline?.encodedPolyline);

  const steps = (leg?.steps || [])
    .filter((step) => step?.navigationInstruction?.instructions)
    .map((step, index) => ({
      id: `${index}-${step.navigationInstruction?.maneuver || 'STEP'}`,
      instruction: step.navigationInstruction.instructions,
      maneuver: step.navigationInstruction.maneuver || 'STRAIGHT',
      distanceMeters: step.distanceMeters || 0,
      distanceText: formatDistance(step.distanceMeters || 0),
      durationSeconds: parseDurationSeconds(step.staticDuration),
      durationText: formatDuration(parseDurationSeconds(step.staticDuration))
    }));

  return {
    path,
    durationSeconds,
    staticDurationSeconds,
    durationText: formatDuration(durationSeconds),
    distanceMeters,
    distanceText: formatDistance(distanceMeters),
    hasTrafficDelay: staticDurationSeconds > 0 && durationSeconds > staticDurationSeconds + 60,
    travelMode,
    steps,
    updatedAt: new Date().toISOString()
  };
};

export default {
  computeRoute,
  decodePolyline,
  parseDurationSeconds,
  formatDuration,
  formatDistance,
  haversineMeters,
  buildGoogleMapsDirectionsUrl
};
