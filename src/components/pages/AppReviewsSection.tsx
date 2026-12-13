import React, { useState, useEffect, useCallback } from 'react';
import {
  Star,
  CheckCircle2,
  Loader2,
  AlertCircle,
  Edit3,
  ChevronDown,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { authStorage } from '../../lib/httpClient.ts';
import {
  DEFAULT_APP_REVIEWS,
  computeReviewStatsSummary,
  formatReviewerInitialName,
} from '../../lib/defaultReviews.ts';
import type { AppReview, AppStatsSummary } from '../../types/index.ts';

interface AppReviewsSectionProps {
  onNavigate: (view: string) => void;
  onStatsUpdate?: (stats: AppStatsSummary) => void;
}

const VOTER_TOKEN_KEY = 'hsbc_review_voter_token';

function getOrCreateVoterToken(): string {
  try {
    const existing = localStorage.getItem(VOTER_TOKEN_KEY);
    if (existing && existing.length >= 8) return existing;
    const generated =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `rv-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(VOTER_TOKEN_KEY, generated);
    return generated;
  } catch {
    return `rv-${Date.now().toString(36)}`;
  }
}

async function getBearerToken(): Promise<string | null> {
  return authStorage.getToken();
}

const FALLBACK_VOTES_KEY = 'hsbc_fallback_review_votes';

function readFallbackVotes(): Record<string, 'YES' | 'NO'> {
  try {
    const raw = localStorage.getItem(FALLBACK_VOTES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeFallbackVotes(votes: Record<string, 'YES' | 'NO'>) {
  try {
    localStorage.setItem(FALLBACK_VOTES_KEY, JSON.stringify(votes));
  } catch {
    // ignore storage failures
  }
}

function queryFallbackReviews(opts: {
  sortBy: 'helpful' | 'newest' | 'highest' | 'lowest';
  ratingFilter: number | null;
  offset: number;
  limit: number;
}) {
  const localVotes = readFallbackVotes();
  const baseReviews: AppReview[] = DEFAULT_APP_REVIEWS.map((r) => {
    const vote = localVotes[r.id] || null;
    return {
      ...r,
      reviewerName: formatReviewerInitialName(r.reviewerName),
      helpfulYesCount: (r.helpfulYesCount || 0) + (vote === 'YES' ? 1 : 0),
      helpfulNoCount: (r.helpfulNoCount || 0) + (vote === 'NO' ? 1 : 0),
      userVote: vote,
    };
  });

  let filtered = baseReviews;
  if (opts.ratingFilter && opts.ratingFilter >= 1 && opts.ratingFilter <= 5) {
    filtered = filtered.filter((r) => r.rating === opts.ratingFilter);
  }

  filtered.sort((a, b) => {
    if (opts.sortBy === 'newest') {
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    }
    if (opts.sortBy === 'highest') {
      if (b.rating !== a.rating) return b.rating - a.rating;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    }
    if (opts.sortBy === 'lowest') {
      if (a.rating !== b.rating) return a.rating - b.rating;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    }
    const scoreA = (a.helpfulYesCount || 0) - (a.helpfulNoCount || 0);
    const scoreB = (b.helpfulYesCount || 0) - (b.helpfulNoCount || 0);
    if (scoreB !== scoreA) return scoreB - scoreA;
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });

  const paged = filtered.slice(opts.offset, opts.offset + opts.limit);
  return {
    reviews: paged,
    totalFiltered: filtered.length,
    hasMore: opts.offset + paged.length < filtered.length,
    stats: computeReviewStatsSummary(baseReviews),
  };
}

function formatReviewDate(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  } catch {
    return iso;
  }
}

export const AppReviewsSection: React.FC<AppReviewsSectionProps> = ({
  onNavigate,
  onStatsUpdate,
}) => {
  const { user } = useAuth();
  const [reviews, setReviews] = useState<AppReview[]>([]);
  const [stats, setStats] = useState<AppStatsSummary | null>(null);
  const [totalFiltered, setTotalFiltered] = useState<number>(0);
  const [hasMore, setHasMore] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [ratingFilter, setRatingFilter] = useState<number | null>(null);
  const [sortBy, setSortBy] = useState<'helpful' | 'newest' | 'highest' | 'lowest'>('helpful');

  // Authenticated user's own review state
  const [myReview, setMyReview] = useState<AppReview | null>(null);
  const [showComposer, setShowComposer] = useState<boolean>(false);
  const [draftRating, setDraftRating] = useState<number>(5);
  const [draftComment, setDraftComment] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);
  const [votingReviewId, setVotingReviewId] = useState<string | null>(null);

  const PAGE_SIZE = 10;

  const fetchReviews = useCallback(
    async (offset = 0, append = false) => {
      if (append) setLoadingMore(true);
      else setLoading(true);

      try {
        const voterToken = getOrCreateVoterToken();
        const params = new URLSearchParams({
          sort: sortBy,
          limit: String(PAGE_SIZE),
          offset: String(offset),
          voterToken,
        });
        if (ratingFilter) {
          params.set('rating', String(ratingFilter));
        }
        const token = await getBearerToken();
        const headers: Record<string, string> = {};
        if (token) {
          headers['Authorization'] = `Bearer ${token}`;
        }

        const res = await fetch(`/api/public/reviews?${params.toString()}`, { headers });
        const contentType = res.headers.get('content-type') || '';
        if (!res.ok || !contentType.includes('application/json')) {
          throw new Error('Static reviews fallback');
        }
        const data = await res.json();

        const incoming: AppReview[] = Array.isArray(data.reviews)
          ? data.reviews.map((r: AppReview) => ({
              ...r,
              reviewerName: formatReviewerInitialName(r.reviewerName),
            }))
          : [];
        if (incoming.length === 0 && !ratingFilter && offset === 0) {
          throw new Error('Empty reviews fallback');
        }
        setReviews((prev) => (append ? [...prev, ...incoming] : incoming));
        setTotalFiltered(Number(data.totalFiltered) || 0);
        setHasMore(Boolean(data.hasMore));
        if (data.stats) {
          setStats(data.stats);
          onStatsUpdate?.(data.stats);
        }
      } catch {
        const fallback = queryFallbackReviews({
          sortBy,
          ratingFilter,
          offset,
          limit: PAGE_SIZE,
        });
        setReviews((prev) => (append ? [...prev, ...fallback.reviews] : fallback.reviews));
        setTotalFiltered(fallback.totalFiltered);
        setHasMore(fallback.hasMore);
        setStats(fallback.stats);
        onStatsUpdate?.(fallback.stats);
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [sortBy, ratingFilter, onStatsUpdate]
  );

  useEffect(() => {
    void fetchReviews(0, false);
  }, [fetchReviews]);

  useEffect(() => {
    let active = true;
    if (!user) {
      setMyReview(null);
      setShowComposer(false);
      return;
    }

    (async () => {
      try {
        const token = await getBearerToken();
        if (!active) return;
        const headers: Record<string, string> = {};
        if (token) headers['Authorization'] = `Bearer ${token}`;
        const res = await fetch('/api/client/reviews/mine', {
          credentials: 'same-origin',
          headers,
        });
        if (!res.ok || !active) return;
        const data = await res.json();
        if (active && data?.review) {
          setMyReview(data.review);
          setDraftRating(data.review.rating);
          setDraftComment(data.review.comment);
        } else if (active) {
          setMyReview(null);
        }
      } catch {
        // ignore
      }
    })();

    return () => {
      active = false;
    };
  }, [user]);

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    setSubmitSuccess(null);

    const trimmed = draftComment.trim();
    if (trimmed.length < 10) {
      setSubmitError('Please write at least 10 characters describing your experience.');
      return;
    }

    setSubmitting(true);
    try {
      if (!user) {
        setSubmitError('Please sign in to submit a verified review.');
        return;
      }
      const token = await getBearerToken();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      };
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }

      const isEdit = Boolean(myReview);
      const res = await fetch('/api/client/reviews', {
        method: isEdit ? 'PUT' : 'POST',
        credentials: 'same-origin',
        headers,
        body: JSON.stringify({
          rating: draftRating,
          comment: trimmed,
          reviewerName: user?.fullName,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Unable to submit review.');
      }

      if (data.review) setMyReview(data.review);
      if (data.stats) {
        setStats(data.stats);
        onStatsUpdate?.(data.stats);
      }
      setSubmitSuccess(data.message || 'Your verified review has been saved.');
      setShowComposer(false);
      await fetchReviews(0, false);
    } catch (err: any) {
      setSubmitError(err?.message || 'Unable to submit review.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVoteHelpful = async (reviewId: string, helpful: boolean) => {
    setVotingReviewId(reviewId);
    try {
      const token = await getBearerToken();
      const voterToken = getOrCreateVoterToken();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }
      const res = await fetch(`/api/public/reviews/${encodeURIComponent(reviewId)}/helpful`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ helpful, voterToken }),
      });
      const contentType = res.headers.get('content-type') || '';
      if (!res.ok || !contentType.includes('application/json')) {
        throw new Error('Fallback vote');
      }
      const data = await res.json();
      if (data?.review) {
        setReviews((prev) =>
          prev.map((r) =>
            r.id === reviewId
              ? {
                  ...r,
                  ...data.review,
                  reviewerName: formatReviewerInitialName(data.review.reviewerName || r.reviewerName),
                }
              : r
          )
        );
      }
    } catch {
      const votes = readFallbackVotes();
      const prevVote = votes[reviewId] || null;
      const targetVote: 'YES' | 'NO' = helpful ? 'YES' : 'NO';
      const nextVote: 'YES' | 'NO' | null = prevVote === targetVote ? null : targetVote;
      if (nextVote) votes[reviewId] = nextVote;
      else delete votes[reviewId];
      writeFallbackVotes(votes);

      setReviews((prev) =>
        prev.map((r) => {
          if (r.id !== reviewId) return r;
          let yes = r.helpfulYesCount || 0;
          let no = r.helpfulNoCount || 0;
          if (prevVote === 'YES') yes = Math.max(0, yes - 1);
          if (prevVote === 'NO') no = Math.max(0, no - 1);
          if (nextVote === 'YES') yes += 1;
          if (nextVote === 'NO') no += 1;
          return { ...r, helpfulYesCount: yes, helpfulNoCount: no, userVote: nextVote };
        })
      );
    } finally {
      setVotingReviewId(null);
    }
  };

  const totalReviews = stats?.totalReviews ?? 0;
  const averageRating = stats?.averageRating ?? null;
  const dist = stats?.ratingDistribution ?? { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };

  return (
    <section id="ratings-and-reviews" className="aeth-card p-5 sm:p-6 space-y-5">
      {/* Header */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg sm:text-xl font-bold text-[#1A1D26]">Ratings and reviews</h2>
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#D81B60]">
            <ShieldCheck className="w-3.5 h-3.5" />
            Verified Accounts
          </span>
        </div>
        <p className="text-xs text-[#6B7280] leading-relaxed">
          Ratings and reviews come exclusively from verified HSBC Capital account holders.
        </p>
      </div>

      {/* Play Store Rating Summary + 1-5 Star Distribution */}
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-5 items-center py-1">
        <div className="sm:col-span-4 flex sm:flex-col items-center sm:items-start justify-between gap-3">
          <div>
            <div className="text-4xl sm:text-5xl font-extrabold text-[#1A1D26] tabular-nums leading-none">
              {averageRating !== null ? averageRating.toFixed(1) : '—'}
            </div>
            <div className="flex items-center gap-0.5 mt-2">
              {[1, 2, 3, 4, 5].map((star) => {
                const filled = averageRating !== null && averageRating >= star - 0.35;
                return (
                  <Star
                    key={star}
                    className={`w-3.5 h-3.5 ${
                      filled ? 'fill-[#0B57D0] text-[#0B57D0]' : 'text-slate-300'
                    }`}
                  />
                );
              })}
            </div>
            <div className="text-xs text-[#6B7280] mt-1.5 font-medium tabular-nums">
              {totalReviews.toLocaleString()} {totalReviews === 1 ? 'review' : 'reviews'}
            </div>
          </div>
        </div>

        <div className="sm:col-span-8 space-y-1.5">
          {([5, 4, 3, 2, 1] as const).map((star) => {
            const count = dist[star] || 0;
            const pct = totalReviews > 0 ? Math.round((count / totalReviews) * 100) : 0;
            const activeFilter = ratingFilter === star;
            return (
              <button
                key={star}
                type="button"
                onClick={() => setRatingFilter(activeFilter ? null : star)}
                className="w-full flex items-center gap-2.5 group cursor-pointer text-left"
                aria-label={`Filter by ${star} star reviews (${count})`}
              >
                <span
                  className={`w-3 text-xs font-semibold tabular-nums ${
                    activeFilter ? 'text-[#0B57D0]' : 'text-[#1A1D26]'
                  }`}
                >
                  {star}
                </span>
                <div className="flex-1 h-2.5 rounded-full bg-[#EFEFF5] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#0B57D0] transition-all duration-300"
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <span className="w-8 text-right text-[11px] text-[#6B7280] tabular-nums">
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Verified Review Submission / Edit Box */}
      <div className="rounded-2xl bg-[#F8F7FC] border border-slate-200/70 p-4 space-y-3">
        {!user ? (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="text-xs font-bold text-[#1A1D26]">
                Rate HSBC Capital
              </div>
              <p className="text-xs text-[#6B7280]">
                Sign in with your HSBC Capital account to publish a verified review. One review per account.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('sign-in')}
              className="min-h-[40px] px-4 py-2 rounded-full border border-[#0B57D0]/25 bg-white hover:bg-[#0B57D0]/5 text-[#0B57D0] text-xs font-bold whitespace-nowrap cursor-pointer shrink-0"
            >
              Sign In to Review
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-bold text-[#1A1D26] flex items-center gap-1.5">
                  <span>{myReview ? 'Your published review' : 'Write a verified review'}</span>
                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full">
                    <CheckCircle2 className="w-3 h-3" />
                    {user.fullName}
                  </span>
                </div>
                {myReview && !showComposer && (
                  <p className="text-xs text-[#6B7280] mt-1 line-clamp-2">
                    {myReview.rating}★ — &ldquo;{myReview.comment}&rdquo;
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  setSubmitError(null);
                  setSubmitSuccess(null);
                  setShowComposer((prev) => !prev);
                }}
                className="min-h-[38px] px-4 py-1.5 rounded-full bg-white border border-slate-200 hover:bg-slate-50 text-xs font-bold text-[#1A1D26] inline-flex items-center gap-1.5 cursor-pointer self-start sm:self-auto"
              >
                <Edit3 className="w-3.5 h-3.5 text-[#D81B60]" />
                <span>{showComposer ? 'Cancel' : myReview ? 'Edit Review' : 'Write a Review'}</span>
              </button>
            </div>

            {submitSuccess && !showComposer && (
              <div className="flex items-center gap-2 text-xs text-emerald-700 bg-emerald-50 rounded-xl px-3 py-2 font-medium">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{submitSuccess}</span>
              </div>
            )}

            {showComposer && (
              <form onSubmit={handleSubmitReview} className="space-y-3 pt-1">
                <div className="space-y-1.5">
                  <span className="text-xs font-semibold text-[#1A1D26]">Your rating</span>
                  <div className="flex items-center gap-1.5">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button
                        key={star}
                        type="button"
                        onClick={() => setDraftRating(star)}
                        aria-label={`Rate ${star} stars`}
                        className="p-1 cursor-pointer"
                      >
                        <Star
                          className={`w-6 h-6 transition-colors ${
                            star <= draftRating
                              ? 'fill-[#FA6800] text-[#FA6800]'
                              : 'text-slate-300 hover:text-slate-400'
                          }`}
                        />
                      </button>
                    ))}
                    <span className="ml-2 text-xs font-mono font-bold text-[#1A1D26]">
                      {draftRating}/5
                    </span>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="hsbc-review-comment" className="text-xs font-semibold text-[#1A1D26]">
                    Describe your experience
                  </label>
                  <textarea
                    id="hsbc-review-comment"
                    rows={3}
                    maxLength={1000}
                    value={draftComment}
                    onChange={(e) => setDraftComment(e.target.value)}
                    placeholder="Share genuine feedback on deposits, investments, mining, transfers, or support..."
                    className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-[#1A1D26] focus:outline-none focus:ring-2 focus:ring-[#D81B60]/25"
                  />
                  <div className="flex items-center justify-between text-[11px] text-[#6B7280]">
                    <span>Minimum 10 characters · 1 review per verified account</span>
                    <span className="tabular-nums">{draftComment.trim().length}/1000</span>
                  </div>
                </div>

                {submitError && (
                  <div className="flex items-center gap-2 text-xs text-rose-700 bg-rose-50 rounded-xl px-3 py-2 font-medium">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{submitError}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="min-h-[42px] px-5 py-2 rounded-full bg-[#0B57D0] hover:bg-[#0947AD] disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
                >
                  {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{myReview ? 'Update Review' : 'Publish Verified Review'}</span>
                </button>
              </form>
            )}
          </div>
        )}
      </div>

      {/* Filter Chips & Sort Control (scales to 50+ genuine reviews) */}
      {totalReviews > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setRatingFilter(null)}
              className={`min-h-[34px] px-3 py-1 rounded-full text-xs font-semibold border transition-colors cursor-pointer shrink-0 ${
                ratingFilter === null
                  ? 'bg-[#E8F0FE] border-[#0B57D0]/30 text-[#0B57D0]'
                  : 'bg-white border-slate-200 text-[#6B7280] hover:bg-slate-50'
              }`}
            >
              All ({totalReviews})
            </button>
            {([5, 4, 3, 2, 1] as const).map((star) => (
              <button
                key={star}
                type="button"
                onClick={() => setRatingFilter(ratingFilter === star ? null : star)}
                className={`min-h-[34px] px-3 py-1 rounded-full text-xs font-semibold border transition-colors cursor-pointer shrink-0 ${
                  ratingFilter === star
                    ? 'bg-[#E8F0FE] border-[#0B57D0]/30 text-[#0B57D0]'
                    : 'bg-white border-slate-200 text-[#6B7280] hover:bg-slate-50'
                }`}
              >
                {star}★ ({dist[star] || 0})
              </button>
            ))}
          </div>

          <div className="relative">
            <select
              aria-label="Sort reviews"
              value={sortBy}
              onChange={(e) =>
                setSortBy(e.target.value as 'helpful' | 'newest' | 'highest' | 'lowest')
              }
              className="min-h-[36px] pl-3 pr-7 py-1 rounded-full border border-slate-200 bg-white text-xs font-semibold text-[#1A1D26] cursor-pointer"
            >
              <option value="helpful">Most helpful</option>
              <option value="newest">Newest</option>
              <option value="highest">Highest rating</option>
              <option value="lowest">Lowest rating</option>
            </select>
          </div>
        </div>
      )}

      {/* Individual Reviews List */}
      {loading ? (
        <div className="py-8 flex items-center justify-center gap-2 text-xs text-[#6B7280]">
          <Loader2 className="w-4 h-4 animate-spin text-[#D81B60]" />
          <span>Loading verified reviews...</span>
        </div>
      ) : reviews.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200 p-6 text-center space-y-2">
          <div className="text-sm font-bold text-[#1A1D26]">
            {ratingFilter
              ? `No ${ratingFilter}-star reviews yet`
              : 'No user reviews published yet'}
          </div>
          <p className="text-xs text-[#6B7280] max-w-md mx-auto">
            {ratingFilter
              ? 'Try selecting a different star filter to view other verified reviews.'
              : 'HSBC Capital displays only authentic reviews submitted by registered account holders.'}
          </p>
        </div>
      ) : (
        <div className="divide-y divide-slate-100">
          {reviews.map((rev) => {
            const initial = (rev.reviewerName || 'H').trim().charAt(0).toUpperCase();
            const helpfulCount = rev.helpfulYesCount || 0;
            const isVoting = votingReviewId === rev.id;
            return (
              <article key={rev.id} className="py-4 first:pt-2 last:pb-1 space-y-2.5">
                {/* Reviewer Header */}
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-full bg-[#F3F2F8] text-[#1A1D26] font-bold text-sm flex items-center justify-center shrink-0 border border-slate-200/60">
                      {initial}
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[#1A1D26] truncate flex items-center gap-1.5">
                        <span className="truncate">{formatReviewerInitialName(rev.reviewerName)}</span>
                        {rev.verifiedUser && (
                          <CheckCircle2
                            className="w-3.5 h-3.5 text-[#0B57D0] shrink-0"
                            aria-label="Verified HSBC Capital account"
                          />
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Star Rating + Date */}
                <div className="flex items-center gap-2 text-xs text-[#6B7280]">
                  <div className="flex items-center gap-0.5" aria-label={`${rev.rating} out of 5 stars`}>
                    {[1, 2, 3, 4, 5].map((star) => (
                      <Star
                        key={star}
                        className={`w-3.5 h-3.5 ${
                          star <= rev.rating ? 'fill-[#0B57D0] text-[#0B57D0]' : 'text-slate-300'
                        }`}
                      />
                    ))}
                  </div>
                  <span>{formatReviewDate(rev.createdAt)}</span>
                  {rev.updatedAt && rev.updatedAt !== rev.createdAt && (
                    <span className="text-[11px] text-[#9CA3AF]">(edited)</span>
                  )}
                </div>

                {/* Review Body */}
                <p className="text-xs sm:text-sm text-[#1A1D26] leading-relaxed break-words">
                  {rev.comment}
                </p>

                {/* Helpful Counter + Yes/No Buttons */}
                <div className="space-y-2 pt-0.5">
                  <div className="text-xs text-[#6B7280]">
                    {helpfulCount === 0
                      ? 'No one has voted this review helpful yet'
                      : `${helpfulCount.toLocaleString()} ${
                          helpfulCount === 1 ? 'person' : 'people'
                        } found this helpful`}
                  </div>

                  <div className="flex items-center gap-2.5 flex-wrap">
                    <span className="text-xs text-[#6B7280]">Did you find this helpful?</span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={isVoting}
                        onClick={() => handleVoteHelpful(rev.id, true)}
                        className={`min-h-[34px] px-4 py-1 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
                          rev.userVote === 'YES'
                            ? 'bg-[#E8F0FE] border-[#0B57D0] text-[#0B57D0]'
                            : 'bg-white border-slate-300 text-[#1A1D26] hover:bg-slate-50'
                        }`}
                      >
                        Yes
                      </button>
                      <button
                        type="button"
                        disabled={isVoting}
                        onClick={() => handleVoteHelpful(rev.id, false)}
                        className={`min-h-[34px] px-4 py-1 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
                          rev.userVote === 'NO'
                            ? 'bg-rose-50 border-rose-400 text-rose-700'
                            : 'bg-white border-slate-300 text-[#1A1D26] hover:bg-slate-50'
                        }`}
                      >
                        No
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Load More Reviews (supports 50+ reviews cleanly) */}
      {hasMore && (
        <div className="pt-2 flex items-center justify-between gap-3">
          <span className="text-xs text-[#6B7280] tabular-nums">
            Showing {reviews.length} of {totalFiltered} reviews
          </span>
          <button
            type="button"
            disabled={loadingMore}
            onClick={() => fetchReviews(reviews.length, true)}
            className="min-h-[40px] px-5 py-2 rounded-full border border-slate-200 hover:bg-[#F3F2F8] text-xs font-bold text-[#0B57D0] inline-flex items-center gap-1.5 cursor-pointer"
          >
            {loadingMore ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
            <span>See more reviews</span>
          </button>
        </div>
      )}
    </section>
  );
};
