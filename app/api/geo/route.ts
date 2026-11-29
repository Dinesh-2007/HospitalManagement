import { NextResponse } from "next/server";
import { City, Country, State } from "country-state-city";

export const runtime = "nodejs";

type GeoCountry = { name: string; isoCode: string };
type GeoState = { name: string; isoCode: string };
type GeoCity = { name: string };

const ALL_COUNTRIES: GeoCountry[] = Country.getAllCountries().map((c) => ({
  name: c.name,
  isoCode: c.isoCode,
}));

const statesCache = new Map<string, GeoState[]>();
const citiesCache = new Map<string, GeoCity[]>();

const CACHE_HEADERS = {
  "Cache-Control": "public, max-age=86400, immutable",
};

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const countryCode = (searchParams.get("country") ?? "").trim().toUpperCase();
  const stateCode = (searchParams.get("state") ?? "").trim().toUpperCase();

  if (countryCode && stateCode) {
    const cacheKey = `${countryCode}:${stateCode}`;
    let cities = citiesCache.get(cacheKey);
    if (!cities) {
      cities = City.getCitiesOfState(countryCode, stateCode).map((c) => ({
        name: c.name,
      }));
      citiesCache.set(cacheKey, cities);
    }
    return NextResponse.json({ cities }, { headers: CACHE_HEADERS });
  }

  if (countryCode) {
    let states = statesCache.get(countryCode);
    if (!states) {
      states = State.getStatesOfCountry(countryCode).map((s) => ({
        name: s.name,
        isoCode: s.isoCode,
      }));
      statesCache.set(countryCode, states);
    }
    return NextResponse.json({ states }, { headers: CACHE_HEADERS });
  }

  return NextResponse.json(
    { countries: ALL_COUNTRIES },
    { headers: CACHE_HEADERS },
  );
}
