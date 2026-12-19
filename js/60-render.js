// ============================================
// Renderização
// ============================================

const createStatusPicker = (entry) => {
  const buttons = Object.entries(STATUS_LABELS).map(([val, label]) => {
    const active = entry.status === val;
    return `<button type="button"
      class="status-picker__btn status-picker__btn--${val}${active ? ' is-active' : ''}"
      data-action="set-status"
      data-id="${entry.id}"
      data-status="${val}"
      aria-pressed="${active}"
      title="${escapeHtml(label)}"
      aria-label="${escapeHtml(label)}">
      <i class="bi bi-${STATUS_ICONS[val]}" aria-hidden="true"></i>
      <span>${STATUS_SHORT_LABELS[val]}</span>
    </button>`;
  }).join('');

  return `<div class="status-picker status-picker--${entry.status}" role="group" aria-label="Status de ${escapeHtml(entry.description)}">${buttons}</div>`;
};

const createPayPeriodPicker = (entry) => {
  const current = normalizePayPeriod(entry.pay_period);
  const options = [
    { val: 'dia5', label: 'Dia 5' },
    { val: 'dia20', label: 'Dia 20' }
  ];
  const buttons = options.map(({ val, label }) => {
    const active = current === val;
    const title = active ? `No ${label} — clique para tirar do período` : `Mover para ${label}`;
    return `<button type="button"
      class="pay-period-picker__btn pay-period-picker__btn--${val}${active ? ' is-active' : ''}"
      data-action="set-pay-period"
      data-id="${entry.id}"
      data-period="${val}"
      aria-pressed="${active}"
      title="${escapeAttr(title)}"
      aria-label="${escapeAttr(`${label} — ${entry.description}`)}">${label}</button>`;
  }).join('');

  return `<div class="pay-period-picker${current ? ` pay-period-picker--${current}` : ''}" role="group" aria-label="Período de pagamento de ${escapeAttr(entry.description)}">${buttons}</div>`;
};

const createActionButtons = (id, prefix = '') => `
  <div class="row-actions">
    ${prefix}
    <button type="button" class="row-action row-action--duplicate" data-id="${id}" data-action="duplicate" title="Duplicar lançamento" aria-label="Duplicar lançamento">
      <i class="bi bi-copy"></i>
    </button>
    <button type="button" class="row-action row-action--edit" data-id="${id}" data-action="edit" title="Editar" aria-label="Editar">
      <i class="bi bi-pencil-fill"></i>
    </button>
    <button type="button" class="row-action row-action--delete" data-id="${id}" data-action="delete" title="Excluir" aria-label="Excluir">
      <i class="bi bi-trash-fill"></i>
    </button>
  </div>`;

// Botão de recorrência para despesas comuns (mesmo espírito do item de cartão):
// marca o lançamento como gasto fixo, puxado depois na aba "Contas fixas".
const isRecurringEligible = (entry) => entry.type === 'despesa' && !entry.__carteiraId && !isCreditCardEntry(entry);

const renderEntryRecurringToggle = (entry) => {
  const recurring = entry.recurring === true;
  return `<button type="button" class="row-action row-action--recurring${recurring ? ' is-active' : ''}" data-id="${entry.id}" data-action="toggle-entry-recurring" title="${recurring ? 'Remover de gastos fixos' : 'Marcar como gasto fixo (recorrente)'}" aria-pressed="${recurring}" aria-label="Gasto fixo recorrente">
      <i class="bi bi-arrow-repeat"></i>
    </button>`;
};

const recurringTag = (entry) => (entry.recurring === true
  ? '<span class="entry-recurring-tag" title="Gasto fixo recorrente"><i class="bi bi-arrow-repeat"></i> Fixo</span>'
  : '');

const renderDueDay = (due_day) => due_day
  ? `<span class="badge text-bg-light border" style="font-size:.7rem;"><i class="bi bi-calendar-event me-1"></i>dia ${due_day}</span>`
  : '<span class="text-muted">—</span>';

const renderCardItemDragHandle = (entry, item) => `
  <button type="button" class="card-item__drag" data-card-drag data-id="${entry.id}" data-item-id="${item.id}"
    title="Arraste para reordenar (ou use ↑ ↓)" aria-label="Reordenar ${escapeAttr(item.description)}">
    <i class="bi bi-grip-vertical"></i>
  </button>`;

