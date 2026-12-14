'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import {
  Sparkles,
  Star,
  MapPin,
  ArrowRight,
  Loader2,
  SlidersHorizontal,
  CheckCircle2,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

interface AIRecommendedHotel {
  _id: string;
  name: string;
  slug: string;
  city: string;
  state: string;
  locality: string;
  propertyType: string;
  amenities: string[];
  startingPrice: number;
  coverImage?: {
    url: string;
    alt?: string;
  };
  ratingAverage?: number;
  ratingCount?: number;
  isAvailable: boolean;
  aiMatchScore: number;
  aiReason: string;
  bestFor: string;
}

interface ExtractedPreferences {
  city?: string;
  maxPricePerNight?: number;
  minRating?: number;
  amenities: string[];
  propertyType?: string;
  tripVibe?: string;
}

interface AIHotelRecommenderProps {
  initialCity?: string;
  checkIn?: string;
  checkOut?: string;
  guests?: number;
  rooms?: number;
}

const VIBE_PRESETS = [
  { label: 'Couples Getaway', query: 'Romantic quiet resort or boutique hotel for a couple with pool' },
  { label: 'Family Vacation', query: 'Spacious family-friendly hotel with breakfast and parking' },
  { label: 'Budget Value', query: 'Best value for money hotel under ₹3000 per night with good ratings' },
  { label: 'Luxury & Spa', query: 'Top-rated luxury resort with spa and swimming pool' },
  { label: 'Workation', query: 'Peaceful hotel with high-speed Wi-Fi and great guest ratings' },
];

const DEFAULT_IMG =
  'https://images.unsplash.com/photo-1566073771259-6a8506099945?auto=format&fit=crop&w=800&q=80';

