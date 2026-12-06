import { useCallback, useEffect, useRef, useState } from "react";
import {
  config,
  Map as MaptilerMap,
  Marker,
  type GeoJSONSource,
} from "@maptiler/sdk";
import "@maptiler/sdk/dist/maptiler-sdk.css";
import type { FeatureCollection } from "geojson";
import {
  CAMPUS_CENTERS,
  SERVICE_AREA_BOUNDS,
  isWithinServiceArea,
  type LatLng,
  type LocationSource,
} from "./surveyLogic.ts";

/**
 * Map-based location picker for the Updated Survey.
 *
 * - "Use my location" centres the map on the device's position and drops the
 *   pin there. If location permission was already granted it does this
 *   automatically; otherwise it waits for the tap, so the browser permission
 *   prompt never appears before the reporter has asked for it.
 * - Tapping the map moves the pin; the pin can also be dragged.
 * - A heatmap shows the general areas where reports have already been made.
 *
 * MapTiler (MapLibre) uses [lng, lat]; everything crossing this component's
 * boundary uses { latitude, longitude } to avoid swapping them by mistake.
 */

const AREA_SOURCE = "quick-survey-report-areas";
const AREA_LAYER = "quick-survey-report-heat";
const PIN_COLOR = "#d82f25";
const ACCURACY_WARNING_METERS = 100;

interface LocationPickerProps {
  value: LatLng | null;
  onChange: (point: LatLng, source: LocationSource) => void;
  areaPoints: LatLng[];
}

type GeoStatus =
  | { kind: "idle" }
  | { kind: "locating" }
  | { kind: "located"; accuracy: number }
  | { kind: "message"; text: string };

function toGeoJSON(points: LatLng[]): FeatureCollection {
  return {
    type: "FeatureCollection",
    features: points.map((p) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [p.longitude, p.latitude] },
      properties: {},
    })),
  };
}

function geolocationErrorText(error: GeolocationPositionError): string {
  switch (error.code) {
    case error.PERMISSION_DENIED:
      return "Location access is off. Tap the map to place the pin instead.";
    case error.TIMEOUT:
      return "Finding your location took too long. Tap the map to place the pin.";
    default:
      return "We couldn't find your location. Tap the map to place the pin.";
  }
}