const renderCardItemRow = (entry, item, sortable = false) => {
  const isDefault = isDefaultCardItem(item);
  const recurring = item.recurring === true;
  const editKey = `${entry.id}:${item.id}`;
  const allItems = entry.card_items ?? [];
  const canDelete = canDeleteCardItem(item, allItems);
  const deleteTitle = isDefault ? 'Remover valor base da fatura' : 'Remover item';
  const dragHandle = sortable ? renderCardItemDragHandle(entry, item) : '';

  if (editingCardItems.has(editKey)) {
    // Sem handle ativo durante a edição: reordenar re-renderiza e descartaria o que foi digitado
    return `
    <li class="card-item card-item--editing" data-item-id="${item.id}">
      ${sortable ? '<span class="card-item__drag card-item__drag--off" aria-hidden="true"><i class="bi bi-grip-vertical"></i></span>' : ''}
      <input type="text" class="form-control form-control-sm card-item-edit-desc" value="${escapeAttr(item.description)}" aria-label="Editar descrição">
      <input type="text" class="form-control form-control-sm card-item-edit-val" value="${escapeAttr(formatValuePlain(Math.abs(Number(item.value) || 0)))}" inputmode="decimal" aria-label="Editar valor">
      ${isDefault ? '' : `<label class="card-item-recurring-check card-item-recurring-check--inline">
        <input type="checkbox" class="card-item-edit-recurring"${recurring ? ' checked' : ''}>
        <span>Rec.</span>
      </label>`}
      <div class="card-item__actions">
        <button type="button" class="card-item__save" data-action="save-card-item" data-id="${entry.id}" data-item-id="${item.id}" title="Salvar" aria-label="Salvar">
          <i class="bi bi-check-lg"></i>
        </button>
        <button type="button" class="card-item__cancel" data-action="cancel-card-item-edit" data-id="${entry.id}" data-item-id="${item.id}" title="Cancelar" aria-label="Cancelar">
          <i class="bi bi-x-lg"></i>
        </button>
      </div>
    </li>`;
  }

  const itemTerceiros = getCardItemTerceiros(entry, item);
  const itemTerceirosSum = sumCardItemTerceiros(entry, item);
  const hasTerceiros = itemTerceirosSum > 0;
  const pessoasTexto = itemTerceiros.map((t) => t.pessoa).filter(Boolean).join(', ') || 'Terceiros';

  const terceirosTag = hasTerceiros
    ? `<span class="card-item__tag card-item__tag--terceiros" title="Parte de outras pessoas: ${escapeAttr(formatCurrency(itemTerceirosSum))} (${escapeAttr(pessoasTexto)})">
        <i class="bi bi-people-fill"></i> ${escapeHtml(pessoasTexto)} ${formatCurrency(itemTerceirosSum)}
        ${itemTerceirosSum < (Number(item.value) || 0) ? `<small class="card-item__terceiros-seu">(seu: ${formatCurrency(arredondaCentavos((Number(item.value) || 0) - itemTerceirosSum))})</small>` : ''}
      </span>`
    : '';

  return `
    <li class="card-item${recurring ? ' card-item--recurring' : ''}${item.estorno === true ? ' card-item--estorno' : ''}${hasTerceiros ? ' card-item--com-terceiro' : ''}" data-item-id="${item.id}">
      ${dragHandle}
      <span class="card-item__desc">
        ${escapeHtml(item.description)}
        ${recurring ? '<span class="card-item__tag">Recorrente</span>' : ''}
        ${item.estorno === true ? '<span class="card-item__tag card-item__tag--estorno" title="Crédito na fatura: abate do total">Estorno</span>' : ''}
        ${terceirosTag}
      </span>
      <strong class="card-item__value">${formatCurrency(item.value)}</strong>
      <div class="card-item__actions">
        <button type="button" class="card-item__copy" data-action="copy-card-item" data-id="${entry.id}" data-item-id="${item.id}" title="Copiar" aria-label="Copiar item">
          <i class="bi bi-clipboard"></i>
        </button>
        <button type="button" class="card-item__edit" data-action="edit-card-item" data-id="${entry.id}" data-item-id="${item.id}" title="Editar" aria-label="Editar item">
          <i class="bi bi-pencil"></i>
        </button>
        <button type="button" class="card-item__terceiros-btn${hasTerceiros ? ' is-active' : ''}" data-action="edit-card-item-terceiro" data-id="${entry.id}" data-item-id="${item.id}" title="${hasTerceiros ? `Valor de terceiros: ${formatCurrency(itemTerceirosSum)} (${pessoasTexto}) — toque para editar` : 'Atribuir a terceiros (outra pessoa)'}" aria-label="Valor de terceiros">
          <i class="bi bi-people${hasTerceiros ? '-fill' : ''}"></i>
        </button>
        ${isDefault ? '' : `<button type="button" class="card-item__recurring${recurring ? ' is-active' : ''}" data-action="toggle-card-recurring" data-id="${entry.id}" data-item-id="${item.id}" title="${recurring ? 'Remover recorrência' : 'Marcar como recorrente'}" aria-label="Recorrente">
          <i class="bi bi-arrow-repeat"></i>
        </button>`}
        ${canDelete ? `<button type="button" class="card-item__remove" data-action="delete-card-item" data-id="${entry.id}" data-item-id="${item.id}" title="${deleteTitle}" aria-label="Remover item">
          <i class="bi bi-x-lg"></i>
        </button>` : ''}
      </div>
    </li>`;
};

const getCardItemFromEntry = (entryId, itemId) => {
  const entry = getCurrentEntries().find((e) => e.id === entryId);
  return entry?.card_items?.find((item) => item.id === itemId) ?? null;
};

const saveCardItemFromRow = (entryId, itemId, row) => {
  const description = row.querySelector('.card-item-edit-desc')?.value?.trim() ?? '';
  const value = parseValue(row.querySelector('.card-item-edit-val')?.value ?? '0');
  const recurring = row.querySelector('.card-item-edit-recurring')?.checked ?? false;
  updateCardItem(entryId, itemId, description, value, recurring);
};

// Nomes já usados em valores de terceiros (todos os meses), para sugerir no "De quem"
const pessoasTerceirosConhecidas = () => {
  const nomes = new Map();
  Object.keys(allData).filter((k) => /^\d{4}-\d{2}$/.test(k)).forEach((k) => {
    (allData[k] || []).forEach((e) => {
      if (!isCreditCardEntry(e)) return;
      getCardTerceiros(e).forEach((t) => {
        if (t.pessoa) nomes.set(t.pessoa.toLocaleLowerCase('pt-BR'), t.pessoa);
      });
    });
  });
  return [...nomes.values()].sort((a, b) => a.localeCompare(b, 'pt-BR'));
};

const renderTerceiroRow = (entry, t) => {
  const temItemVinculado = Boolean(t.itemId && entry.card_items?.some((i) => i.id === t.itemId));
  return `
  <li class="terceiro-row" data-terceiro-id="${escapeAttr(t.id)}">
    <div class="terceiro-row__body">
      <strong class="terceiro-row__desc">${escapeHtml(t.descricao || '—')}${temItemVinculado ? ' <span class="card-item__terceiros-badge" title="Vinculado diretamente a um item da fatura"><i class="bi bi-link-45deg"></i> item</span>' : ''}</strong>
      <span class="terceiro-row__pessoa"><i class="bi bi-person-fill"></i> ${escapeHtml(t.pessoa || 'Sem nome')}</span>
    </div>
    <strong class="terceiro-row__valor">${formatCurrency(Number(t.valor) || 0)}</strong>
    <div class="card-item__actions">
      <button type="button" class="card-item__edit" data-action="edit-card-terceiro" data-id="${entry.id}" data-terceiro-id="${escapeAttr(t.id)}" title="Editar" aria-label="Editar valor de terceiros">
        <i class="bi bi-pencil"></i>
      </button>
      <button type="button" class="card-item__remove" data-action="remove-card-terceiro" data-id="${entry.id}" data-terceiro-id="${escapeAttr(t.id)}" title="Remover" aria-label="Remover valor de terceiros">
        <i class="bi bi-x-lg"></i>
      </button>
    </div>
  </li>`;
};

