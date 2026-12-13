import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate } from "react-router-dom";
import { allowedPushNotificationTarget } from "./push-payload";
import { pwaOperations } from "./pwa-update-safety";
import { managedNavigationBlocker, NavigationLeaveGuard } from "./NavigationLeaveGuard";
import { ShareNavigation } from "./share-target/ShareNavigation";

const notificationClick = "barrels:notification-click";
const managed = "[data-navigation-draft], [data-pwa-draft]";
const draftMessage = "Salvează sau închide formularul pentru a deschide notificarea.";
export function openForegroundNotification(url: string) {
  window.dispatchEvent(new CustomEvent(notificationClick, { detail: url }));
}

// SPA navigation unmounts only the current route. Other windows keep their editors,
// durable recovery receipts, and their independent vote on a full PWA update.
function navigationBlocker(edited: WeakSet<Element>, explicitNavigation = false) {
  const reason = managedNavigationBlocker();
  if (reason) return reason;
  // Preserve drafts in older editors, including restored text and files selected
  // before the notification listener mounted. An empty control is safe to leave.
  const controls = document.querySelectorAll('input:not([type="hidden"]), textarea, select, .attachment-upload-item, [contenteditable="true"], .ant-select-selection-item, .ant-select-content-value');
  for (const control of controls) {
    // Ant Design uses a hidden textarea to measure auto-sized editors.
    if (control.matches('textarea[name="hiddenTextarea"][aria-hidden="true"]')) continue;
    if (control.closest(managed) || control.closest(".report-filters, .task-filters, .attention-filters, .inbox-filters") || control.matches('[type="search"]')) continue;
    const hasDraft = edited.has(control) || control.matches(".attachment-upload-item") ||
      (!explicitNavigation && control.matches(".ant-select-selection-item, .ant-select-content-value")) ||
      (control instanceof HTMLTextAreaElement && !!control.value) ||
      (control instanceof HTMLInputElement && (
        control.type === "file" ? !!control.files?.length :
        ["checkbox", "radio"].includes(control.type) ? control.checked !== control.defaultChecked :
        !explicitNavigation && !["button", "submit", "reset", "search", "range", "color"].includes(control.type) && !!control.value)) ||
      (control.matches('[contenteditable="true"]') && !!control.textContent);
    if (hasDraft) return { message: draftMessage };
  }
  return null;
}

