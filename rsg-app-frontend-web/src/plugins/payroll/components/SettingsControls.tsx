import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  Calendar,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Info,
  Search,
  X,
} from 'lucide-react';
import type { WeekdayName } from '../types';

const WEEKDAY_OPTIONS: { value: WeekdayName; label: string; short: string }[] = [
  { value: 'monday', label: 'Monday', short: 'Mon' },
  { value: 'tuesday', label: 'Tuesday', short: 'Tue' },
  { value: 'wednesday', label: 'Wednesday', short: 'Wed' },
  { value: 'thursday', label: 'Thursday', short: 'Thu' },
  { value: 'friday', label: 'Friday', short: 'Fri' },
  { value: 'saturday', label: 'Saturday', short: 'Sat' },
  { value: 'sunday', label: 'Sunday', short: 'Sun' },
];

// ──────────────────────────────────────────────────────────────────────────────
// InfoTip (Hover + Tap Popover via Portal so Card overflow never clips it)
// ──────────────────────────────────────────────────────────────────────────────

interface InfoTipProps {
  title: string;
  content: string;
}

export const InfoTip: React.FC<InfoTipProps> = ({ title, content }) => {
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const closeTimerRef = useRef<number | null>(null);

  const [hovered, setHovered] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 0, left: 0 });

  const isOpen = hovered || pinned;

  const updatePosition = () => {
    const btn = triggerRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const popWidth = Math.min(320, window.innerWidth - 24);
    const spaceBelow = window.innerHeight - rect.bottom;
    const estimatedHeight = 130;
    const placeAbove = spaceBelow < estimatedHeight && rect.top > estimatedHeight;

    let left = rect.left + rect.width / 2 - popWidth / 2;
    left = Math.max(12, Math.min(left, window.innerWidth - popWidth - 12));

    const top = placeAbove ? Math.max(12, rect.top - estimatedHeight - 6) : rect.bottom + 8;
    setCoords({ top, left });
  };

  useEffect(() => {
    if (!isOpen) return;
    updatePosition();
    const onScrollOrResize = () => updatePosition();
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);
    return () => {
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!pinned) return;
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current &&
        !triggerRef.current.contains(target) &&
        popoverRef.current &&
        !popoverRef.current.contains(target)
      ) {
        setPinned(false);
        setHovered(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPinned(false);
        setHovered(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [pinned]);

  const clearCloseTimer = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const scheduleHoverClose = () => {
    clearCloseTimer();
    closeTimerRef.current = window.setTimeout(() => {
      setHovered(false);
    }, 140);
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="ps-info-btn"
        aria-label={`More info about ${title}`}
        aria-expanded={isOpen}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          clearCloseTimer();
          setPinned((prev) => !prev);
        }}
        onMouseEnter={() => {
          clearCloseTimer();
          setHovered(true);
        }}
        onMouseLeave={scheduleHoverClose}
        onFocus={() => setHovered(true)}
        onBlur={() => {
          if (!pinned) setHovered(false);
        }}
      >
        <Info size={15} />
      </button>

      {isOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            role="tooltip"
            className="ps-info-popover"
            style={{ top: `${coords.top}px`, left: `${coords.left}px` }}
            onMouseEnter={() => {
              clearCloseTimer();
              setHovered(true);
            }}
            onMouseLeave={() => {
              if (!pinned) scheduleHoverClose();
            }}
          >
            <div className="ps-info-popover__title">{title}</div>
            <div>{content}</div>
          </div>,
          document.body
        )}
    </>
  );
};

// ──────────────────────────────────────────────────────────────────────────────
// SettingField Wrapper
// ──────────────────────────────────────────────────────────────────────────────

interface SettingFieldProps {
  label: string;
  helpText: string;
  tip: string;
  defaultLabel: string;
  isModified?: boolean;
  onReset?: () => void;
  error?: string;
  htmlFor?: string;
  children: React.ReactNode;
}

