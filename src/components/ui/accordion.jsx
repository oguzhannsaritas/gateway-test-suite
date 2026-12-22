import { ChevronDown } from "lucide-react";
import { cn } from "../../lib/utils";

export function Accordion({ children, className }) {
  return <div className={cn("accordion", className)}>{children}</div>;
}

export function AccordionItem({ title, children, defaultOpen = false, className }) {
  return (
    <details className={cn("accordion__item", className)} open={defaultOpen}>
      <summary><span>{title}</span><ChevronDown aria-hidden="true" size={17} /></summary>
      <div className="accordion__body">{children}</div>
    </details>
  );
}

