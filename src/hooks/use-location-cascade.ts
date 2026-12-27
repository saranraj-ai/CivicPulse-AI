"use client";

import * as React from "react";

export type AdministrativeDivisionTypeOption = "STATE" | "UNION_TERRITORY";

export interface CascadingStateOption {
  id: string;
  code: string;
  name: string;
  divisionType?: AdministrativeDivisionTypeOption;
}

export interface CascadingDistrictOption {
  id: string;
  code: string;
  name: string;
}

export interface CascadingCityOption {
  id: string;
  code: string;
  name: string;
}

export interface CascadingMunicipalityOption {
  id: string;
  code: string;
  name: string;
  type: string;
  cityId: string | null;
}

export interface CascadingWardOption {
  id: string;
  code: string;
  name: string;
  wardNumber: number | null;
}

export interface CascadingLocalityOption {
  id: string;
  code: string;
  name: string;
  pinCode: string | null;
}

export interface UseLocationCascadeOptions {
  stateId: string;
  districtId: string;
  municipalityId?: string;
  wardId?: string;
  includeLocalBodies?: boolean;
}

interface ScopedOptions<T> {
  parentId: string;
  items: T[];
}

async function fetchLocationData<T>(url: string, signal: AbortSignal): Promise<T | null> {
  const res = await fetch(url, { signal });
  if (!res.ok) {
    throw new Error(`Location request failed (${res.status})`);
  }
  const payload = (await res.json()) as {
    success?: boolean;
    data?: T;
  };
  if (!payload.success || !payload.data) {
    return null;
  }
  return payload.data;
}