export const SettingField: React.FC<SettingFieldProps> = ({
  label,
  helpText,
  tip,
  defaultLabel,
  isModified = false,
  onReset,
  error,
  htmlFor,
  children,
}) => {
  return (
    <div className="ps-field" data-has-error={Boolean(error)}>
      <div className="ps-field__header">
        <div className="ps-field__label-row">
          <label htmlFor={htmlFor} className="ps-field__label">
            {label}
          </label>
          <InfoTip title={label} content={tip} />
        </div>

        {isModified && onReset && (
          <div className="ps-field__default-hint">
            <span>Default: {defaultLabel}</span>
            <button type="button" className="ps-reset-btn" onClick={onReset}>
              Reset
            </button>
          </div>
        )}
      </div>

      <p className="ps-field__help">{helpText}</p>

      {children}

      {error && (
        <div className="ps-field__error" role="alert">
          <AlertCircle size={14} style={{ flexShrink: 0 }} />
          <span>{error}</span>
        </div>
      )}
    </div>
  );
};

// ──────────────────────────────────────────────────────────────────────────────
// ToggleSwitch
// ──────────────────────────────────────────────────────────────────────────────

interface ToggleSwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  label?: string;
  onText?: string;
  offText?: string;
  id?: string;
}

export const ToggleSwitch: React.FC<ToggleSwitchProps> = ({
  checked,
  onChange,
  disabled = false,
  label,
  onText = 'On',
  offText = 'Off',
  id,
}) => {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label || (checked ? onText : offText)}
      disabled={disabled}
      onClick={() => !disabled && onChange(!checked)}
      className={`ps-switch ${disabled ? 'ps-switch--disabled' : ''}`}
    >
      <span className={`ps-switch__track ${checked ? 'ps-switch__track--on' : ''}`}>
        <span className="ps-switch__thumb" />
      </span>
      <span className="ps-switch__state">{checked ? onText : offText}</span>
    </button>
  );
};

// ──────────────────────────────────────────────────────────────────────────────
// SegmentedControl
// ──────────────────────────────────────────────────────────────────────────────

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
}

