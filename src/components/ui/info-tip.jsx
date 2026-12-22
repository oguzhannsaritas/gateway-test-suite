import { Info } from "lucide-react";
import { useCallback, useId, useRef, useState } from "react";

const GAP = 8;
const MARGIN = 12;

/**
 * Info icon that explains a feature on hover or keyboard focus. The bubble is
 * positioned against the viewport, so it is never clipped by a narrow or
 * scrolling panel and always stays fully on screen. `as="span"` lets the tip
 * sit inside another interactive element such as a tab button.
 */
export function InfoTip({ title, children, as: Tag = "button" }) {
  const id = useId();
  const triggerRef = useRef(null);
  const bubbleRef = useRef(null);
  const [position, setPosition] = useState(null);

  const show = useCallback(() => {
    const trigger = triggerRef.current?.getBoundingClientRect();
    const bubble = bubbleRef.current?.getBoundingClientRect();
    if (!trigger || !bubble) return;
    // Stay inside the page content: the sidebar would otherwise cover the bubble.
    const content = triggerRef.current.closest("#main-content")?.getBoundingClientRect();
    const left = Math.min(
      Math.max((content?.left ?? 0) + MARGIN, trigger.left + trigger.width / 2 - bubble.width / 2),
      window.innerWidth - bubble.width - MARGIN,
    );
    const below = trigger.bottom + GAP;
    const fitsBelow = below + bubble.height <= window.innerHeight - MARGIN;
    setPosition({ left, top: fitsBelow ? below : Math.max(MARGIN, trigger.top - GAP - bubble.height) });
  }, []);
  const hide = useCallback(() => setPosition(null), []);

  const interactive = Tag === "button" ? { type: "button" } : { tabIndex: 0, role: "note" };
  return (
    <Tag
      ref={triggerRef}
      className={`info-tip${position ? " is-open" : ""}`}
      aria-label={`${title} hakkında bilgi`}
      aria-describedby={id}
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
      {...interactive}
    >
      <Info aria-hidden="true" size={14} />
      <span className="info-tip__bubble" role="tooltip" id={id} ref={bubbleRef} style={position || undefined}>
        <strong>{title}</strong>
        {children}
      </span>
    </Tag>
  );
}

export default InfoTip;
