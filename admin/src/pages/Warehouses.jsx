import { T, TF, TMsg } from '../i18n.js';
import { useState, useEffect } from 'react';
import { api } from '../api.js';
import DataTable from '../components/DataTable.jsx';
import PageHeader from '../components/PageHeader.jsx';
import Modal from '../components/Modal.jsx';

export default function Warehouses() {
  const [warehouses, setWarehouses] = useState([]);
  const [showModal, setShowModal] = useState(false);
  const [editId, setEditId] = useState(null);
  const [form, setForm] = useState({});
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(null);

  useEffect(() => { loadWarehouses(); }, []);

  async function loadWarehouses() {
    const res = await api.get('/admin/warehouses');
    if (res?.ok) {
      const data = await res.json();
      setWarehouses(data.warehouses || []);
    }
  }

  function openCreate() {
    setEditId(null);
    setForm({});
    setError('');
    setShowModal(true);
  }

  function openEdit(wh) {
    setEditId(wh.warehouse_id);
    setForm({ warehouse_code: wh.warehouse_code, warehouse_name: wh.warehouse_name, address: wh.address, is_active: wh.is_active });
    setError('');
    setShowModal(true);
  }

  async function save() {
    setError('');
    if (!form.warehouse_name) { setError(T("Name is required")); return; }
    if (!editId && !form.warehouse_code) { setError(T("Code is required")); return; }
    const res = editId
      ? await api.put(`/admin/warehouses/${editId}`, { warehouse_name: form.warehouse_name, address: form.address, is_active: form.is_active })
      : await api.post('/admin/warehouses', { warehouse_code: form.warehouse_code, warehouse_name: form.warehouse_name, address: form.address });
    if (res?.ok) {
      setShowModal(false);
      loadWarehouses();
    } else {
      const data = await res?.json();
      setError(TMsg(data?.error) || 'Failed to save');
    }
  }

  async function deleteWarehouse(id) {
    setError('');
    const res = await api.delete(`/admin/warehouses/${id}`);
    if (res?.ok) {
      setConfirmDelete(null);
      loadWarehouses();
    } else {
      const data = await res?.json();
      setConfirmDelete(null);
      setError(TMsg(data?.error) || 'Failed to delete warehouse');
    }
  }

  const columns = [
    { key: 'warehouse_code', label: T("Code"), mono: true },
    { key: 'warehouse_name', label: T("Name") },
    { key: 'address', label: T("Address") },
    { key: 'is_active', label: T("Active"), render: (r) => r.is_active ? T("Yes") : T("No") },
    { key: 'actions', label: '', render: (r) => (
      <div style={{ display: 'flex', gap: 4 }}>
        <button className="btn btn-sm" onClick={(e) => { e.stopPropagation(); openEdit(r); }} aria-label={T("Edit")} title={T("Edit")}>&#9998;</button>
        <button className="btn btn-sm btn-danger" onClick={(e) => { e.stopPropagation(); setConfirmDelete(r); }} aria-label={T("Delete")} title={T("Delete")}>&#128465;</button>
      </div>
    )},
  ];

  return (
    <div>
      <PageHeader title={T("Warehouses")}>
        <button className="btn btn-primary" onClick={openCreate}>{T("New Warehouse")}</button>
      </PageHeader>

      {error && (
        <div className="form-error" style={{ marginBottom: 12 }}>{TMsg(error)}</div>
      )}

      <DataTable rowKey="warehouse_id" columns={columns} data={warehouses} emptyMessage={T("No warehouses found")} />

      {showModal && (
        <Modal
          title={editId ? T("Edit Warehouse") : T("New Warehouse")}
          onClose={() => setShowModal(false)}
          footer={
            <>
              <button className="btn" onClick={() => setShowModal(false)}>{T("Cancel")}</button>
              <button className="btn btn-primary" onClick={save}>{T("Save")}</button>
            </>
          }
        >
          {error && <div className="form-error" style={{ marginBottom: 12 }}>{TMsg(error)}</div>}
          {!editId && (
            <div className="form-group">
              <label>{T("Code")}</label>
              <input className="form-input" value={form.warehouse_code || ''} onChange={(e) => setForm({ ...form, warehouse_code: e.target.value })} />
            </div>
          )}
          <div className="form-group">
            <label>{T("Name")}</label>
            <input className="form-input" value={form.warehouse_name || ''} onChange={(e) => setForm({ ...form, warehouse_name: e.target.value })} />
          </div>
          <div className="form-group">
            <label>{T("Address")}</label>
            <input className="form-input" value={form.address || ''} onChange={(e) => setForm({ ...form, address: e.target.value })} />
          </div>
          {editId && (
            <div className="form-group">
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                <input type="checkbox" checked={form.is_active === false} onChange={(e) => setForm({ ...form, is_active: !e.target.checked })} />
                {T("Inactive")}
              </label>
            </div>
          )}
        </Modal>
      )}

      {confirmDelete && (
        <Modal
          title={T("Confirm Delete")}
          onClose={() => setConfirmDelete(null)}
          footer={
            <>
              <button className="btn" onClick={() => setConfirmDelete(null)}>{T("Cancel")}</button>
              <button className="btn btn-primary" style={{ background: 'var(--copper)' }} onClick={() => deleteWarehouse(confirmDelete.warehouse_id)}>{T("Delete")}</button>
            </>
          }
        >
          <p style={{ fontSize: 13, fontWeight: 600, color: 'var(--danger)' }}>{T("Are you sure? This permanently deletes the warehouse. There is no undo.")}</p>
          <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 4 }}>{T("To temporarily disable a warehouse, use the Inactive checkbox in Edit instead.")}</p>
          <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 8 }}>
            {T("Warehouse:")} <span className="mono">{confirmDelete.warehouse_code}</span> &mdash; {confirmDelete.warehouse_name}
          </p>
        </Modal>
      )}
    </div>
  );
}
