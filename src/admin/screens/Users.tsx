// Users (owners): add, change role, disable, set a temporary password. The last owner can't be disabled.
import { useState, type FormEvent } from 'react';
import { get, post } from '../api';
import { errorText, fieldErrors, formatDateTime } from '../messages';
import { Badge, confirmDialog, ErrorNotice, generatePassword, Loading, Notice, PageHead, SelectField, TextField, toast, useLoad } from '../ui';

interface User {
  id: number;
  name: string;
  email: string;
  role: 'owner' | 'editor';
  disabled: boolean;
  must_change_password: boolean;
  last_login_at: string | null;
  created_at: string;
}

const ROLES = [
  { value: 'editor' as const, label: 'Editor: products, categories, news, translations, enquiries' },
  { value: 'owner' as const, label: 'Owner: everything, including users and settings' },
];

export function Users() {
  const { data, error, loading, reload } = useLoad(() => get<{ items: User[]; me: number }>('users'), []);
  const [adding, setAdding] = useState(false);
  const [temp, setTemp] = useState<{ user: User; password: string } | null>(null);

  async function act(u: User, action: 'disable' | 'enable' | 'role', role?: string) {
    if (action === 'disable' && !(await confirmDialog({ title: `Disable ${u.name}?`, body: <p>They are signed out at once and can’t sign in until enabled again.</p>, confirm: 'Disable', danger: true })))
      return;
    try {
      await post('users', { action, id: u.id, role });
      toast(action === 'disable' ? `${u.name} disabled.` : action === 'enable' ? `${u.name} enabled.` : `${u.name} is now ${role === 'owner' ? 'an owner' : 'an editor'}.`);
      reload();
    } catch (e) {
      toast(errorText(e), 'error');
    }
  }

  async function setTempPassword(u: User) {
    const password = generatePassword();
    if (!(await confirmDialog({ title: `Set a temporary password for ${u.name}?`, body: <p>Their current password stops working and they are signed out. They must choose a new one when they next sign in.</p>, confirm: 'Set temporary password' })))
      return;
    try {
      await post('users', { action: 'temp_password', id: u.id, password });
      setTemp({ user: u, password });
      reload();
    } catch (e) {
      toast(errorText(e), 'error');
    }
  }

  return (
    <>
      <PageHead title="Users">
        <button type="button" className="btn btn--primary" onClick={() => setAdding(true)}>
          Add user
        </button>
      </PageHead>
      {temp ? (
        <Notice kind="ok">
          Temporary password for {temp.user.name}: <code style={{ fontSize: '1.1em', userSelect: 'all' }}>{temp.password}</code>. Give it to them in person or by phone
          (not in the same email as the address). It is shown only now.{' '}
          <button type="button" className="btn btn--sm" onClick={() => setTemp(null)}>
            Done
          </button>
        </Notice>
      ) : null}
      {adding ? (
        <AddUser
          onDone={(u, password) => {
            setAdding(false);
            if (u && password) setTemp({ user: u, password });
            reload();
          }}
        />
      ) : null}
      <ErrorNotice error={error} />
      {loading && !data ? (
        <Loading />
      ) : (
        <div className="table-wrap" style={{ marginTop: 14 }}>
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Role</th>
                <th scope="col">Status</th>
                <th scope="col">Last sign-in</th>
                <th scope="col">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {data?.items.map((u) => (
                <tr key={u.id}>
                  <td>
                    <strong style={{ color: 'var(--color-white)' }}>{u.name}</strong> {u.id === data.me ? <span className="muted">(you)</span> : null}
                    <div className="muted">{u.email}</div>
                  </td>
                  <td>
                    <label className="sr-only" htmlFor={`role-${u.id}`}>
                      Role of {u.name}
                    </label>
                    <select id={`role-${u.id}`} className="select input--sm" value={u.role} onChange={(e) => act(u, 'role', e.target.value)} style={{ maxWidth: 140 }}>
                      <option value="editor">Editor</option>
                      <option value="owner">Owner</option>
                    </select>
                  </td>
                  <td>
                    {u.disabled ? <Badge kind="disabled">Disabled</Badge> : <Badge kind="live">Active</Badge>}{' '}
                    {u.must_change_password ? <Badge kind="new">Temporary password</Badge> : null}
                  </td>
                  <td className="muted">{formatDateTime(u.last_login_at)}</td>
                  <td>
                    <div className="actions">
                      <button type="button" className="btn btn--sm" onClick={() => setTempPassword(u)}>
                        Temporary password
                      </button>
                      {u.id !== data.me ? (
                        u.disabled ? (
                          <button type="button" className="btn btn--sm" onClick={() => act(u, 'enable')}>
                            Enable
                          </button>
                        ) : (
                          <button type="button" className="btn btn--sm btn--danger" onClick={() => act(u, 'disable')}>
                            Disable
                          </button>
                        )
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function AddUser({ onDone }: { onDone: (u: User | null, password: string | null) => void }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'editor' | 'owner'>('editor');
  const [password, setPassword] = useState(generatePassword);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    try {
      const r = await post<{ user: User }>('users', { action: 'create', name, email, role, password });
      toast(`${r.user.name} added.`);
      onDone(r.user, password);
    } catch (err) {
      setErrors(fieldErrors(err));
      toast(errorText(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="panel stack" onSubmit={submit} noValidate aria-labelledby="add-user-h">
      <h2 id="add-user-h">Add a user</h2>
      <div className="form-grid">
        <TextField label="Name" value={name} onChange={setName} required error={errors.name} autoComplete="off" />
        <TextField label="Email" type="email" value={email} onChange={setEmail} required error={errors.email} autoComplete="off" />
        <SelectField label="Role" value={role} onChange={setRole} options={ROLES} error={errors.role} />
        <TextField
          label="Temporary password"
          value={password}
          onChange={setPassword}
          required
          error={errors.password}
          hint="They must change it when they first sign in. Give it to them in person or by phone."
          autoComplete="off"
        />
      </div>
      <div className="row">
        <button type="submit" className="btn btn--primary" disabled={busy}>
          {busy ? 'Adding…' : 'Add user'}
        </button>
        <button type="button" className="btn" onClick={() => setPassword(generatePassword())}>
          New password
        </button>
        <button type="button" className="btn" onClick={() => onDone(null, null)}>
          Cancel
        </button>
      </div>
    </form>
  );
}