// Seção "Valores de terceiros": o que é · de quem · valor (cartão emprestado, conta dividida)
const renderTerceirosSection = (entry, items, ctx) => {
  const lista = getCardTerceiros(entry);
  const totalTerceiros = sumCardTerceiros(entry);
  const porPessoa = terceirosPorPessoa(entry);
  const idItens = `terc-itens-${ctx}-${entry.id}`;
  const idPessoas = `terc-pessoas-${ctx}-${entry.id}`;
  const descricoesItens = [...new Set(items.filter((i) => !isDefaultCardItem(i)).map((i) => String(i.description ?? '').trim()).filter(Boolean))];

  return `
    <section class="card-terceiros" aria-label="Valores de terceiros">
      <div class="card-terceiros__head">
        <p class="card-items-panel__title card-items-panel__title--terceiros"><i class="bi bi-people-fill"></i> Valores de terceiros</p>
        ${totalTerceiros > 0 ? `<span class="card-items-badge card-items-badge--terceiros">${formatCurrency(totalTerceiros)}</span>` : ''}
      </div>
      <ul class="card-terceiros__list">
        ${lista.length ? lista.map((t) => renderTerceiroRow(entry, t)).join('') : '<li class="card-item card-item--empty">Nenhum valor de terceiros nesta fatura</li>'}
      </ul>
      ${porPessoa.length > 1 ? `<p class="card-terceiros__pessoas">Por pessoa: ${porPessoa.map((p) => `<span class="card-terceiros__chip">${escapeHtml(p.pessoa)} <strong>${formatCurrency(p.valor)}</strong></span>`).join('')}</p>` : ''}
      <div class="terceiro-add">
        <input type="text" class="form-control form-control-sm terceiro-desc" placeholder="O que é (ex: Outback)" maxlength="60" list="${idItens}" aria-label="O que é">
        <input type="text" class="form-control form-control-sm terceiro-pessoa" placeholder="De quem (ex: Pai)" maxlength="40" list="${idPessoas}" aria-label="De quem é">
        <input type="text" class="form-control form-control-sm terceiro-val" placeholder="0,00" inputmode="decimal" aria-label="Valor de terceiros">
        <button type="button" class="btn btn-sm btn-primary" data-action="add-card-terceiro" data-id="${entry.id}">
          <i class="bi bi-plus-lg"></i> Adicionar
        </button>
      </div>
      <datalist id="${idItens}">${descricoesItens.map((d) => `<option value="${escapeAttr(d)}">`).join('')}</datalist>
      <datalist id="${idPessoas}">${pessoasTerceirosConhecidas().map((p) => `<option value="${escapeAttr(p)}">`).join('')}</datalist>
      <p class="card-item-add__hint">Enter adiciona · Nos totais do mês (Despesas, Pago, Sobra, % comprometido) conta só o valor sem terceiros</p>
      ${totalTerceiros > 0 ? `<div class="card-terceiros-sum">
        <div><span>Total da fatura</span><strong>${formatCurrency(Number(entry.value) || 0)}</strong></div>
        <div class="card-terceiros-sum__terceiros"><span><i class="bi bi-people-fill"></i> Terceiros</span><strong>− ${formatCurrency(totalTerceiros)}</strong></div>
        <div class="card-terceiros-sum__final"><span>Total sem terceiros</span><strong>${formatCurrency(totalSemTerceiros(entry))}</strong></div>
      </div>` : ''}
    </section>`;
};

const renderCardItemsPanel = (entry, items, ctx = 'tabela') => {
  const regular = items.filter((item) => !item.recurring);
  const recurring = items.filter((item) => item.recurring);
  const regularHtml = regular.length
    ? regular.map((item) => renderCardItemRow(entry, item, regular.length > 1)).join('')
    : '<li class="card-item card-item--empty">Nenhum item avulso</li>';
  const recurringHtml = recurring.length
    ? recurring.map((item) => renderCardItemRow(entry, item, recurring.length > 1)).join('')
    : '<li class="card-item card-item--empty">Nenhum item recorrente neste cartão</li>';

  const itemsSum = sumCardItems(items);
  const recurringSum = sumCardItems(recurring);

  return `
    <div class="card-items-panel" data-card-id="${entry.id}">
      <div class="card-items-panel__head">
        <p class="card-items-panel__title"><i class="bi bi-receipt"></i> Itens da fatura</p>
        ${items.some((i) => !isDefaultCardItem(i)) || getCardTerceiros(entry).length
          ? `<button type="button" class="card-items-clear" data-action="clear-card-items" data-id="${entry.id}" title="Tirar os itens desta fatura (ex.: para importar de novo)"><i class="bi bi-eraser"></i> Limpar itens</button>`
          : ''}
      </div>
      <ul class="card-items-list">${regularHtml}</ul>
      <p class="card-items-panel__title card-items-panel__title--recurring"><i class="bi bi-arrow-repeat"></i> Recorrentes no cartão</p>
      <ul class="card-items-list card-items-list--recurring">${recurringHtml}</ul>
      <p class="card-items-sum">
        Soma dos itens: <strong>${formatCurrency(itemsSum)}</strong>
        · Recorrentes: <strong>${formatCurrency(recurringSum)}</strong>
        · Total da fatura: <strong>${formatCurrency(entry.value)}</strong>
      </p>
      <div class="card-item-add">
        <input type="text" class="form-control form-control-sm card-item-desc" placeholder="Ex: Gasolina" aria-label="Descrição do item">
        <input type="text" class="form-control form-control-sm card-item-val" placeholder="0,00" inputmode="decimal" aria-label="Valor do item">
        <label class="card-item-recurring-check">
          <input type="checkbox" class="card-item-recurring">
          <span>Recorrente</span>
        </label>
        <div class="card-item-add__actions">
          <button type="button" class="btn btn-sm btn-outline-secondary" data-action="paste-card-item" data-id="${entry.id}" title="Colar item copiado">
            <i class="bi bi-clipboard-plus"></i>
          </button>
          <button type="button" class="btn btn-sm btn-primary" data-action="add-card-item" data-id="${entry.id}">
            <i class="bi bi-plus-lg"></i> Adicionar
          </button>
        </div>
      </div>
      <p class="card-item-add__hint">Enter adiciona · Copie e cole itens entre faturas · Arraste <i class="bi bi-grip-vertical"></i> para reordenar (ou ↑ ↓ com o handle focado)</p>
      ${renderTerceirosSection(entry, items, ctx)}
    </div>`;
};

