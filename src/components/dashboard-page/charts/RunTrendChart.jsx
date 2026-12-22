import { CartesianGrid, Line, LineChart, Tooltip, XAxis, YAxis } from "recharts";
import { ChartContainer } from "../../ui/chart";
import { useUiPreferences } from "../../ui/ui-preferences";

const axisTick = { fill: "var(--color-chart-axis)", fontSize: 12 };
const activeDot = { r: 5, stroke: "var(--color-surface)", strokeWidth: 2 };

function TrendTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="gateway-chart-tooltip">
      <strong>{label}</strong>
      {payload.map((entry) => (
        <div key={entry.dataKey}>
          <span className={`gateway-chart-dot is-${entry.dataKey}`} aria-hidden="true" />
          <span>{entry.name}</span>
          <b>{entry.value}</b>
        </div>
      ))}
    </div>
  );
}

export default function RunTrendChart({ data = [] }) {
  const { t } = useUiPreferences();
  if (!data.length) return <div className="empty-compact">Trend, ilk test koşusundan sonra burada oluşacak.</div>;
  return (
    <ChartContainer height={280} label={t("Son 14 günün başarılı ve başarısız koşuları")}>
      <LineChart data={data} margin={{ top: 12, right: 10, left: 4, bottom: 8 }}>
        <CartesianGrid stroke="var(--color-chart-grid)" strokeDasharray="4 4" />
        <XAxis dataKey="label" tickLine={false} axisLine={false} tick={axisTick} tickMargin={10} minTickGap={18} />
        <YAxis tickLine={false} axisLine={false} tick={axisTick} allowDecimals={false} width={30} />
        <Tooltip content={<TrendTooltip />} cursor={{ stroke: "var(--color-chart-axis)", strokeDasharray: "2 3" }} />
        <Line type="linear" dataKey="passed" name={t("Başarılı")} stroke="var(--color-chart-primary)" strokeWidth={2} dot={false} activeDot={activeDot} isAnimationActive={false} />
        <Line type="linear" dataKey="failed" name={t("Başarısız")} stroke="var(--color-chart-secondary)" strokeWidth={2} dot={false} activeDot={activeDot} isAnimationActive={false} />
      </LineChart>
    </ChartContainer>
  );
}
