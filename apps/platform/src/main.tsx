// SPDX-License-Identifier: AGPL-3.0-only
import { isConsoleHost, isDocsHost } from "@g3/site-config";
import { Loading } from "@g3/ui";
import { StrictMode, Suspense, lazy } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import "./styles.css";
import { CloudflarePage } from "./console/cloudflare-page";
import { LogPage } from "./console/log-page";
import { NotificationsPage } from "./console/notifications-page";
import { OperatorsPage } from "./console/operators-page";
import { ReportersPage } from "./console/reporters-page";
import { ReportsPage } from "./console/reports-page";
import { ConsoleShell } from "./console/shell";
import { StatsPage } from "./console/stats-page";
import { TeamPage } from "./console/team-page";
import { TeamsPage } from "./console/teams-page";
import { VisitsPage } from "./console/visits-page";
import { HomePage } from "./home-page";
import { ReportPage } from "./report-page";
import { SignupPage } from "./signup-page";
import { MyTeamPage, NotFoundPage, TeamNotFoundPage } from "./team-pages";

/** admin.<domain> is only the operators' console (also at /console on the platform's own host and in dev). */
const onConsoleHost = isConsoleHost(window.location.hostname);

/** docs.<domain> is only the docs (also at /docs on the platform's own host). */
const onDocsHost = isDocsHost(window.location.hostname);

// The docs are their own chunk: the landing page doesn't load them.
const DocsApp = lazy(() => import("./docs/docs-app"));
const docs = (base: string) => (
  <Suspense
    fallback={
      <div className="min-h-screen bg-page px-5 py-6">
        <Loading />
      </div>
    }
  >
    <DocsApp base={base} />
  </Suspense>
);

const rootElement = document.getElementById("root");
if (!rootElement) throw new Error("Root element not found");

createRoot(rootElement).render(
  <StrictMode>
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <Routes>
        <Route path="/console" element={<ConsoleShell />}>
          <Route index element={<TeamsPage />} />
          <Route path="teams/:id" element={<TeamPage />} />
          <Route path="stats" element={<StatsPage />} />
          <Route path="cloudflare" element={<CloudflarePage />} />
          <Route path="reports" element={<ReportsPage />} />
          <Route path="reporters" element={<ReportersPage />} />
          <Route path="visitors" element={<VisitsPage />} />
          <Route path="notifications" element={<NotificationsPage />} />
          <Route path="operators" element={<OperatorsPage />} />
          <Route path="log" element={<LogPage />} />
        </Route>
        {onConsoleHost ? (
          <Route path="*" element={<Navigate to="/console" replace />} />
        ) : onDocsHost ? (
          <Route path="*" element={docs("")} />
        ) : (
          <>
            <Route path="/docs/*" element={docs("/docs")} />
            <Route path="/signup" element={<SignupPage />} />
            <Route path="/report" element={<ReportPage />} />
            <Route path="/team" element={<MyTeamPage />} />
            <Route path="/team-not-found" element={<TeamNotFoundPage />} />
            <Route path="/not-found" element={<NotFoundPage />} />
            <Route path="*" element={<HomePage />} />
          </>
        )}
      </Routes>
    </BrowserRouter>
  </StrictMode>,
);