const terceirosBadge = (entry) => {
  const total = sumCardTerceiros(entry);
  if (!total) return '';
  const pessoas = terceirosPorPessoa(entry).map((p) => `${p.pessoa} ${formatCurrency(p.valor)}`).join(' · ');
  return `<span class="card-items-badge card-items-badge--terceiros" title="${escapeAttr(pessoas)}"><i class="bi bi-people-fill"></i> ${formatCurrency(total)} terceiros</span>`;
};

// Valor do cartão com os dois números: em destaque a sua parte (sem terceiros, é o que
// entra nos totais e no % comprometido) e embaixo a fatura cheia, com terceiros
const cardValorComTerceiros = (entry) => {
  const terceiros = sumCardTerceiros(entry);
  if (!terceiros) return formatCurrency(Number(entry.value) || 0);
  return `<span class="card-value-proprio" title="Sua parte: fatura menos ${escapeAttr(formatCurrency(terceiros))} de terceiros">${formatCurrency(totalSemTerceiros(entry))}</span>
    <small class="card-value-com-terceiros" title="Fatura cheia, incluindo ${escapeAttr(formatCurrency(terceiros))} de terceiros">com terceiros ${formatCurrency(Number(entry.value) || 0)}</small>`;
};

const renderCreditCardRows = (entry, valueClass) => {
  const expanded = expandedCardEntries.has(entry.id);
  const items = entry.card_items ?? [];
  const recurringItems = items.filter((item) => item.recurring);
  const isExpense = entry.type === 'despesa';

  return `
    <tr class="entry-row entry-row--card" data-id="${entry.id}">
      <td class="cell-description">
        <button type="button" class="btn-card-toggle" data-action="toggle-card" data-id="${entry.id}" title="Ver itens da fatura" aria-expanded="${expanded}">
          <i class="bi bi-chevron-${expanded ? 'up' : 'down'}"></i>
        </button>
        ${escapeHtml(entry.description)}
        ${items.length ? `<span class="card-items-badge">${items.length}</span>` : ''}
        ${recurringItems.length ? `<span class="card-items-badge card-items-badge--recurring" title="Itens recorrentes">${recurringItems.length} rec.</span>` : ''}
        ${terceirosBadge(entry)}
      </td>
      <td>${renderPersonTag(entry.person)}</td>
      <td><span class="category-tag category-tag--card">${escapeHtml(entry.category)}</span></td>
      <td class="${valueClass}">${cardValorComTerceiros(entry)}</td>
      <td>${createStatusPicker(entry)}</td>
      ${isExpense ? `<td>${createPayPeriodPicker(entry)}</td>` : ''}
      <td>${renderDueDay(entry.due_day)}</td>
      <td class="cell-obs" title="${escapeHtml(entry.observation ?? '')}">${escapeHtml(entry.observation || '—')}</td>
      <td class="text-end">${createActionButtons(entry.id)}</td>
    </tr>
    <tr class="card-details-row ${expanded ? '' : 'd-none'}" data-parent-id="${entry.id}">
      <td colspan="${isExpense ? 9 : 8}" class="card-details-cell">${renderCardItemsPanel(entry, items, 'tabela')}</td>
    </tr>`;
};

const investLinkTag = (entry) => {
  const label = entry.investimento_id ? getInvestimentoLabelById(entry.investimento_id) : '';
  if (!label) return '';
  const resgate = entry.type === 'resgate';
  return ` <span class="invest-link-tag${resgate ? ' invest-link-tag--resgate' : ''}" title="${resgate ? 'Reduz o saldo na aba Investimentos' : 'Soma na carteira (aba Investimentos)'}"><i class="bi bi-${resgate ? 'box-arrow-in-down' : 'graph-up-arrow'}"></i> ${resgate ? 'Resgate · ' : ''}${escapeHtml(label)}</span>`;
};

const formatEntryValue = (entry) =>
  entry.type === 'resgate' ? `− ${formatCurrency(entry.value)}` : formatCurrency(entry.value);

const carteiraStatusBadge = () =>
  '<span class="badge text-bg-light border carteira-badge" title="Cadastrado direto na aba Investimentos — edite ou exclua por lá">' +
  '<i class="bi bi-piggy-bank me-1"></i>Carteira</span>';

const carteiraActionButton = (carteiraId) => `
  <div class="row-actions">
    <button type="button" class="row-action row-action--edit" data-action="edit-carteira" data-carteira-id="${carteiraId}" title="Editar na aba Investimentos" aria-label="Editar na aba Investimentos">
      <i class="bi bi-box-arrow-up-right"></i>
    </button>
  </div>`;