interface SegmentedControlProps<T extends string> {
  options: SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
  fullWidth?: boolean;
  ariaLabel?: string;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  disabled = false,
  fullWidth = false,
  ariaLabel,
}: SegmentedControlProps<T>) {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={`ps-segmented ${fullWidth ? 'ps-segmented--full' : ''}`}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={disabled}
            onClick={() => onChange(opt.value)}
            className={`ps-segmented__btn ${active ? 'ps-segmented__btn--active' : ''}`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

// ──────────────────────────────────────────────────────────────────────────────
// DayChips (Single or Multi weekday chips)
// ──────────────────────────────────────────────────────────────────────────────

interface SingleDayChipsProps {
  mode: 'single';
  value: WeekdayName;
  onChange: (value: WeekdayName) => void;
  disabled?: boolean;
}

interface MultiDayChipsProps {
  mode: 'multiple';
  value: WeekdayName[];
  onChange: (value: WeekdayName[]) => void;
  disabled?: boolean;
}

export const DayChips: React.FC<SingleDayChipsProps | MultiDayChipsProps> = (props) => {
  const { disabled = false } = props;

  const isSelected = (day: WeekdayName) =>
    props.mode === 'single' ? props.value === day : props.value.includes(day);

  const handleClick = (day: WeekdayName) => {
    if (disabled) return;
    if (props.mode === 'single') {
      props.onChange(day);
    } else {
      const next = props.value.includes(day)
        ? props.value.filter((d) => d !== day)
        : [...props.value, day];
      props.onChange(next);
    }
  };

  return (
    <div className="ps-day-chips">
      {WEEKDAY_OPTIONS.map((d) => {
        const active = isSelected(d.value);
        return (
          <button
            key={d.value}
            type="button"
            disabled={disabled}
            aria-pressed={active}
            title={d.label}
            onClick={() => handleClick(d.value)}
            className={`ps-day-chip ${active ? 'ps-day-chip--active' : ''}`}
          >
            {active && props.mode === 'multiple' && <Check size={13} />}
            <span>{d.short}</span>
          </button>
        );
      })}
    </div>
  );
};

// ──────────────────────────────────────────────────────────────────────────────
// MoneyInput (£/hr) & MultiplierInput (×)
// ──────────────────────────────────────────────────────────────────────────────

interface MoneyInputProps {
  id?: string;
  value: string;
  onChange: (val: string) => void;
  disabled?: boolean;
  error?: boolean;
  placeholder?: string;
  symbol?: string;
}

export const MoneyInput: React.FC<MoneyInputProps> = ({
  id,
  value,
  onChange,
  disabled = false,
  error = false,
  placeholder = '18.00',
  symbol = '£',
}) => {
  return (
    <div
      className={`ps-input-box ${error ? 'ps-input-box--error' : ''} ${
        disabled ? 'ps-input-box--disabled' : ''
      }`}
    >
      <span className="ps-input-box__addon">{symbol}</span>
      <input
        id={id}
        type="text"
        inputMode="decimal"
        disabled={disabled}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="ps-input-box__input"
      />
      <span className="ps-input-box__addon ps-input-box__addon--right">per hour</span>
    </div>
  );
};

interface MultiplierInputProps {
  id?: string;
  value: string;
  onChange: (val: string) => void;
  disabled?: boolean;
  error?: boolean;
  placeholder?: string;
}

export const MultiplierInput: React.FC<MultiplierInputProps> = ({
  id,
  value,
  onChange,
  disabled = false,
  error = false,
  placeholder = '1.5',
}) => {
  return (
    <div
      className={`ps-input-box ${error ? 'ps-input-box--error' : ''} ${
        disabled ? 'ps-input-box--disabled' : ''
      }`}
    >
      <input
        id={id}
        type="text"
        inputMode="decimal"
        disabled={disabled}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="ps-input-box__input"
      />
      <span className="ps-input-box__addon ps-input-box__addon--right">× hourly rate</span>
    </div>
  );
};

// ──────────────────────────────────────────────────────────────────────────────
// TimePickerInput
// ──────────────────────────────────────────────────────────────────────────────

interface TimePickerInputProps {
  id?: string;
  value: string;
  onChange: (val: string) => void;
  disabled?: boolean;
  error?: boolean;
}

export const TimePickerInput: React.FC<TimePickerInputProps> = ({
  id,
  value,
  onChange,
  disabled = false,
  error = false,
}) => {
  return (
    <div
      className={`ps-input-box ${error ? 'ps-input-box--error' : ''} ${
        disabled ? 'ps-input-box--disabled' : ''
      }`}
    >
      <span className="ps-input-box__addon">
        <Clock size={15} />
      </span>
      <input
        id={id}
        type="time"
        disabled={disabled}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="ps-input-box__input"
      />
    </div>
  );
};

// ──────────────────────────────────────────────────────────────────────────────
// NumberStepper
// ──────────────────────────────────────────────────────────────────────────────

interface NumberStepperProps {
  id?: string;
  value: string;
  onChange: (val: string) => void;
  min: number;
  max: number;
  unit?: string;
  error?: boolean;
}

export const NumberStepper: React.FC<NumberStepperProps> = ({
  id,
  value,
  onChange,
  min,
  max,
  unit,
  error = false,
}) => {
  const num = Number(value);
  const validNum = Number.isInteger(num);

  const step = (delta: number) => {
    const base = validNum ? num : min;
    const next = Math.max(min, Math.min(max, base + delta));
    onChange(String(next));
  };

  return (
    <div className={`ps-stepper ${error ? 'ps-stepper--error' : ''}`}>
      <button
        type="button"
        className="ps-stepper__btn"
        aria-label="Decrease"
        disabled={validNum && num <= min}
        onClick={() => step(-1)}
      >
        −
      </button>
      <input
        id={id}
        type="text"
        inputMode="numeric"
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/[^\d]/g, ''))}
        className="ps-stepper__input"
      />
      <button
        type="button"
        className="ps-stepper__btn"
        aria-label="Increase"
        disabled={validNum && num >= max}
        onClick={() => step(1)}
      >
        +
      </button>
      {unit && <span className="ps-stepper__unit">{unit}</span>}
    </div>
  );
};

// ──────────────────────────────────────────────────────────────────────────────
// Searchable Timezone Dropdown
// ──────────────────────────────────────────────────────────────────────────────

