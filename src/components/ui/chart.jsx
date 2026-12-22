import { ResponsiveContainer } from "recharts";
import { cn } from "../../lib/utils";

export function ChartContainer({ children, className, height = 250, label }) {
  return (
    <div className={cn("chart-container", className)} style={{ height }} role="img" aria-label={label}>
      <ResponsiveContainer width="100%" height="100%">{children}</ResponsiveContainer>
    </div>
  );
}

