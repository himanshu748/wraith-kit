# Tasks: approval UI

Codex implementation task list, 17 Nov 2026. Renderer and runtime checks passed locally; browser evidence and external limits are recorded in `docs/verification.md`.

- [x] 1. Build the shared shell, landing, queue and app-independent theme and navigation.
  _Requirements: 1.1, 1.2, 1.3, 1.5, 2.1, 2.2, 2.3, 2.4, 10.1, 10.2, 10.3, 10.4, 10.5, 11.1, 11.2_
- [x] 2. Render detailed evidence, provenance, exact preview, confirmation candidates and decision forms.
  _Requirements: 1.4, 1.6, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 4.1, 4.2, 4.3, 4.4, 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.8, 15.1, 15.2, 15.3_
- [x] 3. Render audit verification states and provider/privacy settings without implying unobserved success.
  _Requirements: 6.1, 6.2, 6.3, 6.4, 7.1, 7.2, 7.3_
- [x] 4. Add opt-in keyboard enhancement, visible focus, responsive layouts and reduced-motion overrides.
  _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 9.2, 15.4_
- [x] 5. Integrate and exercise runtime sessions, CSRF, token exchange, real-effect disclosure and stale decisions through HTTP.
  _Requirements: 12.1, 12.2, 12.3, 12.4, 12.5, 12.6, 12.7, 13.1, 13.2, 14.1, 14.2, 14.3, 14.4, 14.5, 14.6_
- [x] 6. Inspect both real app journeys at desktop and mobile sizes; run keyboard, JavaScript-disabled, reduced-motion and axe checks, fix findings and record evidence.
  _Requirements: 1.4, 8.1, 8.6, 9.1, 9.2, 9.3_
- [x] 7. Trace the selected proposal through approval and execution. Verify that the browser only displays entries for that proposal, the full-chain result remains visible, and the user can return to all audit entries (`tests/e2e/journeys.pw.ts`).
  _Requirements: 6.5_
