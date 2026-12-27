import { formatSignedExactEur } from './format.mjs';

const LABELS = {
  sales: 'Revenue less product cost',
  freight: 'Freight and carbon',
  handling: 'Overflow handling',
  inventory: 'Stock costs and clearance',
  service: 'Customer mix and shortages',
  range: 'Range and picking costs',
  operations: 'Schedule changes and disruptions',
  overhead: 'Fixed overhead',
};

export function profitChanges(before, after) {
  return Object.keys(after).map(key => [LABELS[key] || key, after[key] - before[key]])
    .filter(([, value]) => value).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
}

export function profitBridge(before, after, label) {
  const changes = profitChanges(before, after);
  const total = changes.reduce((sum, [, value]) => sum + value, 0);
  return `<table class="comparison-table"><thead><tr><th>Contribution to profit</th><th>${label}</th></tr></thead>
    <tbody>${changes.map(([name, value]) => `<tr><th scope="row">${name}</th><td>${formatSignedExactEur(value)}</td></tr>`).join('')}</tbody>
    <tfoot><tr><th scope="row">Change in profit before tax</th><td>${formatSignedExactEur(total)}</td></tr></tfoot></table>`;
}
