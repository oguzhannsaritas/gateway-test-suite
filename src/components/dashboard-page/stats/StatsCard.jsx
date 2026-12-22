import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { cn } from "../../../lib/utils";

export default function StatsCard({ label, value, detail, tone = "blue", trend, icon: Icon }) {
  const positive = Number(trend) >= 0;
  return (
    <article className={cn("stats-card", `stats-card--${tone}`)}>
      <div className="stats-card__top">
        <span>{label}</span>
        {Icon ? <span className="stats-card__icon" aria-hidden="true"><Icon aria-hidden="true" size={17} /></span> : null}
      </div>
      <strong className="stats-card__value">{value}</strong>
      {detail || trend !== undefined ? <div className="stats-card__foot">
        {detail ? <span>{detail}</span> : null}
        {trend !== undefined ? (
          <em className={positive ? "is-positive" : "is-negative"}>
            {positive ? <ArrowUpRight aria-hidden="true" size={13} /> : <ArrowDownRight aria-hidden="true" size={13} />}
            %{Math.abs(trend)}
          </em>
        ) : null}
      </div> : null}
    </article>
  );
}
