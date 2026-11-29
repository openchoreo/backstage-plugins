---
'@openchoreo/backstage-plugin-tech-insights-backend-module-github': minor
---

Add `githubDependabotFactRetriever` and `githubSecretScanningFactRetriever`,
which read the open GitHub alerts of each Component's repository. Dependabot
reports `githubDependabotResolved` and open alerts by advisory severity
(`githubDependabotOpenCriticalAlertCount`, `githubDependabotOpenHighAlertCount`)
and in total (`githubDependabotOpenAlertCount`); secret scanning reports
`githubSecretScanningResolved` and `githubSecretScanningOpenAlertCount`. GitHub
lists these alerts per repository, not per branch. When a repository's alerts
can't be read, only the resolved fact is reported, as false.
