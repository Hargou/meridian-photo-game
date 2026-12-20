import { useEffect, useRef } from 'react';
import { daysInMonth } from '../../shared/scoring';
import { PERIODS, formatClock, monthName, periodForHour } from '../../shared/format';
import { EMPTY_BIN_MIN_YEAR, clampYear } from '../../shared/years';
import type { WhenValue } from '../lib/images';

const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

export function TimeControls({
  value,
  onChange,
  minYear,
  maxYear,
}: {
  value: WhenValue;
  onChange: (next: WhenValue) => void;
  minYear?: number;
  maxYear?: number;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const low = minYear ?? Math.min(EMPTY_BIN_MIN_YEAR, value.year);
  const high = maxYear ?? Math.max(new Date().getFullYear(), value.year);
  const year = clampYear(value.year, low, high);
  const days = daysInMonth(year, value.month);

  useEffect(() => {
    const selected = scroller.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    selected?.scrollIntoView({ inline: 'center', block: 'nearest' });
  }, [value.month]);

  function update(partial: Partial<WhenValue>) {
    const next = { ...value, ...partial };
    next.year = clampYear(next.year, low, high);
    const cap = daysInMonth(next.year, next.month);
    if (next.day > cap) next.day = cap;
    onChange(next);
  }

  return (
    <div className="when">
      <div className="when-label">
        <span>Year</span>
      </div>
      <div className="year-row">
        <button type="button" className="stepper" onClick={() => update({ year: year - 1 })} aria-label="Previous year" disabled={year <= low}>
          –
        </button>
        <div className="year-main">
          <p className="year-num">{year}</p>
          <input
            data-testid="year-slider"
            type="range"
            min={low}
            max={high}
            value={year}
            aria-label="Year"
            onChange={(event) => update({ year: Number(event.target.value) })}
          />
        </div>
        <button type="button" className="stepper" onClick={() => update({ year: year + 1 })} aria-label="Next year" disabled={year >= high}>
          +
        </button>
      </div>

      <div className="when-label">
        <span>Date</span>
        <strong>
          {monthName(value.month, true)} {value.day}
        </strong>
      </div>
      <div className="months" ref={scroller}>
        {MONTHS.map((month) => (
          <button
            key={month}
            type="button"
            data-testid={`month-${month}`}
            aria-pressed={month === value.month}
            onClick={() => update({ month })}
          >
            {monthName(month, true)}
          </button>
        ))}
      </div>
      <div className="day-row">
        <span>{value.day}</span>
        <input
          data-testid="day-slider"
          type="range"
          min={1}
          max={days}
          value={Math.min(value.day, days)}
          aria-label="Day of the month"
          onChange={(event) => update({ day: Number(event.target.value) })}
        />
      </div>

      <div className="when-label">
        <span>Time of day</span>
        <strong>{formatClock(value.hour, value.minute)}</strong>
      </div>
      <div className="periods">
        {PERIODS.map((period) => (
          <button
            key={period.id}
            type="button"
            className="period"
            aria-pressed={periodForHour(value.hour) === period.id}
            onClick={() => update({ hour: period.hour, minute: 0 })}
          >
            {period.label}
            <small>{period.hint}</small>
          </button>
        ))}
      </div>
      <input
        className="hour-slider"
        type="range"
        min={0}
        max={23}
        value={value.hour}
        aria-label="Hour"
        onChange={(event) => update({ hour: Number(event.target.value), minute: 0 })}
      />
    </div>
  );
}
