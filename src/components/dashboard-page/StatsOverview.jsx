import { Activity, CheckCheck, CircleX, TimerReset } from "lucide-react";
import StatsCard from "./stats/StatsCard";

export default function StatsOverview({ stats = {} }) {
  const total = Number(stats.total ?? stats.totalTests ?? 0);
  const passed = Number(stats.passed ?? stats.success ?? 0);
  const failed = Number(stats.failed ?? 0);
  const rate = Math.round(Number(stats.successRate ?? (total ? (passed / total) * 100 : 0)));
  return (
    <div className="stats-grid" aria-label="Bugünün test istatistikleri">
      <StatsCard label="Toplam koşu" value={total} tone="ink" icon={Activity} />
      <StatsCard label="Başarılı" value={passed} detail={`%${rate} başarı`} tone="teal" icon={CheckCheck} />
      <StatsCard label="Başarısız" value={failed} tone="coral" icon={CircleX} />
      <StatsCard label="Çalışıyor" value={stats.running ?? 0} tone="amber" icon={TimerReset} />
    </div>
  );
}