const FALLBACK_TIMEZONES = [
  'Europe/London',
  'Europe/Dublin',
  'UTC',
  'Europe/Paris',
  'Europe/Berlin',
  'Europe/Amsterdam',
  'Europe/Madrid',
  'Europe/Rome',
  'America/New_York',
  'America/Chicago',
  'America/Los_Angeles',
  'Asia/Dubai',
  'Asia/Kolkata',
  'Australia/Sydney',
];

function getTimeZoneOffsetLabel(tz: string): string {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      timeZoneName: 'shortOffset',
    }).formatToParts(new Date());
    const offset = parts.find((p) => p.type === 'timeZoneName')?.value;
    return offset || '';
  } catch {
    return '';
  }
}

interface TimezoneSelectProps {
  id?: string;
  value: string;
  onChange: (tz: string) => void;
  error?: boolean;
}

export const TimezoneSelect: React.FC<TimezoneSelectProps> = ({
  id,
  value,
  onChange,
  error = false,
}) => {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlightIdx, setHighlightIdx] = useState(0);

  const allZones = useMemo(() => {
    let zones: string[] = FALLBACK_TIMEZONES;
    try {
      const intlAny = Intl as unknown as { supportedValuesOf?: (key: string) => string[] };
      if (typeof intlAny.supportedValuesOf === 'function') {
        zones = intlAny.supportedValuesOf('timeZone');
      }
    } catch {
      zones = FALLBACK_TIMEZONES;
    }

    const priority = ['Europe/London', 'Europe/Dublin', 'UTC'];
    const set = new Set(zones);
    const ordered: string[] = [];
    for (const p of priority) {
      if (set.has(p)) ordered.push(p);
    }
    for (const z of zones) {
      if (!priority.includes(z)) ordered.push(z);
    }
    if (value && !set.has(value)) {
      ordered.unshift(value);
    }
    return ordered.map((tz) => {
      const offset = getTimeZoneOffsetLabel(tz);
      const city = tz.split('/').slice(-1)[0].replace(/_/g, ' ');
      return {
        tz,
        city,
        offset,
        searchText: `${tz} ${city} ${offset}`.toLowerCase(),
      };
    });
  }, [value]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allZones;
    return allZones.filter((item) => item.searchText.includes(q));
  }, [allZones, query]);

  const openDropdown = () => {
    setHighlightIdx(0);
    setOpen(true);
    window.setTimeout(() => searchRef.current?.focus(), 10);
  };

  const closeDropdown = () => {
    setOpen(false);
    setQuery('');
  };

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [open]);

  const currentOffset = useMemo(() => getTimeZoneOffsetLabel(value), [value]);

  const selectZone = (tz: string) => {
    onChange(tz);
    closeDropdown();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      closeDropdown();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightIdx((i) => Math.min(filtered.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightIdx((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter' && filtered[highlightIdx]) {
      e.preventDefault();
      selectZone(filtered[highlightIdx].tz);
    }
  };

  return (
    <div ref={wrapRef} className="ps-dropdown">
      <button
        id={id}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => (open ? closeDropdown() : openDropdown())}
        className={`ps-dropdown__trigger ${open ? 'ps-dropdown__trigger--open' : ''} ${
          error ? 'ps-dropdown__trigger--error' : ''
        }`}
      >
        <span style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
          <span style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {value}
          </span>
          {currentOffset && <span className="ps-dropdown__badge">{currentOffset}</span>}
        </span>
        <ChevronDown size={16} style={{ color: 'var(--color-text-muted)', flexShrink: 0 }} />
      </button>

      {open && (
        <div className="ps-dropdown__menu" onKeyDown={handleKeyDown}>
          <div className="ps-dropdown__search">
            <Search size={15} style={{ color: 'var(--color-text-muted)', flexShrink: 0 }} />
            <input
              ref={searchRef}
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setHighlightIdx(0);
              }}
              placeholder="Search city or time zone (e.g. London)..."
              aria-label="Search time zone"
            />
            {query && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => {
                  setQuery('');
                  setHighlightIdx(0);
                }}
                style={{ color: 'var(--color-text-muted)', display: 'inline-flex' }}
              >
                <X size={14} />
              </button>
            )}
          </div>

          <div role="listbox" className="ps-dropdown__list">
            {filtered.length === 0 ? (
              <div style={{ padding: '14px', textAlign: 'center', fontSize: '13px', color: 'var(--color-text-muted)' }}>
                No matching time zone found.
              </div>
            ) : (
              filtered.slice(0, 80).map((item, idx) => {
                const selected = item.tz === value;
                const highlighted = idx === highlightIdx;
                return (
                  <button
                    key={item.tz}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    onClick={() => selectZone(item.tz)}
                    className={`ps-dropdown__item ${selected ? 'ps-dropdown__item--selected' : ''} ${
                      highlighted ? 'ps-dropdown__item--highlighted' : ''
                    }`}
                  >
                    <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {item.tz}
                      {item.tz === 'Europe/London' && (
                        <span style={{ marginLeft: '6px', fontSize: '11.5px', color: 'var(--color-text-muted)' }}>
                          (UK standard)
                        </span>
                      )}
                    </span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                      {item.offset && <span className="ps-dropdown__badge">{item.offset}</span>}
                      {selected && <Check size={14} style={{ color: 'var(--color-primary)' }} />}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};

// ──────────────────────────────────────────────────────────────────────────────
// BankHolidayPicker (Interactive Calendar + Removable Date Chips)
// ──────────────────────────────────────────────────────────────────────────────

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function formatHumanDate(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  if (!y || !m || !d) return ymd;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
}

interface BankHolidayPickerProps {
  dates: string[];
  onToggleDate: (ymd: string) => void;
  onRemoveDate: (ymd: string) => void;
  disabled?: boolean;
}

export const BankHolidayPicker: React.FC<BankHolidayPickerProps> = ({
  dates,
  onToggleDate,
  onRemoveDate,
  disabled = false,
}) => {
  const [{ todayYmd, initialYear, initialMonth }] = useState(() => {
    const now = new Date();
    return {
      todayYmd: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
        now.getDate()
      ).padStart(2, '0')}`,
      initialYear: now.getFullYear(),
      initialMonth: now.getMonth(),
    };
  });

  const [calendarOpen, setCalendarOpen] = useState(false);
  const [viewYear, setViewYear] = useState(initialYear);
  const [viewMonth, setViewMonth] = useState(initialMonth); // 0..11

  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!calendarOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setCalendarOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCalendarOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [calendarOpen]);

  const yearOptions = useMemo(() => {
    const list: number[] = [];
    for (let y = initialYear - 1; y <= initialYear + 4; y += 1) {
      list.push(y);
    }
    return list;
  }, [initialYear]);

  const daysInMonth = useMemo(() => {
    const firstWeekdaySun0 = new Date(Date.UTC(viewYear, viewMonth, 1)).getUTCDay();
    const leadingBlanks = (firstWeekdaySun0 + 6) % 7; // Monday = 0
    const totalDays = new Date(Date.UTC(viewYear, viewMonth + 1, 0)).getUTCDate();
    const cells: Array<{ day: number; ymd: string } | null> = [];
    for (let i = 0; i < leadingBlanks; i += 1) cells.push(null);
    for (let d = 1; d <= totalDays; d += 1) {
      const ymd = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(d).padStart(
        2,
        '0'
      )}`;
      cells.push({ day: d, ymd });
    }
    return cells;
  }, [viewYear, viewMonth]);

  const stepMonth = (delta: number) => {
    const dt = new Date(Date.UTC(viewYear, viewMonth + delta, 1));
    setViewYear(dt.getUTCFullYear());
    setViewMonth(dt.getUTCMonth());
  };

  return (
    <div ref={wrapRef} className="ps-calendar-wrap">
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px' }}>
        <button
          type="button"
          disabled={disabled}
          onClick={() => setCalendarOpen((prev) => !prev)}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '8px',
            minHeight: '40px',
            padding: '8px 14px',
            borderRadius: 'var(--radius-md)',
            backgroundColor: calendarOpen ? 'var(--color-primary-muted)' : 'var(--color-surface)',
            border: `1px solid ${calendarOpen ? 'var(--color-primary)' : 'var(--color-border)'}`,
            color: 'var(--color-text)',
            fontSize: '13.5px',
            fontWeight: 600,
            opacity: disabled ? 0.55 : 1,
            cursor: disabled ? 'not-allowed' : 'pointer',
          }}
        >
          <Calendar size={15} />
          <span>{calendarOpen ? 'Hide calendar' : 'Pick dates on calendar'}</span>
        </button>

        <span style={{ fontSize: '12.5px', color: 'var(--color-text-muted)' }}>
          {dates.length === 0
            ? 'No bank holidays added yet'
            : `${dates.length} bank holiday${dates.length === 1 ? '' : 's'} added`}
        </span>
      </div>

      {calendarOpen && !disabled && (
        <div className="ps-calendar-popover" role="dialog" aria-label="Bank holiday calendar picker">
          <div className="ps-calendar-nav">
            <button
              type="button"
              className="ps-calendar-nav__arrow"
              aria-label="Previous month"
              onClick={() => stepMonth(-1)}
            >
              <ChevronLeft size={16} />
            </button>

            <div className="ps-calendar-nav__selectors">
              <select
                aria-label="Month"
                value={viewMonth}
                onChange={(e) => setViewMonth(Number(e.target.value))}
                className="ps-calendar-nav__select"
              >
                {MONTH_NAMES.map((m, idx) => (
                  <option key={m} value={idx}>
                    {m}
                  </option>
                ))}
              </select>
              <select
                aria-label="Year"
                value={viewYear}
                onChange={(e) => setViewYear(Number(e.target.value))}
                className="ps-calendar-nav__select"
              >
                {yearOptions.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              className="ps-calendar-nav__arrow"
              aria-label="Next month"
              onClick={() => stepMonth(1)}
            >
              <ChevronRight size={16} />
            </button>
          </div>

          <div className="ps-calendar-grid">
            {['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map((d) => (
              <div key={d} className="ps-calendar-dow">
                {d}
              </div>
            ))}
            {daysInMonth.map((cell, idx) => {
              if (!cell) return <div key={`empty-${idx}`} />;
              const selected = dates.includes(cell.ymd);
              const isToday = cell.ymd === todayYmd;
              return (
                <button
                  key={cell.ymd}
                  type="button"
                  aria-pressed={selected}
                  title={selected ? `Remove ${formatHumanDate(cell.ymd)}` : `Add ${formatHumanDate(cell.ymd)}`}
                  onClick={() => onToggleDate(cell.ymd)}
                  className={`ps-calendar-day ${selected ? 'ps-calendar-day--selected' : ''} ${
                    isToday && !selected ? 'ps-calendar-day--today' : ''
                  }`}
                >
                  {cell.day}
                </button>
              );
            })}
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginTop: '12px',
              paddingTop: '10px',
              borderTop: '1px solid var(--color-border)',
              fontSize: '12px',
              color: 'var(--color-text-muted)',
            }}
          >
            <span>Click any day to add or remove</span>
            <button
              type="button"
              onClick={() => setCalendarOpen(false)}
              style={{
                padding: '4px 10px',
                borderRadius: 'var(--radius-sm)',
                backgroundColor: 'var(--color-primary)',
                color: 'var(--color-text-on-primary)',
                fontWeight: 600,
                fontSize: '12px',
              }}
            >
              Done
            </button>
          </div>
        </div>
      )}

      {dates.length > 0 && (
        <div className="ps-date-chips">
          {dates.map((d) => (
            <span key={d} className="ps-date-chip">
              <span>{formatHumanDate(d)}</span>
              {!disabled && (
                <button
                  type="button"
                  onClick={() => onRemoveDate(d)}
                  aria-label={`Remove ${formatHumanDate(d)}`}
                  title={`Remove ${formatHumanDate(d)}`}
                  className="ps-date-chip__remove"
                >
                  <X size={14} />
                </button>
              )}
            </span>
          ))}
        </div>
      )}
    </div>
  );
};
