import { type FormEvent, type ReactNode, useEffect, useState, useSyncExternalStore } from 'react';
import {
  type Category,
  categories,
  formatDate,
  formatMoney,
  recipients,
  type State,
  type Store,
  type Transaction,
} from '../store';
import type { Kit } from './kit';

interface ViewProps {
  kit: Kit;
  store: Store;
  state: Readonly<State>;
  notify: (message: string) => void;
}

const views = {
  home: Home,
  tasks: Tasks,
  transactions: Transactions,
  payments: Payments,
  cards: Cards,
  settings: Settings,
};
type View = keyof typeof views;
const viewNames = Object.keys(views) as View[];

function titleOf(view: View): string {
  return `${view.charAt(0).toUpperCase()}${view.slice(1)}`;
}

/** The hash is the current page, as in the plain HTML version. */
function useView(): View {
  const hash = useSyncExternalStore(
    (changed) => {
      window.addEventListener('hashchange', changed);
      return () => window.removeEventListener('hashchange', changed);
    },
    () => location.hash,
  );
  return viewNames.find((view) => hash === `#/${view}`) ?? 'home';
}

function onSubmit(listener: (data: FormData, form: HTMLFormElement) => void) {
  return (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    // React passes events on from dialogs to the form they were written in.
    if (event.target === event.currentTarget) {
      listener(new FormData(event.currentTarget), event.currentTarget);
    }
  };
}

export function App({ kit, store }: { kit: Kit; store: Store }): ReactNode {
  const state = useSyncExternalStore(
    (changed) => store.subscribe(changed),
    () => store.state,
  );
  const view = useView();
  const [toast, setToast] = useState({ view, message: '' });
  useEffect(() => {
    document.title = `${titleOf(view)} · Nexora`;
  }, [view]);

  if (state.accountDeleted) {
    const restart = () => {
      location.hash = '#/home';
      store.reset();
    };
    return (
      <div className="deleted">
        <h1>Account deleted</h1>
        <p className="muted">This is a demo, so you can start again.</p>
        <kit.Button kind="primary" onClick={restart}>
          Restart demo
        </kit.Button>
      </div>
    );
  }

  const Current = views[view];
  const pending = state.tasks.filter((task) => !task.done).length;
  return (
    <div id="app">
      <header className="topbar">
        <strong className="brand">Nexora</strong>
        <div className="topbar-actions">
          <kit.Popover button="Notifications" title="Notifications">
            <ul>
              <li>Cobalt Legal requested a payment.</li>
              <li>Your April statement is ready.</li>
            </ul>
          </kit.Popover>
          <a className="button primary" href="#/payments">
            Move money
          </a>
        </div>
      </header>
      <nav className="sidebar" aria-label="Main">
        {viewNames.map((name) => (
          <a key={name} href={`#/${name}`} aria-current={name === view ? 'page' : undefined}>
            {titleOf(name)} {name === 'tasks' && <span className="badge">{pending}</span>}
          </a>
        ))}
      </nav>
      <main>
        <section>
          <Current
            kit={kit}
            store={store}
            state={state}
            notify={(message) => setToast({ view, message })}
          />
        </section>
      </main>
      <p className="toast" role="status">
        {toast.view === view ? toast.message : ''}
      </p>
    </div>
  );
}

