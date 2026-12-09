'use client';

import { useEffect, useState, type FormEvent } from 'react';
import type { FryerStatus, Restaurant, SafetyTier } from '@/lib/restaurants';

const SAFETY_TIER_CONFIG: Record<
  SafetyTier,
  { badgeClass: string; label: string }
> = {
  dedicated_gf: {
    badgeClass: 'bg-emerald-900/80 text-emerald-200 border border-emerald-700',
    label: 'Dedicated GF',
  },
  protocol_driven: {
    badgeClass: 'bg-amber-900/80 text-amber-200 border border-amber-700',
    label: 'Protocol-Driven',
  },
  high_risk: {
    badgeClass: 'bg-rose-900/80 text-rose-200 border border-rose-700',
    label: 'High Risk',
  },
};

const FRYER_STATUS_CONFIG: Record<
  FryerStatus,
  { badgeClass: string; label: string }
> = {
  dedicated: {
    badgeClass: 'bg-emerald-950 text-emerald-300 border border-emerald-800',
    label: 'Dedicated Fryer',
  },
  shared: {
    badgeClass: 'bg-amber-950 text-amber-300 border border-amber-800',
    label: 'Shared Fryer',
  },
  unknown: {
    badgeClass: 'bg-slate-800 text-slate-300 border border-slate-700',
    label: 'Fryer Unknown',
  },
};

function SafetyTierBadge({ tier }: { tier?: SafetyTier | string }) {
  const config =
    SAFETY_TIER_CONFIG[(tier as SafetyTier) || 'high_risk'] ??
    SAFETY_TIER_CONFIG.high_risk;

  return (
    <span
      className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${config.badgeClass}`}
    >
      {config.label}
    </span>
  );
}

function FryerStatusBadge({ status }: { status?: FryerStatus | string }) {
  const config =
    FRYER_STATUS_CONFIG[(status as FryerStatus) || 'unknown'] ??
    FRYER_STATUS_CONFIG.unknown;

  return (
    <span
      className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${config.badgeClass}`}
    >
      {config.label}
    </span>
  );
}

async function copyTextSafely(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to textarea fallback
    }
  }

  if (typeof document !== 'undefined') {
    try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(textarea);
      return ok;
    } catch {
      return false;
    }
  }

  return false;
}

interface RestaurantCardProps {
  restaurant: Restaurant;
}