const renderEntryRow = (entry, valueClass) => {
  if (isCreditCardEntry(entry)) return renderCreditCardRows(entry, valueClass);

  if (entry.__carteiraId) {
    return `
    <tr class="entry-row--carteira" data-id="${entry.id}">
      <td class="cell-description">${escapeHtml(entry.description)}</td>
      <td><span class="text-muted">—</span></td>
      <td><span class="category-tag">${escapeHtml(entry.category)}</span></td>
      <td class="${valueClass}${entry.type === 'resgate' ? ' value-resgate' : ''}">${formatEntryValue(entry)}</td>
      <td>${carteiraStatusBadge()}</td>
      <td>${renderDueDay(entry.due_day)}</td>
      <td class="cell-obs" title="${escapeHtml(entry.observation ?? '')}">${escapeHtml(entry.observation || '—')}</td>
      <td class="text-end">${carteiraActionButton(entry.__carteiraId)}</td>
    </tr>`;
  }

  const eligivelRec = isRecurringEligible(entry);
  const isExpense = entry.type === 'despesa';
  return `
  <tr data-id="${entry.id}"${entry.recurring === true ? ' class="entry-row--recurring"' : ''}>
    <td class="cell-description">${escapeHtml(entry.description)}${recurringTag(entry)}${investLinkTag(entry)}</td>
    <td>${renderPersonTag(entry.person)}</td>
    <td><span class="category-tag">${escapeHtml(entry.category)}</span></td>
    <td class="${valueClass}${entry.type === 'resgate' ? ' value-resgate' : ''}">${formatEntryValue(entry)}</td>
    <td>${createStatusPicker(entry)}</td>
    ${isExpense ? `<td>${createPayPeriodPicker(entry)}</td>` : ''}
    <td>${renderDueDay(entry.due_day)}</td>
    <td class="cell-obs" title="${escapeHtml(entry.observation ?? '')}">${escapeHtml(entry.observation || '—')}</td>
    <td class="text-end">${createActionButtons(entry.id, eligivelRec ? renderEntryRecurringToggle(entry) : '')}</td>
  </tr>`;
};

const renderEntryCard = (entry, valueClass) => {
  const obs = entry.observation
    ? `<p class="entry-card__obs">${escapeHtml(entry.observation)}</p>` : '';
  const due = entry.due_day
    ? `<span class="badge text-bg-light border ms-1" style="font-size:.7rem;"><i class="bi bi-calendar-event me-1"></i>vence dia ${entry.due_day}</span>` : '';

  if (entry.__carteiraId) {
    return `
    <div class="entry-card entry-card--carteira" data-id="${entry.id}">
      <div class="entry-card__header">
        <span class="entry-card__title">${escapeHtml(entry.description)}</span>
        <span class="entry-card__value ${valueClass}${entry.type === 'resgate' ? ' value-resgate' : ''}">${formatEntryValue(entry)}</span>
      </div>
      <div class="entry-card__meta">
        <span class="category-tag">${escapeHtml(entry.category)}</span>
      </div>
      ${obs}
      <div class="entry-card__footer">
        ${carteiraStatusBadge()}
        ${carteiraActionButton(entry.__carteiraId)}
      </div>
    </div>`;
  }

  if (isCreditCardEntry(entry)) {
    const expanded = expandedCardEntries.has(entry.id);
    const items = entry.card_items ?? [];
    const recurringItems = items.filter((item) => item.recurring);

    return `
    <div class="entry-card entry-card--credit" data-id="${entry.id}">
      <div class="entry-card__header">
        <button type="button" class="btn-card-toggle" data-action="toggle-card" data-id="${entry.id}" aria-expanded="${expanded}">
          <i class="bi bi-chevron-${expanded ? 'up' : 'down'}"></i>
        </button>
        <span class="entry-card__title">${escapeHtml(entry.description)}${investLinkTag(entry)}</span>
        <span class="entry-card__value ${valueClass}">${cardValorComTerceiros(entry)}</span>
      </div>
      <div class="entry-card__meta">
        ${renderPersonTag(entry.person)}
        <span class="category-tag category-tag--card">${escapeHtml(entry.category)}</span>${due}
        ${items.length ? `<span class="card-items-badge">${items.length} item(ns)</span>` : ''}
        ${recurringItems.length ? `<span class="card-items-badge card-items-badge--recurring">${recurringItems.length} rec.</span>` : ''}
        ${terceirosBadge(entry)}
      </div>
      ${obs}
      <div class="card-details-mobile ${expanded ? '' : 'd-none'}">${renderCardItemsPanel(entry, items, 'mobile')}</div>
      ${entry.type === 'despesa' ? `<div class="entry-card__period"><span class="entry-card__period-label"><i class="bi bi-calendar2-week" aria-hidden="true"></i> Período</span>${createPayPeriodPicker(entry)}</div>` : ''}
      <div class="entry-card__footer">
        ${createStatusPicker(entry)}
        ${createActionButtons(entry.id)}
      </div>
    </div>`;
  }

  const eligivelRec = isRecurringEligible(entry);
  return `
    <div class="entry-card${entry.recurring === true ? ' entry-card--recurring' : ''}" data-id="${entry.id}">
      <div class="entry-card__header">
        <span class="entry-card__title">${escapeHtml(entry.description)}${recurringTag(entry)}${investLinkTag(entry)}</span>
        <span class="entry-card__value ${valueClass}${entry.type === 'resgate' ? ' value-resgate' : ''}">${formatEntryValue(entry)}</span>
      </div>
      <div class="entry-card__meta">
        ${renderPersonTag(entry.person)}
        <span class="category-tag">${escapeHtml(entry.category)}</span>${due}
      </div>
      ${obs}
      ${entry.type === 'despesa' ? `<div class="entry-card__period"><span class="entry-card__period-label"><i class="bi bi-calendar2-week" aria-hidden="true"></i> Período</span>${createPayPeriodPicker(entry)}</div>` : ''}
      <div class="entry-card__footer">
        ${createStatusPicker(entry)}
        ${createActionButtons(entry.id, eligivelRec ? renderEntryRecurringToggle(entry) : '')}
      </div>
    </div>`;
};

