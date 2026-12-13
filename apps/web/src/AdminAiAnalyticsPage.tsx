import {
  aiHelpFeedbackReasons, aiHelpQualityCategories, aiHelpQualityOutcomes, aiHelpQualityRoutes, type AiHelpAnalytics,
} from "@barrels/contracts";
import { Button, Card, Radio, Space } from "antd";
import { useEffect, useState } from "react";
import { ApiError, getAiHelpAnalytics } from "./api";
import { useAuth } from "./auth";
import { useSessionRequestGuard } from "./useSessionRequestGuard";
import "./admin-ux.css";

const insufficient = "Date insuficiente";
const utcDate = new Intl.DateTimeFormat("ro-RO", { timeZone: "UTC", dateStyle: "long" });
const dayMs = 86_400_000;
const integer = new Intl.NumberFormat("ro-RO", { maximumFractionDigits: 0 });
const usd = new Intl.NumberFormat("ro-RO", { style: "currency", currency: "USD" });
type Band = readonly [number, number];

function interval(value: Band | null, format: (value: number) => string = integer.format) {
  if (!value) return insufficient;
  return value[0] === value[1] ? format(value[0]) : `${format(value[0])}–${format(value[1])}`;
}
const usdInterval = (value: Band | null) => interval(value, nanos => usd.format(nanos / 1e9));

function participation({ offered, positive, negative }: NonNullable<AiHelpAnalytics["feedback"]>) {
  const low = Math.floor(100 * (positive[0] + negative[0]) / offered[1]);
  const votes = positive[1] + negative[1];
  const high = votes && !offered[0] ? 100 : Math.min(100, Math.ceil(100 * votes / Math.max(1, offered[0])));
  return interval([Math.min(low, high), high], value => `${value}%`);
}

function ReportingPeriod({ cutoff, days }: Pick<AiHelpAnalytics, "cutoff" | "days">) {
  const end = Date.parse(cutoff + "T00:00:00Z");
  const from = new Date(end - days * dayMs);
  const last = new Date(end - dayMs);
  return <div className="ai-analytics-period">
    <p><strong>{utcDate.formatRange(from, last)}</strong> · zile UTC incluse</p>
    <p>Interval închis la <time dateTime={cutoff + "T00:00:00Z"}>{utcDate.format(end)}, ora 00:00 UTC</time>.</p>
    <p>„Date insuficiente” poate însemna că nu există date publicabile în interval sau că se aplică regulile de confidențialitate.</p>
  </div>;
}

function Distribution({ title, labels, counts }: { title: string; labels: Record<string, string>; counts: Record<string, number> | null }) {
  return <Card size="small" title={title}>
    {counts ? <>
      <p>Eșantion: {integer.format(Object.values(counts).reduce((sum, value) => sum + value, 0))}</p>
      <dl>
        {Object.entries(labels).map(([key, label]) => <div key={key}><dt>{label}</dt><dd>{counts[key] === undefined ? "—" : integer.format(counts[key])}</dd></div>)}
      </dl>
    </> : <p>{insufficient}</p>}
  </Card>;
}

type PageResult = { context: object; days: 7 | 30; data?: AiHelpAnalytics; message?: string };

