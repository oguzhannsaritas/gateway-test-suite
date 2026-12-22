import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  CalendarDays,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock3,
  X,
} from "lucide-react";

import { useUiPreferences } from "./ui-preferences";

function createCalendarFormatters(locale) {
  const dateTimeFormatter = new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });

  const fullDateFormatter = new Intl.DateTimeFormat(locale, {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  return {
    dateTimeFormatter,
    fullDateFormatter,
    monthFormatter: new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" }),
    weekdays: Array.from({ length: 7 }, (_, index) =>
      new Intl.DateTimeFormat(locale, { weekday: "short" }).format(new Date(2024, 0, index + 1)),
    ),
  };
}

function pad(value) {
  return String(value).padStart(2, "0");
}

function makeDay(year, month, day) {
  return new Date(year, month, day, 12, 0, 0, 0);
}

function startOfMonth(date) {
  return makeDay(date.getFullYear(), date.getMonth(), 1);
}

function addDays(date, amount) {
  return makeDay(date.getFullYear(), date.getMonth(), date.getDate() + amount);
}

function addMonths(date, amount) {
  return makeDay(date.getFullYear(), date.getMonth() + amount, 1);
}

function dayStamp(date) {
  return (
    date.getFullYear() * 10_000 +
    (date.getMonth() + 1) * 100 +
    date.getDate()
  );
}

function dayKey(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function isSameDay(first, second) {
  return Boolean(first && second && dayStamp(first) === dayStamp(second));
}

function parseLocalDateTime(value) {
  if (typeof value !== "string") return null;
  const match = value.match(
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/,
  );
  if (!match) return null;

  const [, yearValue, monthValue, dayValue, hourValue, minuteValue] = match;
  const year = Number(yearValue);
  const month = Number(monthValue) - 1;
  const day = Number(dayValue);
  const hour = Number(hourValue);
  const minute = Number(minuteValue);
  const date = new Date(year, month, day, hour, minute, 0, 0);

  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month ||
    date.getDate() !== day ||
    date.getHours() !== hour ||
    date.getMinutes() !== minute
  ) {
    return null;
  }

  return date;
}

function formatLocalDateTime(date) {
  return `${dayKey(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function makeDateTime(day, hour, minute) {
  return new Date(
    day.getFullYear(),
    day.getMonth(),
    day.getDate(),
    hour,
    minute,
    0,
    0,
  );
}

function clampDateTime(date, minDate, maxDate) {
  if (minDate && date < minDate) return new Date(minDate);
  if (maxDate && date > maxDate) return new Date(maxDate);
  return date;
}

function clampNumber(value, minValue, maxValue) {
  const number = Number.parseInt(value, 10);
  if (!Number.isFinite(number)) return minValue;
  return Math.min(maxValue, Math.max(minValue, number));
}

function getCalendarDays(viewDate) {
  const monthStart = startOfMonth(viewDate);
  const mondayOffset = (monthStart.getDay() + 6) % 7;
  const gridStart = addDays(monthStart, -mondayOffset);
  return Array.from({ length: 42 }, (_, index) => addDays(gridStart, index));
}

function splitIntoWeeks(days) {
  return Array.from({ length: 6 }, (_, index) =>
    days.slice(index * 7, index * 7 + 7),
  );
}

export function DateTimePicker({
  value,
  onValueChange,
  ariaLabel,
  placeholder = "Tarih ve saat seç",
  className,
  min,
  max,
}) {
  const { language, t } = useUiPreferences();
  const { dateTimeFormatter, fullDateFormatter, monthFormatter, weekdays } = useMemo(
    () => createCalendarFormatters(language === "en" ? "en-GB" : "tr-TR"),
    [language],
  );
  const reactId = useId();
  const baseId = useMemo(
    () => `date-time-picker-${reactId.replace(/:/g, "")}`,
    [reactId],
  );
  const triggerId = `${baseId}-trigger`;
  const dialogId = `${baseId}-dialog`;
  const monthLabelId = `${baseId}-month-label`;
  const timeHintId = `${baseId}-time-hint`;
  const rootRef = useRef(null);
  const triggerRef = useRef(null);
  const dayRefs = useRef(new Map());
  const shouldFocusDayRef = useRef(false);
  const parsedValue = useMemo(() => parseLocalDateTime(value), [value]);
  const minDate = useMemo(() => parseLocalDateTime(min), [min]);
  const maxDate = useMemo(() => parseLocalDateTime(max), [max]);
  const today = useMemo(() => new Date(), []);
  const initialDate = parsedValue || today;
  const [open, setOpen] = useState(false);
  const [viewDate, setViewDate] = useState(() => startOfMonth(initialDate));
  const [draftDate, setDraftDate] = useState(() =>
    parsedValue
      ? makeDay(
          parsedValue.getFullYear(),
          parsedValue.getMonth(),
          parsedValue.getDate(),
        )
      : null,
  );
  const [draftHour, setDraftHour] = useState(() =>
    pad(parsedValue?.getHours() ?? today.getHours()),
  );
  const [draftMinute, setDraftMinute] = useState(() =>
    pad(parsedValue?.getMinutes() ?? today.getMinutes()),
  );
  const [focusedDate, setFocusedDate] = useState(() =>
    makeDay(initialDate.getFullYear(), initialDate.getMonth(), initialDate.getDate()),
  );
  const [placement, setPlacement] = useState({ side: "below", maxHeight: 552 });

  const calendarDays = useMemo(() => getCalendarDays(viewDate), [viewDate]);
  const calendarWeeks = useMemo(() => splitIntoWeeks(calendarDays), [calendarDays]);

  const isDateDisabled = useCallback(
    (date) => {
      const stamp = dayStamp(date);
      return Boolean(
        (minDate && stamp < dayStamp(minDate)) ||
          (maxDate && stamp > dayStamp(maxDate)),
      );
    },
    [maxDate, minDate],
  );

  const clampDay = useCallback(
    (date) => {
      if (minDate && dayStamp(date) < dayStamp(minDate)) {
        return makeDay(
          minDate.getFullYear(),
          minDate.getMonth(),
          minDate.getDate(),
        );
      }
      if (maxDate && dayStamp(date) > dayStamp(maxDate)) {
        return makeDay(
          maxDate.getFullYear(),
          maxDate.getMonth(),
          maxDate.getDate(),
        );
      }
      return date;
    },
    [maxDate, minDate],
  );

  const resetDraft = useCallback(() => {
    const nextValue = parseLocalDateTime(value);
    const fallback = new Date();
    const nextDate = nextValue || fallback;
    const nextDay = clampDay(
      makeDay(nextDate.getFullYear(), nextDate.getMonth(), nextDate.getDate()),
    );

    setDraftDate(
      nextValue
        ? makeDay(nextValue.getFullYear(), nextValue.getMonth(), nextValue.getDate())
        : null,
    );
    setDraftHour(pad(nextValue?.getHours() ?? fallback.getHours()));
    setDraftMinute(pad(nextValue?.getMinutes() ?? fallback.getMinutes()));
    setFocusedDate(nextDay);
    setViewDate(startOfMonth(nextDay));
  }, [clampDay, value]);

  const returnFocus = useCallback(() => {
    window.requestAnimationFrame(() => triggerRef.current?.focus());
  }, []);

  const closePicker = useCallback(
    ({ restoreFocus = false, reset = false } = {}) => {
      setOpen(false);
      if (reset) resetDraft();
      if (restoreFocus) returnFocus();
    },
    [resetDraft, returnFocus],
  );

  const openPicker = useCallback(() => {
    resetDraft();
    shouldFocusDayRef.current = true;
    setOpen(true);
  }, [resetDraft]);

  const updatePlacement = useCallback(() => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const edge = 16;
    const stickyHeaderInset = 84;
    const desiredHeight = 552;
    const spaceBelow = Math.max(0, window.innerHeight - rect.bottom - edge);
    const spaceAbove = Math.max(0, rect.top - stickyHeaderInset);
    const side = spaceBelow >= Math.min(440, desiredHeight) || spaceBelow >= spaceAbove ? "below" : "above";
    const available = side === "below" ? spaceBelow : spaceAbove;
    setPlacement({ side, maxHeight: Math.max(240, Math.min(desiredHeight, available)) });
  }, []);

  useLayoutEffect(() => {
    if (!open) return undefined;
    updatePlacement();
    window.addEventListener("resize", updatePlacement);
    window.addEventListener("scroll", updatePlacement, true);
    return () => {
      window.removeEventListener("resize", updatePlacement);
      window.removeEventListener("scroll", updatePlacement, true);
    };
  }, [open, updatePlacement]);

  useEffect(() => {
    if (!open) return undefined;

    const handlePointerDown = (event) => {
      if (!rootRef.current?.contains(event.target)) {
        closePicker({ reset: true });
      }
    };

    const handleEscape = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closePicker({ restoreFocus: true, reset: true });
      }
    };

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [closePicker, open]);

  useEffect(() => {
    if (!open || !shouldFocusDayRef.current) return;
    shouldFocusDayRef.current = false;
    window.requestAnimationFrame(() => {
      dayRefs.current.get(dayKey(focusedDate))?.focus();
    });
  }, [calendarDays, focusedDate, open]);

  const focusDay = (date) => {
    const nextDate = clampDay(date);
    setFocusedDate(nextDate);
    setViewDate(startOfMonth(nextDate));
    shouldFocusDayRef.current = true;
  };

  const handleGridKeyDown = (event, date) => {
    let nextDate = null;

    switch (event.key) {
      case "ArrowLeft":
        nextDate = addDays(date, -1);
        break;
      case "ArrowRight":
        nextDate = addDays(date, 1);
        break;
      case "ArrowUp":
        nextDate = addDays(date, -7);
        break;
      case "ArrowDown":
        nextDate = addDays(date, 7);
        break;
      case "Home":
        nextDate = addDays(date, -((date.getDay() + 6) % 7));
        break;
      case "End":
        nextDate = addDays(date, 6 - ((date.getDay() + 6) % 7));
        break;
      case "PageUp":
        nextDate = addMonths(date, -1);
        break;
      case "PageDown":
        nextDate = addMonths(date, 1);
        break;
      default:
        return;
    }

    event.preventDefault();
    focusDay(nextDate);
  };

  const selectDay = (date) => {
    if (isDateDisabled(date)) return;
    const hour = clampNumber(draftHour, 0, 23);
    const minute = clampNumber(draftMinute, 0, 59);
    const bounded = clampDateTime(makeDateTime(date, hour, minute), minDate, maxDate);
    const boundedDay = makeDay(
      bounded.getFullYear(),
      bounded.getMonth(),
      bounded.getDate(),
    );

    setDraftDate(boundedDay);
    setDraftHour(pad(bounded.getHours()));
    setDraftMinute(pad(bounded.getMinutes()));
    setFocusedDate(boundedDay);
    if (boundedDay.getMonth() !== viewDate.getMonth()) {
      setViewDate(startOfMonth(boundedDay));
    }
  };

  const canNavigateToMonth = (offset) => {
    const targetStart = addMonths(viewDate, offset);
    const targetEnd = makeDay(
      targetStart.getFullYear(),
      targetStart.getMonth() + 1,
      0,
    );
    return !(
      (minDate && dayStamp(targetEnd) < dayStamp(minDate)) ||
      (maxDate && dayStamp(targetStart) > dayStamp(maxDate))
    );
  };

  const navigateMonth = (offset) => {
    const nextView = addMonths(viewDate, offset);
    const nextFocus = clampDay(
      makeDay(
        nextView.getFullYear(),
        nextView.getMonth(),
        Math.min(focusedDate.getDate(), new Date(
          nextView.getFullYear(),
          nextView.getMonth() + 1,
          0,
        ).getDate()),
      ),
    );
    setViewDate(nextView);
    setFocusedDate(nextFocus);
  };

  const normalizeTimePart = (part) => {
    if (part === "hour") {
      setDraftHour(pad(clampNumber(draftHour, 0, 23)));
    } else {
      setDraftMinute(pad(clampNumber(draftMinute, 0, 59)));
    }
  };

  const handleTimeChange = (part, nextValue) => {
    const digits = nextValue.replace(/\D/g, "").slice(0, 2);
    if (part === "hour") setDraftHour(digits);
    else setDraftMinute(digits);
  };

  const handleTimeKeyDown = (event, part) => {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    const isHour = part === "hour";
    const maximum = isHour ? 23 : 59;
    const current = clampNumber(isHour ? draftHour : draftMinute, 0, maximum);
    const delta = event.key === "ArrowUp" ? 1 : -1;
    const next = (current + delta + maximum + 1) % (maximum + 1);
    if (isHour) setDraftHour(pad(next));
    else setDraftMinute(pad(next));
  };

  const chooseToday = () => {
    const bounded = clampDateTime(new Date(), minDate, maxDate);
    const nextDay = makeDay(
      bounded.getFullYear(),
      bounded.getMonth(),
      bounded.getDate(),
    );
    setDraftDate(nextDay);
    setDraftHour(pad(bounded.getHours()));
    setDraftMinute(pad(bounded.getMinutes()));
    setFocusedDate(nextDay);
    setViewDate(startOfMonth(nextDay));
  };

  const clearValue = () => {
    onValueChange?.("");
    closePicker({ restoreFocus: true });
  };

  const applyValue = () => {
    if (!draftDate) return;
    const hour = clampNumber(draftHour, 0, 23);
    const minute = clampNumber(draftMinute, 0, 59);
    const bounded = clampDateTime(
      makeDateTime(draftDate, hour, minute),
      minDate,
      maxDate,
    );
    onValueChange?.(formatLocalDateTime(bounded));
    closePicker({ restoreFocus: true });
  };

  // Close only when focus moved to another element outside (Tab). A click on a
  // non-focusable part of the popover (month title, padding) — or any click in
  // Safari, where buttons take no focus — blurs to null; outside clicks are
  // handled by the pointerdown listener instead.
  const handleRootBlur = (event) => {
    if (open && event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) {
      closePicker({ reset: true });
    }
  };

  const displayedValue = parsedValue ? dateTimeFormatter.format(parsedValue) : t(placeholder);
  const selectedTimeHint = draftDate
    ? [
        minDate && isSameDay(draftDate, minDate)
          ? `En erken ${pad(minDate.getHours())}:${pad(minDate.getMinutes())}`
          : null,
        maxDate && isSameDay(draftDate, maxDate)
          ? `En geç ${pad(maxDate.getHours())}:${pad(maxDate.getMinutes())}`
          : null,
      ]
        .filter(Boolean)
        .join(" · ")
    : "Önce takvimden bir tarih seçin";
  const rootClassName = ["date-time-picker", open && "date-time-picker--open", className]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={rootClassName} ref={rootRef} onBlur={handleRootBlur}>
      <button
        id={triggerId}
        ref={triggerRef}
        type="button"
        className="date-time-picker__trigger"
        role="combobox"
        aria-label={ariaLabel ? `${ariaLabel}: ${displayedValue}` : undefined}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={dialogId}
        onClick={() => {
          if (open) closePicker({ reset: true });
          else openPicker();
        }}
      >
        <CalendarDays className="date-time-picker__trigger-icon" size={18} aria-hidden="true" />
        <span
          className={[
            "date-time-picker__value",
            !parsedValue && "date-time-picker__value--placeholder",
          ]
            .filter(Boolean)
            .join(" ")}
        >
          {displayedValue}
        </span>
        <ChevronDown className="date-time-picker__chevron" size={18} aria-hidden="true" />
      </button>

      {open ? (
        <div
          id={dialogId}
          className={`date-time-picker__popover date-time-picker__popover--${placement.side}`}
          role="dialog"
          aria-label={ariaLabel ? `${ariaLabel} takvimi` : "Tarih ve saat seçici"}
          style={{ "--date-picker-max-height": `${placement.maxHeight}px` }}
          // Inside a <label>, a click here would also toggle the trigger.
          onClick={(event) => event.preventDefault()}
        >
          <div className="date-time-picker__calendar-header">
            <button
              type="button"
              className="date-time-picker__nav-button"
              aria-label="Önceki ay"
              disabled={!canNavigateToMonth(-1)}
              onClick={() => navigateMonth(-1)}
            >
              <ChevronLeft size={18} aria-hidden="true" />
            </button>
            <strong id={monthLabelId} className="date-time-picker__month-label" aria-live="polite">
              {monthFormatter.format(viewDate)}
            </strong>
            <button
              type="button"
              className="date-time-picker__nav-button"
              aria-label="Sonraki ay"
              disabled={!canNavigateToMonth(1)}
              onClick={() => navigateMonth(1)}
            >
              <ChevronRight size={18} aria-hidden="true" />
            </button>
          </div>

          <div
            className="date-time-picker__grid"
            role="grid"
            aria-labelledby={monthLabelId}
          >
            <div className="date-time-picker__weekdays" role="row">
              {weekdays.map((weekday) => (
                <span key={weekday} className="date-time-picker__weekday" role="columnheader">
                  {weekday}
                </span>
              ))}
            </div>

            {calendarWeeks.map((week, weekIndex) => (
              <div className="date-time-picker__week" role="row" key={`${dayKey(week[0])}-${weekIndex}`}>
                {week.map((date) => {
                  const key = dayKey(date);
                  const selected = isSameDay(date, draftDate);
                  const current = isSameDay(date, today);
                  const outside = date.getMonth() !== viewDate.getMonth();
                  const dateDisabled = isDateDisabled(date);
                  const focused = isSameDay(date, focusedDate);
                  const dayClassName = [
                    "date-time-picker__day",
                    selected && "date-time-picker__day--selected",
                    current && "date-time-picker__day--today",
                    outside && "date-time-picker__day--outside",
                    dateDisabled && "date-time-picker__day--disabled",
                  ]
                    .filter(Boolean)
                    .join(" ");

                  return (
                    <button
                      type="button"
                      role="gridcell"
                      id={`${baseId}-day-${key}`}
                      key={key}
                      ref={(node) => {
                        if (node) dayRefs.current.set(key, node);
                        else dayRefs.current.delete(key);
                      }}
                      className={dayClassName}
                      aria-label={fullDateFormatter.format(date)}
                      aria-selected={selected}
                      aria-current={current ? "date" : undefined}
                      disabled={dateDisabled}
                      tabIndex={focused && !dateDisabled ? 0 : -1}
                      onFocus={() => setFocusedDate(date)}
                      onKeyDown={(event) => handleGridKeyDown(event, date)}
                      onClick={() => selectDay(date)}
                    >
                      <span>{date.getDate()}</span>
                      {selected ? <Check size={11} aria-hidden="true" /> : null}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>

          <div className="date-time-picker__time">
            <div className="date-time-picker__time-label">
              <Clock3 size={16} aria-hidden="true" />
              <span>Saat</span>
            </div>
            <div className="date-time-picker__time-fields">
              <input
                className="date-time-picker__time-input"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                maxLength={2}
                value={draftHour}
                aria-label="Saat"
                aria-describedby={timeHintId}
                onChange={(event) => handleTimeChange("hour", event.target.value)}
                onBlur={() => normalizeTimePart("hour")}
                onKeyDown={(event) => handleTimeKeyDown(event, "hour")}
                onFocus={(event) => event.currentTarget.select()}
              />
              <span className="date-time-picker__time-separator" aria-hidden="true">:</span>
              <input
                className="date-time-picker__time-input"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                maxLength={2}
                value={draftMinute}
                aria-label="Dakika"
                aria-describedby={timeHintId}
                onChange={(event) => handleTimeChange("minute", event.target.value)}
                onBlur={() => normalizeTimePart("minute")}
                onKeyDown={(event) => handleTimeKeyDown(event, "minute")}
                onFocus={(event) => event.currentTarget.select()}
              />
            </div>
            <span id={timeHintId} className="date-time-picker__time-hint">
              {selectedTimeHint}
            </span>
          </div>

          <div className="date-time-picker__footer">
            <button
              type="button"
              className="date-time-picker__action date-time-picker__action--clear"
              onClick={clearValue}
            >
              <X size={15} aria-hidden="true" />
              Temizle
            </button>
            <button
              type="button"
              className="date-time-picker__action date-time-picker__action--today"
              onClick={chooseToday}
            >
              Bugün
            </button>
            <button
              type="button"
              className="date-time-picker__action date-time-picker__action--apply"
              disabled={!draftDate}
              onClick={applyValue}
            >
              Uygula
              <Check size={15} aria-hidden="true" />
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
