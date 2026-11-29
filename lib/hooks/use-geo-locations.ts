"use client";

import { useEffect, useMemo, useState } from "react";
import {
  fetchGeoCities,
  fetchGeoCountries,
  fetchGeoStates,
  type GeoCity,
  type GeoCountry,
  type GeoState,
} from "@/lib/api/geo";

type UseGeoLocationsOptions = {
  countryCode?: string;
  stateCode?: string;
  enabled?: boolean;
};

/**
 * Lazily fetches countries, states, and cities from `/api/geo` without bundling
 * `country-state-city` into client JavaScript.
 */
export function useGeoLocations({
  countryCode = "",
  stateCode = "",
  enabled = true,
}: UseGeoLocationsOptions) {
  const [countries, setCountries] = useState<GeoCountry[]>([]);
  const [states, setStates] = useState<GeoState[]>([]);
  const [cities, setCities] = useState<GeoCity[]>([]);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    fetchGeoCountries()
      .then((list) => {
        if (active) setCountries(list);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [enabled]);

  useEffect(() => {
    if (!enabled || !countryCode) return;
    let active = true;
    fetchGeoStates(countryCode)
      .then((list) => {
        if (active) setStates(list);
      })
      .catch(() => {
        if (active) setStates([]);
      });
    return () => {
      active = false;
    };
  }, [enabled, countryCode]);

  useEffect(() => {
    if (!enabled || !countryCode || !stateCode) return;
    let active = true;
    fetchGeoCities(countryCode, stateCode)
      .then((list) => {
        if (active) setCities(list);
      })
      .catch(() => {
        if (active) setCities([]);
      });
    return () => {
      active = false;
    };
  }, [enabled, countryCode, stateCode]);

  const activeStates = enabled && countryCode ? states : [];
  const activeCities = enabled && countryCode && stateCode ? cities : [];

  return { countries, states: activeStates, cities: activeCities };
}

type UseGeoLocationsByNameOptions = {
  countryName?: string;
  stateName?: string;
  enabled?: boolean;
};

/**
 * Convenience wrapper for forms storing country/state display names instead of ISO codes.
 */
export function useGeoLocationsByName({
  countryName = "",
  stateName = "",
  enabled = true,
}: UseGeoLocationsByNameOptions) {
  const [countries, setCountries] = useState<GeoCountry[]>([]);
  const [states, setStates] = useState<GeoState[]>([]);
  const [cities, setCities] = useState<GeoCity[]>([]);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    fetchGeoCountries()
      .then((list) => {
        if (active) setCountries(list);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [enabled]);

  const resolvedCountryCode = useMemo(() => {
    if (!countryName) return "";
    return countries.find((c) => c.name === countryName)?.isoCode ?? "";
  }, [countries, countryName]);

  useEffect(() => {
    if (!enabled || !resolvedCountryCode) return;
    let active = true;
    fetchGeoStates(resolvedCountryCode)
      .then((list) => {
        if (active) setStates(list);
      })
      .catch(() => {
        if (active) setStates([]);
      });
    return () => {
      active = false;
    };
  }, [enabled, resolvedCountryCode]);

  const activeStates = useMemo(
    () => (enabled && resolvedCountryCode ? states : []),
    [enabled, resolvedCountryCode, states],
  );

  const resolvedStateCode = useMemo(() => {
    if (!stateName) return "";
    return activeStates.find((s) => s.name === stateName)?.isoCode ?? "";
  }, [activeStates, stateName]);

  useEffect(() => {
    if (!enabled || !resolvedCountryCode || !resolvedStateCode) return;
    let active = true;
    fetchGeoCities(resolvedCountryCode, resolvedStateCode)
      .then((list) => {
        if (active) setCities(list);
      })
      .catch(() => {
        if (active) setCities([]);
      });
    return () => {
      active = false;
    };
  }, [enabled, resolvedCountryCode, resolvedStateCode]);

  const activeCities = useMemo(
    () => (enabled && resolvedCountryCode && resolvedStateCode ? cities : []),
    [enabled, resolvedCountryCode, resolvedStateCode, cities],
  );

  return {
    countries,
    states: activeStates,
    cities: activeCities,
  };
}