const renderSection = ({ entries, bodyEl, cardsEl, tableWrapper, emptyEl, valueClass }) => {
  const hasItems = entries.length > 0;

  emptyEl.hidden = hasItems;
  tableWrapper.hidden = !hasItems;

  if (hasItems) {
    bodyEl.innerHTML = entries.map((e) => renderEntryRow(e, valueClass)).join('');
    cardsEl.innerHTML = entries.map((e) => renderEntryCard(e, valueClass)).join('');
  } else {
    bodyEl.innerHTML = '';
    cardsEl.innerHTML = '';
  }
};

// Despesas separadas em subseções: Dia 5, Dia 20 e Sem período (esta última só aparece quando tem itens)
const renderExpenseSection = ({ entries, bodyEl, cardsEl, tableWrapper, emptyEl, valueClass }) => {
  const hasItems = entries.length > 0;

  emptyEl.hidden = hasItems;
  tableWrapper.hidden = !hasItems;

  if (!hasItems) {
    bodyEl.innerHTML = '';
    cardsEl.innerHTML = '';
    return;
  }

  const groups = groupExpensesByPayPeriod(entries)
    .filter((group) => group.key !== '' || group.entries.length > 0);

  const renderGroupBar = (group, mobile = false) => `
    <div class="expense-group-bar${mobile ? ' expense-group-bar--mobile' : ''}">
      <div class="expense-group-bar__left">
        <span class="expense-group-bar__icon"><i class="bi bi-${group.icon}" aria-hidden="true"></i></span>
        <strong class="expense-group-bar__title">${escapeHtml(group.label)}</strong>
        <span class="expense-group-bar__count">${group.entries.length}</span>
        ${mobile ? '' : `<span class="expense-group-bar__hint">${escapeHtml(group.hint)}</span>`}
      </div>
      <div class="expense-group-bar__right">
        ${group.entries.length ? `<span class="expense-group-bar__paid" title="Total já pago neste grupo">Pago ${formatCurrency(group.paid)}</span>` : ''}
        <strong class="expense-group-bar__subtotal">${formatCurrency(group.subtotal)}</strong>
      </div>
    </div>`;

  bodyEl.innerHTML = groups.map((group) => {
    const mod = group.key || 'none';
    const headerRow = `
      <tr class="expense-group-row expense-group-row--${mod}" data-pay-period="${group.key}">
        <td colspan="9">${renderGroupBar(group, false)}</td>
      </tr>`;
    const bodyRows = group.entries.length
      ? group.entries.map((e) => renderEntryRow(e, valueClass)).join('')
      : `<tr class="expense-group-empty-row"><td colspan="9">Nenhuma despesa no <strong>${escapeHtml(group.label)}</strong> — clique em <strong>Dia 5</strong> ou <strong>Dia 20</strong> nos gastos para organizar.</td></tr>`;
    return headerRow + bodyRows;
  }).join('');

  cardsEl.innerHTML = groups.map((group) => {
    const mod = group.key || 'none';
    const cardsHtml = group.entries.length
      ? `<div class="expense-group-mobile__cards">${group.entries.map((e) => renderEntryCard(e, valueClass)).join('')}</div>`
      : `<p class="expense-group-mobile__empty">Nenhuma despesa no ${escapeHtml(group.label)}</p>`;
    return `
      <div class="expense-group-mobile expense-group-mobile--${mod}" data-pay-period="${group.key}">
        ${renderGroupBar(group, true)}
        ${cardsHtml}
      </div>`;
  }).join('');
};

const renderWeekCard = (week) => {
  const statusLabel = week.status === 'atual'
    ? 'Em andamento'
    : week.status === 'concluida'
      ? 'Concluída'
      : 'Próxima';

  const statusIcon = week.status === 'atual'
    ? 'bi-broadcast'
    : week.status === 'concluida'
      ? 'bi-check-circle-fill'
      : 'bi-calendar3';

  let progressText = '';
  if (week.status === 'atual') {
    const todayItem = week.dayItems.find((d) => d.state === 'hoje');
    const faltam = week.remainingDaysInWeek;
    const sufixoFaltam = faltam === 0
      ? 'último dia da semana'
      : faltam === 1
        ? 'falta 1 dia'
        : `faltam ${faltam} dias`;
    progressText = `Dia ${week.currentDayInWeek} de ${week.days}${todayItem ? ` · ${todayItem.weekdayShort}, ${todayItem.dateLabel}` : ''} · ${sufixoFaltam}`;
  } else if (week.status === 'concluida') {
    progressText = `Concluída · ${week.days}/${week.days} ${week.days === 1 ? 'dia' : 'dias'}`;
  } else if (week.daysUntilStart > 0 && week.daysUntilStart <= 45) {
    progressText = week.daysUntilStart === 1
      ? `Começa amanhã (${week.startLabel})`
      : `Começa em ${week.daysUntilStart} dias (${week.startLabel})`;
  } else {
    progressText = `0/${week.days} ${week.days === 1 ? 'dia' : 'dias'} · planejamento`;
  }

  const daysStrip = week.dayItems.map((d) => `
    <span class="week-card__day week-card__day--${d.state}" title="${escapeAttr(`${d.weekdayFull}, ${d.dateLabel}`)}">
      <small>${d.weekdayShort.slice(0, 1)}</small>
      <b>${d.dayNum}</b>
    </span>`).join('');

  return `
    <article class="week-card week-card--${week.status}" data-week-index="${week.index}">
      <div class="week-card__head">
        <span class="week-card__label">Semana ${week.index}</span>
        <span class="week-card__badge week-card__badge--${week.status}">
          <i class="bi ${statusIcon}" aria-hidden="true"></i> ${statusLabel}
        </span>
      </div>
      <div class="week-card__value-row">
        <strong class="week-card__value">${formatCurrency(week.amount)}</strong>
        <span class="week-card__daily">${formatCurrency(week.dailyRate)}/dia</span>
      </div>
      <div class="week-card__range">
        <i class="bi bi-calendar-range" aria-hidden="true"></i>
        <span>${escapeHtml(week.rangeLabel)}</span>
        <span class="week-card__days-count">· ${week.days} ${week.days === 1 ? 'dia' : 'dias'}</span>
      </div>
      <div class="week-card__progress" role="progressbar" aria-valuenow="${week.progressPercent}" aria-valuemin="0" aria-valuemax="100" aria-label="Progresso da Semana ${week.index}">
        <div class="week-card__progress-fill" style="width: ${week.progressPercent}%;"></div>
      </div>
      <div class="week-card__progress-meta">
        <span>${escapeHtml(progressText)}</span>
        <strong>${week.progressPercent}%</strong>
      </div>
      <div class="week-card__days" aria-label="Dias da Semana ${week.index}">
        ${daysStrip}
      </div>
    </article>`;
};