export default function LocationPicker({
  value,
  onChange,
  areaPoints,
}: LocationPickerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MaptilerMap | null>(null);
  const markerRef = useRef<Marker | null>(null);
  const [styleReady, setStyleReady] = useState(false);
  const [status, setStatus] = useState<GeoStatus>({ kind: "idle" });

  // Map event handlers are bound once; read the latest props through refs.
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const valueRef = useRef(value);
  valueRef.current = value;

  const locate = useCallback(() => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setStatus({
        kind: "message",
        text: "This device can't share its location. Tap the map to place the pin.",
      });
      return;
    }

    setStatus({ kind: "locating" });
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const point = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        };
        if (!isWithinServiceArea(point)) {
          setStatus({
            kind: "message",
            text: "You appear to be off campus. Tap the map to mark where it happened.",
          });
          return;
        }
        onChangeRef.current(point, "gps");
        mapRef.current?.flyTo({
          center: [point.longitude, point.latitude],
          zoom: 17,
        });
        setStatus({ kind: "located", accuracy: position.coords.accuracy });
      },
      (error) => setStatus({ kind: "message", text: geolocationErrorText(error) }),
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 }
    );
  }, []);

  // Create the map once.
  useEffect(() => {
    if (!containerRef.current) return;

    config.apiKey = import.meta.env.VITE_MAP_KEY;

    const start = valueRef.current ?? CAMPUS_CENTERS["Notre-Dame"];
    const map = new MaptilerMap({
      container: containerRef.current,
      style: "streets-v4",
      center: [start.longitude, start.latitude],
      zoom: 16,
      minZoom: 14,
      maxZoom: 19,
      maxBounds: SERVICE_AREA_BOUNDS,
    });
    mapRef.current = map;

    map.on("click", (event) => {
      onChangeRef.current(
        { latitude: event.lngLat.lat, longitude: event.lngLat.lng },
        "pin"
      );
    });

    map.on("load", () => {
      map.addSource(AREA_SOURCE, {
        type: "geojson",
        data: toGeoJSON([]),
      });
      map.addLayer({
        id: AREA_LAYER,
        type: "heatmap",
        source: AREA_SOURCE,
        paint: {
          "heatmap-weight": 1,
          "heatmap-intensity": ["interpolate", ["linear"], ["zoom"], 14, 0.6, 18, 1.4],
          "heatmap-radius": ["interpolate", ["linear"], ["zoom"], 14, 18, 18, 48],
          "heatmap-opacity": 0.55,
          "heatmap-color": [
            "interpolate",
            ["linear"],
            ["heatmap-density"],
            0, "rgba(216, 47, 37, 0)",
            0.3, "rgba(222, 158, 54, 0.6)",
            0.7, "rgba(216, 47, 37, 0.8)",
            1, "rgba(112, 29, 82, 0.9)",
          ],
        },
      });
      setStyleReady(true);
    });

    return () => {
      markerRef.current?.remove();
      markerRef.current = null;
      map.remove();
      mapRef.current = null;
      setStyleReady(false);
    };
  }, []);

  // Locate automatically only when permission was already granted.
  useEffect(() => {
    let cancelled = false;
    navigator.permissions
      ?.query({ name: "geolocation" as PermissionName })
      .then((result) => {
        if (!cancelled && result.state === "granted" && !valueRef.current) {
          locate();
        }
      })
      .catch(() => {
        /* Permissions API unsupported: wait for the button. */
      });
    return () => {
      cancelled = true;
    };
  }, [locate]);

  // Keep the pin in sync with `value`.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!value) {
      markerRef.current?.remove();
      markerRef.current = null;
      return;
    }

    const lngLat: [number, number] = [value.longitude, value.latitude];
    if (!markerRef.current) {
      const marker = new Marker({ color: PIN_COLOR, draggable: true });
      marker.on("dragend", () => {
        const { lat, lng } = marker.getLngLat();
        onChangeRef.current({ latitude: lat, longitude: lng }, "pin");
      });
      markerRef.current = marker.setLngLat(lngLat).addTo(map);
    } else {
      markerRef.current.setLngLat(lngLat);
    }

    // A building picked from the list may be off-screen: bring it into view.
    if (!map.getBounds().contains(lngLat)) {
      map.easeTo({ center: lngLat, zoom: Math.max(map.getZoom(), 16) });
    }
  }, [value]);

  // Feed past reports into the heatmap.
  useEffect(() => {
    if (!styleReady) return;
    const source = mapRef.current?.getSource(AREA_SOURCE) as
      | GeoJSONSource
      | undefined;
    source?.setData(toGeoJSON(areaPoints));
  }, [areaPoints, styleReady]);

  return (
    <div className="qs-map-wrap">
      <div
        ref={containerRef}
        className="qs-map"
        role="application"
        aria-label="Map. Tap to mark where the incident happened."
      />
      <button
        type="button"
        className="qs-locate-btn"
        onClick={locate}
        disabled={status.kind === "locating"}
      >
        {status.kind === "locating" ? "Locating…" : "◎ Use my location"}
      </button>
      {status.kind === "message" && (
        <p className="qs-map-note" role="status">
          {status.text}
        </p>
      )}
      {status.kind === "located" &&
        status.accuracy > ACCURACY_WARNING_METERS && (
          <p className="qs-map-note" role="status">
            Your location is approximate (±{Math.round(status.accuracy)} m).
            Drag the pin if it's off.
          </p>
        )}
      {areaPoints.length > 0 && (
        <p className="qs-map-legend">
          <span className="qs-heat-swatch" aria-hidden="true" /> Shaded areas
          show where reports have been made.
        </p>
      )}
    </div>
  );
}
