import api from '../../api/client';

export function download(blob, name) {
  const link = document.createElement('a');
  link.download = name;
  link.href = URL.createObjectURL(blob);
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

function cell(value) {
  const text = String(value ?? '');
  if (typeof value === 'number') return String(value);
  const prefix = /^\s*[=+@-]|^[\t\r\n]/.test(text) ? "'" : '';
  return '"' + prefix + text.replaceAll('"', '""') + '"';
}

export function downloadCsv(rows) {
  const data = [['Invoice', 'Client', 'Issue date', 'Due date', 'Status', 'Currency', 'Subtotal', 'Discount', 'Tax', 'Total']];
  for (const row of rows) {
    data.push([row.number, row.client?.name, row.issueDate.slice(0, 10), row.dueDate.slice(0, 10),
      row.status, row.currency, ...[row.subtotal, row.discountAmount, row.taxAmount, row.total].map(n => ((n || 0) / 100).toFixed(2))]);
  }
  exportTable(data, 'invoices.csv');
}

export function exportTable(data, name) {
  const csv = data.map(values => values.map(cell).join(',')).join('\r\n');
  download(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }), name);
}

export async function downloadPdfs(rows) {
  const { zipSync } = await import('fflate');
  const files = {};
  for (const row of rows) {
    const { data } = await api.get('/invoices/' + row._id + '/pdf', { responseType: 'arraybuffer' });
    files[row.number.replace(/[^a-z0-9_-]/gi, '_') + '.pdf'] = new Uint8Array(data);
  }
  download(new Blob([zipSync(files, { level: 0 })], { type: 'application/zip' }), 'invoices.zip');
}
