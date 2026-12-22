import { SCRIPT_LANGUAGES, scriptLanguage } from "../../../shared/script-languages.js";
import { nativeScript } from "../../lib/native-script";
import { useEffect, useMemo, useRef, useState } from "react";
import { CircleDashed, ClipboardPaste, Download, RefreshCw, Search, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "../ui/button";
import { Select } from "../ui/select";
import InfoTip from "../ui/info-tip";
import { parseCurl } from "../../lib/curl";
import { API_REFERENCE, SNIPPETS, curlToScript, endpointToScript } from "../../lib/backend";
import { loadOpenApi } from "../../lib/api";
import { getErrorMessage } from "../../lib/utils";
import KeyValueRows from "./key-value-rows";

/** Plain code area with line numbers, Tab indentation and auto-indent on Enter. */
function CodeArea({ value, onChange, textareaRef, disabled, language }) {
  const indentUnit = language === "go" ? "\t" : language === "python" ? "    " : "  ";
  const gutterRef = useRef(null);
  const lines = useMemo(() => value.split("\n").length, [value]);

  const replace = (element, start, end, text, caret) => {
    const next = value.slice(0, start) + text + value.slice(end);
    onChange(next);
    requestAnimationFrame(() => { element.selectionStart = caret.start; element.selectionEnd = caret.end; });
  };

  const onKeyDown = (event) => {
    const element = event.currentTarget;
    const { selectionStart: start, selectionEnd: end } = element;
    if (event.key === "Tab") {
      event.preventDefault();
      const lineStart = value.lastIndexOf("\n", start - 1) + 1;
      if (start === end && !event.shiftKey) return replace(element, start, end, indentUnit, { start: start + indentUnit.length, end: start + indentUnit.length });
      // Indent or outdent every selected line.
      const block = value.slice(lineStart, end);
      const changed = block.split("\n").map((line) => {
        if (!event.shiftKey) return indentUnit + line;
        const prefix = line.match(/^ +/u)?.[0] || "";
        return line.startsWith("\t") ? line.slice(1) : line.slice(Math.min(prefix.length, indentUnit.length));
      }).join("\n");
      return replace(element, lineStart, end, changed, { start: lineStart, end: lineStart + changed.length });
    }
    if (event.key === "Enter" && start === end) {
      const lineStart = value.lastIndexOf("\n", start - 1) + 1;
      const current = value.slice(lineStart, start);
      const indent = current.match(/^\s*/u)[0] + ((language === "python" ? /:\s*$/u : /[{([]\s*$/u).test(current) ? indentUnit : "");
      if (!indent) return undefined;
      event.preventDefault();
      return replace(element, start, end, `\n${indent}`, { start: start + indent.length + 1, end: start + indent.length + 1 });
    }
    return undefined;
  };

  return (
    <div className="be-code">
      <pre className="be-code__gutter" ref={gutterRef} aria-hidden="true">{Array.from({ length: lines }, (_, index) => index + 1).join("\n")}</pre>
      <textarea
        ref={textareaRef}
        className="be-code__input"
        aria-label="Test scripti"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={onKeyDown}
        onScroll={(event) => { if (gutterRef.current) gutterRef.current.scrollTop = event.currentTarget.scrollTop; }}
        spellCheck="false"
        autoCapitalize="off"
        autoCorrect="off"
        wrap="off"
        disabled={disabled}
      />
    </div>
  );
}

/** Endpoints of a live OpenAPI document; clicking one drops a test skeleton into the script. */
function EndpointBrowser({ variables, onGenerate, disabled }) {
  const sources = useMemo(() => (variables || []).filter((item) => !item.secret && /openapi/iu.test(item.key) && /^https?:\/\//iu.test(item.value || "")), [variables]);
  const [url, setUrl] = useState("");
  const [spec, setSpec] = useState(null);
  const [loading, setLoading] = useState(false);
  const loadVersion = useRef(0);
  const [query, setQuery] = useState("");

  const load = async (target) => {
    if (!target.trim()) return;
    const version = ++loadVersion.current;
    setLoading(true);
    try {
      const loaded = await loadOpenApi(target.trim());
      if (version === loadVersion.current) setSpec(loaded);
    } catch (error) {
      if (version === loadVersion.current) {
        setSpec(null);
        toast.error(getErrorMessage(error, "OpenAPI dökümü okunamadı."));
      }
    } finally {
      if (version === loadVersion.current) setLoading(false);
    }
  };
  useEffect(() => () => { loadVersion.current += 1; }, []);
  // The first OpenAPI address of the selected environment loads on its own.
  useEffect(() => { if (sources[0]) { setUrl(sources[0].value); void load(sources[0].value); } }, [sources[0]?.value]); // eslint-disable-line react-hooks/exhaustive-deps

  const needle = query.trim().toLocaleLowerCase("tr");
  const matches = (spec?.endpoints || []).filter((item) => !needle || `${item.method} ${item.path} ${item.summary} ${item.tag}`.toLocaleLowerCase("tr").includes(needle));
  const shown = matches.slice(0, 80);

  return (
    <div className="be-script__pane be-endpoints">
      <p className="be-muted">Servisin yayındaki OpenAPI dökümünden uç seç; yolu, zorunlu parametreleri ve gövde alanlarıyla bir test iskeleti eklenir. Döküm her açılışta yeniden okunur, yani yeni eklenen uçlar burada görünür.</p>
      {sources.length > 1 ? <div className="be-chips">{sources.map((item) => <button type="button" key={item.key} className={url === item.value ? "is-active" : ""} onClick={() => { setUrl(item.value); void load(item.value); }}>{item.key}</button>)}</div> : null}
      <form className="be-endpoints__url" onSubmit={(event) => { event.preventDefault(); void load(url); }}>
        <input aria-label="OpenAPI adresi" value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://…/openapi.json" spellCheck="false" />
        <button type="submit" className="be-icon-toggle" aria-label="Dökümü yükle" title="Dökümü yeniden oku" disabled={loading || !url.trim()}>{loading ? <CircleDashed aria-hidden="true" className="spin" size={15} /> : <RefreshCw aria-hidden="true" size={15} />}</button>
      </form>
      {!sources.length && !spec ? <p className="be-muted">İpucu: ortama <code>openapi_url</code> adında bir değişken eklersen döküm kendiliğinden yüklenir.</p> : null}
      {spec ? (
        <>
          <label className="be-endpoints__search"><Search aria-hidden="true" size={14} /><span className="sr-only">Uç ara</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={`${spec.endpoints.length} uç içinde ara · ${spec.title}`} /></label>
          <ul>
            {shown.map((item) => (
              <li key={`${item.method} ${item.path}`}>
                <button type="button" title={item.summary} onClick={() => onGenerate(item, spec.url)} disabled={disabled}>
                  <b className={`be-method is-${item.method.toLowerCase()}`}>{item.method}</b>
                  <span><strong>{item.path}</strong>{item.summary ? <small translate="no">{item.summary}</small> : null}</span>
                </button>
              </li>
            ))}
          </ul>
          {matches.length > shown.length ? <p className="be-muted">{matches.length - shown.length} uç daha var; aramayı daralt.</p> : null}
          {!matches.length ? <p className="be-muted">Aramayla eşleşen uç yok.</p> : null}
        </>
      ) : null}
    </div>
  );
}

/** Script authoring: the code, plus the variables, snippets and API it can use. */
export default function ScriptEditor({ value, onChange, name, variableNames, variables, testVariables, onTestVariablesChange, disabled, language, onLanguageChange, environmentId }) {
  const native = nativeScript[language];
  const languageConfig = scriptLanguage(language);
  const textareaRef = useRef(null);
  const fileRef = useRef(null);
  const [panel, setPanel] = useState("endpoints");
  const [curl, setCurl] = useState("");

  const insert = (text) => {
    const element = textareaRef.current;
    const start = element?.selectionStart ?? value.length;
    const end = element?.selectionEnd ?? value.length;
    // Whole snippets start on their own line; inline pieces (env.x) go at the caret.
    const block = text.endsWith("\n");
    const prefix = block && start > 0 && value[start - 1] !== "\n" ? "\n" : "";
    onChange(value.slice(0, start) + prefix + text + value.slice(end));
    requestAnimationFrame(() => { element?.focus(); const caret = start + prefix.length + text.length; element?.setSelectionRange(caret, caret); });
  };

  const importCurl = () => {
    try {
      const parsed = parseCurl(curl);
      if (native) onChange(curlToScript(parsed, { language, script: value, variables }));
      else insert(curlToScript(parsed));
      setCurl("");
      toast.success("cURL teste dönüştürüldü.");
    }
    catch (error) { toast.error(error.message); }
  };

  const generateEndpoint = (endpoint, specUrl) => {
    try {
      const script = endpointToScript(endpoint, { specUrl, variables, language, script: value });
      if (native) onChange(script);
      else insert(script);
    } catch (error) { toast.error(error.message); }
  };

  const download = () => {
    const url = URL.createObjectURL(new Blob([value], { type: "text/plain" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${name || "api-test"}${native ? languageConfig.extension : ".test.js"}`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const upload = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (file.size > 200_000) return void toast.error("Dosya çok büyük (en fazla 200 KB).");
    onChange(await file.text());
    toast.success(`${file.name} yüklendi.`);
  };

  const tabs = [["endpoints", "Uçlar"], ["snippets", "Parçacıklar"], ["env", `Değişkenler${testVariables.length ? ` (${testVariables.length})` : ""}`], ["api", "Araçlar"], ["curl", "cURL"]];
  const variableCode = (key) => native?.variable(key) ?? `env.${key}`;

  return (
    <div className="be-script">
      <section className="be-script__main tests-card">
        <header>
          <strong>Script <InfoTip title="Script nasıl çalışır?">{native ? <span>Testler Jenkins agent üzerinde çalışır. Standart kütüphaneyi kullanarak tek dosyada test yaz.</span> : <span>Düz JavaScript. Dosya yukarıdan aşağı bir kez çalışır: en üstte giriş gibi hazırlıkları yap (<code>await</code> kullanılabilir), sonra her doğrulamayı bir <code>test()</code> içine yaz. Her <code>test()</code> sonuçta ayrı satırdır; biri başarısız olsa da diğerleri koşar. Hazırlık hata verirse testler çalışmaz. Script yalıtılmış çalışır: dosyalara ve sunucuya erişemez.</span>}</InfoTip> <small>{native?.framework || "JavaScript · üst düzeyde await"}</small></strong>
          <div className="be-actions">
            <Select className="be-script__language" ariaLabel="Script dili" value={language} disabled={disabled} options={SCRIPT_LANGUAGES} onValueChange={onLanguageChange} />
            <input ref={fileRef} type="file" accept={native ? languageConfig.extension.replace(/^_test/, "") : ".js,.mjs,.txt,text/javascript"} hidden onChange={upload} />
            {disabled ? null : <Button size="sm" variant="ghost" title="Dosyayı seçili dilde açar ve editör içeriğini değiştirir." onClick={() => fileRef.current?.click()}><Upload size={14} /> Dosyadan aç</Button>}
            <Button size="sm" variant="ghost" title="Script’i dosya olarak indirir; deponda saklayıp npm run api-test ile terminalden çalıştırabilirsin." onClick={download}><Download size={14} /> {languageConfig.extension} <span>indir</span></Button>
          </div>
        </header>
        <CodeArea value={value} onChange={onChange} textareaRef={textareaRef} disabled={disabled} language={language} />
      </section>

      <aside className="be-script__side tests-card">
        <div className="be-section-head"><strong>Yardımcı panel <InfoTip title="Yardımcı panel"><span><b>Uçlar:</b> servisin yayındaki OpenAPI dökümünden uç seçip test iskeleti ekler. <b>Parçacıklar:</b> sık kullanılan kalıpları imlecin olduğu yere ekler. <b>Değişkenler:</b> bu teste özel değişken ekler ve seçili ortamda kullanabileceğin adları listeler. <b>Araçlar:</b> script’te kullanabileceğin fonksiyonların listesi. <b>cURL:</b> kopyaladığın bir isteği teste çevirir.</span></InfoTip></strong></div>
        <div className="be-tabs" role="tablist">
          {tabs.map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={panel === key} className={panel === key ? "is-active" : ""} onClick={() => setPanel(key)}>{label}</button>)}
        </div>

        {panel === "endpoints" ? <EndpointBrowser key={environmentId} variables={variables} onGenerate={generateEndpoint} disabled={disabled} /> : null}

        {panel === "snippets" ? (
          <div className="be-script__pane">
            <p className="be-muted">{native ? "Dosyanın sonuna bir test ekler. Örnek değerleri kendi uçlarına göre değiştir." : "İmlecin olduğu yere ekler. Yollar ve alan adları yer tutucudur; kendi endpoint’ine göre değiştir."}</p>
            <div className="be-chips">{(native?.snippets || SNIPPETS).map((snippet) => <button type="button" key={snippet.label} title={snippet.code} onClick={() => {
              try {
                if (native) onChange(native.addSnippet(value, snippet));
                else insert(snippet.code);
              } catch (error) { toast.error(error.message); }
            }} disabled={disabled}>{snippet.label}</button>)}</div>
          </div>
        ) : null}

        {panel === "env" ? (
          <div className="be-script__pane">
            <div className="be-group">
              <strong>Test değişkenleri <InfoTip title="Test değişkenleri"><span>Yalnızca bu teste özel, gizli olmayan değerler (ör. <code>app_id</code>, sayfa boyutu). Script’te <code>{variableCode("ad")}</code> olarak okunur. Aynı adda bir ortam değişkeni varsa buradaki değer geçerli olur. Şifre ve anahtarları buraya değil, ortama gizli olarak yaz.</span></InfoTip></strong>
              <KeyValueRows rows={testVariables} onChange={onTestVariablesChange} keyPlaceholder="app_id" valuePlaceholder="değer" disabled={disabled} toggle={false} addLabel="Test değişkeni ekle" />
            </div>
            <div className="be-group">
              <strong>Kullanılabilir değişkenler</strong>
              {variableNames.length ? (
                <>
                  <p className="be-muted">Seçili ortamın ve testin değişkenleri. Tıklayınca <code>{variableCode("core_url")}</code> olarak eklenir.</p>
                  <div className="be-chips">{variableNames.map((key) => <button type="button" key={key} onClick={() => insert(variableCode(key))} disabled={disabled}>{variableCode(key)}</button>)}</div>
                </>
              ) : <p className="be-muted">Seçili ortamda değişken yok. Üstten bir ortam seç ya da Ortamlar sayfasında tanımla.</p>}
            </div>
          </div>
        ) : null}

        {panel === "api" ? (
          <dl className="be-script__pane be-reference">
            {(native?.reference || API_REFERENCE).map(([signature, description]) => <div key={signature}><dt translate="no">{signature}</dt><dd>{description}</dd></div>)}
          </dl>
        ) : null}

        {panel === "curl" ? (
          <div className="be-script__pane">
            <p className="be-muted">{native ? "cURL komutunu yapıştır. Seçili dilde bir test eklenir. Kimlik doğrulama başlıkları ortam değişkenlerine bağlanır." : <>Tarayıcının Network sekmesindeki <b>Copy as cURL</b> çıktısını yapıştır; bir <code>test(…)</code> bloğuna dönüşür. Sonra adresi <code>env.core_url</code>, token’ı değişkenle değiştir.</>}</p>
            <textarea className="be-code-area" rows={7} value={curl} onChange={(event) => setCurl(event.target.value)} spellCheck="false" placeholder={"curl -X POST 'https://…' -H 'Authorization: Bearer …' -d '{…}'"} disabled={disabled} />
            <Button size="sm" variant="soft" onClick={importCurl} disabled={disabled || !curl.trim()}><ClipboardPaste size={14} /> Teste dönüştür</Button>
          </div>
        ) : null}
      </aside>
    </div>
  );
}
