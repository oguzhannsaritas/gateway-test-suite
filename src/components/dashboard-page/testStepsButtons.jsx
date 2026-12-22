import {
  AlignLeft,
  ArrowDownUp,
  CheckSquare2,
  Clock3,
  ExternalLink,
  MousePointerClick,
  ScanText,
  TextCursorInput,
  Timer, Keyboard } from "lucide-react";
import { cn } from "../../lib/utils";

export const ACTIONS = [
  { id: "Goto URL", label: "Git", hint: "Hedef URL", icon: ExternalLink },
  { id: "Click Button", label: "Tıkla", hint: "XPath / locator", icon: MousePointerClick },
  { id: "Fill Button", label: "Doldur", hint: "Alan + değer", icon: TextCursorInput },
  { id: "Text Button", label: "Metin", hint: "Görünür metin", icon: AlignLeft },
  { id: "Wait For Timeout", label: "Bekle", hint: "Milisaniye", icon: Timer },
  { id: "Wait For Load State", label: "Yüklenme", hint: "Sayfa durumu", icon: Clock3 },
  { id: "Scroll", label: "Kaydır", hint: "Yukarı / aşağı", icon: ArrowDownUp },
  { id: "Press Key", label: "Tuş", hint: "Enter, Tab…", icon: Keyboard },
  { id: "Assert Visible", label: "Görünür", hint: "Locator kontrolü", icon: CheckSquare2 },
  { id: "Assert Text", label: "Doğrula", hint: "Locator + metin", icon: ScanText },
];

export default function TestStepsButtons({ value, onChange }) {
  return (
    <div className="action-palette" role="radiogroup" aria-label="Aksiyon türü">
      {ACTIONS.map(({ id, label, hint, icon: Icon }) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={value === id}
          className={cn("action-palette__item", value === id && "is-active")}
          onClick={() => onChange(id)}
        >
          <Icon aria-hidden="true" size={16} />
          <span><strong>{label}</strong><small>{hint}</small></span>
        </button>
      ))}
    </div>
  );
}