export function useLocationCascade({
  stateId,
  districtId,
  municipalityId = "",
  wardId = "",
  includeLocalBodies = false,
}: UseLocationCascadeOptions) {
  const [states, setStates] = React.useState<CascadingStateOption[]>([]);
  const [loadingStates, setLoadingStates] = React.useState(true);

  const [districtCache, setDistrictCache] = React.useState<
    ScopedOptions<CascadingDistrictOption>
  >({ parentId: "", items: [] });
  const [cityCache, setCityCache] = React.useState<
    ScopedOptions<CascadingCityOption>
  >({ parentId: "", items: [] });
  const [municipalityCache, setMunicipalityCache] = React.useState<
    ScopedOptions<CascadingMunicipalityOption>
  >({ parentId: "", items: [] });
  const [wardCache, setWardCache] = React.useState<
    ScopedOptions<CascadingWardOption>
  >({ parentId: "", items: [] });
  const [localityCache, setLocalityCache] = React.useState<
    ScopedOptions<CascadingLocalityOption>
  >({ parentId: "", items: [] });
  const [locationError, setLocationError] = React.useState<string | null>(null);

  // Load States & Union Territories on mount
  React.useEffect(() => {
    const controller = new AbortController();
    let active = true;

    async function loadStates() {
      try {
        const data = await fetchLocationData<{ states?: CascadingStateOption[] }>(
          "/api/locations/states",
          controller.signal
        );
        if (active && data?.states) {
          setStates(data.states);
          setLocationError(null);
        }
      } catch (err) {
        if (active && (err as { name?: string }).name !== "AbortError") {
          setLocationError("Unable to load States and Union Territories. Please refresh.");
        }
      } finally {
        if (active) {
          setLoadingStates(false);
        }
      }
    }

    void loadStates();
    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  // Load Districts for selected State / UT
  React.useEffect(() => {
    if (!stateId) {
      return;
    }

    const controller = new AbortController();
    let active = true;

    async function loadDistricts() {
      try {
        const data = await fetchLocationData<{
          districts?: CascadingDistrictOption[];
        }>(
          `/api/locations/districts?stateId=${encodeURIComponent(stateId)}`,
          controller.signal
        );
        if (active) {
          setDistrictCache({ parentId: stateId, items: data?.districts ?? [] });
        }
      } catch (err) {
        if (active && (err as { name?: string }).name !== "AbortError") {
          setDistrictCache({ parentId: stateId, items: [] });
          setLocationError("Unable to load districts for the selected State / UT.");
        }
      }
    }

    void loadDistricts();
    return () => {
      active = false;
      controller.abort();
    };
  }, [stateId]);

  // Load Cities (and optionally Municipalities) for selected District
  React.useEffect(() => {
    if (!districtId) {
      return;
    }

    const controller = new AbortController();
    let active = true;

    async function loadDistrictChildren() {
      try {
        const [citiesData, muniData] = await Promise.all([
          fetchLocationData<{ cities?: CascadingCityOption[] }>(
            `/api/locations/cities?districtId=${encodeURIComponent(districtId)}`,
            controller.signal
          ),
          includeLocalBodies
            ? fetchLocationData<{
                municipalities?: CascadingMunicipalityOption[];
              }>(
                `/api/locations/municipalities?districtId=${encodeURIComponent(districtId)}`,
                controller.signal
              )
            : Promise.resolve(null),
        ]);

        if (active) {
          setCityCache({ parentId: districtId, items: citiesData?.cities ?? [] });
          if (includeLocalBodies) {
            setMunicipalityCache({
              parentId: districtId,
              items: muniData?.municipalities ?? [],
            });
          }
        }
      } catch (err) {
        if (active && (err as { name?: string }).name !== "AbortError") {
          setCityCache({ parentId: districtId, items: [] });
          if (includeLocalBodies) {
            setMunicipalityCache({ parentId: districtId, items: [] });
          }
        }
      }
    }

    void loadDistrictChildren();
    return () => {
      active = false;
      controller.abort();
    };
  }, [districtId, includeLocalBodies]);

  // Load Wards for selected Municipality
  React.useEffect(() => {
    if (!includeLocalBodies || !municipalityId) {
      return;
    }

    const controller = new AbortController();
    let active = true;

    async function loadWards() {
      try {
        const data = await fetchLocationData<{ wards?: CascadingWardOption[] }>(
          `/api/locations/wards?municipalityId=${encodeURIComponent(municipalityId)}`,
          controller.signal
        );
        if (active) {
          setWardCache({ parentId: municipalityId, items: data?.wards ?? [] });
        }
      } catch (err) {
        if (active && (err as { name?: string }).name !== "AbortError") {
          setWardCache({ parentId: municipalityId, items: [] });
        }
      }
    }

    void loadWards();
    return () => {
      active = false;
      controller.abort();
    };
  }, [includeLocalBodies, municipalityId]);

  // Load Localities for selected Ward
  React.useEffect(() => {
    if (!includeLocalBodies || !wardId) {
      return;
    }

    const controller = new AbortController();
    let active = true;

    async function loadLocalities() {
      try {
        const data = await fetchLocationData<{
          localities?: CascadingLocalityOption[];
        }>(
          `/api/locations/localities?wardId=${encodeURIComponent(wardId)}`,
          controller.signal
        );
        if (active) {
          setLocalityCache({ parentId: wardId, items: data?.localities ?? [] });
        }
      } catch (err) {
        if (active && (err as { name?: string }).name !== "AbortError") {
          setLocalityCache({ parentId: wardId, items: [] });
        }
      }
    }

    void loadLocalities();
    return () => {
      active = false;
      controller.abort();
    };
  }, [includeLocalBodies, wardId]);

  const districts =
    stateId && districtCache.parentId === stateId ? districtCache.items : [];
  const cities =
    districtId && cityCache.parentId === districtId ? cityCache.items : [];
  const municipalities =
    includeLocalBodies && districtId && municipalityCache.parentId === districtId
      ? municipalityCache.items
      : [];
  const wards =
    includeLocalBodies && municipalityId && wardCache.parentId === municipalityId
      ? wardCache.items
      : [];
  const localities =
    includeLocalBodies && wardId && localityCache.parentId === wardId
      ? localityCache.items
      : [];

  return {
    states,
    districts,
    cities,
    municipalities,
    wards,
    localities,
    loadingStates,
    loadingDistricts: Boolean(stateId) && districtCache.parentId !== stateId,
    loadingCities: Boolean(districtId) && cityCache.parentId !== districtId,
    loadingWards:
      includeLocalBodies &&
      Boolean(municipalityId) &&
      wardCache.parentId !== municipalityId,
    loadingLocalities:
      includeLocalBodies &&
      Boolean(wardId) &&
      localityCache.parentId !== wardId,
    locationError,
  };
}

export function formatStateLabel(state: CascadingStateOption): string {
  return state.divisionType === "UNION_TERRITORY"
    ? `${state.name} (UT)`
    : state.name;
}
