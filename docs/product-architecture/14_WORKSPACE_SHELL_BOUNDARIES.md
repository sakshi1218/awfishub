# Workspace shell boundaries

AWfisHub has separate shell-selection domains:

- **Business pillars** are Founder-facing areas such as Education, Innovation, and AI & IT Solutions. Their navigation belongs to the pillar and must not become a default for operational users.
- **Operational workspaces** are selected from the authenticated identity's effective role mapping. Employee, Administrator, HR, and Trainer navigation must remain in each workspace's own shell.
- An independent operational workspace is an additional interface. Adding it must never remove, replace, or redirect an existing Founder-facing department overview. Founder oversight routes keep their Founder identity and business-pillar shell; operational routes keep their own protected shell and authorization.
- **Department membership** describes organizational placement; it does not select a business pillar or grant a workspace.

`RouteShell` may select which presentation shell to mount from the route, but it never authorizes access. A protected workspace must independently resolve the server-provided authenticated identity and fail closed. APIs continue to enforce RBAC and record scope for each request.

Employee workspace paths bypass the shared prototype `AppProvider` and `AppLayout`; the nested Employee layout verifies the identity and renders only Employee navigation. This prevents a Founder/Education navigation variant or mock persona state from becoming Employee's shell.

Trainer has the same independent-shell boundary at `/trainer/workspace`. The protected Trainer layout owns its navigation and resolves the verified effective identity. Trainer routes must not mount the Education pillar sidebar, the shared mock persona provider, or the legacy mock footer. Founder academic oversight remains under the Founder Education pillar at `/education/academic-setup`; the Founder Trainer department overview remains `/trainer/dashboard`. Department membership in Training & Education does not select the Founder Education pillar or grant academic access.

The Founder Trainer department overview remains at `/trainer/dashboard` and reuses its existing overview component inside the normal Founder shell. `/trainer/workspace` is a separate operational interface protected by the active verified `TRAINER` role. Route-shell selection distinguishes these paths; the Founder department route is not redirected to the Trainer workspace, and its historical fixture data is labeled as prototype data.

Navigation visibility must follow the appropriate verified role/workspace signal. In particular, the real Founder dashboard mapping is distinct from demo-only `founderExperience`; the existing `/fdp-sessions` entry is shown for an eligible Founder using the verified `founderDashboard` mapping, while placement navigation retains its existing visibility rule.
