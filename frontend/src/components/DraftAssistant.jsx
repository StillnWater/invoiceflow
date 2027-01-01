import { useState } from 'react';
import { Sparkles } from 'lucide-react';
import api from '../api/client';
import { Modal, ModalTrigger } from './Modal';
import { useWorkspace } from '../context/Workspace';

export function DraftAssistant({ kind, value, apply }) {
  const { ai } = useWorkspace();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [tone, setTone] = useState('friendly');
  const [result, setResult] = useState(null);
  const [selected, setSelected] = useState('');
  const [text, setText] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const title = kind === 'item' ? 'Suggest description' : 'Draft reminder';
  function selectSuggestion(suggestion) {
    setSelected(suggestion);
    setText(suggestion);
  }
  async function generate() {
    setBusy(true);
    setMessage('');
    try {
      const { data } = await api.post('/workspace/draft', { kind, input, tone });
      setResult(data);
      selectSuggestion(data.suggestions[0]);
    } catch { setMessage('Could not draft text. Please retry.'); }
    finally { setBusy(false); }
  }
  return <>
    <ModalTrigger className="secondary" disabled={busy} onClick={() => {
      setInput(value); setOpen(true); setResult(null); setMessage('');
    }}><Sparkles size={15}/>{title}</ModalTrigger>
    {open && <Modal title={title} onClose={() => setOpen(false)}>
      <p className="muted">{ai ? 'Uses the local AI model with a template fallback.' : 'Local AI is off. Suggestions use past descriptions or templates.'} Review before use.</p>
      <label>Context<textarea rows={3} maxLength={1200} value={input} onChange={e => setInput(e.target.value)}/></label>
      <label>Tone<select value={tone} onChange={e => setTone(e.target.value)}><option value="friendly">Friendly</option><option value="firm">Firm</option></select></label>
      <div className="bulk"><button type="button" disabled={busy || !input.trim()} onClick={generate}>{busy ? 'Drafting…' : 'Generate draft'}</button></div>
      {result && <>
        {result.suggestions.length > 1 && <select aria-label="Other suggestions" value={selected} onChange={e => selectSuggestion(e.target.value)}>
          {result.suggestions.map(s => <option key={s}>{s}</option>)}
        </select>}
        <label>{result.source}<textarea rows={6} value={text} onChange={e => setText(e.target.value)}/></label>
        <button type="button" disabled={!text.trim()} onClick={async () => {
          if (apply) { apply(text); setOpen(false); }
          else {
            try { await navigator.clipboard.writeText(text); setMessage('Copied. No email sent.'); }
            catch { setMessage('Select the text above to copy it.'); }
          }
        }}>{apply ? 'Use description' : 'Copy reminder'}</button>
      </>}
      <p role="status">{message}</p>
    </Modal>}
  </>;
}