export function PushNavigation({ protectAppRoutes = false, shareUserId }: {
  protectAppRoutes?: boolean;
  shareUserId?: string;
} = {}) {
  const navigate = useNavigate(),
    [pending, setPending] = useState<{ target: string; reason: string } | null>(null);
  const intent = useRef<string | null>(null);
  const edited = useRef(new WeakSet<Element>());
  useEffect(() => {
    const initial = new WeakMap<Element, string>();
    const fieldValue = (field: Element) => {
      if (field instanceof HTMLInputElement && ["checkbox","radio"].includes(field.type)) return String(field.checked);
      if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement || field instanceof HTMLSelectElement) return field.value;
      return field.textContent ?? "";
    };
    const remember = (event: Event) => {
      const field = event.target;
      if (field instanceof Element && !initial.has(field)) initial.set(field, fieldValue(field));
    };
    const mark = (event: Event) => {
      const field = event.target;
      if (!(field instanceof Element) || field.closest(managed)) return;
      if (initial.get(field) === fieldValue(field)) edited.current.delete(field);
      else edited.current.add(field);
    };
    document.addEventListener("focusin", remember, true);
    document.addEventListener("beforeinput", remember, true);
    document.addEventListener("input", mark, true);
    document.addEventListener("change", mark, true);
    return () => {
      document.removeEventListener("focusin", remember, true);
      document.removeEventListener("beforeinput", remember, true);
      document.removeEventListener("input", mark, true);
      document.removeEventListener("change", mark, true);
    };
  }, []);
  const appBlockReason = useCallback(() => navigationBlocker(edited.current, true), []);
  const hasShareNavigationDraft = useCallback(() => !!navigationBlocker(edited.current), []);
  const location = useLocation();
  const currentRoute = location.pathname + location.search + location.hash;
  const open = useCallback(
    (target: string) => {
      const reason = target !== currentRoute && navigationBlocker(edited.current);
      if (reason) {
        intent.current = target;
        setPending(old => old?.target === target && old.reason === reason.message ? old : { target, reason: reason.message });
        return;
      }
      intent.current = null;
      setPending(null);
      if (target !== currentRoute) navigate(target, { state: { notificationNavigation: true } });
    },
    [currentRoute, navigate],
  );
  const target = pending?.target;
  const noticeElement = useRef<HTMLElement>(null);
  useEffect(() => {
    if (target) noticeElement.current?.scrollIntoView?.({ block: "nearest" });
  }, [target]);
  useEffect(() => {
    if (!target) return;
    const retry = () => { if (intent.current === target) open(target); };
    const cancel = () => { intent.current = null; setPending(null); };
    const followLink = (event: MouseEvent) => {
      const link = event.target instanceof Element && event.target.closest("a[href]");
      if (link instanceof HTMLAnchorElement && link.origin === window.location.origin &&
          (!link.target || link.target === "_self") && event.button === 0 &&
          !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) cancel();
    };
    // React commits editor cleanup after the request settles. Observe only while
    // a click is pending, including saves that remove the entire composer.
    const observer = new MutationObserver(retry);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true,
      attributeFilter: ["data-pwa-draft", "data-navigation-draft", "data-navigation-pending", "data-navigation-uncertain", "value", "contenteditable"] });
    pwaOperations.navigationChanges.addEventListener("change", retry);
    document.addEventListener("input", retry);
    document.addEventListener("click", followLink, true);
    window.addEventListener("popstate", cancel);
    retry();
    return () => {
      observer.disconnect();
      pwaOperations.navigationChanges.removeEventListener("change", retry);
      document.removeEventListener("input", retry);
      document.removeEventListener("click", followLink, true);
      window.removeEventListener("popstate", cancel);
    };
  }, [target, open]);
  useEffect(() => {
    const clicked = (event: Event) => {
      const target = allowedPushNotificationTarget((event as CustomEvent).detail, window.location.origin);
      if (target) open(target);
    };
    window.addEventListener(notificationClick, clicked);
    return () => window.removeEventListener(notificationClick, clicked);
  }, [open]);
  useEffect(() => {
    const sw = navigator.serviceWorker;
    if (!sw) return;
    const receive = async (event: MessageEvent) => {
      if (!event.source || event.data?.action !== "barrels-open-notification") return;
      const sender = sw.controller ?? (await sw.getRegistration().catch(() => undefined))?.active;
      if (event.source !== sender) return;
      const target = allowedPushNotificationTarget(event.data.url, window.location.origin);
      if (target) {
        event.ports[0]?.postMessage(true);
        open(target);
      }
    };
    sw.addEventListener("message", receive);
    return () => sw.removeEventListener("message", receive);
  }, [open]);
  const notice = pending && (
    <aside ref={noticeElement} role="status" className="notification-navigation-notice">
      <p>{pending.reason}</p>
      <div className="action-row">
        <button className="secondary compact" type="button" onClick={() => open(pending.target)}>
          Deschide notificarea
        </button>
        <button className="secondary compact" type="button" onClick={() => { intent.current = null; setPending(null); }}>
          Închide
        </button>
      </div>
    </aside>
  );
  const slot = document.getElementById("notification-navigation-status");
  return <>
    {protectAppRoutes && <NavigationLeaveGuard getReason={appBlockReason} />}
    {shareUserId && <ShareNavigation key={shareUserId} userId={shareUserId} hasDraft={hasShareNavigationDraft} />}
    {notice && (slot ? createPortal(notice, slot) : notice)}
  </>;
}
