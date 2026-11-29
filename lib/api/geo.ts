import { apiRequest } from "./client";

export type GeoCountry = { name: string; isoCode: string };
export type GeoState = { name: string; isoCode: string };
export type GeoCity = { name: string };

let countriesCache: GeoCountry[] | null = null;
const statesCache = new Map<string, GeoState[]>();
const citiesCache = new Map<string, GeoCity[]>();

export async function fetchGeoCountries(): Promise<GeoCountry[]> {
  if (countriesCache) return countriesCache;
  const data = await apiRequest<{ countries?: GeoCountry[] }>("/api/geo");
  countriesCache = data.countries ?? [];
  return countriesCache;
}

export async function fetchGeoStates(countryCode: string): Promise<GeoState[]> {
  const code = countryCode.trim().toUpperCase();
  if (!code) return [];
  const cached = statesCache.get(code);
  if (cached) return cached;
  const data = await apiRequest<{ states?: GeoState[] }>(
    `/api/geo?country=${encodeURIComponent(code)}`,
  );
  const states = data.states ?? [];
  statesCache.set(code, states);
  return states;
}

export async function fetchGeoCities(
  countryCode: string,
  stateCode: string,
): Promise<GeoCity[]> {
  const cCode = countryCode.trim().toUpperCase();
  const sCode = stateCode.trim().toUpperCase();
  if (!cCode || !sCode) return [];
  const key = `${cCode}:${sCode}`;
  const cached = citiesCache.get(key);
  if (cached) return cached;
  const data = await apiRequest<{ cities?: GeoCity[] }>(
    `/api/geo?country=${encodeURIComponent(cCode)}&state=${encodeURIComponent(sCode)}`,
  );
  const cities = data.cities ?? [];
  citiesCache.set(key, cities);
  return cities;
}
