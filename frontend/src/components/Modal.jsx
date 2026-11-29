export function Modal({ title, onClose, children }) {
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>{title}</h2>
        {children}
      </div>
    </div>
  );
}

export function StatusBadge({ status }) {
  return <span className={`badge ${status}`}>{status.replace(/_/g, ' ')}</span>;
}

export function Toast({ message }) {
  if (!message) return null;
  return <div className="toast">{message}</div>;
}