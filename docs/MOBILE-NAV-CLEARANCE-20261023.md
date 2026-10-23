# Mobile navigation clearance — local correction, 2026-10-23

Base application SHA: 62c39a2bfdf352c640e0063f777f3e84c5183ba5.
Historical implementation branch: work/ux-2-mobile-nav-clearance. Subsequently deployed to Development/Test at SHA 81dc9380a64e5de09fab0cb62d3a39f577bd18bf, deployment 319bc210-4086-4f75-a9cb-1abe8f4501d4 (SUCCESS). See [hosted verification and current acceptance](MOBILE-NAV-DEVTEST-RELEASE-20261023.md). The local investigation below retains its historical scope; physical Android acceptance of the correction remains PENDING.

## Diagnosis
The Android screenshots referenced in the conversation were not attached to this execution context. They were not needed to reproduce the described layout using the real components and synthetic data.
Mobile navigation is fixed outside document flow. It has a translucent background (alpha 0.933), so scrolling cards remain partially visible underneath. This is ordinary intermediate-scroll occlusion, not demonstrated permanent loss of content. At full scroll, the baseline 390x900 Home final card clears navigation by 53.28px and Inbox by 65.22px.
The shell reserves 84px irrespective of safe-area, while the fixed bar already includes safe-area padding. That inconsistent accounting is a robustness gap; no actual permanent Android clipping is claimed without device evidence.

## Minimal fix
Only mobile CSS below 720px: opaque brand-aware navigation background, explicit stacking layer, one inherited safe-area custom property shared by the shell, navigation and root scroll-padding. Preserve fixed mobile navigation, unchanged card/page structure, original 84px baseline reservation and unchanged desktop rules. No API, authentication, permissions, contracts, Push or data behavior change.

## Verification
Real Chromium 155: all six pages (Home, Inbox, Tasks, Task detail, Requests, Managerial Workload), 390x900, 360x640, 412x915 and 1440x900, before/after. All 24 after scenarios passed full-scroll clearance / horizontal-fit / isolation checks; 18 mobile scenarios also passed a synthetic 32px bottom inset. 96 viewport PNGs record intermediate scroll and page bottom, with JSON metrics.
At 390x900 after: Home clearance 53.28px and Inbox 65.22px without inset; 62.28px / 74.22px with simulated 32px inset. Intermediate cards can still pass behind the fixed bar by design, but no content is permanently covered at full scroll.
Persistent real-browser regression suite: 18 PASS (existing 10 plus 8 Home/Inbox reachability checks); AppShell mounted/polling regressions: 30 PASS. New checks include native focus/scroll reachability of card actions, opaque mobile surface, final-card clearance, synthetic safe-area and static desktop navigation.
Typecheck and production/PWA build PASS. Existing Vite config-loader, chunk-size and inlineDynamicImports warnings remain.
Test tooling note: the initial pnpm invocation passed the filter after -- and unintentionally selected unrelated suites; the host Node Web Storage environment caused failures. It was stopped and replaced with explicit Node/vitest invocation and --no-experimental-webstorage. The old pnpm shim also failed; equivalent explicit tsc/contracts, tsc/web and Vite build commands passed. No dependency or machine configuration was changed to repair tooling.

## Scope and review
Product Owner reported original Android UX-2 ACK, compact Tasks, preserved filters, Inbox and Workload PASS. This local correction still needs Android review after a separately authorized Dev/Test release; no new physical-device PASS is claimed.
Existing uncommitted release documentation was preserved and excluded from the correction commit. Rollback is a local revert of this isolated correction commit; it is not database recovery.
Documentation impact: this targeted local record is required; prior release history remains intact. No Project Sources upload or hosted action was performed for this task.
