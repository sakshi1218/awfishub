# Focused Accessibility and UI Validation

**Date:** 2026-12-09  
**Scope:** UI-001 mobile sidebar keyboard accessibility; UI-006 login validation and session-loading feedback.  
**Method:** Unslop design/accessibility checklist, source inspection, existing Playwright setup, and attempted browser execution. No product code, database records, authentication state, or authorization was changed.

## Execution summary

| Area | Status | Evidence |
|---|---|---|
| Dev server | Started; reached Next.js `Ready` at `http://127.0.0.1:3000` | Existing `npm run dev` |
| Playwright browser execution | **BLOCKED** | Sandboxed invocation stalled without test collection/output; permitted invocation also stalled and was stopped. No output artifacts were produced. |
| UI-001 authenticated sidebar runtime | **BLOCKED** | No provisioned synthetic employee, Auth account, or authenticated storage state; prior QA records confirm zero fixtures/accounts. No session was fabricated. |
| UI-001 source inspection | Completed | Sidebar and Navbar source; runtime behavior remains unverified. |
| UI-006 anonymous browser checks | **NOT RUN** | Focused temporary test was prepared but Playwright did not report collection or execute. No test result is claimed. |
| UI-006 source inspection | Completed | Login form source. |

The temporary Playwright spec used for the attempt was removed. It did not generate screenshots. Existing `test-results/login-anonymous.png` is prior QA evidence only and is not represented as evidence from this run. No files outside this requested report were created or modified by the validation attempt; pre-existing Git changes were preserved.

## UI-001 — Mobile sidebar keyboard accessibility

**Ticket ID:** UI-001  
**Actual test status:** **BLOCKED — authenticated runtime; source-confirmed concerns**  
**Severity:** High for potential keyboard/screen-reader access to an off-canvas menu; runtime impact not established.

### Reproduction steps

1. Authenticate with a real, provisioned employee account.
2. Set viewport widths to 320px, 375px, 390px, then 768px.
3. At each width, use the mobile menu toggle and inspect `aria-expanded` and `aria-controls`.
4. With the menu closed, traverse controls using Tab and inspect the accessibility tree for sidebar links.
5. Open the menu, traverse focus, press Escape, and check whether focus returns to the toggle.
6. Follow a mobile navigation link and inspect menu closure, resulting route, and page overflow.

### Expected behavior

- Menu toggle exposes accurate `aria-expanded` and an `aria-controls` reference.
- Closed off-canvas navigation is hidden from assistive technology and cannot receive keyboard focus.
- Opening the menu provides a predictable focus path; Escape closes it and restores focus to the toggle.
- Selecting a navigation item closes the mobile menu and navigates without horizontal overflow at all requested widths.

### Actual behavior

**Source-confirmed:** `Sidebar.tsx` applies `aria-hidden={!mobileOpen}` to the backdrop (`:249–253`), while the sidebar `<motion.aside>` itself (`:258–270`) is only moved off-canvas with CSS classes when closed. The navigation remains rendered inside the aside (`:317`). There is no `aria-hidden`, `inert`, or focus-management attribute visible on the aside. The Navbar menu button has `aria-label="Toggle Menu"` (`Navbar.tsx:459–464`), but no `aria-expanded` or `aria-controls` in the button markup. Source therefore indicates that hidden links may remain keyboard reachable and the menu state is not announced; this is not runtime-confirmed.

**Not verified:** keyboard focus order, accessibility tree visibility, Escape behavior, focus restoration, post-navigation closure, or responsive rendering at 320/375/390/768px. Authenticated coverage is blocked by lack of a provisioned real account; anonymous navigation redirects to login and cannot stand in for an authenticated test.

### Screenshot or source evidence

- Source: [Sidebar.tsx:249](/C:/Users/karti/Documents/ChatGPT/awfishub/awfishub/src/components/layout/Sidebar.tsx:249), [Sidebar.tsx:258](/C:/Users/karti/Documents/ChatGPT/awfishub/awfishub/src/components/layout/Sidebar.tsx:258), [Sidebar.tsx:317](/C:/Users/karti/Documents/ChatGPT/awfishub/awfishub/src/components/layout/Sidebar.tsx:317), [Navbar.tsx:459](/C:/Users/karti/Documents/ChatGPT/awfishub/awfishub/src/components/layout/Navbar.tsx:459).
- Account availability record: [23_QA_PROVISIONING_IMPLEMENTATION.md:32](/C:/Users/karti/Documents/ChatGPT/awfishub/awfishub/docs/qa-audit/23_QA_PROVISIONING_IMPLEMENTATION.md:32) records zero synthetic employee fixtures and zero Auth accounts/links/RBAC grants; authenticated browser tests were not run.
- Screenshot: none captured in this run.

### Affected files

- `src/components/layout/Sidebar.tsx`
- `src/components/layout/Navbar.tsx`
- `src/components/layout/AppLayout.tsx`

### Recommended implementation

Add explicit menu state semantics and a controlled relationship from the menu button to the sidebar. Ensure closed mobile navigation is removed from both the accessibility tree and tab order. Implement Escape closure and focus restoration, while preserving existing navigation and authorization behavior.

### Acceptance criteria

