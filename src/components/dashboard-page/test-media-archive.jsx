import { useUiPreferences } from "../ui/ui-preferences";
import { useEffect, useMemo, useState } from "react";
import { ArrowDownUp, Check, CheckSquare, CircleDashed, Film, FilterX, Image, Images, RefreshCw, Search, SlidersHorizontal, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "../ui/button";
import { Select } from "../ui/select";
import { DateTimePicker } from "../ui/date-time-picker";
import apiClient, { deleteTestMedia, evidenceRequest, getTestMediaRuns, getTests } from "../../lib/api";
import { endOfMinute, getErrorMessage } from "../../lib/utils";
import TestFailureWindow from "./testFailureWindow";
import MediaDeleteModal from "./media-delete-modal";
import { useAuth } from "../account/auth-context";

function artifactValue(value) {
  if (!value) return "";
  return String(typeof value === "string" ? value : value.url || value.path || value.screenshot || "");
}

function mediaFromRuns(runs) {
  return runs.flatMap((run, runIndex) => {
    const screenshots = [
      ...(run.artifacts?.screenshots || []),
      ...(run.screenshots || []),
      ...(run.steps || []).map((step) => step.screenshot).filter(Boolean),
    ];
    const videos = [...(run.artifacts?.videos || []), ...(run.videos || [])];
    const seen = new Set();
    return [
      ...screenshots.map((item, index) => ({ item, kind: "image", index })),
      ...videos.map((item, index) => ({ item, kind: "video", index })),
    ].filter((entry) => {
      const key = `${entry.kind}:${artifactValue(entry.item)}`;
      if (!artifactValue(entry.item) || seen.has(key)) return false;
      seen.add(key);
      return true;
    }).map((entry) => ({
      ...entry,
      id: `${run.runId || run.jenkinsBuildId || runIndex}-${entry.kind}-${entry.index}`,
      runId: run.runId,
      title: run.name || run.scenario || "Adsız test",
      status: run.status || "unknown",
      startedAt: run.startedAt,
      fileName: entry.item?.name || artifactValue(entry.item).split("/").pop() || "kanıt",
      stepLabel: entry.item?.stepLabel || (entry.kind === "video" ? "Test oturumu kaydı" : "Koşu ekran görüntüsü"),
      mediaId: entry.item?.id || artifactValue(entry.item).split("/").pop(),
    }));
  });
}

function MediaPreview({ item }) {
  const [src, setSrc] = useState("");
  const raw = artifactValue(item.item);
  useEffect(() => {
    let active = true;
    let objectUrl = "";
    const source = evidenceRequest(raw);
    if (!source) return undefined;
    if (source.direct) {
      setSrc(source.direct);
      return undefined;
    }
    apiClient.get(source.path, { responseType: "blob", timeout: 30_000 }).then((response) => {
      if (!active) return;
      objectUrl = URL.createObjectURL(response.data);
      setSrc(objectUrl);
    }).catch(() => { if (active) setSrc(""); });
    return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [raw]);
  const Icon = item.kind === "video" ? Film : Image;
  if (!src) return <><Icon aria-hidden="true" size={25} /><span>Önizleme hazırlanıyor</span></>;
  return item.kind === "video"
    ? <><video src={src} muted playsInline preload="metadata" /><span className="media-tile__play"><Film aria-hidden="true" size={13} /> Kaydı oynat</span></>
    : <><img src={src} alt="" loading="lazy" decoding="async" /><span>Görseli aç</span></>;
}

/** One card per run: its cover, its counts and every file it produced. */
function groupByRun(items) {
  const groups = new Map();
  for (const item of items) {
    const key = item.runId || item.id;
    if (!groups.has(key)) groups.set(key, { id: key, title: item.title, status: item.status, startedAt: item.startedAt, items: [] });
    groups.get(key).items.push(item);
  }
  return [...groups.values()].map((group) => {
    const images = group.items.filter((item) => item.kind === "image");
    const videos = group.items.filter((item) => item.kind === "video");
    return { ...group, images: images.length, videos: videos.length, cover: images[0] || videos[0] };
  });
}

export default function TestMediaArchive() {
  const { date } = useUiPreferences();
  const [runs, setRuns] = useState([]);
  const [savedTests, setSavedTests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("all");
  const [testName, setTestName] = useState("all");
  const [status, setStatus] = useState("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [sort, setSort] = useState("newest");
  const [evidence, setEvidence] = useState(null);
  const [deleteTargets, setDeleteTargets] = useState([]);
  const [selected, setSelected] = useState(() => new Set());
  const [deleting, setDeleting] = useState(false);
  const { canWrite } = useAuth();

  const load = async () => {
    setLoading(true);
    try {
      const [nextRuns, nextTests] = await Promise.all([getTestMediaRuns(500), getTests()]);
      setRuns(nextRuns);
      setSavedTests(nextTests.map((test) => typeof test === "string" ? test : test.name).filter(Boolean));
    }
    catch (error) { toast.error(getErrorMessage(error, "Görsel arşiv yüklenemedi.")); }
    finally { setLoading(false); }
  };

  useEffect(() => { void load(); }, []);

  const media = useMemo(() => mediaFromRuns(runs), [runs]);
  const groups = useMemo(() => groupByRun(media), [media]);
  const testOptions = useMemo(() => [
    { value: "all", label: "Tüm testler" },
    ...[...new Set(savedTests)].sort((a, b) => a.localeCompare(b, "tr")).map((title) => ({ value: title, label: title, translate: false })),
  ], [savedTests]);
  const filtered = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase("tr");
    const fromTime = from ? new Date(from).getTime() : null;
    const toTime = to ? endOfMinute(to) : null;
    const timeOf = (group) => new Date(group.startedAt).getTime() || 0;
    const matches = groups.filter((group) => (kind === "all" || (kind === "image" ? group.images : group.videos) > 0)
      && (testName === "all" || group.title === testName)
      && (status === "all" || group.status === status)
      && (fromTime === null || timeOf(group) >= fromTime)
      && (toTime === null || timeOf(group) <= toTime)
      && (!needle || [group.title, group.id, ...group.items.map((item) => item.fileName)].join(" ").toLocaleLowerCase("tr").includes(needle)));
    const order = {
      newest: (a, b) => timeOf(b) - timeOf(a),
      oldest: (a, b) => timeOf(a) - timeOf(b),
      name: (a, b) => a.title.localeCompare(b.title, "tr") || timeOf(b) - timeOf(a),
    }[sort];
    return [...matches].sort(order);
  }, [groups, query, kind, testName, status, from, to, sort]);
  const filtersActive = Boolean(query || from || to || kind !== "all" || testName !== "all" || status !== "all");
  const resetFilters = () => { setQuery(""); setKind("all"); setTestName("all"); setStatus("all"); setFrom(""); setTo(""); };
  const counts = useMemo(() => ({
    all: media.length,
    image: media.filter((item) => item.kind === "image").length,
    video: media.filter((item) => item.kind === "video").length,
  }), [media]);

  const openGroup = (group) => {
    setEvidence({
      items: group.items.map((item) => ({ item: item.item, kind: item.kind, title: `${item.title} · ${item.stepLabel}`, archiveItem: item })),
      index: 0,
    });
  };

  // A filter change hides cards; their ticks must not ride along into a delete
  // the user can no longer see.
  useEffect(() => {
    setSelected((current) => {
      if (!current.size) return current;
      const visible = new Set(filtered.map((group) => group.id));
      const next = new Set([...current].filter((id) => visible.has(id)));
      return next.size === current.size ? current : next;
    });
  }, [filtered]);
  const selectedItems = useMemo(() => groups.filter((group) => selected.has(group.id)).flatMap((group) => group.items), [groups, selected]);
  const allFilteredSelected = filtered.length > 0 && filtered.every((group) => selected.has(group.id));
  const toggleSelected = (id) => setSelected((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const toggleAllFiltered = () => setSelected((current) => {
    const next = new Set(current);
    filtered.forEach((group) => (allFilteredSelected ? next.delete(group.id) : next.add(group.id)));
    return next;
  });

  const confirmDelete = async () => {
    if (!deleteTargets.length) return;
    setDeleting(true);
    try {
      const result = await deleteTestMedia(deleteTargets.map((item) => ({ kind: item.kind, id: item.mediaId })));
      toast.success(deleteTargets.length === 1
        ? (deleteTargets[0].kind === "video" ? "Ekran kaydı silindi." : "Ekran görüntüsü silindi.")
        : `${result.deleted} kanıt silindi.`);
      setDeleteTargets([]);
      setSelected(new Set());
      await load();
    } catch (error) {
      toast.error(getErrorMessage(error, "Medya silinemedi."));
    } finally { setDeleting(false); }
  };

  const summary = (group) => [group.images ? `${group.images} görsel` : null, group.videos ? `${group.videos} video` : null].filter(Boolean).join(" · ");

  return (
    <div className="media-archive-page">
      <section className="media-archive-intro page-heading">
        <h2>Test Görüntü Arşivi</h2>
        <div className="media-archive-counts" aria-label="Arşiv özeti">
          <div><span>Koşu</span><strong>{groups.length}</strong></div>
          <div><span>Görsel</span><strong>{counts.image}</strong></div>
          <div><span>Video</span><strong>{counts.video}</strong></div>
        </div>
      </section>

      <section className="media-archive-browser">
        <header className="media-archive-toolbar">
          <label className="media-archive-search"><Search aria-hidden="true" size={16} /><span className="sr-only">Arşivde ara</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Test veya dosya adı ara" /></label>
          <div className="media-filter-field"><span>Test</span><Select value={testName} onValueChange={setTestName} ariaLabel="Kayıtlı test" options={testOptions} /></div>
          <div className="media-filter-field"><span>Sonuç</span><Select value={status} onValueChange={setStatus} ariaLabel="Koşu sonucu" options={[{ value: "all", label: "Tüm sonuçlar" }, { value: "passed", label: "Başarılı" }, { value: "failed", label: "Başarısız" }]} /></div>
          <div className="media-kind-filter"><SlidersHorizontal aria-hidden="true" size={15} /><Select value={kind} onValueChange={setKind} ariaLabel="Kanıt türü" options={[{ value: "all", label: "Tüm kanıtlar" }, { value: "image", label: "Görseli olanlar" }, { value: "video", label: "Videosu olanlar" }]} /></div>
          <Button variant="soft" size="sm" loading={loading} onClick={load}><RefreshCw size={14} /> Yenile</Button>
        </header>
        <div className="media-archive-toolbar media-archive-toolbar--dates">
          <div className="media-filter-field"><span>Başlangıç tarih ve saat</span><DateTimePicker value={from} onValueChange={setFrom} max={to || undefined} ariaLabel="Başlangıç tarih ve saat" placeholder="Başlangıç seç" /></div>
          <div className="media-filter-field"><span>Bitiş tarih ve saat</span><DateTimePicker value={to} onValueChange={setTo} min={from || undefined} ariaLabel="Bitiş tarih ve saat" placeholder="Bitiş seç" /></div>
          <div className="media-filter-field"><span><ArrowDownUp aria-hidden="true" size={12} /> Sıralama</span><Select value={sort} onValueChange={setSort} ariaLabel="Sıralama" options={[{ value: "newest", label: "En yeni önce" }, { value: "oldest", label: "En eski önce" }, { value: "name", label: "Test adına göre (A-Z)" }]} /></div>
          <Button variant="ghost" size="sm" disabled={!filtersActive} onClick={resetFilters}><FilterX size={14} /> Filtreleri temizle</Button>
        </div>

        {canWrite && filtered.length ? (
          <div className={`media-selection-bar${selected.size ? " is-active" : ""}`} role="toolbar" aria-label="Seçim işlemleri">
            <button type="button" className="media-selection-bar__toggle" aria-pressed={allFilteredSelected} onClick={toggleAllFiltered}><CheckSquare aria-hidden="true" size={15} /> {allFilteredSelected ? "Seçimi kaldır" : `Listelenen ${filtered.length} koşunun tümünü seç`}</button>
            <span className="media-selection-bar__count">{selected.size ? `${selected.size} koşu seçildi · ${selectedItems.length} kanıt` : "Silmek için kartları işaretle"}</span>
            {selected.size ? <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}><X size={14} /> Temizle</Button> : null}
            <Button variant="danger" size="sm" disabled={!selected.size} onClick={() => setDeleteTargets(selectedItems)}><Trash2 size={14} /> Seçilenleri sil</Button>
          </div>
        ) : null}

        {loading ? <div className="media-archive-empty"><CircleDashed className="spin" aria-hidden="true" size={28} /><strong>Kanıtlar taranıyor</strong><span>Son test koşularındaki medya dosyaları hazırlanıyor.</span></div> : null}
        {!loading && filtered.length ? <div className="media-archive-grid">{filtered.map((group) => {
          const isSelected = selected.has(group.id);
          return <article className={`media-tile is-${group.cover.kind}${isSelected ? " is-selected" : ""}`} key={group.id}>
            {canWrite ? <button type="button" className="media-tile__select" role="checkbox" aria-checked={isSelected} aria-label={`${group.title} koşusunu seç`} onClick={() => toggleSelected(group.id)}>{isSelected ? <Check aria-hidden="true" size={14} strokeWidth={3} /> : null}</button> : null}
            <button type="button" className="media-tile__preview" aria-label={`${group.title} koşusunun kanıtlarını aç`} onClick={() => openGroup(group)}><MediaPreview item={group.cover} /></button>
            <div className="media-tile__body">
              <h3 className="media-tile__title" translate="no">{group.title}</h3>
              <span className="media-tile__step"><Images aria-hidden="true" size={12} /> {summary(group)}</span>
            </div>
            <footer><time>{date(group.startedAt, { year: "numeric" })}</time><span className={`result-status is-${group.status}`}>{group.status === "passed" ? "Başarılı" : group.status === "failed" ? "Başarısız" : group.status === "error" ? "Çalıştırılamadı" : "Arşiv"}</span>{canWrite ? <button type="button" className="media-tile__delete" aria-label={`${group.title} koşusunun kanıtlarını sil`} onClick={() => setDeleteTargets(group.items)}><Trash2 aria-hidden="true" size={15} /></button> : null}</footer>
          </article>;
        })}</div> : null}
        {!loading && !filtered.length ? <div className="media-archive-empty"><Images aria-hidden="true" size={30} /><strong>{media.length ? "Filtreyle eşleşen kanıt yok" : "Arşiv henüz boş"}</strong><span>{media.length ? "Arama metnini, tarih aralığını veya kanıt türünü değiştir." : "Ekran görüntüsü veya video üreten ilk test koşusu burada görünecek."}</span></div> : null}
        <footer className="media-archive-footer"><span>{filtered.length} / {groups.length} koşu gösteriliyor · {counts.all} kanıt</span><span>Son 500 koşu taranır</span></footer>
      </section>
      <TestFailureWindow items={evidence?.items} index={evidence?.index || 0} onNavigate={(index) => setEvidence((current) => current ? { ...current, index } : current)} onClose={() => setEvidence(null)} onDelete={canWrite ? (item) => { setEvidence(null); setDeleteTargets([item]); } : undefined} hideMetadata />
      <MediaDeleteModal items={deleteTargets} loading={deleting} onClose={() => !deleting && setDeleteTargets([])} onConfirm={confirmDelete} />
    </div>
  );
}
