import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Check, ChevronDown } from "lucide-react";
import { useUiPreferences } from "./ui-preferences";

const TYPEAHEAD_DELAY = 650;

function normalizeOptions(options) {
  return (Array.isArray(options) ? options : []).map((option) => {
    if (typeof option === "string") {
      return { value: option, label: option, disabled: false };
    }

    return {
      value: option.value,
      label: String(option.label ?? option.value ?? ""),
      disabled: Boolean(option.disabled),
      translate: option.translate !== false,
    };
  });
}

function findEnabledOption(options, startIndex, direction) {
  if (!options.length) return -1;

  for (let offset = 1; offset <= options.length; offset += 1) {
    const index = (startIndex + direction * offset + options.length) % options.length;
    if (!options[index].disabled) return index;
  }

  return -1;
}

function findEdgeOption(options, fromEnd = false) {
  if (fromEnd) {
    for (let index = options.length - 1; index >= 0; index -= 1) {
      if (!options[index].disabled) return index;
    }
    return -1;
  }

  return options.findIndex((option) => !option.disabled);
}

export function Select({
  value,
  onValueChange,
  options = [],
  placeholder = "Seç",
  disabled = false,
  ariaLabel,
  className,
  icon: Icon,
}) {
  const { language, t } = useUiPreferences();
  const locale = language === "en" ? "en-GB" : "tr-TR";
  const reactId = useId();
  const baseId = useMemo(
    () => `custom-select-${reactId.replace(/:/g, "")}`,
    [reactId],
  );
  const triggerId = `${baseId}-trigger`;
  const listboxId = `${baseId}-listbox`;
  const rootRef = useRef(null);
  const optionRefs = useRef([]);
  const typeaheadRef = useRef("");
  const typeaheadTimerRef = useRef(null);
  const normalizedOptions = useMemo(() => normalizeOptions(options).map((option) => ({
    ...option,
    label: option.translate === false ? option.label : t(option.label),
  })), [options, t]);
  const selectedIndex = normalizedOptions.findIndex((option) =>
    Object.is(option.value, value),
  );
  const selectedOption = selectedIndex >= 0 ? normalizedOptions[selectedIndex] : null;
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [placement, setPlacement] = useState({ side: "below", maxHeight: 264 });

  const clearTypeahead = useCallback(() => {
    typeaheadRef.current = "";
    if (typeaheadTimerRef.current) {
      window.clearTimeout(typeaheadTimerRef.current);
      typeaheadTimerRef.current = null;
    }
  }, []);

  const closeList = useCallback(() => {
    setOpen(false);
    clearTypeahead();
  }, [clearTypeahead]);

  const openList = useCallback(
    (preferredIndex = selectedIndex) => {
      if (disabled) return;
      const nextIndex =
        preferredIndex >= 0 && !normalizedOptions[preferredIndex]?.disabled
          ? preferredIndex
          : findEdgeOption(normalizedOptions);
      setActiveIndex(nextIndex);
      setOpen(true);
    },
    [disabled, normalizedOptions, selectedIndex],
  );

  const selectOption = useCallback(
    (index) => {
      const option = normalizedOptions[index];
      if (!option || option.disabled) return;
      onValueChange?.(option.value);
      setActiveIndex(index);
      closeList();
    },
    [closeList, normalizedOptions, onValueChange],
  );

  const moveActive = useCallback(
    (direction) => {
      const startIndex =
        activeIndex >= 0
          ? activeIndex
          : direction > 0
            ? -1
            : normalizedOptions.length;
      setActiveIndex(findEnabledOption(normalizedOptions, startIndex, direction));
    },
    [activeIndex, normalizedOptions],
  );

  const runTypeahead = useCallback(
    (character) => {
      if (typeaheadTimerRef.current) {
        window.clearTimeout(typeaheadTimerRef.current);
      }

      const nextBuffer = `${typeaheadRef.current}${character}`.toLocaleLowerCase(locale);
      typeaheadRef.current = nextBuffer;
      typeaheadTimerRef.current = window.setTimeout(clearTypeahead, TYPEAHEAD_DELAY);

      const repeatedCharacter = [...nextBuffer].every(
        (currentCharacter) => currentCharacter === nextBuffer[0],
      );
      const query = repeatedCharacter ? nextBuffer[0] : nextBuffer;
      const startIndex = activeIndex >= 0 ? activeIndex : selectedIndex;

      for (let offset = 1; offset <= normalizedOptions.length; offset += 1) {
        const index = (startIndex + offset + normalizedOptions.length) % normalizedOptions.length;
        const option = normalizedOptions[index];
        if (
          !option.disabled &&
          option.label.toLocaleLowerCase(locale).startsWith(query)
        ) {
          setActiveIndex(index);
          if (!open) setOpen(true);
          return;
        }
      }
    },
    [activeIndex, clearTypeahead, locale, normalizedOptions, open, selectedIndex],
  );

  useEffect(() => {
    if (!open) return undefined;

    const handleOutsidePointerDown = (event) => {
      if (!rootRef.current?.contains(event.target)) closeList();
    };

    document.addEventListener("pointerdown", handleOutsidePointerDown);
    return () => document.removeEventListener("pointerdown", handleOutsidePointerDown);
  }, [closeList, open]);

  useLayoutEffect(() => {
    if (!open) return undefined;
    const updatePlacement = () => {
      const rect = rootRef.current?.getBoundingClientRect();
      if (!rect) return;
      const spaceBelow = Math.max(0, window.innerHeight - rect.bottom - 16);
      const spaceAbove = Math.max(0, rect.top - 84);
      const side = spaceBelow >= 280 || spaceBelow >= spaceAbove ? "below" : "above";
      const available = side === "below" ? spaceBelow : spaceAbove;
      setPlacement({ side, maxHeight: Math.max(132, Math.min(264, available - 12)) });
    };
    updatePlacement();
    window.addEventListener("resize", updatePlacement);
    window.addEventListener("scroll", updatePlacement, true);
    return () => {
      window.removeEventListener("resize", updatePlacement);
      window.removeEventListener("scroll", updatePlacement, true);
    };
  }, [open]);

  useEffect(() => {
    if (disabled && open) closeList();
  }, [closeList, disabled, open]);

  useEffect(() => {
    if (
      open &&
      (activeIndex < 0 ||
        activeIndex >= normalizedOptions.length ||
        normalizedOptions[activeIndex]?.disabled)
    ) {
      setActiveIndex(
        selectedIndex >= 0 && !normalizedOptions[selectedIndex]?.disabled
          ? selectedIndex
          : findEdgeOption(normalizedOptions),
      );
    }
  }, [activeIndex, normalizedOptions, open, selectedIndex]);

  useEffect(() => {
    if (!open || activeIndex < 0) return;
    optionRefs.current[activeIndex]?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, open]);

  useEffect(() => () => clearTypeahead(), [clearTypeahead]);

  const handleKeyDown = (event) => {
    if (disabled) return;

    switch (event.key) {
      case "Enter":
      case " ":
        event.preventDefault();
        if (open && activeIndex >= 0) selectOption(activeIndex);
        else openList();
        break;
      case "ArrowDown":
        event.preventDefault();
        if (open) moveActive(1);
        else openList(selectedIndex >= 0 ? selectedIndex : findEdgeOption(normalizedOptions));
        break;
      case "ArrowUp":
        event.preventDefault();
        if (open) moveActive(-1);
        else openList(selectedIndex >= 0 ? selectedIndex : findEdgeOption(normalizedOptions, true));
        break;
      case "Home":
        event.preventDefault();
        setActiveIndex(findEdgeOption(normalizedOptions));
        if (!open) setOpen(true);
        break;
      case "End":
        event.preventDefault();
        setActiveIndex(findEdgeOption(normalizedOptions, true));
        if (!open) setOpen(true);
        break;
      case "Escape":
        if (open) {
          event.preventDefault();
          closeList();
        }
        break;
      case "Tab":
        closeList();
        break;
      default:
        if (
          event.key.length === 1 &&
          !event.altKey &&
          !event.ctrlKey &&
          !event.metaKey
        ) {
          runTypeahead(event.key);
        }
    }
  };

  const rootClassName = [
    "custom-select",
    open && "custom-select--open",
    disabled && "custom-select--disabled",
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={rootClassName} ref={rootRef}>
      <button
        id={triggerId}
        type="button"
        className="custom-select__trigger"
        role="combobox"
        aria-label={ariaLabel || undefined}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listboxId}
        aria-activedescendant={
          open && activeIndex >= 0 ? `${baseId}-option-${activeIndex}` : undefined
        }
        disabled={disabled}
        onClick={() => (open ? closeList() : openList())}
        onKeyDown={handleKeyDown}
      >
        {Icon ? (
          <Icon className="custom-select__leading-icon" size={18} aria-hidden="true" />
        ) : null}
        <span
          translate="no"
          className={[
            "custom-select__value",
            !selectedOption && "custom-select__value--placeholder",
          ]
            .filter(Boolean)
            .join(" ")}
        >
          {selectedOption?.label ?? t(placeholder)}
        </span>
        <ChevronDown
          className="custom-select__chevron"
          size={18}
          aria-hidden="true"
        />
      </button>

      <div
        className={`custom-select__popover custom-select__popover--${placement.side}`}
        hidden={!open}
        // Many forms wrap a Select in <label>. A click inside the list would then
        // also "click" the label's control (the trigger) and reopen the list;
        // cancelling the click stops that label activation.
        onClick={(event) => event.preventDefault()}
        style={{ "--custom-select-max-height": `${placement.maxHeight}px` }}
      >
        <div
          id={listboxId}
          className="custom-select__listbox"
          role="listbox"
          aria-label={ariaLabel || undefined}
          aria-labelledby={ariaLabel ? undefined : triggerId}
        >
          {normalizedOptions.length ? (
            normalizedOptions.map((option, index) => {
              const isSelected = Object.is(option.value, value);
              const isActive = index === activeIndex;
              const optionClassName = [
                "custom-select__option",
                isSelected && "custom-select__option--selected",
                isActive && "custom-select__option--active",
                option.disabled && "custom-select__option--disabled",
              ]
                .filter(Boolean)
                .join(" ");

              return (
                <div
                  id={`${baseId}-option-${index}`}
                  key={`${baseId}-${index}`}
                  ref={(node) => {
                    optionRefs.current[index] = node;
                  }}
                  className={optionClassName}
                  role="option"
                  aria-selected={isSelected}
                  aria-disabled={option.disabled || undefined}
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => {
                    if (!option.disabled) setActiveIndex(index);
                  }}
                  onClick={() => selectOption(index)}
                >
                  <span className="custom-select__option-label" translate="no">{option.label}</span>
                  {isSelected ? (
                    <Check className="custom-select__check" size={17} aria-hidden="true" />
                  ) : null}
                </div>
              );
            })
          ) : (
            <div className="custom-select__empty">Seçenek bulunamadı</div>
          )}
        </div>
      </div>
    </div>
  );
}
