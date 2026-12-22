/* Hallmark · component: ordered evidence manifest · genre: modern-minimal · theme: Season Workspace
 * states: default · hover · focus · active · disabled · loading · error · success
 * pre-emit critique: P5 H5 E4 S5 R5 V5 · contrast: pass (40–41)
 */
import { useEffect, useState } from "react";
import { CheckCircle2, CircleDashed, Film, Image, ImageOff, Maximize2, Trash2, XCircle } from "lucide-react";
import apiClient, { evidenceRequest } from "../../lib/api";
import { formatDuration } from "../../lib/utils";
import { artifactValue } from "../../lib/run-presentation";
import { Button } from "../ui/button";

const statusMeta = {
  passed: { label: "Geçti", Icon: CheckCircle2 },
  failed: { label: "Hata", Icon: XCircle },
  pending: { label: "Bekliyor", Icon: CircleDashed },
  evidence: { label: "Kanıt", Icon: Image },
};

function RunEvidencePreview({ entry }) {
  const [state, setState] = useState({ status: "loading", src: "" });
  const raw = artifactValue(entry.item);

  useEffect(() => {
    if (entry.kind === "video") {
      setState({ status: "video", src: "" });
      return undefined;
    }
    setState({ status: "loading", src: "" });
    const source = evidenceRequest(raw);
    if (!source) {
      setState({ status: "error", src: "" });
      return undefined;
    }
    if (source.direct) {
      setState({ status: "ready", src: source.direct });
      return undefined;
    }

    let active = true;
    let objectUrl = "";
    apiClient.get(source.path, { responseType: "blob", timeout: 30_000 }).then((response) => {
      if (!active) return;
      objectUrl = URL.createObjectURL(response.data);
      setState({ status: "ready", src: objectUrl });
    }).catch(() => { if (active) setState({ status: "error", src: "" }); });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [entry.kind, raw]);

  if (state.status === "video") return <><Film aria-hidden="true" size={22} /><span>Video</span></>;
  if (state.status === "loading") return <><CircleDashed className="spin" aria-hidden="true" size={20} /><span>Hazırlanıyor</span></>;
  if (state.status === "error") return <><ImageOff aria-hidden="true" size={20} /><span>Önizleme yok</span></>;
  return <img src={state.src} alt="" loading="lazy" decoding="async" />;
}

export default function RunEvidencePanel({ items = [], onOpen, onDismiss }) {
  const imageCount = items.filter((item) => item.kind === "image").length;
  const videoCount = items.filter((item) => item.kind === "video").length;
  return (
    <aside className="artifact-panel artifact-manifest" aria-labelledby="artifact-manifest-title">
      <header>
        <div><span className="mini-label">Adım sırasına bağlı</span><h2 id="artifact-manifest-title">Kanıt manifesti</h2></div>
        <small>{imageCount} görsel · {videoCount} video</small>
      </header>
      {items.length ? (
        <ol className="artifact-manifest__list">
          {items.map((entry, index) => {
            const meta = statusMeta[entry.status] || statusMeta.evidence;
            const StatusIcon = entry.kind === "video" ? Film : meta.Icon;
            return (
              <li className={`artifact-manifest__item is-${entry.status || "evidence"}`} key={`${entry.kind}-${artifactValue(entry.item)}-${index}`}>
                <button type="button" aria-label={`${entry.title} kanıtını aç`} onClick={() => onOpen?.(index)}>
                  <span className="artifact-manifest__sequence" aria-hidden="true">{entry.sequenceLabel}</span>
                  <span className={`artifact-manifest__preview is-${entry.kind}`} aria-hidden="true"><RunEvidencePreview entry={entry} /></span>
                  <span className="artifact-manifest__body">
                    <span className={`artifact-manifest__status is-${entry.status || "evidence"}`}><StatusIcon aria-hidden="true" size={12} /> {entry.kind === "video" ? "Video" : meta.label}</span>
                    <strong>{entry.action}</strong>
                    <small>{entry.detail}{entry.durationMs ? ` · ${formatDuration(entry.durationMs)}` : ""}</small>
                  </span>
                  <Maximize2 className="artifact-manifest__open" aria-hidden="true" size={15} />
                </button>
              </li>
            );
          })}
        </ol>
      ) : <div className="artifact-empty"><ImageOff aria-hidden="true" size={24} /><span>Bu koşu medya kanıtı üretmedi.</span></div>}
      <footer className="artifact-manifest__footer"><Button variant="danger-soft" size="sm" onClick={onDismiss}><Trash2 size={14} /> Sonucu kapat</Button></footer>
    </aside>
  );
}
