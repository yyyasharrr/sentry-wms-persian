import { formatDateTime } from '../utils/date.js';
import { T, TF, TMsg } from '../i18n.js';
import { useState, useEffect } from 'react';
import { api } from '../api.js';
import { useWarehouse } from '../warehouse.jsx';
import DataTable from '../components/DataTable.jsx';
import PageHeader from '../components/PageHeader.jsx';
import Modal from '../components/Modal.jsx';
import StatusTag from '../components/StatusTag.jsx';

export default function CycleCounts() {
  const { warehouseId } = useWarehouse();
  const [counts, setCounts] = useState([]);
  const [showCreate, setShowCreate] = useState(false);
  const [bins, setBins] = useState([]);
  const [selectedBins, setSelectedBins] = useState([]);
  const [message, setMessage] = useState('');
  const [selectedCount, setSelectedCount] = useState(null);

  useEffect(() => {
    loadCounts();
  }, []);

  async function loadCounts() {
    const res = await api.get('/admin/cycle-counts');
    if (res?.ok) {
      const data = await res.json();
      setCounts(data.cycle_counts || []);
    }
  }

  async function openCreate() {
    const res = await api.get(`/admin/bins?warehouse_id=${warehouseId}`);
    if (res?.ok) {
      const data = await res.json();
      setBins(data.bins || []);
    }
    setSelectedBins([]);
    setShowCreate(true);
  }

  function toggleBin(id) {
    setSelectedBins((prev) =>
      prev.includes(id) ? prev.filter((b) => b !== id) : [...prev, id]
    );
  }

  async function createCount() {
    if (selectedBins.length === 0) return;
    const res = await api.post('/inventory/cycle-count/create', {
      bin_ids: selectedBins,
      warehouse_id: warehouseId,
    });
    if (res?.ok) {
      setMessage(T("Cycle count created"));
      setShowCreate(false);
      loadCounts();
    } else {
      const data = await res?.json();
      setMessage(data?.error || 'Failed to create count');
    }
  }

  const columns = [
    { key: 'count_id', label: 'ID', mono: true, render: (r) => `#${r.count_id}` },
    { key: 'bin_code', label: T("Bin"), mono: true },
    { key: 'status', label: T("Status"), render: (r) => <StatusTag status={r.status} /> },
    { key: 'assigned_to', label: T("Assigned To") },
    { key: 'lines', label: T("Items"), render: (r) => r.lines?.length || 0 },
    { key: 'variance', label: T("Variances"), render: (r) => {
      const variances = (r.lines || []).filter((l) => l.variance && l.variance !== 0);
      return variances.length > 0
        ? <span style={{ color: 'var(--copper)', fontWeight: 600 }}>{variances.length}</span>
        : <span style={{ color: 'var(--text-secondary)' }}>0</span>;
    }},
    { key: 'created_at', label: T("Created"), mono: true, render: (r) => r.created_at ? formatDateTime(r.created_at) : '-' },
    { key: 'actions', label: '', render: (r) => (
      <button className="btn btn-sm" onClick={(e) => { e.stopPropagation(); setSelectedCount(r); }}>{T("View")}</button>
    )},
  ];

  return (
    <div>
      <PageHeader title={T("Cycle Counts")}>
        <button className="btn btn-primary" onClick={openCreate}>{T("New Count")}</button>
      </PageHeader>

      {message && (
        <div style={{ marginBottom: 12, fontSize: 13, color: 'var(--success)' }}>{TMsg(message)}</div>
      )}

      <DataTable rowKey="count_id" columns={columns} data={counts} emptyMessage={T("No cycle counts found")} />

      {/* Create modal */}
      {showCreate && (
        <Modal
          title={T("Create Cycle Count")}
          onClose={() => setShowCreate(false)}
          footer={
            <>
              <button className="btn" onClick={() => setShowCreate(false)}>{T("Cancel")}</button>
              <button className="btn btn-primary" onClick={createCount} disabled={selectedBins.length === 0}>
                {T("Create Count (")}{selectedBins.length} {T("bins)")}
              </button>
            </>
          }
        >
          <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 12 }}>
            {T("Select bins to count:")}
          </p>
          <div style={{ maxHeight: 300, overflow: 'auto' }}>
            {bins.map((bin) => (
              <label key={bin.bin_id} style={{ display: 'flex', gap: 8, padding: '4px 0', fontSize: 13, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={selectedBins.includes(bin.bin_id)}
                  onChange={() => toggleBin(bin.bin_id)}
                />
                <span className="mono">{bin.bin_code}</span>
                <span style={{ color: 'var(--text-secondary)' }}>{bin.zone_name || ''}</span>
              </label>
            ))}
          </div>
        </Modal>
      )}

      {/* Detail modal */}
      {selectedCount && (
        <Modal
          title={TF("Count #{} - {}", selectedCount.count_id, selectedCount.bin_code)}
          onClose={() => setSelectedCount(null)}
          footer={<button className="btn" onClick={() => setSelectedCount(null)}>{T("Close")}</button>}
        >
          <div style={{ marginBottom: 12 }}>
            <div className="detail-grid">
              <span className="detail-label">{T("Status")}</span><span><StatusTag status={selectedCount.status} /></span>
              <span className="detail-label">{T("Assigned To")}</span><span>{selectedCount.assigned_to || '-'}</span>
              <span className="detail-label">{T("Created")}</span><span className="mono">{selectedCount.created_at ? formatDateTime(selectedCount.created_at) : '-'}</span>
              {selectedCount.completed_at && (
                <><span className="detail-label">{T("Completed")}</span><span className="mono">{formatDateTime(selectedCount.completed_at)}</span></>
              )}
            </div>
          </div>

          {selectedCount.lines?.length > 0 ? (
            <table style={{ width: '100%', fontSize: 13, borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border)' }}>
                  <th style={{ textAlign: 'start', padding: '6px 8px', fontSize: 11, color: 'var(--text-secondary)', fontWeight: 600 }}>SKU</th>
                  <th style={{ textAlign: 'start', padding: '6px 8px', fontSize: 11, color: 'var(--text-secondary)', fontWeight: 600 }}>{T("Item")}</th>
                  <th style={{ textAlign: 'end', padding: '6px 8px', fontSize: 11, color: 'var(--text-secondary)', fontWeight: 600 }}>{T("Expected")}</th>
                  <th style={{ textAlign: 'end', padding: '6px 8px', fontSize: 11, color: 'var(--text-secondary)', fontWeight: 600 }}>{T("Counted")}</th>
                  <th style={{ textAlign: 'end', padding: '6px 8px', fontSize: 11, color: 'var(--text-secondary)', fontWeight: 600 }}>{T("Variance")}</th>
                </tr>
              </thead>
              <tbody>
                {selectedCount.lines.map((l) => {
                  const hasVariance = l.variance && l.variance !== 0;
                  return (
                    <tr key={l.count_line_id} style={{ borderBottom: '1px solid var(--border)' }}>
                      <td className="mono" style={{ padding: '6px 8px' }}>{l.sku}</td>
                      <td style={{ padding: '6px 8px', color: 'var(--text-secondary)' }}>{l.item_name}</td>
                      <td className="mono" style={{ padding: '6px 8px', textAlign: 'end' }}>{l.expected_quantity}</td>
                      <td className="mono" style={{ padding: '6px 8px', textAlign: 'end' }}>{l.counted_quantity ?? '-'}</td>
                      <td className="mono" style={{ padding: '6px 8px', textAlign: 'end', color: hasVariance ? 'var(--copper)' : 'var(--text-secondary)', fontWeight: hasVariance ? 600 : 400 }}>
                        {l.variance != null ? (l.variance > 0 ? `+${l.variance}` : l.variance) : '-'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <p style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{T("No line items")}</p>
          )}
        </Modal>
      )}
    </div>
  );
}
