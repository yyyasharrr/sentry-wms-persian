import { T, TF, TMsg } from '../i18n.js';
import { useState, useEffect } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import DataTable from '../components/DataTable.jsx';
import PageHeader from '../components/PageHeader.jsx';
import Modal from '../components/Modal.jsx';

const ROLES = ['ADMIN', 'USER'];

const ALL_FUNCTIONS = [
  { key: 'pick', label: T("Pick") },
  { key: 'pack', label: T("Pack") },
  { key: 'ship', label: T("Ship") },
  { key: 'receive', label: T("Receive") },
  { key: 'putaway', label: T("Put-Away") },
  { key: 'count', label: T("Count") },
  { key: 'transfer', label: T("Transfer") },
  // Retail POS: the register gates login on this grant (ADMIN exempt). Grant it
  // to retail / customer-service accounts that should be able to sell.
  { key: 'sell', label: T("Sell (POS)") },
];

// Web-admin page grants (mig 061). Mirrors the sidebar
// groups so the create / edit modal feels familiar; keys match
// api/constants.py ALL_PAGE_KEYS exactly. ADMIN users bypass the
// permission table server-side, so checking these for an ADMIN is
// purely cosmetic - the PUT endpoint no-ops for ADMIN targets.
const PAGE_GROUPS = [
  {
    label: T("Floor"),
    pages: [
      { key: 'inventory', label: T("Inventory") },
      { key: 'cycle-counts', label: T("Cycle Counts") },
      { key: 'count-approvals', label: T("Count Approvals") },
    ],
  },
  {
    label: T("Inbound"),
    pages: [
      { key: 'purchase-orders', label: T("Purchase Orders") },
      { key: 'receiving', label: T("Receiving") },
      { key: 'putaway', label: T("Put-away") },
    ],
  },
  {
    label: T("Outbound"),
    pages: [
      { key: 'sales-orders', label: T("Sales Orders") },
      { key: 'fraud', label: T("Fraud") },
      // picking/packing/shipping retired in favour of the mobile flow;
      // their page_keys are gone from ALL_PAGE_KEYS so a stale grant
      // cannot persist past the next permissions save.
    ],
  },
  {
    label: T("Warehouse"),
    pages: [
      { key: 'items', label: T("Items") },
      { key: 'vendors', label: T("Vendors") },
      { key: 'adjustments', label: T("Inventory Adjustments") },
      { key: 'inter-warehouse-transfers', label: T("Inventory Transfers") },
      { key: 'transfer-orders', label: T("Transfer Orders") },
      { key: 'warehouses', label: T("Warehouses") },
      { key: 'bins', label: T("Bins") },
      { key: 'zones', label: T("Zones") },
      { key: 'preferred-bins', label: T("Preferred Bins") },
    ],
  },
  {
    label: T("System"),
    pages: [
      { key: 'users', label: T("Users") },
      { key: 'api-tokens', label: T("API Tokens") },
      { key: 'inbound', label: T("Inbound Activity") },
      { key: 'consumer-groups', label: T("Consumer Groups") },
      { key: 'webhooks', label: T("Webhooks") },
      { key: 'audit-log', label: T("Audit Log") },
      { key: 'imports', label: T("Imports") },
      { key: 'integrations', label: T("Integrations") },
      { key: 'settings', label: T("Settings") },
    ],
  },
  // Override grants (mig 062): feature-flag grants. Not pages in the
  // sidebar; granting one lifts the OPEN-only edit gate on the
  // matching admin surface (PO header/line edits past CLOSED+ARCHIVED;
  // SO header/line edits past OPEN). Same storage as page grants so
  // the multi-select reuses the existing pagePermissions array.
  {
    label: T("Overrides"),
    isOverride: true,
    pages: [      {
        key: 'so-full-edit',
        label: T("Full SO edit (past OPEN, incl. source_system + line CRUD)"),
      },
    ],
  },
];

const ALL_PAGE_KEYS = PAGE_GROUPS.flatMap((g) => g.pages.map((p) => p.key));

