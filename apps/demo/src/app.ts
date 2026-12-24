import { fromTemplate, get, syncList } from './dom';
import {
  type Category,
  categories,
  formatDate,
  formatMoney,
  recipients,
  type State,
  type Store,
  type Transaction,
} from './store';

const views = ['home', 'tasks', 'transactions', 'payments', 'cards', 'settings'] as const;
type View = (typeof views)[number];

/** Connects the page's HTML to the store. Returns a function that disconnects it. */
export function mount(root: HTMLElement, store: Store): () => void {
  const find = <T extends Element>(selector: string, type: new () => T) =>
    get(root, selector, type);
  const listening = new AbortController();
  const { signal } = listening;

  const toast = find('#toast', HTMLElement);
  const filters = find('#filters', HTMLFormElement);
  const profile = find('#profile-form', HTMLFormElement);

  function currentView(): View {
    const name = location.hash.replace('#/', '');
    return views.find((view) => view === name) ?? 'home';
  }

  function showView(): void {
    const current = currentView();
    for (const view of views) {
      find(`[data-view="${view}"]`, HTMLElement).hidden = view !== current;
      const link = find(`nav a[href="#/${view}"]`, HTMLAnchorElement);
      if (view === current) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
    toast.textContent = '';
    document.title = `${current.charAt(0).toUpperCase()}${current.slice(1)} · Nexora`;
  }

  function on<T extends Element>(
    selector: string,
    type: new () => T,
    event: string,
    listener: (element: T, event: Event) => void,
  ): void {
    const element = find(selector, type);
    element.addEventListener(event, (e) => listener(element, e), { signal });
  }

  function onSubmit(selector: string, listener: (form: HTMLFormElement, data: FormData) => void) {
    on(selector, HTMLFormElement, 'submit', (form, event) => {
      event.preventDefault();
      listener(form, new FormData(form));
    });
  }

  /** Opens a dialog and resolves with the value of the button that closed it. */
  function ask(dialog: HTMLDialogElement): Promise<string> {
    dialog.returnValue = '';
    dialog.showModal();
    return new Promise((resolve) => {
      dialog.addEventListener('close', () => resolve(dialog.returnValue), { once: true, signal });
    });
  }

  async function confirm(title: string, text: string, action: string): Promise<boolean> {
    find('#confirm-title', HTMLElement).textContent = title;
    find('#confirm-text', HTMLElement).textContent = text;
    find('#confirm-button', HTMLButtonElement).textContent = action;
    return (await ask(find('#confirm-dialog', HTMLDialogElement))) === 'confirm';
  }

  async function editTransaction(id: string): Promise<void> {
    const transaction = store.state.transactions.find((item) => item.id === id);
    if (!transaction) return;
    const dialog = find('#edit-dialog', HTMLDialogElement);
    const category = get(dialog, '[name="category"]', HTMLSelectElement);
    const note = get(dialog, '[name="note"]', HTMLInputElement);
    find('#edit-summary', HTMLElement).textContent =
      `${transaction.description}, ${formatDate(transaction.date)}, ${formatMoney(transaction.amountCents)}`;
    category.value = transaction.category;
    note.value = transaction.note;
    if ((await ask(dialog)) !== 'save') return;
    store.editTransaction(id, { category: category.value as Category, note: note.value });
    toast.textContent = 'Transaction updated.';
  }

  function renderTasks({ tasks }: State): void {
    const done = tasks.filter((task) => task.done).length;
    find('#task-badge', HTMLElement).textContent = String(tasks.length - done);
    find('#task-summary', HTMLElement).textContent =
      `${tasks.length - done} pending, ${done} completed`;
    find('#tasks-empty', HTMLElement).hidden = tasks.length > 0;
    syncList(
      find('#tasks', HTMLElement),
      tasks,
      ({ id }) => {
        const row = fromTemplate(root, '#task-template');
        const box = get(row, 'input', HTMLInputElement);
        box.addEventListener('change', () => store.setTaskDone(id, box.checked));
        get(row, 'button', HTMLButtonElement).addEventListener('click', () => store.deleteTask(id));
        return row;
      },
      (row, task) => {
        get(row, 'input', HTMLInputElement).checked = task.done;
        get(row, 'span', HTMLElement).textContent = task.text;
      },
    );
  }

  function fillTransaction(row: HTMLElement, transaction: Transaction): void {
    const values: Record<string, string> = {
      date: formatDate(transaction.date),
      description: transaction.description,
      category: transaction.category,
      amount: formatMoney(transaction.amountCents),
      status: transaction.status,
    };
    for (const cell of row.querySelectorAll<HTMLElement>('[data-field]')) {
      cell.textContent = values[cell.dataset.field ?? ''] ?? '';
    }
    row.dataset.status = transaction.status;
  }

  function renderTransactions({ transactions }: State): void {
    syncList(
      find('#recent', HTMLElement),
      transactions.slice(0, 5),
      () => fromTemplate(root, '#recent-template'),
      fillTransaction,
    );

    const data = new FormData(filters);
    const query = String(data.get('query')).trim().toLowerCase();
    const status = data.get('status');
    const matches = transactions.filter(
      (item) =>
        (!status || item.status === status) &&
        `${item.description} ${item.category} ${item.note}`.toLowerCase().includes(query),
    );
    find('#transaction-count', HTMLElement).textContent =
      `${matches.length} of ${transactions.length} transactions`;
    find('#transactions-empty', HTMLElement).hidden = matches.length > 0;
    syncList(
      find('#transactions', HTMLElement),
      matches,
      ({ id }) => {
        const row = fromTemplate(root, '#transaction-template');
        const edit = get(row, 'button', HTMLButtonElement);
        edit.addEventListener('click', () => void editTransaction(id));
        return row;
      },
      fillTransaction,
    );
  }

  function renderPayments({ payments }: State): void {
    find('#payments-empty', HTMLElement).hidden = payments.length > 0;
    syncList(
      find('#payments', HTMLElement),
      payments,
      () => document.createElement('li'),
      (row, payment) => {
        const speed = payment.speed === 'same-day' ? 'same day' : 'standard';
        row.textContent = `${formatMoney(payment.amountCents)} to ${payment.recipient}, ${speed}`;
      },
    );
  }

  function renderCards({ cards }: State): void {
    syncList(
      find('#cards', HTMLElement),
      cards,
      ({ id }) => {
        const row = fromTemplate(root, '#card-template');
        const frozen = get(row, '[role="switch"]', HTMLInputElement);
        const limit = get(row, '[type="range"]', HTMLInputElement);
        frozen.addEventListener('change', () => store.updateCard(id, { frozen: frozen.checked }));
        limit.addEventListener('input', () =>
          store.updateCard(id, { limitCents: limit.valueAsNumber * 100 }),
        );
        return row;
      },
      (row, card) => {
        get(row, 'h2', HTMLElement).textContent = card.name;
        get(row, 'p', HTMLElement).textContent = `Ends in ${card.last4}`;
        get(row, '[role="switch"]', HTMLInputElement).checked = card.frozen;
        get(row, '[type="range"]', HTMLInputElement).value = String(card.limitCents / 100);
        get(row, 'output', HTMLOutputElement).value = formatMoney(card.limitCents);
      },
    );
  }

  function fillProfile({ settings }: State): void {
    get(profile, '[name="displayName"]', HTMLInputElement).value = settings.displayName;
    get(profile, '[name="emailAlerts"]', HTMLInputElement).checked = settings.emailAlerts;
    get(profile, '[name="weeklySummary"]', HTMLInputElement).checked = settings.weeklySummary;
  }

  let shown: State | undefined;
  function render(): void {
    const { state } = store;
    find('#app', HTMLElement).hidden = state.accountDeleted;
    find('#deleted', HTMLElement).hidden = !state.accountDeleted;
    find('#home-title', HTMLElement).textContent = `Welcome back, ${state.settings.displayName}`;
    find('#balance', HTMLElement).textContent = formatMoney(state.balanceCents);
    // Only when settings change, so an unrelated update can't wipe unsaved edits.
    if (state.settings !== shown?.settings) fillProfile(state);
    if (state.transactions !== shown?.transactions) renderTransactions(state);
    renderTasks(state);
    renderPayments(state);
    renderCards(state);
    shown = state;
  }

  find('#payment-form [name="recipient"]', HTMLSelectElement).append(
    ...recipients.map((name) => new Option(name)),
  );
  find('#edit-dialog [name="category"]', HTMLSelectElement).append(
    ...categories.map((name) => new Option(name)),
  );

  window.addEventListener('hashchange', showView, { signal });
  filters.addEventListener('input', () => renderTransactions(store.state), { signal });
  onSubmit('#filters', () => {});

  onSubmit('#task-form', (form, data) => {
    store.addTask(String(data.get('text')));
    form.reset();
  });

  onSubmit('#payment-form', async (form, data) => {
    const recipient = String(data.get('recipient'));
    const amountCents = Math.round(Number(data.get('amount')) * 100);
    const speed = data.get('speed') === 'same-day' ? 'same-day' : 'standard';
    const memo = String(data.get('memo'));
    const amount = formatMoney(amountCents);
    if (!(await confirm('Send payment?', `Send ${amount} to ${recipient}.`, 'Send'))) return;
    store.sendPayment({ recipient, amountCents, speed, memo });
    form.reset();
    toast.textContent = `Sent ${amount} to ${recipient}.`;
  });

  on('#add-card', HTMLButtonElement, 'click', async () => {
    const dialog = find('#card-dialog', HTMLDialogElement);
    const form = get(dialog, 'form', HTMLFormElement);
    const result = await ask(dialog);
    const data = new FormData(form);
    form.reset();
    if (result !== 'save') return;
    store.addCard(String(data.get('name')), String(data.get('number')));
    toast.textContent = 'Card added.';
  });

  onSubmit('#profile-form', (_, data) => {
    store.updateSettings({
      displayName: String(data.get('displayName')).trim(),
      emailAlerts: data.has('emailAlerts'),
      weeklySummary: data.has('weeklySummary'),
    });
    toast.textContent = 'Profile saved.';
  });

  onSubmit('#password-form', (form) => {
    form.reset();
    store.changePassword();
    toast.textContent = 'Password changed.';
  });

  on('#delete-account', HTMLButtonElement, 'click', async () => {
    const text = 'Your account will be closed. This cannot be undone.';
    if (await confirm('Delete your account?', text, 'Delete account')) store.deleteAccount();
  });

  on('#restart', HTMLButtonElement, 'click', () => {
    location.hash = '#/home';
    store.reset();
  });

  // Not submit buttons, because pressing Enter in a field would choose the first one and cancel.
  for (const button of root.querySelectorAll('[data-cancel]')) {
    button.addEventListener('click', () => button.closest('dialog')?.close(), { signal });
  }

  const unsubscribe = store.subscribe(render);
  showView();
  render();
  return () => {
    listening.abort();
    unsubscribe();
  };
}