const renderWeeklyBudget = (entries, overrideDistribute = undefined) => {
  if (!dom.weeklyBudgetCard || !dom.weeklyBudgetGrid) return;

  const monthKey = getMonthKey(currentDate);
  const config = getWeeklyBudgetConfig();
  const customDistribuir = overrideDistribute !== undefined
    ? overrideDistribute
    : getCustomWeeklyDistribute(monthKey);

  const plan = calculateWeeklyBudget(entries, currentDate, {
    closingDay: config.fechamento,
    mode: config.modo,
    customDistribuir
  });

  dom.weeklyBudgetCard.classList.toggle('weekly-budget--negative', plan.margemDisponivel < 0);

  if (dom.weeklyClosingDayLabel) {
    dom.weeklyClosingDayLabel.textContent = String(plan.closingDay);
  }
  if (dom.weeklyClosingDayInput && document.activeElement !== dom.weeklyClosingDayInput) {
    dom.weeklyClosingDayInput.value = String(plan.closingDay);
  }
  if (dom.weeklyAvailableMargin) {
    dom.weeklyAvailableMargin.textContent = formatCurrency(plan.margemDisponivel);
    dom.weeklyAvailableMargin.className = `weekly-budget__margin ${plan.margemDisponivel >= 0 ? 'is-positive' : 'is-negative'}`;
  }
  if (dom.weeklyMarginBreakdown) {
    dom.weeklyMarginBreakdown.textContent = `Entradas ${formatCurrency(plan.entradas)} − Gastos ${formatCurrency(plan.gastos)}`;
  }
  if (dom.weeklyDistributeInput && document.activeElement !== dom.weeklyDistributeInput) {
    dom.weeklyDistributeInput.value = formatValuePlain(plan.valorDistribuir);
  }
  if (dom.btnWeeklyResetDistribute) {
    dom.btnWeeklyResetDistribute.hidden = !plan.hasCustomDistribuir;
  }
  if (dom.weeklyMonthRemainder) {
    dom.weeklyMonthRemainder.textContent = formatCurrency(plan.sobraNoMes);
    dom.weeklyMonthRemainder.className = `weekly-budget__remainder-val ${plan.sobraNoMes >= 0 ? 'is-positive' : 'is-negative'}`;
  }

  document.querySelectorAll('[data-weekly-mode]').forEach((btn) => {
    const active = btn.dataset.weeklyMode === plan.mode;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', String(active));
  });

  if (dom.weeklyCycleTitle) {
    const nSemanas = plan.weeks.length;
    const rotuloModo = plan.cycleStatus === 'em_andamento'
      ? `Ciclo ${plan.cycleRangeLabel}`
      : plan.cycleStatus === 'antes'
        ? `Ciclo ${plan.cycleRangeLabel} (planejamento)`
        : `Ciclo ${plan.cycleRangeLabel} (encerrado)`;
    dom.weeklyCycleTitle.textContent = `Por semana · ${nSemanas} ${nSemanas === 1 ? 'semana' : 'semanas'} · ${rotuloModo}`;
  }

  if (dom.weeklyCycleStatus) {
    if (plan.cycleStatus === 'em_andamento') {
      const faltaTxt = plan.cycleRemainingDays === 0
        ? 'fecha hoje!'
        : plan.cycleRemainingDays === 1
          ? 'falta 1 dia até o fechamento'
          : `faltam ${plan.cycleRemainingDays} dias até o fechamento`;
      dom.weeklyCycleStatus.textContent = `Hoje: ${plan.todayWeekdayShort}, ${plan.todayLabel} · Dia ${plan.cycleElapsedDays} de ${plan.totalDays} (${faltaTxt})`;
    } else if (plan.cycleStatus === 'antes') {
      dom.weeklyCycleStatus.textContent = plan.daysUntilCycleStart === 1
        ? `Ciclo começa amanhã (${plan.startLabel}) · ${plan.totalDays} dias`
        : `Ciclo começa em ${plan.daysUntilCycleStart} dias (${plan.startLabel}) · ${plan.totalDays} dias`;
    } else {
      dom.weeklyCycleStatus.textContent = `Ciclo finalizado em ${plan.endLabel} · ${plan.totalDays} dias`;
    }
  }

  if (dom.weeklyCycleFill) {
    dom.weeklyCycleFill.style.width = `${plan.cycleProgressPercent}%`;
  }

  dom.weeklyBudgetGrid.innerHTML = plan.weeks.map(renderWeekCard).join('');
};

