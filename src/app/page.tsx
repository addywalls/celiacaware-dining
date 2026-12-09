'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import RestaurantCard from '@/components/RestaurantCard';
import {
  getRestaurants,
  type FryerStatus,
  type Restaurant,
  type SafetyTier,
} from '@/lib/restaurants';

const REGION_OPTIONS = [
  'All',
  'SF',
  'Peninsula',
  'South Bay',
  'East Bay',
  'Marin',
] as const;

const FRYER_OPTIONS: Array<{ value: 'all' | FryerStatus; label: string }> = [
  { value: 'all', label: 'All Fryers' },
  { value: 'dedicated', label: 'Dedicated Fryer' },
  { value: 'shared', label: 'Shared Fryer' },
  { value: 'unknown', label: 'Unknown Fryer' },
];

const TIER_OPTIONS: Array<{ value: 'all' | SafetyTier; label: string }> = [
  { value: 'all', label: 'All Tiers' },
  { value: 'dedicated_gf', label: 'Dedicated GF' },
  { value: 'protocol_driven', label: 'Protocol-Driven' },
  { value: 'high_risk', label: 'High Risk' },
];

export default function Home() {
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [searchTerm, setSearchTerm] = useState('');
  const [selectedTier, setSelectedTier] = useState<'all' | SafetyTier>('all');
  const [selectedRegion, setSelectedRegion] = useState<string>('All');
  const [selectedFryer, setSelectedFryer] = useState<'all' | FryerStatus>(
    'all'
  );

  // Trip Pack form state
  const [destinationCity, setDestinationCity] = useState('');
  const [travelMonth, setTravelMonth] = useState('');
  const [email, setEmail] = useState('');
  const [submittingTrip, setSubmittingTrip] = useState(false);
  const [tripError, setTripError] = useState<string | null>(null);
  const [tripSuccess, setTripSuccess] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const loadRestaurants = async () => {
      try {
        setLoading(true);
        const data = await getRestaurants();
        if (active) {
          setRestaurants(data);
          setLoadError(null);
        }
      } catch (error) {
        if (active) {
          setLoadError(
            error instanceof Error
              ? error.message
              : 'Unable to load restaurants.'
          );
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };

    loadRestaurants();
    return () => {
      active = false;
    };
  }, []);

  const filteredRestaurants = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();

    return restaurants.filter((restaurant) => {
      if (selectedTier !== 'all' && restaurant.safety_tier !== selectedTier) {
        return false;
      }

      if (
        selectedRegion !== 'All' &&
        (restaurant.region || '').toLowerCase() !== selectedRegion.toLowerCase()
      ) {
        return false;
      }

      if (
        selectedFryer !== 'all' &&
        restaurant.fryer_status !== selectedFryer
      ) {
        return false;
      }

      if (!term) return true;

      const searchableFields = [
        restaurant.name,
        restaurant.city,
        restaurant.region,
        restaurant.cuisine,
        restaurant.address,
      ];

      return searchableFields.some((field) =>
        (field || '').toLowerCase().includes(term)
      );
    });
  }, [
    restaurants,
    searchTerm,
    selectedTier,
    selectedRegion,
    selectedFryer,
  ]);

  const hasActiveFilters =
    searchTerm.trim().length > 0 ||
    selectedTier !== 'all' ||
    selectedRegion !== 'All' ||
    selectedFryer !== 'all';

  const resetFilters = () => {
    setSearchTerm('');
    setSelectedTier('all');
    setSelectedRegion('All');
    setSelectedFryer('all');
  };

  const handleTripSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setTripError(null);
    setTripSuccess(null);

    if (!destinationCity.trim() || !travelMonth.trim() || !email.trim()) {
      setTripError('Please complete destination city, travel month, and email.');
      return;
    }

    setSubmittingTrip(true);
    try {
      const response = await fetch('/api/trip-requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          destination_city: destinationCity.trim(),
          travel_month: travelMonth.trim(),
          email: email.trim(),
        }),
      });

      const payload = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        error?: string;
      };

      if (!response.ok || !payload.success) {
        throw new Error(
          payload.error || 'Could not submit your trip pack request.'
        );
      }

      setTripSuccess(
        `Trip pack request received for ${destinationCity.trim()} (${travelMonth.trim()}).`
      );
      setDestinationCity('');
      setTravelMonth('');
      setEmail('');
    } catch (error) {
      setTripError(
        error instanceof Error
          ? error.message
          : 'Could not submit trip pack request.'
      );
    } finally {
      setSubmittingTrip(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      {/* Header */}
      <header className="bg-slate-900/95 backdrop-blur border-b border-slate-800 sticky top-0 z-20">
        <div className="max-w-6xl mx-auto px-4 py-3.5">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
              CeliacAware Dining Intelligence
            </h1>
            <span className="text-xs font-medium text-emerald-400">
              SF Bay Area Beta · dining.celiacaware.org
            </span>
          </div>
          <div className="mt-2.5 p-2.5 sm:p-3 bg-amber-950/50 border border-amber-800/80 rounded-lg text-xs sm:text-sm text-amber-100">
            <p className="font-semibold">
              ⚠️ Cross-Contact Risk Disclaimer
            </p>
            <p className="text-amber-200/90 mt-0.5">
              Assessments are conservative and based on publicly available menu,
              website, and review data. Only dedicated gluten-free facilities
              eliminate shared-kitchen cross-contact. Always verify current
              protocols with staff before dining.
            </p>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-5 space-y-6">
        {/* Search & Filter Controls */}
        <section aria-label="Search and filters" className="space-y-3">
          <div className="flex flex-col sm:flex-row gap-3">
            <input
              type="search"
              aria-label="Search restaurants"
              placeholder="Search name, city, region, cuisine, or address..."
              className="w-full px-4 py-3 rounded-xl bg-slate-900 border border-slate-700 text-sm text-white placeholder-slate-400 focus:border-emerald-500 focus:outline-none"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
            <button
              type="button"
              onClick={() =>
                setSelectedTier((prev) =>
                  prev === 'dedicated_gf' ? 'all' : 'dedicated_gf'
                )
              }
              className={`shrink-0 px-4 py-3 rounded-xl text-sm font-semibold border transition-colors ${
                selectedTier === 'dedicated_gf'
                  ? 'bg-emerald-700 border-emerald-500 text-white'
                  : 'bg-slate-900 border-slate-700 text-emerald-300 hover:border-emerald-600'
              }`}
            >
              {selectedTier === 'dedicated_gf'
                ? '✓ Dedicated GF Only'
                : 'Dedicated GF'}
            </button>
          </div>

          {/* Safety Tier Pills */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400 mr-1">
              Tier:
            </span>
            {TIER_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() => setSelectedTier(option.value)}
                className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
                  selectedTier === option.value
                    ? 'bg-sky-600 border-sky-500 text-white'
                    : 'bg-slate-900 border-slate-700 text-slate-300 hover:bg-slate-800'
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>

          {/* Region Pills */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400 mr-1">
              Region:
            </span>
            {REGION_OPTIONS.map((region) => (
              <button
                key={region}
                type="button"
                onClick={() => setSelectedRegion(region)}
                className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
                  selectedRegion === region
                    ? 'bg-emerald-700 border-emerald-500 text-white'
                    : 'bg-slate-900 border-slate-700 text-slate-300 hover:bg-slate-800'
                }`}
              >
                {region}
              </button>
            ))}
          </div>

          {/* Fryer Status Pills */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400 mr-1">
              Fryer:
            </span>
            {FRYER_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() => setSelectedFryer(option.value)}
                className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
                  selectedFryer === option.value
                    ? 'bg-amber-700 border-amber-500 text-white'
                    : 'bg-slate-900 border-slate-700 text-slate-300 hover:bg-slate-800'
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>

          <div className="flex items-center justify-between text-xs text-slate-400 pt-1">
            <span>
              Showing {filteredRestaurants.length} of {restaurants.length}{' '}
              triaged spots
            </span>
            {hasActiveFilters && filteredRestaurants.length > 0 && (
              <button
                type="button"
                onClick={resetFilters}
                className="text-sky-400 hover:text-sky-300 font-medium"
              >
                Clear filters
              </button>
            )}
          </div>
        </section>

        {/* Results Grid */}
        {loading ? (
          <div className="text-center py-12 text-slate-400 text-sm">
            Loading triaged SF Bay Area spots...
          </div>
        ) : loadError ? (
          <div className="text-center py-12 text-rose-400 text-sm">
            {loadError}
          </div>
        ) : filteredRestaurants.length === 0 ? (
          <div className="text-center py-12 bg-slate-900/50 rounded-xl border border-slate-800 space-y-3">
            <p className="text-slate-300 text-sm">
              {restaurants.length === 0
                ? 'No restaurants are available yet.'
                : 'No restaurants match your current search or filter pills.'}
            </p>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-white"
              >
                Reset filters
              </button>
            )}
          </div>
        ) : (
          <section
            aria-label="Triaged restaurants"
            className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5"
          >
            {filteredRestaurants.map((restaurant) => (
              <RestaurantCard
                key={restaurant.id || restaurant.google_place_id}
                restaurant={restaurant}
              />
            ))}
          </section>
        )}

        {/* Request a Celiac Safe Trip Pack Form */}
        <section
          aria-labelledby="trip-pack-heading"
          className="bg-slate-900 border border-slate-800 rounded-xl p-5 sm:p-6"
        >
          <div>
            <h2
              id="trip-pack-heading"
              className="text-lg sm:text-xl font-bold text-white"
            >
              Request a Celiac Safe Trip Pack
            </h2>
            <p className="text-sm text-slate-400 mt-1 max-w-2xl">
              Planning travel outside your home neighborhood? Request a curated,
              conservatively triaged dining shortlist and server script pack.
            </p>

            <form
              onSubmit={handleTripSubmit}
              className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-3"
            >
              <div>
                <label
                  htmlFor="trip-destination"
                  className="block text-xs font-medium text-slate-300 mb-1"
                >
                  Destination City
                </label>
                <input
                  id="trip-destination"
                  type="text"
                  required
                  placeholder="e.g. San Francisco, CA"
                  value={destinationCity}
                  onChange={(e) => setDestinationCity(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-lg bg-slate-950 border border-slate-700 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="trip-month"
                  className="block text-xs font-medium text-slate-300 mb-1"
                >
                  Travel Month
                </label>
                <input
                  id="trip-month"
                  type="text"
                  required
                  placeholder="e.g. January 2027"
                  value={travelMonth}
                  onChange={(e) => setTravelMonth(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-lg bg-slate-950 border border-slate-700 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="trip-email"
                  className="block text-xs font-medium text-slate-300 mb-1"
                >
                  Email
                </label>
                <input
                  id="trip-email"
                  type="email"
                  required
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-lg bg-slate-950 border border-slate-700 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div className="sm:col-span-3 flex flex-col sm:flex-row sm:items-center gap-3 pt-1">
                <button
                  type="submit"
                  disabled={submittingTrip}
                  className="px-5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-700 text-white text-sm font-semibold transition-colors"
                >
                  {submittingTrip
                    ? 'Submitting Request...'
                    : 'Request a Celiac Safe Trip Pack'}
                </button>

                {tripError && (
                  <p className="text-xs text-rose-400">{tripError}</p>
                )}
                {tripSuccess && (
                  <p className="text-xs text-emerald-300">{tripSuccess}</p>
                )}
              </div>
            </form>
          </div>
        </section>
      </main>
    </div>
  );
}
