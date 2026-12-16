import { formatDateTime } from '../utils/date.js';
import { T, TF, TMsg } from '../i18n.js';
import { useState, useEffect, useCallback } from 'react';
import { api } from '../api.js';
import { useWarehouse } from '../warehouse.jsx';
import DataTable from '../components/DataTable.jsx';
import PageHeader from '../components/PageHeader.jsx';
import StatusTag from '../components/StatusTag.jsx';
import Modal from '../components/Modal.jsx';

// Outbound > Picking Batches. Lists the active (OPEN / IN_PROGRESS) pick
// batches -- the ones that hold the cross-pick lock -- so an admin can
// release a stuck one. A sales order is "locked" into picking only
// because it has a row in an active batch; nothing ages a batch out, so a
// failed pick round can strand its orders indefinitely. Delete here
// reuses the same unwind as the mobile cancel-batch flow: allocations
// freed, picked units restored to their source bins, batch CANCELLED, and
// the orders drop back to a clean pickable state.
//
// Delete is SO-only. TO batches are shown read-only: TO picking has no
// cross-pick lock (orders are never trapped) and a correct TO unwind
// needs work that lives on the Transfer Orders screen.

function formatAge(createdAt) {
  if (!createdAt) return '-';
  const ms = Date.now() - new Date(createdAt).getTime();
  if (Number.isNaN(ms) || ms < 0) return '-';
  const mins = Math.floor(ms / 60000);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ${mins % 60}m`;
  const days = Math.floor(hrs / 24);
  return `${days}d ${hrs % 24}h`;
}

function OrdersCell({ batch }) {
  if (batch.kind === 'TO') {
    return <span className="mono">{batch.to_number || '-'}</span>;
  }
  const orders = batch.orders || [];
  if (orders.length === 0) {
    return <span style={{ color: 'var(--text-secondary)' }}>{T("(none)")}</span>;
  }
  return (
    <div style={{ fontSize: 12, lineHeight: 1.4 }}>
      {orders.map((so) => (
        <div key={so} className="mono">{so}</div>
      ))}
    </div>
  );
}

export default function PickingBatches() {
  const { warehouseId } = useWarehouse();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [actionError, setActionError] = useState('');
  const [successBanner, setSuccessBanner] = useState('');

  // Delete confirm modal. deleteTarget holds the SO batch being released.
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleteSubmitting, setDeleteSubmitting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  const load = useCallback(async () => {
    if (!warehouseId) return;
    setLoading(true);
    setActionError('');
    const qs = new URLSearchParams({ warehouse_id: String(warehouseId) });
    const res = await api.get(`/admin/pick-batches?${qs.toString()}`);
    if (res?.ok) {
      const data = await res.json();
      setRows(data.pick_batches || []);
    } else {
      setRows([]);
      setActionError(T("Failed to load pick batches."));
    }
    setLoading(false);
  }, [warehouseId]);

  useEffect(() => { load(); }, [load]);

  function openDelete(row) {
    setDeleteTarget(row);
    setDeleteError('');
  }

  function closeDelete() {
    setDeleteTarget(null);
    setDeleteError('');
    setDeleteSubmitting(false);
  }

  async function submitDelete() {
    if (!deleteTarget) return;
    setDeleteSubmitting(true);
    setDeleteError('');
    const res = await api.post(`/admin/pick-batches/${deleteTarget.batch_id}/delete`, {});
    setDeleteSubmitting(false);
    if (!res?.ok) {
      let data = null;
      try { data = await res?.json(); } catch { /* non-JSON */ }
      setDeleteError(TMsg(data?.detail) || TMsg(data?.error) || 'Failed to release batch.');
      return;
    }
    let data = null;
    try { data = await res.json(); } catch { /* tolerate empty body */ }
    const freed = (data?.released_orders || []).join(', ');
    closeDelete();
    setSuccessBanner(
      freed
        ? `Released ${deleteTarget.batch_number}. Now pickable: ${freed}.`
        : `Released ${deleteTarget.batch_number}.`,
    );
    setTimeout(() => setSuccessBanner(''), 8000);
    load();
  }

  const columns = [
    { key: 'batch_number', label: T("Batch #"), mono: true },
    {
      key: 'kind',
      label: T("Type"),
      render: (r) => <StatusTag status={r.kind} />,
    },
    { key: 'orders', label: T("Orders"), render: (r) => <OrdersCell batch={r} /> },
    {
      key: 'assigned_to',
      label: T("Picker"),
      render: (r) => r.assigned_to || <span style={{ color: 'var(--text-secondary)' }}>-</span>,
    },
    {
      key: 'progress',
      label: T("Progress"),
      render: (r) => (
        <span className="mono">{r.completed_tasks}/{r.total_tasks}</span>
      ),
      csvValue: (r) => `${r.completed_tasks}/${r.total_tasks}`,
    },
    {
      key: 'created_at',
      label: T("Age"),
      render: (r) => (
        <span title={r.created_at ? formatDateTime(r.created_at) : ''}>
          {formatAge(r.created_at)}
        </span>
      ),
      csvValue: (r) => formatAge(r.created_at),
    },
    { key: 'status', label: T("Status"), render: (r) => <StatusTag status={r.status} /> },
    {
      key: 'actions',
      label: '',
      render: (r) => (
        r.kind === 'TO' ? (
          <button
            className="btn btn-sm"
            disabled
            title={T("Transfer-order batch. Release it from the Transfer Orders screen.")}
          >
            {T("Delete")}
          </button>
        ) : (
          <button
            className="btn btn-sm btn-danger"
            onClick={(e) => { e.stopPropagation(); openDelete(r); }}
            title={T("Release this batch and free its orders")}
          >
            {T("Delete")}
          </button>
        )
      ),
    },
  ];

  return (
    <div>
      <PageHeader title={T("Picking Batches")}>
        <button className="btn btn-sm" onClick={load} disabled={loading}>
          {loading ? T("Refreshing...") : T("Refresh")}
        </button>
      </PageHeader>

      {successBanner && (
        <div
          role="status"
          style={{
            margin: '0 0 12px 0',
            padding: '8px 12px',
            background: 'var(--success-bg, #e8f5e9)',
            color: 'var(--success, #2e7d32)',
            border: '1px solid var(--success, #2e7d32)',
            borderRadius: 4,
            fontSize: 13,
          }}
        >
          {successBanner}
        </div>
      )}
      {actionError && (
        <div className="form-error" style={{ marginBottom: 12 }}>{actionError}</div>
      )}

      <div className="section">
        <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 12 }}>
          {T("Active pick batches hold the lock that keeps an order out of any other pick round. Releasing a batch unwinds it -- allocations are freed and picked units are returned to their source bins in the WMS -- and the orders become pickable again. You are responsible for physically returning anything a picker already pulled.")}
        </p>
        <DataTable
          rowKey="batch_id"
          columns={columns}
          data={rows}
          loading={loading}
          emptyMessage={T("No active pick batches in this warehouse.")}
        />
      </div>

      {deleteTarget && (
        <Modal
          title={TF("Release batch {}?", deleteTarget.batch_number)}
          onClose={closeDelete}
          footer={
            <>
              <button className="btn" onClick={closeDelete} disabled={deleteSubmitting}>
                {T("Keep Batch")}
              </button>
              <button
                className="btn btn-danger"
                onClick={submitDelete}
                disabled={deleteSubmitting}
              >
                {deleteSubmitting ? T("Releasing...") : T("Release Batch")}
              </button>
            </>
          }
        >
          {deleteError && (
            <div className="form-error" style={{ marginBottom: 12 }}>{deleteError}</div>
          )}
          <p style={{ fontSize: 13, marginBottom: 12 }}>
            {T("This cancels")} <strong>{deleteTarget.batch_number}</strong> {T("and unwinds every effect: reserved stock is freed, anything already picked is restored to its source bin in the WMS, and these orders become pickable again:")}
          </p>
          <div style={{ fontSize: 13, marginBottom: 12 }}>
            <OrdersCell batch={deleteTarget} />
          </div>
          <p style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
            {T("Picked-but-unshipped units are returned in the system only. Make sure the picker physically returns them to the shelf.")}
          </p>
        </Modal>
      )}
    </div>
  );
}