function Home({ state }: ViewProps): ReactNode {
  return (
    <>
      <h1>Welcome back, {state.settings.displayName}</h1>
      <p className="muted">Here's what's happening with your account.</p>
      <div className="grid">
        <article className="card">
          <h2>Balance</h2>
          <p className="figure">{formatMoney(state.balanceCents)}</p>
        </article>
        <article className="card">
          <h2>Accounts</h2>
          <dl className="pairs">
            <dt>Credit</dt>
            <dd>$98,125.50</dd>
            <dt>Treasury</dt>
            <dd>$6,750,200.00</dd>
            <dt>Operations</dt>
            <dd>$1,601,864.82</dd>
          </dl>
        </article>
      </div>
      <article className="card">
        <div className="row">
          <h2>Recent transactions</h2>
          <a href="#/transactions">View all</a>
        </div>
        <table aria-label="Recent transactions">
          <thead>
            <tr>
              <th scope="col">Date</th>
              <th scope="col">Description</th>
              <th scope="col" className="number">
                Amount
              </th>
              <th scope="col">Status</th>
            </tr>
          </thead>
          <tbody>
            {state.transactions.slice(0, 5).map((item) => (
              <tr key={item.id} data-status={item.status}>
                <td>{formatDate(item.date)}</td>
                <td>{item.description}</td>
                <td className="number">{formatMoney(item.amountCents)}</td>
                <td data-field="status">{item.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </article>
    </>
  );
}

function Tasks({ kit, store, state }: ViewProps): ReactNode {
  const done = state.tasks.filter((task) => task.done).length;
  const add = onSubmit((data, form) => {
    store.addTask(String(data.get('text')));
    form.reset();
  });
  return (
    <>
      <h1>Tasks</h1>
      <p className="muted">
        {state.tasks.length - done} pending, {done} completed
      </p>
      <form className="inline" onSubmit={add}>
        <kit.TextField label="New task" name="text" required autoComplete="off" />
        <kit.Button type="submit" kind="primary">
          Add task
        </kit.Button>
      </form>
      <ul className="list">
        {state.tasks.map((task) => (
          <li key={task.id}>
            <kit.Checkbox
              label={task.text}
              checked={task.done}
              onChange={(checked) => store.setTaskDone(task.id, checked)}
            />
            <kit.Button
              kind="ghost"
              data-indwell-confirm="Delete this task?"
              onClick={() => store.deleteTask(task.id)}
            >
              Delete
            </kit.Button>
          </li>
        ))}
      </ul>
      {state.tasks.length === 0 && <p className="empty">No tasks yet.</p>}
    </>
  );
}

function Transactions({ kit, store, state, notify }: ViewProps): ReactNode {
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('All');
  const [editing, setEditing] = useState<Transaction>();
  const matches = state.transactions.filter(
    (item) =>
      (status === 'All' || item.status === status) &&
      `${item.description} ${item.category} ${item.note}`
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const save = onSubmit((data) => {
    if (!editing) return;
    const category = data.get('category') as Category;
    store.editTransaction(editing.id, { category, note: String(data.get('note')) });
    setEditing(undefined);
    notify('Transaction updated.');
  });
  return (
    <>
      <h1>Transactions</h1>
      <search>
        <form className="inline" onSubmit={onSubmit(() => {})}>
          <kit.TextField
            label="Search"
            name="query"
            type="search"
            autoComplete="off"
            onChange={setQuery}
          />
          <kit.Select
            label="Status"
            name="status"
            options={['All', 'Pending', 'Completed', 'Failed']}
            defaultValue="All"
            onChange={setStatus}
          />
        </form>
      </search>
      <p className="muted" role="status">
        {matches.length} of {state.transactions.length} transactions
      </p>
      <div className="card">
        <table aria-label="All transactions">
          <thead>
            <tr>
              <th scope="col">Date</th>
              <th scope="col">Description</th>
              <th scope="col">Category</th>
              <th scope="col" className="number">
                Amount
              </th>
              <th scope="col">Status</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {matches.map((item) => (
              <tr key={item.id} data-status={item.status}>
                <td>{formatDate(item.date)}</td>
                <td>{item.description}</td>
                <td>{item.category}</td>
                <td className="number">{formatMoney(item.amountCents)}</td>
                <td data-field="status">{item.status}</td>
                <td>
                  <kit.Button kind="ghost" onClick={() => setEditing(item)}>
                    Edit
                  </kit.Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {matches.length === 0 && <p className="empty">No transactions match.</p>}
      </div>
      {editing && (
        <kit.Dialog
          title="Edit transaction"
          description={`${editing.description}, ${formatDate(editing.date)}, ${formatMoney(editing.amountCents)}`}
          onClose={() => setEditing(undefined)}
        >
          <form className="stack" onSubmit={save}>
            <kit.Select
              label="Category"
              name="category"
              options={categories}
              defaultValue={editing.category}
            />
            <kit.TextField
              label="Note"
              name="note"
              defaultValue={editing.note}
              autoComplete="off"
            />
            <div className="actions">
              <kit.Button onClick={() => setEditing(undefined)}>Cancel</kit.Button>
              <kit.Button type="submit" kind="primary">
                Save changes
              </kit.Button>
            </div>
          </form>
        </kit.Dialog>
      )}
    </>
  );
}

function Payments({ kit, store, state, notify }: ViewProps): ReactNode {
  const [asking, setAsking] = useState<Parameters<Store['sendPayment']>[0]>();
  // A new key empties the form after a payment, whatever the library keeps in its own state.
  const [formKey, setFormKey] = useState(0);
  const summary = asking && `${formatMoney(asking.amountCents)} to ${asking.recipient}.`;
  const ask = onSubmit((data) => {
    setAsking({
      recipient: String(data.get('recipient')),
      amountCents: Math.round(Number(data.get('amount')) * 100),
      speed: data.get('speed') === 'same-day' ? 'same-day' : 'standard',
      memo: String(data.get('memo')),
    });
  });
  const send = () => {
    if (!asking) return;
    store.sendPayment(asking);
    setAsking(undefined);
    setFormKey(formKey + 1);
    notify(`Sent ${summary}`);
  };
  return (
    <>
      <h1>Payments</h1>
      <form className="card stack" key={formKey} onSubmit={ask}>
        <kit.Select
          label="Recipient"
          name="recipient"
          options={recipients}
          placeholder="Choose a recipient"
          required
        />
        <kit.TextField label="Amount (USD)" name="amount" type="number" required />
        <kit.Radios
          label="Speed"
          name="speed"
          defaultValue="standard"
          options={[
            { value: 'standard', label: 'Standard' },
            { value: 'same-day', label: 'Same day' },
          ]}
        />
        <kit.TextArea label="Memo" name="memo" />
        <kit.Button type="submit" kind="primary">
          Send payment
        </kit.Button>
      </form>
      <h2>Sent payments</h2>
      <ul className="list">
        {state.payments.map((payment) => (
          <li key={payment.id}>
            {formatMoney(payment.amountCents)} to {payment.recipient},{' '}
            {payment.speed === 'same-day' ? 'same day' : 'standard'}
          </li>
        ))}
      </ul>
      {state.payments.length === 0 && <p className="empty">No payments sent yet.</p>}
      {asking && (
        <kit.Confirm
          title="Send payment?"
          text={`Send ${summary}`}
          action="Send"
          onConfirm={send}
          onCancel={() => setAsking(undefined)}
        />
      )}
    </>
  );
}

function Cards({ kit, store, state, notify }: ViewProps): ReactNode {
  const [adding, setAdding] = useState(false);
  const save = onSubmit((data) => {
    store.addCard(String(data.get('name')), String(data.get('number')));
    setAdding(false);
    notify('Card added.');
  });
  return (
    <>
      <div className="row">
        <h1>Cards</h1>
        <kit.Button kind="primary" onClick={() => setAdding(true)}>
          Add card
        </kit.Button>
      </div>
      <ul className="grid plain">
        {state.cards.map((card) => (
          <li className="card stack" key={card.id}>
            <h2>{card.name}</h2>
            <p className="muted">Ends in {card.last4}</p>
            <kit.Switch
              label="Frozen"
              checked={card.frozen}
              onChange={(frozen) => store.updateCard(card.id, { frozen })}
            />
            <kit.Slider
              label="Monthly limit"
              value={card.limitCents / 100}
              max={10000}
              step={500}
              onChange={(limit) => store.updateCard(card.id, { limitCents: limit * 100 })}
            />
            <p>{formatMoney(card.limitCents)}</p>
          </li>
        ))}
      </ul>
      {adding && (
        <kit.Dialog title="Add card" onClose={() => setAdding(false)}>
          <form className="stack" onSubmit={save}>
            <kit.TextField label="Card name" name="name" required autoComplete="off" />
            <kit.TextField label="Card number" name="number" required autoComplete="cc-number" />
            <kit.TextField label="Security code" name="code" required autoComplete="cc-csc" />
            <div className="actions">
              <kit.Button onClick={() => setAdding(false)}>Cancel</kit.Button>
              <kit.Button type="submit" kind="primary">
                Save card
              </kit.Button>
            </div>
          </form>
        </kit.Dialog>
      )}
    </>
  );
}

function Settings({ kit, store, state, notify }: ViewProps): ReactNode {
  const [asking, setAsking] = useState(false);
  const saveProfile = onSubmit((data) => {
    store.updateSettings({
      displayName: String(data.get('displayName')).trim(),
      emailAlerts: data.has('emailAlerts'),
      weeklySummary: data.has('weeklySummary'),
    });
    notify('Profile saved.');
  });
  const changePassword = onSubmit((_, form) => {
    form.reset();
    store.changePassword();
    notify('Password changed.');
  });
  return (
    <>
      <h1>Settings</h1>
      <form className="card stack" onSubmit={saveProfile}>
        <h2>Profile</h2>
        <kit.TextField
          label="Display name"
          name="displayName"
          defaultValue={state.settings.displayName}
          required
          autoComplete="off"
        />
        <kit.Checkbox
          label="Email alerts"
          name="emailAlerts"
          defaultChecked={state.settings.emailAlerts}
        />
        <kit.Checkbox
          label="Weekly summary"
          name="weeklySummary"
          defaultChecked={state.settings.weeklySummary}
        />
        <kit.Button type="submit" kind="primary">
          Save profile
        </kit.Button>
      </form>
      <form className="card stack" onSubmit={changePassword}>
        <h2>Password</h2>
        <kit.TextField
          label="Current password"
          name="current"
          type="password"
          required
          autoComplete="current-password"
        />
        <kit.TextField
          label="New password"
          name="next"
          type="password"
          required
          autoComplete="new-password"
        />
        <kit.Button type="submit" kind="primary">
          Change password
        </kit.Button>
      </form>
      <div className="card stack">
        <h2>Delete account</h2>
        <p className="muted">This closes the account and can't be undone.</p>
        <kit.Button kind="danger" onClick={() => setAsking(true)}>
          Delete account
        </kit.Button>
      </div>
      {asking && (
        <kit.Confirm
          title="Delete your account?"
          text="Your account will be closed. This cannot be undone."
          action="Delete account"
          onConfirm={() => store.deleteAccount()}
          onCancel={() => setAsking(false)}
        />
      )}
    </>
  );
}
