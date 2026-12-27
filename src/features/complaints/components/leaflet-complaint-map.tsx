"use client";

import * as React from "react";
import { MapPin, RotateCcw } from "lucide-react";
import "leaflet/dist/leaflet.css";
import type L from "leaflet";
import { Button } from "@/components/ui";
import { cn } from "@/utils";

const INDIA_DEFAULT_CENTER: [number, number] = [20.5937, 78.9629];
const INDIA_DEFAULT_ZOOM = 5;
const PIN_DEFAULT_ZOOM = 16;

export interface LeafletComplaintMapProps {
  tileUrlTemplate?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  interactive?: boolean;
  onCoordinatesSelect?: (coords: { latitude: number; longitude: number }) => void;
  onClearCoordinates?: () => void;
  markerLabel?: string;
  heightClassName?: string;
  className?: string;
}

function createPinMarkerHtml(): string {
  return `<div style="display:flex;align-items:center;justify-content:center;width:28px;height:36px;">
    <svg xmlns="http://www.w3.org/2000/svg" width="28" height="36" viewBox="0 0 28 36" fill="none" aria-hidden="true">
      <path d="M14 1C6.82 1 1 6.82 1 14c0 9.6 13 21 13 21s13-11.4 13-21C27 6.82 21.18 1 14 1Z" fill="#0f2942" stroke="#ffffff" stroke-width="2"/>
      <circle cx="14" cy="14" r="5" fill="#06b6d4"/>
    </svg>
  </div>`;
}

