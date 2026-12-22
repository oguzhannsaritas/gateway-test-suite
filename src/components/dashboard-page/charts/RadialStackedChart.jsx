import { Cell, Pie, PieChart } from "recharts";
import { ChartContainer } from "../../ui/chart";
import { useUiPreferences } from "../../ui/ui-preferences";

export default function RadialStackedChart({ value = 0, label = "Başarı", hasRuns = true }) {
  const { t } = useUiPreferences();
  const percentage = Math.min(100, Math.max(0, Number(value) || 0));
  const data = hasRuns
    ? [{ name: "passed", value: percentage }, { name: "remaining", value: 100 - percentage }]
    : [{ name: "empty", value: 100 }];
  return (
    <div className="radial-chart">
      <ChartContainer height={192} label={hasRuns ? `${t(label)} %${percentage}` : t("Henüz koşu yok")}>
        <PieChart aria-hidden="true" focusable="false">
          <Pie data={data} dataKey="value" nameKey="name" innerRadius={62} outerRadius={80}
            startAngle={90} endAngle={-270} stroke="var(--color-surface)" strokeWidth={2} isAnimationActive={false}>
            {data.map(({ name }) => <Cell key={name} fill={name === "passed" ? "var(--color-chart-primary)" : "var(--color-chart-grid)"} />)}
          </Pie>
        </PieChart>
      </ChartContainer>
      <div className="radial-chart__label" aria-hidden="true"><strong>{hasRuns ? `%${percentage}` : "—"}</strong><span>{t(label)}</span></div>
    </div>
  );
}
