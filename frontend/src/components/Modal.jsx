import { useId, useLayoutEffect, useRef } from 'react';

export function ModalTrigger({ onClick, ...props }) {
  const ref = useRef(null);

  useLayoutEffect(() => {
    const trigger = ref.current;
    return () => {
      // A delayed refresh can remove the opener after the dialog restores focus.
      if (document.activeElement === trigger) trigger.closest('main')?.focus();
    };
  }, []);

  const open = event => {
    // WebKit doesn't focus a clicked button. Give showModal() a return target.
    event.currentTarget.focus();
    onClick(event);
  };

  return <button ref={ref} type="button" aria-haspopup="dialog" {...props} onClick={open} />;
}

function tabStops(dialog) {
  return [...dialog.querySelectorAll('button, input, textarea, select, a[href], [tabindex]')]
    .filter(el => el.tabIndex >= 0 && !el.matches(':disabled') &&
      el.getClientRects().length && getComputedStyle(el).visibility === 'visible');
}

function wrapTab(event) {
  if (event.key !== 'Tab' || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;

  // Native modal dialogs make the page inert, but Tab can still reach browser chrome.
  const stops = tabStops(event.currentTarget);
  const first = stops[0];
  const last = stops.at(-1);
  if (event.target === (event.shiftKey ? first : last) || !stops.includes(event.target)) {
    event.preventDefault();
    (event.shiftKey ? last : first)?.focus();
  }
}

export function Modal({ title, onClose, children }) {
  const ref = useRef(null);
  const titleId = useId();

  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    tabStops(dialog).find(el => el.matches('input, textarea, select'))?.focus();

    return () => {
      // Closing before unmount lets the browser restore the opener, even when
      // a confirmation dialog immediately replaces the form.
      dialog.close();
      if (document.activeElement === document.body || dialog.contains(document.activeElement)) {
        dialog.closest('main')?.focus();
      }
    };
  }, []);

  return (
    <dialog
      ref={ref}
      className="modal-overlay"
      aria-labelledby={titleId}
      onKeyDown={wrapTab}
      onCancel={event => { event.preventDefault(); onClose(); }}
      onClick={onClose}
    >
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="modal-close secondary" onClick={onClose} aria-label="Close dialog">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

export function StatusBadge({ status }) {
  return <span className={`badge ${status}`}>{status.replace(/_/g, ' ')}</span>;
}

export function Toast({ message }) {
  if (!message) return null;
  return <div className="toast" role="status" aria-live="polite">{message}</div>;
}