function hasValidCoordinates(
  lat: number | null | undefined,
  lng: number | null | undefined
): lat is number {
  return (
    typeof lat === "number" &&
    typeof lng === "number" &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

export function LeafletComplaintMap({
  tileUrlTemplate,
  latitude,
  longitude,
  interactive = false,
  onCoordinatesSelect,
  onClearCoordinates,
  markerLabel = "Selected complaint location",
  heightClassName = "h-64 sm:h-72",
  className,
}: LeafletComplaintMapProps) {
  const containerRef = React.useRef<HTMLDivElement>(null);
  const mapRef = React.useRef<L.Map | null>(null);
  const markerRef = React.useRef<L.Marker | null>(null);
  const leafletRef = React.useRef<typeof L | null>(null);
  const onSelectRef = React.useRef(onCoordinatesSelect);

  React.useEffect(() => {
    onSelectRef.current = onCoordinatesSelect;
  }, [onCoordinatesSelect]);

  const coordsReady = hasValidCoordinates(latitude, longitude);
  const initialCoordsRef = React.useRef<{
    hasPin: boolean;
    lat: number;
    lng: number;
  }>({
    hasPin: coordsReady,
    lat: coordsReady ? (latitude as number) : INDIA_DEFAULT_CENTER[0],
    lng: coordsReady ? (longitude as number) : INDIA_DEFAULT_CENTER[1],
  });

  const [mapReady, setMapReady] = React.useState(false);
  const [tileError, setTileError] = React.useState(false);

  React.useEffect(() => {
    if (!tileUrlTemplate || !containerRef.current) {
      return;
    }

    let cancelled = false;
    let instance: L.Map | null = null;

    async function initLeaflet() {
      const leafletModule = await import("leaflet");
      if (cancelled || !containerRef.current) {
        return;
      }

      const Leaflet = leafletModule.default ?? leafletModule;
      leafletRef.current = Leaflet;

      const { hasPin, lat, lng } = initialCoordsRef.current;

      instance = Leaflet.map(containerRef.current, {
        center: hasPin ? [lat, lng] : INDIA_DEFAULT_CENTER,
        zoom: hasPin ? PIN_DEFAULT_ZOOM : INDIA_DEFAULT_ZOOM,
        zoomControl: false,
        scrollWheelZoom: interactive,
      });

      Leaflet.control.zoom({ position: "topright" }).addTo(instance);

      const tileLayer = Leaflet.tileLayer(tileUrlTemplate!, {
        attribution:
          '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors',
        maxZoom: 19,
      });

      tileLayer.on("tileerror", () => {
        if (!cancelled) {
          setTileError(true);
        }
      });
      tileLayer.on("tileload", () => {
        if (!cancelled) {
          setTileError(false);
        }
      });

      tileLayer.addTo(instance);

      const pinIcon = Leaflet.divIcon({
        className: "civicpulse-leaflet-pin",
        html: createPinMarkerHtml(),
        iconSize: [28, 36],
        iconAnchor: [14, 36],
        popupAnchor: [0, -34],
      });

      const attachOrMoveMarker = (nextLat: number, nextLng: number) => {
        if (!instance) return;
        if (!markerRef.current) {
          const marker = Leaflet.marker([nextLat, nextLng], {
            icon: pinIcon,
            draggable: interactive,
            title: markerLabel,
            alt: markerLabel,
          }).addTo(instance);

          if (markerLabel) {
            marker.bindPopup(markerLabel);
          }

          if (interactive) {
            marker.on("dragend", () => {
              const pos = marker.getLatLng();
              onSelectRef.current?.({
                latitude: Number(pos.lat.toFixed(6)),
                longitude: Number(pos.lng.toFixed(6)),
              });
            });
          }

          markerRef.current = marker;
        } else {
          markerRef.current.setLatLng([nextLat, nextLng]);
        }
      };

      if (hasPin) {
        attachOrMoveMarker(lat, lng);
      }

      if (interactive) {
        instance.on("click", (event: L.LeafletMouseEvent) => {
          const nextLat = Number(event.latlng.lat.toFixed(6));
          const nextLng = Number(event.latlng.lng.toFixed(6));
          attachOrMoveMarker(nextLat, nextLng);
          onSelectRef.current?.({ latitude: nextLat, longitude: nextLng });
        });
      }

      mapRef.current = instance;
      if (!cancelled) {
        setMapReady(true);
      }
    }

    void initLeaflet();

    return () => {
      cancelled = true;
      markerRef.current = null;
      mapRef.current = null;
      setMapReady(false);
      if (instance) {
        instance.remove();
      }
    };
  }, [interactive, markerLabel, tileUrlTemplate]);

  // Keep map marker & viewport synchronized with prop coordinates (e.g. GPS capture or manual inputs)
  React.useEffect(() => {
    const map = mapRef.current;
    const Leaflet = leafletRef.current;
    if (!map || !Leaflet || !mapReady) {
      return;
    }

    if (hasValidCoordinates(latitude, longitude)) {
      const nextLat = latitude as number;
      const nextLng = longitude as number;

      if (!markerRef.current) {
        const pinIcon = Leaflet.divIcon({
          className: "civicpulse-leaflet-pin",
          html: createPinMarkerHtml(),
          iconSize: [28, 36],
          iconAnchor: [14, 36],
          popupAnchor: [0, -34],
        });
        const marker = Leaflet.marker([nextLat, nextLng], {
          icon: pinIcon,
          draggable: interactive,
          title: markerLabel,
          alt: markerLabel,
        }).addTo(map);
        if (markerLabel) {
          marker.bindPopup(markerLabel);
        }
        if (interactive) {
          marker.on("dragend", () => {
            const pos = marker.getLatLng();
            onSelectRef.current?.({
              latitude: Number(pos.lat.toFixed(6)),
              longitude: Number(pos.lng.toFixed(6)),
            });
          });
        }
        markerRef.current = marker;
      } else {
        markerRef.current.setLatLng([nextLat, nextLng]);
      }

      const targetZoom = Math.max(map.getZoom(), PIN_DEFAULT_ZOOM);
      map.setView([nextLat, nextLng], targetZoom, { animate: false });
    } else if (markerRef.current) {
      markerRef.current.remove();
      markerRef.current = null;
      map.setView(INDIA_DEFAULT_CENTER, INDIA_DEFAULT_ZOOM, { animate: false });
    }
  }, [interactive, latitude, longitude, mapReady, markerLabel]);

  if (!tileUrlTemplate) {
    return (
      <div
        role="status"
        className={cn(
          "rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900",
          className
        )}
      >
        <p className="font-semibold">OpenStreetMap tile layer not configured</p>
        <p className="mt-1 text-amber-800">
          Set <code className="font-mono">MAP_TILE_URL</code> to enable interactive OpenStreetMap map tiles.
          {coordsReady
            ? ` Captured GPS coordinates: ${(latitude as number).toFixed(5)}, ${(longitude as number).toFixed(5)}.`
            : ""}
        </p>
      </div>
    );
  }

  return (
    <div className={cn("space-y-2", className)}>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-grey-600">
        <span className="inline-flex items-center gap-1.5 font-medium text-navy-900">
          <MapPin className="h-3.5 w-3.5 text-cyan-700" aria-hidden="true" />
          {interactive
            ? coordsReady
              ? `Pinned at ${(latitude as number).toFixed(5)}, ${(longitude as number).toFixed(5)} (click or drag pin to adjust)`
              : "Click anywhere on the map or use GPS to place a location pin"
            : coordsReady
              ? `OpenStreetMap location pin (${(latitude as number).toFixed(5)}, ${(longitude as number).toFixed(5)})`
              : "Complaint location preview"}
        </span>

        {interactive && coordsReady && onClearCoordinates ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onClearCoordinates}
            leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
          >
            Clear Pin
          </Button>
        ) : null}
      </div>

      <div
        className={cn(
          "relative z-0 isolate w-full overflow-hidden rounded-xl border border-grey-200 bg-grey-100",
          heightClassName
        )}
      >
        <div
          ref={containerRef}
          aria-label={
            interactive
              ? "Interactive OpenStreetMap location picker"
              : "Complaint OpenStreetMap location map"
          }
          className="h-full w-full"
        />
      </div>

      {tileError ? (
        <p role="status" className="text-[11px] text-amber-800">
          Map tiles could not be loaded cleanly right now. Coordinates and address details remain saved.
        </p>
      ) : null}
    </div>
  );
}