- Toggle has accurate `aria-expanded` and `aria-controls` values.
- Closed mobile sidebar links are absent from sequential keyboard navigation and screen-reader navigation.
- Open menu supports a predictable focus path; Escape closes it and restores focus to the toggle.
- Activating a navigation link closes the mobile menu and updates the route.
- At 320, 375, 390, and 768 CSS pixels, menu controls and content remain operable without horizontal page overflow.
- Verify with keyboard-only browser checks and at least one screen reader/browser pair.

### Regression test requirements

- Authenticated Playwright coverage using a legitimately provisioned employee account and supported login flow; never injected/fabricated session state.
- Assert toggle expanded state, controlled element relationship, closed-sidebar focus exclusion, Escape closure, focus restoration, navigation closure, and route change.
- Run viewport cases at 320, 375, 390, and 768px and assert no horizontal overflow.
- Add manual assistive-technology verification to the release checklist.

## UI-006 — Login form validation and session-loading feedback

**Ticket ID:** UI-006  
**Actual test status:** **NOT RUN in browser; source-confirmed gaps/behavior**  
**Severity:** Medium.

### Reproduction steps

1. Open `/login` in a fresh anonymous browser context.
2. While `/api/auth/me` is pending, inspect the sign-in button label and disabled state.
3. Try submitting with both fields empty; then enter an invalid email with a password and submit.
4. Inspect visible feedback, browser validation, and accessibility announcements.
5. Traverse email, password, and submit with keyboard only.
6. Repeat at 320, 375, 390, and 768px and check form visibility and horizontal overflow.

### Expected behavior

- Empty and malformed values receive useful, visible, programmatically associated validation feedback.
- Errors are announced to assistive technology and focus can reach the relevant field or error.
- Initial session lookup clearly communicates why sign-in is temporarily disabled, with a useful status announcement if the wait is perceptible.
- Keyboard order is email, password, submit; all controls remain usable at narrow widths.

### Actual behavior

**Source-confirmed:** The form uses `noValidate` (`login/page.tsx:141`) while email/password inputs are marked `required`; client-side native constraint validation is therefore suppressed. The submit handler sends the form and displays server response text via a paragraph with `role="alert"` (`:111–117`, `:141–168`), so server errors have an alert role, but empty and malformed values have no dedicated client validation visible in the source. This behavior was not exercised in a browser during this run.

The submit button is disabled while `me.kind === 'loading'` (`:171`) but its label remains “Sign in”; there is no explicit loading copy or live status shown for this state. The loading state behavior and timing were not browser-confirmed. Inputs are nested in visible labels and use appropriate email/password types and autocomplete tokens (`:145–165`).

**Not verified:** empty submission behavior, invalid-format submission behavior, alert announcement, initial loading duration/disabled state, keyboard order, server response, or responsive layout. Playwright produced no test result or screenshot.

### Screenshot or source evidence

- Source: [login/page.tsx:111](/C:/Users/karti/Documents/ChatGPT/awfishub/awfishub/src/app/login/page.tsx:111), [login/page.tsx:141](/C:/Users/karti/Documents/ChatGPT/awfishub/awfishub/src/app/login/page.tsx:141), [login/page.tsx:145](/C:/Users/karti/Documents/ChatGPT/awfishub/awfishub/src/app/login/page.tsx:145), [login/page.tsx:171](/C:/Users/karti/Documents/ChatGPT/awfishub/awfishub/src/app/login/page.tsx:171).
- The existing `tests/e2e/anonymous-smoke.spec.ts` checks presence of login controls and captures a prior screenshot, but does not cover the validation/loading cases in this ticket.
- Screenshot: none captured in this run. Do not treat prior `test-results/login-anonymous.png` as current evidence.

### Affected files

- `src/app/login/page.tsx`
- `src/components/auth-shell/AuthLayout.tsx` (layout responsiveness, runtime not verified)
- `tests/e2e/anonymous-smoke.spec.ts` (coverage extension recommended)

### Recommended implementation

Choose an intentional validation model: retain native validation or implement client-side validation with field-level error text, `aria-invalid`, and `aria-describedby`. Keep server authentication errors announced. Give the initial session check a concise visible status and accessible announcement when appropriate, while retaining the disabled submit safeguard.

### Acceptance criteria

- Empty email/password and malformed email receive specific, visible, associated feedback before or upon submission according to the chosen validation model.
- Invalid fields expose `aria-invalid` and reference their feedback; errors are announced without duplicate/confusing alerts.
- Initial session check communicates the disabled state accessibly; submit becomes enabled after anonymous session resolution.
- Keyboard order remains email, password, submit, with visible focus indication.
- Login card and controls fit at 320, 375, 390, and 768px without clipping or horizontal overflow.

### Regression test requirements

- Anonymous Playwright tests for empty submission, invalid email, visible feedback, alert/field accessibility attributes, session-loading disabled state, and transition to ready state.
- Keyboard traversal assertions for email/password/submit.
- Viewport checks at 320, 375, 390, and 768px with no horizontal overflow.
- Keep authentication calls isolated to anonymous invalid-input checks; do not use real credentials or create accounts as part of this suite.

## Playwright execution detail

The existing development server started and reached Next.js `Ready`. A temporary focused spec was prepared to exercise login loading/validation and requested viewports, but `npx playwright test tests/e2e/focused-accessibility-validation.spec.ts --workers=1` stalled without reporting collection or producing browser output. The runner was stopped. The same attempt outside the sandbox also stalled. Consequently no Playwright assertions are reported as passed or failed and no sanitized screenshots were generated. The temporary spec was removed after the attempt.
