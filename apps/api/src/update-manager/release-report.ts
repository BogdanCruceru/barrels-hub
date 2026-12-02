import type { ReleaseReport } from "./release-evidence";

const labels = {
  changes: "Inventar Git al modificărilor",
  compatibility: "Compatibilitate",
  infrastructure: "Observație infrastructură",
  authorization: "Autorizare consemnată",
  preparation: "Pregătire online",
  downtime: "Downtime observat",
  recovery: "Recovery",
  migration: "Migrare",
  deployment: "Deployment",
  verification: "Verificarea rezultatului",
  physicalAcceptance: "Acceptare fizică",
} as const;

export function renderReleaseReport(report: ReleaseReport): string {
  const ticks = String.fromCharCode(96);
  const code = (value: string) => ticks + value + ticks;
  const lines = [
    "# Raport de release offline",
    "",
    "Mod " + code(report.mode) + " · verificări " + code(report.status) + " · rezultat " + code(report.result),
    "Execuție " + code(report.execution) + " · authorizedToDeploy false · eligibilitate live NOT_EVALUATED",
    "",
    "Raportul separă integritatea, proveniența și rezultatul istoric. Dovezile declarate rămân neconfirmate.",
    "Verificarea autentificată curentă și execuția au statutul NOT_EXECUTED în acest flux.",
  ];
  if (!report.release) {
    for (const error of report.errors ?? []) lines.push("- " + code(error));
    return lines.join("\n");
  }

  const release = report.release;
  lines.push(
    "", "## Identitate",
    "", "- Release " + code(release.id) + " · instanță " + code(release.targetId),
    "- Sursă " + code(release.repository) + " · " + code(release.ref) + " · " + code(release.sourceSha),
    "- Digest manifest SHA-256 " + code(release.manifestDigest),
    "- Clasă dedusă " + code(release.classification.updateClass) + " · declarată " + code(release.declaredClass),
    "- Profiluri " + code(release.compatibilityProfile) + " · " + code(release.recoveryProfile),
    "- Efecte semnalate " + (release.classification.effects.join(", ") || "niciunul în inventarul furnizat"),
    "", "| Reper | API SHA | Web SHA | Schemă |", "| --- | --- | --- | --- |",
  );
  for (const [label, revision] of [
    ["Baseline", release.baseline], ["Candidat", release.candidate], ["Rollback descris", release.rollback],
  ] as const) {
    lines.push(revision ?
      "| " + label + " | " + code(revision.apiSha) + " | " + code(revision.webSha) + " | " +
        revision.schema.origin + " v" + revision.schema.version + " |" :
      "| " + label + " | — | — | — |");
  }
  if (release.comparedServices.length) {
    lines.push("", "| Comparație Git | Baseline SHA | SHA candidat | Căi |", "| --- | --- | --- | ---: |");
    for (const pair of release.comparedServices) {
      lines.push("| " + pair.service + " | " + code(pair.baseSha) + " | " + code(pair.candidateSha) + " | " + pair.paths + " |");
    }
  }
  lines.push(
    "", "## Dovezi consemnate", "",
    "| Etapă | Validare | Proveniență | Rezultat istoric verificat | Durată sau detaliu | Recipisă |",
    "| --- | --- | --- | --- | --- | --- |",
  );
  for (const stage of report.evidence ?? []) {
    const details = stage.details;
    let summary = "—";
    if (details && "passed" in details) summary = details.passed + "/" + details.total;
    if (details && "durationMs" in details && details.durationMs !== null) {
      const seconds = details.durationMs / 1000;
      summary = Math.floor(seconds / 60) + " min " + (seconds % 60).toFixed(3).replace(/\.?0+$/, "") + " s";
    }
    if (details && "archiveSha256" in details) {
      const inventory = details.databaseDatasets + " seturi PostgreSQL, " + details.privateObjects + " obiecte private";
      summary = summary === "—" ? inventory : inventory + " · " + summary;
    }
    const result = stage.recordedOutcome ?? "—";
    lines.push("| " + labels[stage.stage] + " | " + stage.status + " | " + stage.authenticity + " | " + result + " | " + summary + " | " +
      (stage.receiptId ? code(stage.receiptId) : "—") + " |");
    if (stage.status === "BLOCKED") lines.push("| ↳ | | | | " + stage.message + " | |");
  }
  lines.push(
    "", "## Verificări", "",
    "- Acoperire necesară " + (release.requiredCoverage.join(", ") || "de stabilit din dovezi"),
    "- Probe post-release necesare " + (release.requiredPostChecks.join(", ") || "—"), "",
  );
  for (const check of report.checks) lines.push("- **" + check.status + "** · " + code(check.id) + " · " + check.message);
  return lines.join("\n");
}
