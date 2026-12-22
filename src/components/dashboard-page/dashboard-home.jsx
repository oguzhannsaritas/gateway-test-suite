import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { useUiPreferences } from "../ui/ui-preferences";
import { useAuth } from "../account/auth-context";
import { Link } from "react-router-dom";
import { getBuildTrend, getConfig, getLastTests, getMostRunTests, getTests, getTodayStats } from "../../lib/api";
import StatsOverview from "./StatsOverview";
import RunTrendChart from "./charts/RunTrendChart";
import RadialStackedChart from "./charts/RadialStackedChart";
import LastTestCases from "./LastTestCases";
import MostRunTests from "./mostRunTests";
import OnboardingTracker from "./onboardingTracker";

export default function DashboardHome() {
  const { workspace } = useAuth();
  const { t } = useUiPreferences();
  const [data, setData] = useState({ stats: {}, trend: [], last: [], most: [], tests: [], config: null });

  useEffect(() => {
    let active = true;
    const load = () => Promise.all([getTodayStats(), getBuildTrend(), getLastTests(), getMostRunTests(), getTests(), getConfig()])
      .then(([stats, trend, last, most, tests, config]) => active && setData({ stats, trend, last, most, tests, config }))
      .catch(() => {});
    load();
    // Keep the overview current while teammates run tests in the same workspace.
    const timer = window.setInterval(load, 20_000);
    return () => { active = false; window.clearInterval(timer); };
  }, []);

  const failedCount = Number(data.stats.failed ?? 0);
  const successRate = Math.round(Number(data.stats.successRate ?? 0));
  const runner = data.config?.jenkins?.configured && data.config.runnerMode !== "local" ? "Jenkins" : t("Yerel motor");
  const healthCopy = failedCount > 0 ? "Başarısız koşuları sonuç arşivinden inceleyebilirsin." : "Bugün başarısız koşu kaydı yok.";

  return (
    <div className="dashboard-grid">
      <section className="dashboard-overview page-heading">
        <div>
          <h2>{workspace?.name || "Çalışma alanı"}</h2>
          <p>{t(`${data.tests.length} senaryo kayıtlı`)}{data.config ? ` · ${runner}` : ""}</p>
        </div>
        <div className="dashboard-overview__actions">
          <Link className="button button--ghost" to="/run">Koşuları izle</Link>
          <Link className="button button--primary" to="/manuel"><span><Plus aria-hidden="true" size={16} /> Yeni senaryo kur</span></Link>
        </div>
      </section>

      <StatsOverview stats={data.stats} />

      <section className="dashboard-panel dashboard-panel--trend">
        <header className="panel-heading">
          <div><h2>Son 14 günün koşuları</h2></div>
          <div className="chart-legend"><span className="chart-legend__passed">Başarılı</span><span className="chart-legend__failed">Başarısız</span></div>
        </header>
        <RunTrendChart data={data.trend} />
      </section>

      <section className="dashboard-panel dashboard-panel--health">
        <header className="panel-heading"><div><h2>Bugünün sağlığı</h2></div></header>
        <RadialStackedChart value={successRate} label="Başarı" hasRuns={Number(data.stats.total) > 0} />
        <div className={`health-note${failedCount > 0 ? " is-alert" : ""}`}><i aria-hidden="true" /><p><strong>{failedCount > 0 ? "Hat dikkat istiyor." : "Hat stabil."}</strong><br />{healthCopy}</p></div>
      </section>

      <section className="dashboard-panel dashboard-panel--runs">
        <header className="panel-heading"><div><h2>Son test koşuları</h2></div><Link to="/all-results" className="text-link">Arşivi aç <span aria-hidden="true">↗</span></Link></header>
        <LastTestCases tests={data.last} />
      </section>

      <section className="dashboard-panel dashboard-panel--frequency">
        <header className="panel-heading"><div><h2>En çok koşan senaryolar</h2></div></header>
        <MostRunTests tests={data.most} />
      </section>

      <OnboardingTracker hasScenario={data.tests.length > 0} hasRun={data.last.length > 0} />
    </div>
  );
}
