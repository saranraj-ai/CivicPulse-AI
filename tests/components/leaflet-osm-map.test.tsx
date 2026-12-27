import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getMapRuntimeConfig, resetServerEnvCache } from "@/lib/env";

const mapClickHandlers: Array<(event: { latlng: { lat: number; lng: number } }) => void> = [];
const tileLayerSpy = vi.fn(() => ({
  on: vi.fn(),
  addTo: vi.fn(),
}));
const markerSetLatLngSpy = vi.fn();
const markerRemoveSpy = vi.fn();
const markerSpy = vi.fn(() => ({
  addTo: vi.fn().mockReturnThis(),
  bindPopup: vi.fn().mockReturnThis(),
  on: vi.fn(),
  setLatLng: markerSetLatLngSpy,
  getLatLng: vi.fn(() => ({ lat: 13.0827, lng: 80.2707 })),
  remove: markerRemoveSpy,
}));
const mapSetViewSpy = vi.fn();
const mapRemoveSpy = vi.fn();
const mapFactorySpy = vi.fn(() => ({
  on: vi.fn((eventName: string, cb: (event: { latlng: { lat: number; lng: number } }) => void) => {
    if (eventName === "click") {
      mapClickHandlers.push(cb);
    }
  }),
  getZoom: vi.fn(() => 5),
  setView: mapSetViewSpy,
  remove: mapRemoveSpy,
}));
const controlZoomSpy = vi.fn(() => ({
  addTo: vi.fn(),
}));
const divIconSpy = vi.fn((opts: unknown) => opts);

vi.mock("leaflet", () => ({
  default: {
    map: mapFactorySpy,
    tileLayer: tileLayerSpy,
    marker: markerSpy,
    control: { zoom: controlZoomSpy },
    divIcon: divIconSpy,
  },
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

import { ComplaintForm } from "@/features/complaints/components/complaint-form";
import { LeafletComplaintMap } from "@/features/complaints/components/leaflet-complaint-map";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("OpenStreetMap Leaflet Integration & MAP_TILE_URL Configuration", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    mapClickHandlers.length = 0;
    vi.clearAllMocks();
    process.env = { ...originalEnv };
    resetServerEnvCache();
  });

  afterEach(() => {
    cleanup();
    process.env = { ...originalEnv };
    resetServerEnvCache();
  });

  it("validates MAP_TILE_URL and keeps nominatim as GEOCODING_PROVIDER via getMapRuntimeConfig()", () => {
    process.env.MAP_TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
    process.env.GEOCODING_PROVIDER = "nominatim";
    resetServerEnvCache();

    expect(getMapRuntimeConfig()).toEqual({
      tileUrlTemplate: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
      geocodingProvider: "nominatim",
    });

    process.env.MAP_TILE_URL = "";
    resetServerEnvCache();
    expect(getMapRuntimeConfig().tileUrlTemplate).toBeNull();

    process.env.MAP_TILE_URL = "https://tile.openstreetmap.org/invalid-template";
    resetServerEnvCache();
    expect(() => getMapRuntimeConfig()).toThrow(/MAP_TILE_URL/);
  });

  it("renders honest notice when MAP_TILE_URL is unconfigured", () => {
    render(
      <LeafletComplaintMap
        tileUrlTemplate={null}
        latitude={12.9716}
        longitude={77.5946}
      />
    );

    expect(
      screen.getByText(/OpenStreetMap tile layer not configured/i)
    ).toBeInTheDocument();
    expect(screen.getByText(/12.97160, 77.59460/)).toBeInTheDocument();
    expect(tileLayerSpy).not.toHaveBeenCalled();
  });

  it("initializes Leaflet tileLayer with MAP_TILE_URL, zoom control, interactive click pin, and cleanup", async () => {
    const onSelect = vi.fn();
    const { unmount } = render(
      <LeafletComplaintMap
        tileUrlTemplate="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
        interactive={true}
        onCoordinatesSelect={onSelect}
      />
    );

    await waitFor(() => {
      expect(tileLayerSpy).toHaveBeenCalledWith(
        "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
        expect.objectContaining({
          attribution: expect.stringContaining("OpenStreetMap"),
          maxZoom: 19,
        })
      );
    });
    expect(controlZoomSpy).toHaveBeenCalledWith({ position: "topright" });
    expect(mapClickHandlers).toHaveLength(1);

    mapClickHandlers[0]({ latlng: { lat: 13.08268, lng: 80.270718 } });
    expect(onSelect).toHaveBeenCalledWith({
      latitude: 13.08268,
      longitude: 80.270718,
    });
    expect(markerSpy).toHaveBeenCalled();

    unmount();
    expect(mapRemoveSpy).toHaveBeenCalled();
  });

  it("updates Leaflet map coordinates when browser GPS capture runs inside ComplaintForm", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.includes("/api/complaints/categories")) {
          return jsonResponse({ success: true, data: { categories: [] } });
        }
        if (
          url.includes("/api/locations/options") ||
          url.includes("/api/locations/states")
        ) {
          return jsonResponse({ success: true, data: { states: [] } });
        }
        return jsonResponse({ success: true, data: {} });
      })
    );

    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: {
        getCurrentPosition: vi.fn((success: PositionCallback) =>
          success({
            coords: {
              latitude: 19.076,
              longitude: 72.8777,
              accuracy: 12,
              altitude: null,
              altitudeAccuracy: null,
              heading: null,
              speed: null,
              toJSON: () => ({}),
            },
            timestamp: Date.now(),
            toJSON: () => ({}),
          })
        ),
      },
    });

    render(
      <ComplaintForm mapTileUrl="https://tile.openstreetmap.org/{z}/{x}/{y}.png" />
    );

    await waitFor(() => {
      expect(tileLayerSpy).toHaveBeenCalledWith(
        "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
        expect.anything()
      );
    });

    fireEvent.click(screen.getByRole("button", { name: /Use Current GPS/i }));

    await waitFor(() => {
      expect(screen.getByText(/GPS captured/i)).toBeInTheDocument();
      expect(mapSetViewSpy).toHaveBeenCalledWith([19.076, 72.8777], 16, {
        animate: false,
      });
    });

    expect((screen.getByLabelText(/Latitude/i) as HTMLInputElement).value).toBe(
      "19.076000"
    );
    expect((screen.getByLabelText(/Longitude/i) as HTMLInputElement).value).toBe(
      "72.877700"
    );
  });
});
