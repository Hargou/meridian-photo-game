import { useEffect, useState, type ReactNode } from 'react';
import { formatPoints } from '../../shared/format';

export function RoundPhoto({
  src,
  alt,
  onClick,
}: {
  src: string;
  alt: string;
  onClick?: () => void;
}) {
  const [readySrc, setReadySrc] = useState<string | null>(null);
  const ready = readySrc === src;
  return (
    <>
      {!ready && <div className="photo-skeleton" />}
      <img
        src={src}
        alt={alt}
        onClick={onClick}
        ref={(img) => {
          if (img?.complete && img.naturalWidth > 0) setReadySrc(src);
        }}
        onLoad={() => setReadySrc(src)}
      />
    </>
  );
}

export function Avatar({ name, color }: { name: string; color: string }) {
  return (
    <span className="avatar" style={{ background: color }} aria-hidden>
      {name.trim().slice(0, 1).toUpperCase() || '?'}
    </span>
  );
}

export function CountUp({ value }: { value: number }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) {
      setShown(value);
      return;
    }
    const start = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / 680);
      const eased = 1 - (1 - t) ** 3;
      setShown(Math.round(value * eased));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return <>{formatPoints(shown)}</>;
}

export function Mast({ right }: { right?: ReactNode }) {
  return (
    <header className="mast">
      <p className="brand">Meridian</p>
      <div className="mast-meta">{right}</div>
    </header>
  );
}

export function ScoringModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null;
  return (
    <div className="modal-back" role="presentation" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="scoring-title" onClick={(event) => event.stopPropagation()}>
        <p className="kicker">Scoring</p>
        <h2 id="scoring-title">Five thousand for place. Five thousand for time.</h2>
        <p>
          <strong>Place.</strong> A pin on the spot is 5,000. Points fall off smoothly with distance, so the right region still counts and the wrong continent does not.
        </p>
        <p>
          <strong>When.</strong> The year is worth up to 2,500, the date up to 1,500, and the time of day up to 1,000. A near miss keeps most of its points.
        </p>
        <p>
          <strong>Owner.</strong> When the host turns it on, naming who took the photo is worth 1,000 more.
        </p>
        <button type="button" className="btn btn-primary" onClick={onClose}>
          Got it
        </button>
      </div>
    </div>
  );
}

export function Meter({ value, max }: { value: number; max: number }) {
  const width = Math.max(0, Math.min(100, (value / max) * 100));
  return (
    <span className="meter" aria-hidden>
      <span style={{ width: `${width}%` }} />
    </span>
  );
}