export default function Users() {
  const { user: currentUser } = useAuth();
  const [users, setUsers] = useState([]);
  const [warehouses, setWarehouses] = useState([]);
  const [showModal, setShowModal] = useState(false);
  const [editId, setEditId] = useState(null);
  const [form, setForm] = useState({});
  const [error, setError] = useState('');
  // mig 061: per-page web-admin grants. Edited inline alongside
  // the rest of the user form and saved via a follow-up PUT once the
  // user record itself lands.
  const [pagePermissions, setPagePermissions] = useState([]);

  useEffect(() => {
    loadUsers();
    loadWarehouses();
  }, []);

  async function loadUsers() {
    const res = await api.get('/admin/users');
    if (res?.ok) {
      const data = await res.json();
      setUsers(data.users || []);
    }
  }

  async function loadWarehouses() {
    const res = await api.get('/admin/warehouses', { silentPermissionDenied: true });
    if (res?.ok) {
      const data = await res.json();
      setWarehouses(data.warehouses || []);
    }
  }

  function openCreate() {
    setEditId(null);
    setForm({ role: 'USER', warehouse_ids: [], allowed_functions: [], is_active: true });
    setPagePermissions([]);
    setError('');
    setShowModal(true);
  }

  async function openEdit(user) {
    setEditId(user.user_id);
    setForm({
      ...user,
      password: '',
      warehouse_ids: user.warehouse_ids || [],
      allowed_functions: user.allowed_functions || [],
    });
    setError('');
    setShowModal(true);
    // Fetch the user's existing per-page grants so the modal can
    // populate the checkboxes. ADMINs return is_full_access=true
    // with the entire catalog, which we surface as "all checked".
    const res = await api.get(`/admin/users/${user.user_id}/permissions`);
    if (res?.ok) {
      const data = await res.json();
      setPagePermissions(data.page_keys || []);
    } else {
      setPagePermissions([]);
    }
  }

  function togglePagePermission(pageKey) {
    setPagePermissions((prev) => (
      prev.includes(pageKey)
        ? prev.filter((k) => k !== pageKey)
        : [...prev, pageKey]
    ));
  }

  function selectAllPagesInGroup(group) {
    setPagePermissions((prev) => {
      const next = new Set(prev);
      group.pages.forEach((p) => next.add(p.key));
      return Array.from(next);
    });
  }

  function clearPagesInGroup(group) {
    const groupKeys = new Set(group.pages.map((p) => p.key));
    setPagePermissions((prev) => prev.filter((k) => !groupKeys.has(k)));
  }

  function selectAllPages() {
    setPagePermissions([...ALL_PAGE_KEYS]);
  }

  function clearAllPages() {
    setPagePermissions([]);
  }

  async function save() {
    setError('');
    // UpdateUserRequest does not accept `username` (the user_id is in the
    // URL path, and V-017 extras=forbid rejects unknown fields). Only
    // include it on the create path where CreateUserRequest expects it.
    const body = {
      full_name: form.full_name,
      role: form.role,
      warehouse_ids: form.warehouse_ids || [],
      allowed_functions: form.allowed_functions || [],
    };
    if (!editId) {
      body.username = form.username;
      body.password = form.password;
    } else if (form.password) {
      body.password = form.password;
    }
    const res = editId
      ? await api.put(`/admin/users/${editId}`, body)
      : await api.post('/admin/users', body);
    if (!res?.ok) {
      const data = await res?.json();
      setError(TMsg(data?.error) || 'Failed to save');
      return;
    }
    // Persist per-page grants in a follow-up PUT. The endpoint is a
    // no-op for ADMIN targets (server bypasses the table), so calling
    // it unconditionally is safe. Resolve the user_id from the
    // create response when we just minted a new row.
    const userPayload = await res.json().catch(() => null);
    const savedUserId = editId || userPayload?.user_id;
    if (savedUserId) {
      const permRes = await api.put(
        `/admin/users/${savedUserId}/permissions`,
        { page_keys: pagePermissions },
      );
      if (!permRes?.ok) {
        const permData = await permRes?.json();
        setError(
          permData?.error || 'User saved, but failed to save page permissions',
        );
        return;
      }
    }
    setShowModal(false);
    loadUsers();
  }

  const [showDeleteConfirm, setShowDeleteConfirm] = useState(null);

  async function deleteUser(id) {
    if (id === currentUser?.user_id) { setError(T("Cannot delete yourself")); return; }
    setShowDeleteConfirm(id);
  }

  async function confirmDeleteUser() {
    const id = showDeleteConfirm;
    setShowDeleteConfirm(null);
    const res = await api.delete(`/admin/users/${id}`);
    if (res?.ok) {
      loadUsers();
    } else {
      const data = await res?.json();
      setError(TMsg(data?.error) || 'Failed to delete user');
    }
  }

  function toggleWarehouse(whId) {
    const ids = form.warehouse_ids || [];
    if (ids.includes(whId)) {
      setForm({ ...form, warehouse_ids: ids.filter((id) => id !== whId) });
    } else {
      setForm({ ...form, warehouse_ids: [...ids, whId] });
    }
  }

  function toggleFunction(fn) {
    const fns = form.allowed_functions || [];
    if (fns.includes(fn)) {
      setForm({ ...form, allowed_functions: fns.filter((f) => f !== fn) });
    } else {
      setForm({ ...form, allowed_functions: [...fns, fn] });
    }
  }

  function selectAllWarehouses() {
    setForm({
      ...form,
      warehouse_ids: warehouses.map((wh) => wh.warehouse_id),
    });
  }

  function clearWarehouses() {
    setForm({ ...form, warehouse_ids: [] });
  }

  function selectAllFunctions() {
    setForm({
      ...form,
      allowed_functions: ALL_FUNCTIONS.map((fn) => fn.key),
    });
  }

  function clearFunctions() {
    setForm({ ...form, allowed_functions: [] });
  }

  function warehouseCodes(warehouseIds) {
    if (!warehouseIds || warehouseIds.length === 0) return '-';
    return warehouseIds
      .map((id) => {
        const wh = warehouses.find((w) => w.warehouse_id === id);
        return wh ? wh.warehouse_code : id;
      })
      .join(', ');
  }

  const columns = [
    { key: 'username', label: T("Username"), mono: true },
    { key: 'full_name', label: T("Full Name") },
    { key: 'role', label: T("Role") },
    { key: 'warehouse_ids', label: T("Warehouses"), render: (r) => warehouseCodes(r.warehouse_ids) },
    { key: 'actions', label: '', render: (r) => (
      <div style={{ display: 'flex', gap: 4 }}>
        <button className="btn btn-sm" onClick={(e) => { e.stopPropagation(); openEdit(r); }} aria-label={T("Edit")} title={T("Edit")}>&#9998;</button>
        {r.user_id !== currentUser?.user_id && (
          <button className="btn btn-sm btn-danger" onClick={(e) => { e.stopPropagation(); deleteUser(r.user_id); }} aria-label={T("Delete")} title={T("Delete")}>&#128465;</button>
        )}
      </div>
    )},
  ];

  return (
    <div>
      <PageHeader title={T("Users")}>
        <button className="btn btn-primary" onClick={openCreate}>{T("New User")}</button>
      </PageHeader>
      <DataTable rowKey="user_id" columns={columns} data={users} emptyMessage={T("No users found")} />

      {showModal && (
        <Modal title={editId ? T("Edit User") : T("New User")} onClose={() => setShowModal(false)}
          size="wide"
          footer={
            <>
              <button className="btn" onClick={() => setShowModal(false)}>{T("Cancel")}</button>
              <button className="btn btn-primary" onClick={save}>{T("Save")}</button>
            </>
          }
        >
          {error && <div className="form-error" style={{ marginBottom: 12 }}>{TMsg(error)}</div>}
          <div className="form-row">
            <div className="form-group">
              <label>{T("Username")}</label>
              <input className="form-input" value={form.username || ''} onChange={(e) => setForm({ ...form, username: e.target.value })} />
            </div>
            <div className="form-group">
              <label>{T("Full Name")}</label>
              <input className="form-input" value={form.full_name || ''} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
            </div>
          </div>
          <div className="form-group">
            <label>{editId ? T("New Password (leave blank to keep current)") : T("Password")}</label>
            <input className="form-input" type="password" value={form.password || ''} onChange={(e) => setForm({ ...form, password: e.target.value })} />
          </div>
          <div className="form-group">
            <label>{T("Role")}</label>
            <select className="form-select" value={form.role || ''} onChange={(e) => setForm({ ...form, role: e.target.value })}>
              {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          </div>
          <div className="form-group">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <label>{T("Warehouses")}</label>
              {warehouses.length > 0 && (
                <span style={{ fontSize: 12 }}>
                  <button
                    type="button"
                    onClick={selectAllWarehouses}
                    style={{ background: 'none', border: 'none', color: 'var(--accent)', cursor: 'pointer', padding: 0, fontSize: 12 }}
                  >
                    {T("Select all")}
                  </button>
                  <span style={{ color: 'var(--text-tertiary)', margin: '0 6px' }}>/</span>
                  <button
                    type="button"
                    onClick={clearWarehouses}
                    style={{ background: 'none', border: 'none', color: 'var(--accent)', cursor: 'pointer', padding: 0, fontSize: 12 }}
                  >
                    {T("Clear")}
                  </button>
                </span>
              )}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: '8px 0' }}>
              {warehouses.map((wh) => (
                <label key={wh.warehouse_id} style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={(form.warehouse_ids || []).includes(wh.warehouse_id)}
                    onChange={() => toggleWarehouse(wh.warehouse_id)}
                  />
                  <span className="mono">{wh.warehouse_code}</span>
                  <span style={{ color: 'var(--text-secondary)' }}>{wh.warehouse_name}</span>
                </label>
              ))}
              {warehouses.length === 0 && <span style={{ color: 'var(--text-secondary)' }}>{T("No warehouses found")}</span>}
            </div>
          </div>
          <div className="form-group">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <label>{T("Mobile Module Access")}</label>
              <span style={{ fontSize: 12 }}>
                <button
                  type="button"
                  onClick={selectAllFunctions}
                  style={{ background: 'none', border: 'none', color: 'var(--accent)', cursor: 'pointer', padding: 0, fontSize: 12 }}
                >
                  {T("Select all")}
                </button>
                <span style={{ color: 'var(--text-tertiary)', margin: '0 6px' }}>/</span>
                <button
                  type="button"
                  onClick={clearFunctions}
                  style={{ background: 'none', border: 'none', color: 'var(--accent)', cursor: 'pointer', padding: 0, fontSize: 12 }}
                >
                  {T("Clear")}
                </button>
              </span>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, padding: '8px 0' }}>
              {ALL_FUNCTIONS.map((fn) => (
                <label key={fn.key} style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', minWidth: 100 }}>
                  <input
                    type="checkbox"
                    checked={(form.allowed_functions || []).includes(fn.key)}
                    onChange={() => toggleFunction(fn.key)}
                  />
                  {fn.label}
                </label>
              ))}
            </div>
          </div>

          <div className="form-group">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <label>{T("Web Admin Page Access")}</label>
              <span style={{ fontSize: 12 }}>
                <button
                  type="button"
                  onClick={selectAllPages}
                  style={{ background: 'none', border: 'none', color: 'var(--accent)', cursor: 'pointer', padding: 0, fontSize: 12 }}
                >
                  {T("Select all")}
                </button>
                <span style={{ color: 'var(--text-tertiary)', margin: '0 6px' }}>/</span>
                <button
                  type="button"
                  onClick={clearAllPages}
                  style={{ background: 'none', border: 'none', color: 'var(--accent)', cursor: 'pointer', padding: 0, fontSize: 12 }}
                >
                  {T("Clear")}
                </button>
              </span>
            </div>
            {form.role === 'ADMIN' ? (
              <p style={{ fontSize: 12, color: 'var(--text-secondary)', padding: '8px 0' }}>
                {T("ADMIN role bypasses page permissions - full access to every web admin page.")}
              </p>
            ) : (
              <div style={{
                display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                gap: 12, padding: '8px 0',
              }}>
                {PAGE_GROUPS.map((group) => {
                  const groupKeys = new Set(group.pages.map((p) => p.key));
                  const grantedCount = pagePermissions.filter((k) => groupKeys.has(k)).length;
                  // The Overrides card carries an accent border so it
                  // reads as a grant of authority, not a page-access
                  // toggle. Granting an override is a different mental
                  // model from picking which pages a USER can open.
                  const cardStyle = group.isOverride
                    ? { padding: 10, borderInlineStart: '3px solid var(--copper)' }
                    : { padding: 10 };
                  return (
                    <div key={group.label} className="card" style={cardStyle}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                        <strong style={{ fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.5, color: group.isOverride ? 'var(--copper)' : undefined }}>
                          {group.label}
                        </strong>
                        <span style={{ fontSize: 11 }}>
                          <button
                            type="button"
                            onClick={() => selectAllPagesInGroup(group)}
                            style={{ background: 'none', border: 'none', color: 'var(--accent)', cursor: 'pointer', padding: 0, fontSize: 11 }}
                          >
                            {T("All")}
                          </button>
                          <span style={{ color: 'var(--text-tertiary)', margin: '0 4px' }}>/</span>
                          <button
                            type="button"
                            onClick={() => clearPagesInGroup(group)}
                            style={{ background: 'none', border: 'none', color: 'var(--accent)', cursor: 'pointer', padding: 0, fontSize: 11 }}
                          >
                            {T("None")}
                          </button>
                        </span>
                      </div>
                      {group.pages.map((p) => (
                        <label key={p.key} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '2px 0', cursor: 'pointer', fontSize: 13 }}>
                          <input
                            type="checkbox"
                            checked={pagePermissions.includes(p.key)}
                            onChange={() => togglePagePermission(p.key)}
                          />
                          {p.label}
                        </label>
                      ))}
                      {grantedCount > 0 && grantedCount < group.pages.length && (
                        <div style={{ fontSize: 10, color: 'var(--text-tertiary)', marginTop: 4 }}>
                          {grantedCount} / {group.pages.length}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </Modal>
      )}

      {showDeleteConfirm && (
        <Modal title={T("Delete User")} onClose={() => setShowDeleteConfirm(null)}
          footer={
            <>
              <button className="btn" onClick={() => setShowDeleteConfirm(null)}>{T("Cancel")}</button>
              <button className="btn btn-danger" onClick={confirmDeleteUser}>{T("Delete")}</button>
            </>
          }
        >
          <p style={{ fontSize: 14, marginBottom: 8 }}>{T("Are you sure? This action cannot be undone.")}</p>
          <p style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{T("The user and all associated data will be permanently deleted.")}</p>
        </Modal>
      )}
    </div>
  );
}
