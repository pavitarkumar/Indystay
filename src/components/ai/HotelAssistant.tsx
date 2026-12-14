'use client';

import React, { useState, useRef, useEffect } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import {
  Sparkles,
  Send,
  X,
  RotateCcw,
  Star,
  MapPin,
  CheckCircle2,
  AlertCircle,
  Scale,
  ArrowRight,
  TrendingDown,
  Loader2,
  Bot,
  User as UserIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

interface EstimatedPricing {
  pricePerNight: number;
  numberOfNights: number;
  numberOfRooms: number;
  roomCost: number;
  taxesAndFees: number;
  totalEstimatedPrice: number;
  isEstimate: boolean;
}

interface RecommendedHotelCard {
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
  matchReasons?: string[];
  missedRequirements?: string[];
  estimatedPricing?: EstimatedPricing;
}

interface ComparisonItem {
  _id: string;
  name: string;
  slug: string;
  city: string;
  locality: string;
  startingPrice: number;
  ratingAverage: number | null;
  ratingCount: number;
  amenities: string[];
  estimatedTotal: number | null;
  valueForMoneyScore: number;
}

interface ChatMessageItem {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  recommendations?: RecommendedHotelCard[];
  comparison?: ComparisonItem[];
  isError?: boolean;
}

const SUGGESTED_PROMPTS = [
  'Find hotels under ₹3000',
  'Best-rated hotels',
  'Hotels with swimming pools',
  'Best hotels for couples',
  'Luxury hotels on a budget',
];

const DEFAULT_HOTEL_IMG =
  'https://images.unsplash.com/photo-1566073771259-6a8506099945?auto=format&fit=crop&w=800&q=80';

export function HotelAssistant() {
  const pathname = usePathname();
  const [isOpen, setIsOpen] = useState(false);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null);
  const [contextState, setContextState] = useState<Record<string, unknown>>({});
  const [messages, setMessages] = useState<ChatMessageItem[]>([
    {
      id: 'welcome',
      role: 'assistant',
      content:
        'Hi! I am IndiStay Concierge. Tell me your destination, budget, dates, guests, or preferred amenities, and I will find and compare real verified stays for you.',
    },
  ]);

  const scrollEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOpenEvent = (e: Event) => {
      setIsOpen(true);
      const custom = e as CustomEvent<{ prompt?: string }>;
      if (custom.detail?.prompt) {
        setInput(custom.detail.prompt);
      }
    };
    window.addEventListener('indistay:open-ai-assistant', handleOpenEvent);
    return () => window.removeEventListener('indistay:open-ai-assistant', handleOpenEvent);
  }, []);

  useEffect(() => {
    if (isOpen) {
      scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, loading, isOpen]);

  // Hide floating assistant on admin dashboards
  if (pathname?.startsWith('/hotel-admin') || pathname?.startsWith('/super-admin')) {
    return null;
  }

  const sendMessage = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || loading) return;

    const userMsg: ChatMessageItem = {
      id: `user_${Date.now()}`,
      role: 'user',
      content: trimmed,
    };

    const nextMessages = [...messages, userMsg];
    setMessages(nextMessages);
    setInput('');
    setLoading(true);
    setLastFailedPrompt(null);

    const apiMessages = nextMessages
      .filter((m) => m.id !== 'welcome' && !m.isError)
      .map((m) => ({ role: m.role, content: m.content }));

    try {
      const apiBase = (
        process.env.NEXT_PUBLIC_API_URL ||
        process.env.NEXT_PUBLIC_BACKEND_URL ||
        ''
      ).replace(/\/+$/, '');
      const res = await fetch(`${apiBase}/api/ai/recommend`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: apiMessages,
          context: contextState,
        }),
      });

      const payload = await res.json();

      if (!res.ok || !payload.success) {
        setLastFailedPrompt(trimmed);
        setMessages((prev) => [
          ...prev,
          {
            id: `err_${Date.now()}`,
            role: 'assistant',
            content:
              payload?.error ||
              'Sorry, I could not complete your request right now. Please try again.',
            isError: true,
          },
        ]);
        return;
      }

      const data = payload.data;
      if (data.context) {
        setContextState(data.context);
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `ai_${Date.now()}`,
          role: 'assistant',
          content: data.reply,
          recommendations: Array.isArray(data.recommendations) ? data.recommendations : [],
          comparison: Array.isArray(data.comparison) ? data.comparison : [],
        },
      ]);
    } catch {
      setLastFailedPrompt(trimmed);
      setMessages((prev) => [
        ...prev,
        {
          id: `err_${Date.now()}`,
          role: 'assistant',
          content: 'Network error while contacting IndiStay Concierge. Please retry.',
          isError: true,
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleReset = () => {
    setContextState({});
    setLastFailedPrompt(null);
    setMessages([
      {
        id: 'welcome',
        role: 'assistant',
        content:
          'Hi! I am IndiStay Concierge. Tell me your destination, budget, dates, guests, or preferred amenities, and I will find and compare real verified stays for you.',
      },
    ]);
  };

  const handleRetry = () => {
    if (!lastFailedPrompt || loading) return;
    setMessages((prev) => prev.filter((m) => !m.isError));
    sendMessage(lastFailedPrompt);
  };

  return (
    <>
      {/* Floating Launcher Button */}
      {!isOpen && (
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          aria-label="Open IndiStay AI Hotel Concierge"
          className="fixed bottom-24 right-4 sm:right-6 z-40 flex items-center gap-2.5 px-4 py-3 rounded-full bg-indigo-600 text-white shadow-xl hover:bg-indigo-700 transition-all hover:scale-[1.02] cursor-pointer border border-indigo-500/40"
        >
          <Sparkles className="w-4 h-4" />
          <span className="text-sm font-semibold">Ask AI Concierge</span>
        </button>
      )}

      {/* Slide-over Assistant Drawer */}
      {isOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/35 backdrop-blur-[2px]">
          <div className="w-full max-w-xl bg-white h-full flex flex-col shadow-2xl border-l border-slate-200">
            {/* Header */}
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-xs">
                  <Sparkles className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-slate-900">IndiStay AI Concierge</h2>
                  <p className="text-xs text-slate-500">
                    Personalized stays powered by live room &amp; pricing data
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleReset}
                  title="Start new conversation"
                >
                  <RotateCcw className="w-4 h-4" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setIsOpen(false)}
                  aria-label="Close AI Concierge"
                >
                  <X className="w-4 h-4" />
                </Button>
              </div>
            </div>

            {/* Messages Area */}
            <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4 bg-slate-50/60">
              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex gap-2.5 ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  {msg.role === 'assistant' && (
                    <div className="w-7 h-7 rounded-lg bg-indigo-100 text-indigo-700 flex items-center justify-center shrink-0 mt-0.5">
                      <Bot className="w-4 h-4" />
                    </div>
                  )}

                  <div className={`max-w-[88%] space-y-3 ${msg.role === 'user' ? 'items-end' : ''}`}>
                    <div
                      className={`rounded-2xl px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap ${
                        msg.role === 'user'
                          ? 'bg-indigo-600 text-white rounded-br-xs'
                          : msg.isError
                          ? 'bg-rose-50 text-rose-800 border border-rose-200 rounded-bl-xs'
                          : 'bg-white text-slate-800 border border-slate-200 shadow-2xs rounded-bl-xs'
                      }`}
                    >
                      {msg.isError && (
                        <div className="flex items-center gap-1.5 font-semibold mb-1 text-rose-700">
                          <AlertCircle className="w-4 h-4" />
                          <span>Request could not be completed</span>
                        </div>
                      )}
                      {msg.content}
                      {msg.isError && lastFailedPrompt && (
                        <div className="mt-2">
                          <Button type="button" size="sm" variant="outline" onClick={handleRetry}>
                            Retry
                          </Button>
                        </div>
                      )}
                    </div>

                    {/* Hotel Recommendation Cards */}
                    {msg.recommendations && msg.recommendations.length > 0 && (
                      <div className="space-y-3">
                        {msg.recommendations.map((hotel) => (
                          <div
                            key={hotel._id}
                            className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs hover:shadow-md transition-shadow"
                          >
                            <div className="flex flex-col sm:flex-row">
                              <div className="relative w-full sm:w-36 h-36 sm:h-auto bg-slate-100 shrink-0">
                                <Image
                                  src={hotel.coverImage?.url || DEFAULT_HOTEL_IMG}
                                  alt={hotel.coverImage?.alt || hotel.name}
                                  fill
                                  sizes="160px"
                                  className="object-cover"
                                />
                              </div>

                              <div className="p-3.5 flex-1 min-w-0">
                                <div className="flex items-start justify-between gap-2">
                                  <div>
                                    <Link
                                      href={`/hotel/${hotel.slug}`}
                                      className="text-sm font-bold text-slate-900 hover:text-indigo-600 transition-colors line-clamp-1"
                                    >
                                      {hotel.name}
                                    </Link>
                                    <div className="flex items-center gap-1 text-xs text-slate-500 mt-0.5">
                                      <MapPin className="w-3 h-3 text-indigo-600 shrink-0" />
                                      <span className="truncate">
                                        {hotel.locality}, {hotel.city}
                                      </span>
                                    </div>
                                  </div>

                                  {typeof hotel.ratingAverage === 'number' && hotel.ratingAverage > 0 && (
                                    <div className="flex items-center gap-1 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-md shrink-0">
                                      <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                                      <span className="text-xs font-bold text-slate-900">
                                        {hotel.ratingAverage.toFixed(1)}
                                      </span>
                                    </div>
                                  )}
                                </div>

                                {/* Pricing */}
                                <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                                  <div>
                                    <span className="text-base font-extrabold text-slate-900">
                                      ₹{hotel.startingPrice.toLocaleString('en-IN')}
                                    </span>
                                    <span className="text-xs text-slate-500"> / night</span>
                                  </div>
                                  {hotel.estimatedPricing && hotel.estimatedPricing.numberOfNights > 1 && (
                                    <span className="text-xs text-slate-600">
                                      {hotel.estimatedPricing.isEstimate ? 'Est. total: ' : 'Total: '}
                                      <strong className="text-slate-900">
                                        ₹{hotel.estimatedPricing.totalEstimatedPrice.toLocaleString('en-IN')}
                                      </strong>{' '}
                                      for {hotel.estimatedPricing.numberOfNights} nights (incl. 12% GST)
                                    </span>
                                  )}
                                </div>

                                {/* Availability & Amenities */}
                                <div className="mt-2 flex flex-wrap gap-1.5">
                                  <Badge variant={hotel.isAvailable ? 'success' : 'warning'}>
                                    {hotel.isAvailable ? 'Available' : 'Unavailable for dates'}
                                  </Badge>
                                  {hotel.amenities.slice(0, 3).map((amenity) => (
                                    <span
                                      key={amenity}
                                      className="text-[11px] bg-slate-50 text-slate-600 px-2 py-0.5 rounded-md border border-slate-100"
                                    >
                                      {amenity}
                                    </span>
                                  ))}
                                </div>

                                {/* Match Reasons */}
                                {hotel.matchReasons && hotel.matchReasons.length > 0 && (
                                  <div className="mt-2 text-xs text-slate-600 flex items-start gap-1.5">
                                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                                    <span>
                                      <strong>Why it fits:</strong> {hotel.matchReasons.slice(0, 2).join(' · ')}
                                    </span>
                                  </div>
                                )}

                                {hotel.missedRequirements && hotel.missedRequirements.length > 0 && (
                                  <div className="mt-1 text-xs text-amber-700">
                                    Note: {hotel.missedRequirements[0]}
                                  </div>
                                )}

                                {/* Card Actions */}
                                <div className="mt-3 pt-2.5 border-t border-slate-100 flex flex-wrap items-center gap-2">
                                  <Link href={`/hotel/${hotel.slug}`}>
                                    <Button type="button" size="sm" variant="primary">
                                      View Hotel
                                      <ArrowRight className="w-3 h-3 ml-1" />
                                    </Button>
                                  </Link>
                                  {msg.recommendations && msg.recommendations.length >= 2 && (
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="outline"
                                      onClick={() =>
                                        sendMessage('Compare the top recommended hotels side by side')
                                      }
                                    >
                                      <Scale className="w-3 h-3 mr-1" />
                                      Compare
                                    </Button>
                                  )}
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="ghost"
                                    onClick={() => sendMessage('Show me cheaper options')}
                                  >
                                    <TrendingDown className="w-3 h-3 mr-1" />
                                    Cheaper
                                  </Button>
                                </div>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Comparison Table */}
                    {msg.comparison && msg.comparison.length >= 2 && (
                      <div className="bg-white rounded-xl border border-slate-200 p-3 overflow-x-auto shadow-2xs">
                        <div className="text-xs font-bold text-slate-700 mb-2 flex items-center gap-1.5">
                          <Scale className="w-3.5 h-3.5 text-indigo-600" />
                          Side-by-Side Comparison
                        </div>
                        <table className="w-full text-xs text-left border-collapse">
                          <thead>
                            <tr className="border-b border-slate-200 text-slate-500">
                              <th className="py-1.5 pr-3">Hotel</th>
                              <th className="py-1.5 pr-3">Price/Night</th>
                              <th className="py-1.5 pr-3">Rating</th>
                              <th className="py-1.5">Value Score</th>
                            </tr>
                          </thead>
                          <tbody>
                            {msg.comparison.map((c) => (
                              <tr key={c._id} className="border-b border-slate-100 last:border-0">
                                <td className="py-2 pr-3 font-semibold text-slate-900">
                                  <Link href={`/hotel/${c.slug}`} className="hover:text-indigo-600">
                                    {c.name}
                                  </Link>
                                </td>
                                <td className="py-2 pr-3">
                                  ₹{c.startingPrice.toLocaleString('en-IN')}
                                </td>
                                <td className="py-2 pr-3">
                                  {c.ratingAverage ? `${c.ratingAverage.toFixed(1)}/5` : 'Unrated'}
                                </td>
                                <td className="py-2 font-medium text-indigo-700">
                                  {c.valueForMoneyScore}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                  {msg.role === 'user' && (
                    <div className="w-7 h-7 rounded-lg bg-slate-800 text-white flex items-center justify-center shrink-0 mt-0.5">
                      <UserIcon className="w-4 h-4" />
                    </div>
                  )}
                </div>
              ))}

              {loading && (
                <div className="flex items-center gap-2.5 text-xs text-slate-500 pl-9">
                  <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
                  <span>Searching verified hotels, rooms &amp; live pricing...</span>
                </div>
              )}

              <div ref={scrollEndRef} />
            </div>

            {/* Suggested Prompt Chips */}
            {messages.length <= 2 && (
              <div className="px-4 py-2.5 border-t border-slate-100 bg-white flex flex-wrap gap-1.5">
                {SUGGESTED_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    disabled={loading}
                    onClick={() => sendMessage(prompt)}
                    className="text-xs px-2.5 py-1.5 rounded-full bg-indigo-50 text-indigo-700 hover:bg-indigo-100 border border-indigo-200/70 font-medium transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            )}

            {/* Input Form */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendMessage(input);
              }}
              className="p-3 border-t border-slate-200 bg-white flex items-center gap-2"
            >
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Ask e.g. 'Hotels in Goa under ₹3000 with pool'..."
                maxLength={1500}
                disabled={loading}
                className="flex-1 text-sm px-3.5 py-2.5 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 bg-slate-50"
              />
              <Button type="submit" variant="primary" size="md" disabled={loading || !input.trim()}>
                <Send className="w-4 h-4" />
              </Button>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