export default function RestaurantCard({ restaurant }: RestaurantCardProps) {
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [flagNote, setFlagNote] = useState('');
  const [submittingFlag, setSubmittingFlag] = useState(false);
  const [flagError, setFlagError] = useState<string | null>(null);
  const [flagSuccess, setFlagSuccess] = useState<string | null>(null);

  const evidenceBullets = Array.isArray(restaurant.evidence_bullets)
    ? restaurant.evidence_bullets.filter(Boolean)
    : [];
  const serverScriptLines = Array.isArray(restaurant.server_script)
    ? restaurant.server_script.filter(Boolean)
    : [];

  const fullScriptText =
    serverScriptLines.length > 0
      ? `I have celiac disease (strict medical gluten allergy). Could you please check: ${serverScriptLines.join(' • ')}`
      : '';

  const locationSummary = [restaurant.city, restaurant.region]
    .filter(Boolean)
    .join(' • ');

  const mapsQuery = [restaurant.name, restaurant.address || restaurant.city]
    .filter(Boolean)
    .join(' ');
  const mapsUrl =
    restaurant.google_maps_url ||
    `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapsQuery)}`;

  useEffect(() => {
    if (!isModalOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isModalOpen]);

  const handleCopyScript = async () => {
    if (!fullScriptText) return;
    const ok = await copyTextSafely(fullScriptText);
    if (ok) {
      setCopyFailed(false);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } else {
      setCopyFailed(true);
      setTimeout(() => setCopyFailed(false), 2500);
    }
  };

  const openReportModal = () => {
    setFlagError(null);
    setFlagSuccess(null);
    setIsModalOpen(true);
  };

  const handleFlagSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = flagNote.trim();
    if (!trimmed) {
      setFlagError('Please describe the protocol or menu change you observed.');
      return;
    }

    setSubmittingFlag(true);
    setFlagError(null);
    setFlagSuccess(null);

    try {
      const response = await fetch('/api/protocol-flags', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          restaurant_id: restaurant.id || null,
          google_place_id: restaurant.google_place_id,
          restaurant_name: restaurant.name,
          note: trimmed,
        }),
      });

      const payload = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        error?: string;
      };

      if (!response.ok || !payload.success) {
        throw new Error(
          payload.error || 'Unable to submit protocol report right now.'
        );
      }

      setFlagSuccess('Thank you — protocol change report submitted for review.');
      setFlagNote('');
    } catch (error) {
      setFlagError(
        error instanceof Error
          ? error.message
          : 'Unable to submit protocol report.'
      );
    } finally {
      setSubmittingFlag(false);
    }
  };

  return (
    <>
      <article className="flex flex-col bg-slate-900 rounded-xl shadow-lg overflow-hidden border border-slate-800">
        {/* Card Header */}
        <div className="p-4 border-b border-slate-800">
          <div className="flex items-start justify-between gap-2 mb-2">
            <h3 className="text-lg font-bold text-white leading-snug">
              {restaurant.name}
            </h3>
            {restaurant.verified_by_human && (
              <span className="shrink-0 px-2 py-0.5 rounded text-[11px] font-medium bg-sky-950 text-sky-300 border border-sky-800">
                Human Verified
              </span>
            )}
          </div>

          <div className="flex flex-wrap gap-2 mb-2.5">
            <SafetyTierBadge tier={restaurant.safety_tier} />
            <FryerStatusBadge status={restaurant.fryer_status} />
          </div>

          <p className="text-slate-300 text-sm font-medium">
            {restaurant.cuisine || 'Restaurant'}
            {locationSummary ? ` · ${locationSummary}` : ''}
          </p>
          {restaurant.address && (
            <p className="text-slate-400 text-xs mt-1">{restaurant.address}</p>
          )}
        </div>

        {/* Evidence Bullets */}
        <div className="p-4 border-b border-slate-800">
          <h4 className="text-xs uppercase tracking-wider text-slate-400 font-semibold mb-2">
            Triage Evidence
          </h4>
          <ul className="space-y-1.5">
            {evidenceBullets.length > 0 ? (
              evidenceBullets.map((bullet, index) => (
                <li key={index} className="flex items-start text-sm text-slate-200">
                  <span className="text-emerald-400 mr-2 leading-5">•</span>
                  <span>{bullet}</span>
                </li>
              ))
            ) : (
              <li className="text-sm text-slate-400">
                No protocol evidence recorded yet — ask staff before ordering.
              </li>
            )}
          </ul>
        </div>

        {/* 30-Sec Server Script */}
        <div className="flex-1 p-4 border-b border-slate-800 bg-slate-900/60">
          <div className="flex items-center justify-between gap-2 mb-2.5">
            <h4 className="text-xs uppercase tracking-wider text-slate-400 font-semibold whitespace-nowrap">
              Server Script
            </h4>
            <button
              type="button"
              onClick={handleCopyScript}
              disabled={!fullScriptText}
              className="shrink-0 px-3 py-1.5 bg-sky-600 hover:bg-sky-500 disabled:bg-slate-700 disabled:text-slate-400 text-white rounded-lg text-xs font-semibold whitespace-nowrap transition-colors"
            >
              {copied
                ? 'Copied!'
                : copyFailed
                  ? 'Copy Unavailable'
                  : 'Copy 30-Sec Server Script'}
            </button>
          </div>
          {serverScriptLines.length > 0 ? (
            <ul className="space-y-1 text-sm text-slate-300">
              {serverScriptLines.map((line, index) => (
                <li key={index} className="flex items-start">
                  <span className="text-sky-400 mr-2 font-mono text-xs mt-0.5">
                    {index + 1}.
                  </span>
                  <span>{line}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-400">
              Ask about dedicated prep surfaces, shared fryers, and glove changes.
            </p>
          )}
        </div>

        {/* Action Footer */}
        <div className="p-4 flex flex-wrap items-center justify-between gap-2 bg-slate-950/40">
          <a
            href={mapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex-1 text-center px-3 py-2 bg-emerald-700 hover:bg-emerald-600 text-white rounded-lg text-xs font-medium whitespace-nowrap transition-colors"
          >
            Open in Google Maps
          </a>
          <button
            type="button"
            onClick={openReportModal}
            className="flex-1 px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-lg text-xs font-medium whitespace-nowrap transition-colors"
          >
            Report Protocol Change
          </button>
        </div>
      </article>

      {/* Report Protocol Change Modal */}
      {isModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby={`report-modal-${restaurant.google_place_id}`}
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              setIsModalOpen(false);
            }
          }}
        >
          <div className="w-full max-w-md rounded-xl bg-slate-900 border border-slate-700 p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3 mb-3">
              <div>
                <h3
                  id={`report-modal-${restaurant.google_place_id}`}
                  className="text-lg font-bold text-white"
                >
                  Report Protocol Change
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  {restaurant.name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                aria-label="Close modal"
                className="text-slate-400 hover:text-white text-sm px-2 py-1"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleFlagSubmit} className="space-y-3">
              <div>
                <label
                  htmlFor={`flag-note-${restaurant.google_place_id}`}
                  className="block text-xs font-medium text-slate-300 mb-1"
                >
                  What changed? (e.g., fryer shared, menu updated, staff protocol)
                </label>
                <textarea
                  id={`flag-note-${restaurant.google_place_id}`}
                  rows={4}
                  maxLength={2000}
                  value={flagNote}
                  onChange={(e) => setFlagNote(e.target.value)}
                  placeholder="Example: Server confirmed fries now share a fryer with breaded items as of this month."
                  className="w-full rounded-lg bg-slate-950 border border-slate-700 p-3 text-sm text-white placeholder-slate-500 focus:border-sky-500 focus:outline-none"
                />
              </div>

              {flagError && (
                <p className="text-xs text-rose-400 bg-rose-950/60 border border-rose-800 rounded p-2">
                  {flagError}
                </p>
              )}

              {flagSuccess && (
                <p className="text-xs text-emerald-300 bg-emerald-950/60 border border-emerald-800 rounded p-2">
                  {flagSuccess}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-lg text-sm bg-slate-800 hover:bg-slate-700 text-slate-200"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={submittingFlag}
                  className="px-4 py-2 rounded-lg text-sm font-semibold bg-sky-600 hover:bg-sky-500 disabled:bg-slate-700 text-white"
                >
                  {submittingFlag ? 'Submitting...' : 'Submit Report'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
