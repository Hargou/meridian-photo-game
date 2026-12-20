import { useRef, useState } from 'react';
import { TIMER_MAX_SEC, TIMER_MIN_SEC, TIMER_PRESETS } from '../../shared/types';

export function TimerField({
  seconds,
  onChange,
}: {
  seconds: number;
  onChange: (seconds: number) => void;
}) {
  const on = seconds > 0;
  const remembered = useRef(seconds > 0 ? seconds : 60);
  if (seconds > 0) remembered.current = seconds;
  const [custom, setCustom] = useState(String(remembered.current));

  function applyCustom(text: string) {
    const digits = text.replace(/[^\d]/g, '').slice(0, 3);
    setCustom(digits);
    const n = Number(digits);
    if (Number.isInteger(n) && n >= TIMER_MIN_SEC && n <= TIMER_MAX_SEC) onChange(n);
  }

  function commitCustom() {
    const n = Number(custom);
    if (!Number.isInteger(n) || n < TIMER_MIN_SEC) {
      setCustom(String(TIMER_MIN_SEC));
      onChange(TIMER_MIN_SEC);
      return;
    }
    if (n > TIMER_MAX_SEC) {
      setCustom(String(TIMER_MAX_SEC));
      onChange(TIMER_MAX_SEC);
      return;
    }
    onChange(n);
  }

  return (
    <div className="timer-field">
      <p className="seg-label">Timer</p>
      <div className="seg" role="group" aria-label="Timer">
        <button type="button" aria-pressed={on} onClick={() => onChange(remembered.current || 60)}>
          On
        </button>
        <button type="button" aria-pressed={!on} onClick={() => onChange(0)}>
          Off
        </button>
      </div>
      {on && (
        <>
          <div className="seg wrap" role="group" aria-label="Timer length">
            {TIMER_PRESETS.map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={seconds === value}
                onClick={() => {
                  setCustom(String(value));
                  onChange(value);
                }}
              >
                {value}s
              </button>
            ))}
          </div>
          <label className="timer-custom">
            <span>Custom seconds</span>
            <input
              inputMode="numeric"
              aria-label="Custom timer seconds"
              value={custom}
              onChange={(event) => applyCustom(event.target.value)}
              onBlur={commitCustom}
            />
          </label>
          <p className="fine">{TIMER_MIN_SEC}–{TIMER_MAX_SEC} seconds. Off waits until everyone locks in.</p>
        </>
      )}
    </div>
  );
}