export function AIHotelRecommender({
  initialCity,
  checkIn,
  checkOut,
  guests,
  rooms,
}: AIHotelRecommenderProps) {
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [summary, setSummary] = useState('');
  const [aiPowered, setAiPowered] = useState<boolean | null>(null);
  const [preferences, setPreferences] = useState<ExtractedPreferences | null>(null);
  const [results, setResults] = useState<AIRecommendedHotel[]>([]);

  const runRecommendation = async (customQuery?: string) => {
    const activeQuery = (customQuery ?? query).trim();
    if (activeQuery.length < 2 || loading) return;

    if (customQuery) setQuery(customQuery);
    setLoading(true);
    setError('');

    try {
      const apiBase = (
        process.env.NEXT_PUBLIC_API_URL ||
        process.env.NEXT_PUBLIC_BACKEND_URL ||
        ''
      ).replace(/\/+$/, '');

      const res = await fetch(`${apiBase}/api/hotels/ai-recommend`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: activeQuery,
          city: initialCity || undefined,
          checkIn: checkIn || undefined,
          checkOut: checkOut || undefined,
          guests: guests || undefined,
          rooms: rooms || undefined,
        }),
      });

      const payload = await res.json();
      if (!res.ok || !payload.success) {
        setError(payload?.error || 'Could not generate AI recommendations.');
        return;
      }

      setSummary(payload.data.summary);
      setAiPowered(payload.data.aiPowered);
      setPreferences(payload.data.extractedPreferences);
      setResults(payload.data.hotels || []);
    } catch {
      setError('Network error while generating recommendations. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const clearResults = () => {
    setResults([]);
    setSummary('');
    setPreferences(null);
    setAiPowered(null);
    setError('');
  };

  return (
    <section className="mb-8 rounded-2xl border border-indigo-200/80 bg-gradient-to-br from-indigo-50/70 via-white to-slate-50 p-5 shadow-xs">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-xs shrink-0">
            <Sparkles className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">
              AI Smart Stay Recommender
            </h2>
            <p className="text-xs text-slate-600">
              Describe your ideal trip — AI extracts preferences, filters live inventory, and ranks top matches.
            </p>
          </div>
        </div>

        {results.length > 0 && (
          <Button type="button" variant="ghost" size="sm" onClick={clearResults}>
            <X className="w-3.5 h-3.5 mr-1" />
            Clear Picks
          </Button>
        )}
      </div>

      {/* Preference Input Bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          runRecommendation();
        }}
        className="flex flex-col sm:flex-row gap-2.5"
      >
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={
            initialCity
              ? `Describe your ideal stay in ${initialCity} (e.g. "quiet resort under ₹4000 with pool")...`
              : 'Describe your ideal stay (e.g. "romantic resort in Goa under ₹4000 with pool")...'
          }
          maxLength={400}
          className="flex-1 text-sm px-4 py-2.5 rounded-xl border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
        />
        <Button type="submit" variant="primary" size="md" disabled={loading || query.trim().length < 2}>
          {loading ? (
            <>
              <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />
              Analyzing...
            </>
          ) : (
            <>
              <Sparkles className="w-4 h-4 mr-1.5" />
              Get AI Picks
            </>
          )}
        </Button>
      </form>

      {/* One-Click Trip Vibe Presets */}
      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <span className="text-[11px] font-semibold text-slate-500 mr-1 flex items-center gap-1">
          <SlidersHorizontal className="w-3 h-3" />
          Quick Vibes:
        </span>
        {VIBE_PRESETS.map((preset) => (
          <button
            key={preset.label}
            type="button"
            disabled={loading}
            onClick={() => runRecommendation(preset.query)}
            className="text-xs px-2.5 py-1 rounded-full bg-white text-indigo-700 hover:bg-indigo-100 border border-indigo-200/80 font-medium transition-colors cursor-pointer disabled:opacity-50"
          >
            {preset.label}
          </button>
        ))}
      </div>

      {error && (
        <div className="mt-4 rounded-xl bg-rose-50 border border-rose-200 px-4 py-2.5 text-xs text-rose-700 font-medium">
          {error}
        </div>
      )}

      {/* AI Results Grid */}
      {summary && (
        <div className="mt-5 pt-5 border-t border-indigo-100">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <p className="text-sm font-medium text-slate-800">{summary}</p>
            <Badge variant={aiPowered ? 'indigo' : 'default'}>
              {aiPowered ? 'AI Ranked (Gemini)' : 'Smart Ranked'}
            </Badge>
          </div>

          {preferences && (
            <div className="flex flex-wrap gap-1.5 mb-4">
              {preferences.city && <Badge variant="outline">City: {preferences.city}</Badge>}
              {preferences.maxPricePerNight && (
                <Badge variant="outline">
                  Max ₹{preferences.maxPricePerNight.toLocaleString('en-IN')}/night
                </Badge>
              )}
              {preferences.tripVibe && <Badge variant="outline">Vibe: {preferences.tripVibe}</Badge>}
              {preferences.amenities?.map((a) => (
                <Badge key={a} variant="outline">
                  {a}
                </Badge>
              ))}
            </div>
          )}

          {results.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {results.map((hotel) => {
                const detailParams = new URLSearchParams();
                if (checkIn) detailParams.set('checkIn', checkIn);
                if (checkOut) detailParams.set('checkOut', checkOut);
                if (guests) detailParams.set('guests', String(guests));
                if (rooms) detailParams.set('rooms', String(rooms));
                const href = `/hotel/${hotel.slug}${detailParams.toString() ? `?${detailParams.toString()}` : ''}`;

                return (
                  <div
                    key={hotel._id}
                    className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs hover:shadow-md transition-all flex flex-col"
                  >
                    <div className="relative h-40 w-full bg-slate-100">
                      <Image
                        src={hotel.coverImage?.url || DEFAULT_IMG}
                        alt={hotel.coverImage?.alt || hotel.name}
                        fill
                        sizes="(max-width: 768px) 100vw, 33vw"
                        className="object-cover"
                      />
                      <div className="absolute top-2.5 left-2.5 flex gap-1.5">
                        <Badge variant="indigo" className="bg-indigo-600 text-white border-transparent font-bold">
                          {hotel.aiMatchScore}% Match
                        </Badge>
                        <Badge variant="secondary" className="bg-slate-900/80 text-white">
                          {hotel.bestFor}
                        </Badge>
                      </div>
                      {typeof hotel.ratingAverage === 'number' && hotel.ratingAverage > 0 && (
                        <div className="absolute bottom-2.5 right-2.5 bg-white/95 px-2 py-0.5 rounded-md flex items-center gap-1 shadow-xs">
                          <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                          <span className="text-xs font-bold text-slate-900">
                            {hotel.ratingAverage.toFixed(1)}
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="p-4 flex-1 flex flex-col justify-between">
                      <div>
                        <div className="flex items-center gap-1 text-xs text-slate-500 mb-1">
                          <MapPin className="w-3 h-3 text-indigo-600 shrink-0" />
                          <span className="truncate">
                            {hotel.locality}, {hotel.city}
                          </span>
                        </div>
                        <Link href={href}>
                          <h3 className="text-sm font-bold text-slate-900 hover:text-indigo-600 line-clamp-1">
                            {hotel.name}
                          </h3>
                        </Link>
                        <p className="mt-2 text-xs text-slate-600 flex items-start gap-1.5 leading-relaxed">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                          <span>{hotel.aiReason}</span>
                        </p>
                      </div>

                      <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between">
                        <div>
                          <span className="text-base font-extrabold text-slate-900">
                            ₹{hotel.startingPrice.toLocaleString('en-IN')}
                          </span>
                          <span className="text-xs text-slate-500"> / night</span>
                        </div>
                        <Link href={href}>
                          <Button type="button" size="sm" variant="primary">
                            View
                            <ArrowRight className="w-3 h-3 ml-1" />
                          </Button>
                        </Link>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