export function AdminAiAnalyticsPage() {
  const { token } = useAuth();
  const [days, setDays] = useState<7 | 30>(7);
  const [refresh, setRefresh] = useState(0);
  const [result, setResult] = useState<PageResult>();
  const { context, begin } = useSessionRequestGuard("ai-analytics");

  useEffect(() => {
    if (!token) return;
    const current = begin();
    const abort = new AbortController();
    void getAiHelpAnalytics(token, days, abort.signal).then(data => {
      if (current() && !abort.signal.aborted) setResult({ context, days, data });
    }).catch((error: unknown) => {
      if (current() && !abort.signal.aborted) setResult({ context, days, message:
        error instanceof ApiError && error.status === 404 ? "Statisticile AI nu sunt disponibile pe această versiune."
          : "Statisticile AI nu au putut fi încărcate." });
    });
    return () => abort.abort();
  }, [begin, context, days, refresh, token]);

  const visible = result?.context === context && result.days === days ? result : undefined;
  const data = visible?.data;
  return <section className="ai-analytics" aria-labelledby="ai-analytics-title">
    <h1 id="ai-analytics-title">Asistent AI</h1>
    <Space wrap>
      <Radio.Group aria-label="Perioada statisticilor" value={days}
        onChange={event => {
          setResult(undefined);
          setDays(event.target.value === 30 ? 30 : 7);
        }}>
        <Radio.Button value={7}>7 zile</Radio.Button>
        <Radio.Button value={30}>30 de zile</Radio.Button>
      </Radio.Group>
      <Button onClick={() => { setResult(undefined); setRefresh(value => value + 1); }}>Reîncarcă</Button>
    </Space>
    {!visible && <p role="status">Se încarcă statisticile…</p>}
    {visible?.message && <p role="status">{visible.message}</p>}
    {data && <>
      <ReportingPeriod cutoff={data.cutoff} days={data.days} />
      <div className="ai-analytics-grid">
        <div className="ai-analytics-column" role="group" aria-label="Consum, activitate și feedback">
          <Card size="small" title="Stare și consum">
            <dl>
              <div><dt>Generare AI</dt><dd>{data.generationEnabled ? "Disponibilă" : "Indisponibilă"}</dd></div>
              <div><dt>Buget zilnic / lunar (UTC)</dt><dd>{usd.format(data.limits.dayNanos / 1e9)} / {usd.format(data.limits.monthNanos / 1e9)}</dd></div>
              <div><dt>Cost decontat</dt><dd>{usdInterval(data.consumption.settledNanos)}</dd></div>
              <div><dt>Rezervări deschise din interval</dt><dd>{usdInterval(data.consumption.outstandingNanos)}</dd></div>
              <div><dt>Tokeni de intrare decontați</dt><dd>{interval(data.consumption.inputTokens)}</dd></div>
              <div><dt>Tokeni de ieșire decontați</dt><dd>{interval(data.consumption.outputTokens)}</dd></div>
            </dl>
          </Card>
          <Card size="small" title="Activitate și feedback">
            <dl>
              <div><dt>Solicitări distincte capturate</dt><dd>{data.requests === null ? insufficient : integer.format(data.requests)}</dd></div>
              {data.feedback ? <>
                <div><dt>Răspunsuri cu feedback oferit</dt><dd>{interval(data.feedback.offered)}</dd></div>
                <div><dt>Pozitiv</dt><dd>{interval(data.feedback.positive)}</dd></div>
                <div><dt>Negativ</dt><dd>{interval(data.feedback.negative)}</dd></div>
                <div><dt>Participare (voturi / oferte)</dt><dd>{participation(data.feedback)}</dd></div>
              </> : <div><dt>Feedback și participare</dt><dd>{insufficient}</dd></div>}
            </dl>
          </Card>
          <Card size="small" title="Motivele feedbackului negativ">
            {data.reasons && data.feedback ? <>
              <p>Voturi negative: {interval(data.feedback.negative)}</p>
              <dl>{Object.entries(aiHelpFeedbackReasons).map(([key, label]) => {
                const value = data.reasons?.[key as keyof typeof aiHelpFeedbackReasons];
                return <div key={key}><dt>{label}</dt><dd>{value ? interval(value) : "—"}</dd></div>;
              })}</dl>
            </> : <p>{insufficient}</p>}
          </Card>
        </div>
        <div className="ai-analytics-column" role="group" aria-label="Calitate și performanță">
          <Distribution title="Categorii" labels={aiHelpQualityCategories} counts={data.categories} />
          <Distribution title="Rezultate" labels={aiHelpQualityOutcomes} counts={data.outcomes} />
          <Distribution title="Răspuns livrat" labels={aiHelpQualityRoutes} counts={data.routes} />
          <Card size="small" title="Durata procesării API">
            {data.latency ? <dl>
              <div><dt>Eșantion</dt><dd>{integer.format(data.latency.sample)}</dd></div>
              <div><dt>Mediană</dt><dd>{data.latency.median}</dd></div>
              <div><dt>P95</dt><dd>{data.latency.p95}</dd></div>
            </dl> : <p>{insufficient}</p>}
          </Card>
        </div>
      </div>
    </>}
  </section>;
}
