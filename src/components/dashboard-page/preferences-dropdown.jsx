import { useEffect, useRef, useState } from "react";
import { Check, Globe2, Monitor, Moon, Settings2, Sun } from "lucide-react";
import { useUiPreferences } from "../ui/ui-preferences";

export default function PreferencesDropdown() {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const { language, setLanguage, theme, setTheme } = useUiPreferences();
  const english = language === "en";

  useEffect(() => {
    if (!open) return undefined;
    const outside = (event) => !ref.current?.contains(event.target) && setOpen(false);
    const escape = (event) => event.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape); };
  }, [open]);

  const themes = [
    { value: "light", label: english ? "Light" : "Açık", icon: Sun },
    { value: "dark", label: english ? "Dark" : "Koyu", icon: Moon },
    { value: "system", label: english ? "System" : "Sistem", icon: Monitor },
  ];

  return (
    <div className="preferences-dropdown" ref={ref}>
      <button type="button" className="icon-button preferences-trigger" aria-label={english ? "Language and theme" : "Dil ve tema"} aria-expanded={open} aria-controls="preferences-popover" onClick={() => setOpen((value) => !value)}>
        <Settings2 aria-hidden="true" size={18} />
      </button>
      {open ? (
        <section id="preferences-popover" className="preferences-popover" role="dialog" aria-label={english ? "Interface preferences" : "Arayüz tercihleri"}>
          <header><div><span>{english ? "Preferences" : "Tercihler"}</span><strong>{english ? "Language & appearance" : "Dil ve görünüm"}</strong></div><Settings2 aria-hidden="true" size={17} /></header>
          <fieldset>
            <legend><Globe2 aria-hidden="true" size={14} /> {english ? "Language" : "Dil"}</legend>
            <div className="preferences-options is-two">
              {[{ value: "tr", label: "Türkçe" }, { value: "en", label: "English" }].map((option) => (
                <button type="button" className={language === option.value ? "is-selected" : ""} aria-pressed={language === option.value} key={option.value} onClick={() => setLanguage(option.value)}><span>{option.label}</span>{language === option.value ? <Check aria-hidden="true" size={14} /> : null}</button>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend><Sun aria-hidden="true" size={14} /> {english ? "Theme" : "Tema"}</legend>
            <div className="preferences-options">
              {themes.map(({ value, label, icon: Icon }) => (
                <button type="button" className={theme === value ? "is-selected" : ""} aria-pressed={theme === value} key={value} onClick={() => setTheme(value)}><Icon aria-hidden="true" size={15} /><span>{label}</span>{theme === value ? <Check aria-hidden="true" size={14} /> : null}</button>
              ))}
            </div>
          </fieldset>
        </section>
      ) : null}
    </div>
  );
}