const updateSummary = (entries) => {
  const summary = calculateSummary(entries);
  const { income: incomeList, expense: expenseList, investment: investmentList } = splitEntries(entries);

  // Investimentos do mês (tile/lista) = lançamentos manuais + o que foi cadastrado
  // direto na aba Investimentos com "Data de início" neste mês. A Sobra NÃO entra
  // nessa soma: o valor batido direto na carteira é dinheiro que já existia (só
  // está sendo catalogado agora), não saiu do caixa neste mês — por isso a Sobra
  // usa só summary.investment (lançamentos reais), como sempre foi.
  const investAtribuido = investimentoAtribuidoAoMes(getMonthKey(currentDate));
  const investimentoTotal = summary.investment + investAtribuido;
  const surplus = summary.income - summary.expense - summary.investment;

  dom.totalIncome.textContent = formatCurrency(summary.income);
  dom.totalExpense.textContent = formatCurrency(summary.expense);
  dom.totalInvestment.textContent = formatCurrency(investimentoTotal);
  dom.totalPaid.textContent = formatCurrency(summary.paid);
  dom.totalReserved.textContent = formatCurrency(summary.reserved);
  dom.totalUnpaid.textContent = formatCurrency(summary.unpaid);

  if (dom.calcSurplus) {
    dom.calcSurplus.textContent = formatCurrency(surplus);
    dom.calcSurplus.style.color = surplus >= 0 ? 'var(--app-investment)' : 'var(--app-expense)';
  }

  // Gabriel & Bárbara
  const gabrielSurplus = summary.gabrielIncome - summary.gabrielExpense;
  const gabrielPercent = summary.gabrielIncome > 0 ? (summary.gabrielExpense / summary.gabrielIncome) * 100 : 0;

  if (dom.gabrielIncome) {
    dom.gabrielIncome.textContent = formatCurrency(summary.gabrielIncome);
    dom.gabrielExpense.textContent = formatCurrency(summary.gabrielExpense);
    dom.gabrielSurplus.textContent = formatCurrency(gabrielSurplus);
    dom.gabrielSurplus.className = `fs-5 ${gabrielSurplus >= 0 ? 'text-success' : 'text-danger'}`;
    dom.gabrielPercent.textContent = `${gabrielPercent.toFixed(1).replace('.', ',')}%`;
  }

  const barbaraSurplus = summary.barbaraIncome - summary.barbaraExpense;
  const barbaraPercent = summary.barbaraIncome > 0 ? (summary.barbaraExpense / summary.barbaraIncome) * 100 : 0;

  if (dom.barbaraIncome) {
    dom.barbaraIncome.textContent = formatCurrency(summary.barbaraIncome);
    dom.barbaraExpense.textContent = formatCurrency(summary.barbaraExpense);
    dom.barbaraSurplus.textContent = formatCurrency(barbaraSurplus);
    dom.barbaraSurplus.className = `fs-5 ${barbaraSurplus >= 0 ? 'text-success' : 'text-danger'}`;
    dom.barbaraPercent.textContent = `${barbaraPercent.toFixed(1).replace('.', ',')}%`;
  }

  dom.entryCount.textContent = entries.length;
  dom.incomeCount.textContent = incomeList.length;
  dom.expenseCount.textContent = expenseList.length;
  dom.investmentCount.textContent = investmentList.length + investimentosDoMesSintetico(getMonthKey(currentDate)).length;
  dom.incomeSubtotal.textContent = formatCurrency(summary.income);
  dom.expenseSubtotal.textContent = formatCurrency(summary.expense);
  dom.investmentSubtotal.textContent = formatCurrency(investimentoTotal);

  renderWeeklyBudget(entries);
};

const render = () => {
  const entries = getCurrentEntries();
  const { income, expense, investment } = splitEntries(entries);
  const investmentComCarteira = [...investment, ...investimentosDoMesSintetico(getMonthKey(currentDate))];
  const hasEntries = entries.length > 0 || investmentComCarteira.length > 0;

  dom.emptyState.hidden = hasEntries;
  dom.incomeSection.hidden = !hasEntries;
  dom.expenseSection.hidden = !hasEntries;
  dom.investmentSection.hidden = !hasEntries;

  renderSection({
    entries: income,
    bodyEl: dom.incomeBody,
    cardsEl: dom.incomeCards,
    tableWrapper: dom.incomeTableWrapper,
    emptyEl: dom.incomeEmpty,
    valueClass: 'value-income'
  });

  renderExpenseSection({
    entries: expense,
    bodyEl: dom.expenseBody,
    cardsEl: dom.expenseCards,
    tableWrapper: dom.expenseTableWrapper,
    emptyEl: dom.expenseEmpty,
    valueClass: 'value-expense'
  });

  renderSection({
    entries: investmentComCarteira,
    bodyEl: dom.investmentBody,
    cardsEl: dom.investmentCards,
    tableWrapper: dom.investmentTableWrapper,
    emptyEl: dom.investmentEmpty,
    valueClass: 'value-investment'
  });

  updateSummary(entries);
  updateCharts(entries);

  // Atualiza módulos avançados (dashboard, alertas, etc.), se carregados
  if (window.AppModules?.onDataRender) window.AppModules.onDataRender();

  if (pendingCardFocusEntryId) {
    const focusId = pendingCardFocusEntryId;
    pendingCardFocusEntryId = null;
    requestAnimationFrame(() => {
      const panel = document.querySelector(`.card-items-panel[data-card-id="${focusId}"]`);
      panel?.querySelector('.card-item-desc')?.focus();
    });
  }

  if (pendingCardItemFocusId) {
    const itemId = pendingCardItemFocusId;
    pendingCardItemFocusId = null;
    requestAnimationFrame(() => focusCardItemHandle(itemId));
  }

  // Depois de adicionar um valor de terceiros, volta o cursor para a próxima linha
  // (no painel visível: tabela no computador, card no celular)
  if (pendingTerceiroFocusEntryId) {
    const focusId = pendingTerceiroFocusEntryId;
    pendingTerceiroFocusEntryId = null;
    requestAnimationFrame(() => {
      const paineis = [...document.querySelectorAll(`.card-items-panel[data-card-id="${focusId}"]`)];
      const visivel = paineis.find((p) => p.offsetParent !== null) || paineis[0];
      visivel?.querySelector('.terceiro-desc')?.focus();
    });
  }
};
