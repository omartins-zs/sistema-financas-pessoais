import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const read = (path) => readFile(new URL(`../../${path}`, import.meta.url), 'utf8');

const slice = (source, startMarker, endMarker) => {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start);
  assert.notEqual(start, -1, `trecho não encontrado: ${startMarker}`);
  assert.notEqual(end, -1, `fim do trecho não encontrado: ${endMarker}`);
  return source.slice(start, end);
};

const loadCoreAndGrouping = async () => {
  const core = await read('js/00-core.js');
  const nav = await read('js/20-navigation-dashboard.js');
  const coreTrecho = slice(core, 'const isCreditCardEntry =', 'const personFromCardCategory =');
  const groupTrecho = slice(nav, '// Agrupa as despesas nas subseções', 'const getExpensesByCategory =');
  let seq = 0;
  const context = {
    catPapel: (p) => ({ cartaoGabriel: 'Cartão de crédito Gabriel', cartaoBabi: 'Cartão de crédito Babi', cartao: 'Cartão de crédito' })[p] || p,
    generateId: () => `id-${++seq}`
  };
  runInNewContext(`${coreTrecho}\n${groupTrecho}
globalThis.__t = { normalizePayPeriod, normalizeEntry, groupExpensesByPayPeriod, PAY_PERIOD_LABELS };`, context);
  return context.__t;
};

test('normalizePayPeriod e normalizeEntry aceitam apenas dia5/dia20 e só em despesas', async () => {
  const t = await loadCoreAndGrouping();

  assert.equal(t.normalizePayPeriod('dia5'), 'dia5');
  assert.equal(t.normalizePayPeriod(' DIA20 '), 'dia20');
  assert.equal(t.normalizePayPeriod('dia10'), '');
  assert.equal(t.normalizePayPeriod(null), '');

  const d5 = t.normalizeEntry({ id: '1', type: 'despesa', description: 'Aluguel', value: 1800, pay_period: 'dia5' });
  assert.equal(d5.pay_period, 'dia5');

  const sem = t.normalizeEntry({ id: '2', type: 'despesa', description: 'Mercado', value: 500, pay_period: '' });
  assert.equal('pay_period' in sem, false, 'sem período não guarda campo vazio');

  const entrada = t.normalizeEntry({ id: '3', type: 'entrada', description: 'Salário', value: 5000, pay_period: 'dia5' });
  assert.equal('pay_period' in entrada, false, 'entradas não guardam pay_period');

  const inv = t.normalizeEntry({ id: '4', type: 'investimento', description: 'CDB', value: 500, pay_period: 'dia20' });
  assert.equal('pay_period' in inv, false, 'investimentos não guardam pay_period');
});

test('groupExpensesByPayPeriod separa Dia 5, Dia 20 e Sem período com subtotais e valor pago (descontando terceiros no cartão)', async () => {
  const t = await loadCoreAndGrouping();

  const expenses = [
    { id: '1', type: 'despesa', description: 'Aluguel', category: 'Moradia', value: 1800, status: 'pago', pay_period: 'dia5' },
    {
      id: '2', type: 'despesa', description: 'Nubank', category: 'Cartão de crédito Babi', value: 2656.49, status: 'pago', pay_period: 'dia5',
      card_items: [{ id: 'c1', description: 'Compras', value: 2656.49 }],
      terceiros: [{ id: 't1', descricao: 'Mãe', pessoa: 'Mãe', valor: 731.42 }]
    },
    { id: '3', type: 'despesa', description: 'Convênio', category: 'Saúde', value: 589.36, status: 'nao_pago', pay_period: 'dia20' },
    { id: '4', type: 'despesa', description: 'Internet', category: 'Casa', value: 120, status: 'pago', pay_period: 'dia20' },
    { id: '5', type: 'despesa', description: 'Farmácia', category: 'Saúde', value: 150, status: 'reservado' }
  ];

  const groups = t.groupExpensesByPayPeriod(expenses);
  assert.deepEqual(Array.from(groups, (g) => g.key), ['dia5', 'dia20', '']);

  // Dia 5: Aluguel (1800) + Nubank sem terceiros (1925.07) = 3725.07 (tudo pago)
  assert.equal(groups[0].entries.length, 2);
  assert.equal(groups[0].subtotal, 3725.07);
  assert.equal(groups[0].paid, 3725.07);

  // Dia 20: Convênio (589.36, não pago) + Internet (120, pago) = 709.36 (pago: 120)
  assert.equal(groups[1].entries.length, 2);
  assert.equal(groups[1].subtotal, 709.36);
  assert.equal(groups[1].paid, 120);

  // Sem período: Farmácia (150, reservado)
  assert.equal(groups[2].entries.length, 1);
  assert.equal(groups[2].subtotal, 150);
  assert.equal(groups[2].paid, 0);
});

test('changePayPeriod alterna entre Dia 5, Dia 20 e Sem período sem mutar o array vivo', async () => {
  const core = await read('js/00-core.js');
  const entriesSrc = await read('js/30-entries.js');
  const normTrecho = slice(core, '// Separação das despesas entre pagamento do Dia 5', 'const normalizeEntry =');
  const fnTrecho = slice(entriesSrc, 'const changePayPeriod =', '// Ações do mês');

  const original = { id: 'e1', type: 'despesa', description: 'Luz', value: 200 };
  const state = { entries: [original] };
  let renders = 0;
  const context = {
    getCurrentEntries: () => state.entries,
    setCurrentEntries: (next) => { state.entries = next; },
    render: () => { renders += 1; }
  };
  runInNewContext(`${normTrecho}\n${fnTrecho}\nglobalThis.__change = changePayPeriod;`, context);

  context.__change('e1', 'dia5');
  assert.equal(state.entries[0].pay_period, 'dia5');
  assert.equal(original.pay_period, undefined, 'nunca muta o objeto original antes do diff');
  assert.equal(renders, 1);

  context.__change('e1', 'dia20');
  assert.equal(state.entries[0].pay_period, 'dia20');
  assert.equal(renders, 2);

  // Clicar de novo no período já ativo limpa de volta para Sem período
  context.__change('e1', 'dia20');
  assert.equal('pay_period' in state.entries[0], false);
  assert.equal(renders, 3);
});

test('renderExpenseSection exibe Dia 5 e Dia 20, oculta Sem período quando vazio e coloca seletor rápido na tabela e no celular', async () => {
  const core = await read('js/00-core.js');
  const nav = await read('js/20-navigation-dashboard.js');
  const renderSrc = await read('js/60-render.js');

  const coreTrecho = slice(core, 'const isCreditCardEntry =', 'const personFromCardCategory =');
  const groupTrecho = slice(nav, '// Agrupa as despesas nas subseções', 'const getExpensesByCategory =');
  const pickerTrecho = slice(renderSrc, 'const createPayPeriodPicker =', 'const createActionButtons =');
  const sectionTrecho = slice(renderSrc, '// Despesas separadas em subseções:', 'const renderWeekCard =');

  const context = {
    catPapel: (p) => p,
    generateId: () => 'x',
    escapeHtml: (s) => String(s ?? ''),
    escapeAttr: (s) => String(s ?? ''),
    formatCurrency: (v) => `R$ ${Number(v).toFixed(2)}`,
    renderEntryRow: (e) => `<tr data-id="${e.id}"><td>${e.description}</td><td>${context.__picker(e)}</td></tr>`,
    renderEntryCard: (e) => `<div data-id="${e.id}">${e.description}${context.__picker(e)}</div>`
  };
  runInNewContext(`${coreTrecho}\n${groupTrecho}\n${pickerTrecho}\n${sectionTrecho}
globalThis.__picker = createPayPeriodPicker;
globalThis.__renderExp = renderExpenseSection;`, context);

  const bodyEl = { innerHTML: '' };
  const cardsEl = { innerHTML: '' };
  const tableWrapper = { hidden: false };
  const emptyEl = { hidden: true };

  // Quando há despesas sem período, mostra os 3 grupos (Dia 5, Dia 20, Sem período)
  context.__renderExp({
    entries: [
      { id: '1', type: 'despesa', description: 'Aluguel', value: 1800, status: 'pago', pay_period: 'dia5' },
      { id: '2', type: 'despesa', description: 'Internet', value: 100, status: 'nao_pago' }
    ],
    bodyEl, cardsEl, tableWrapper, emptyEl, valueClass: 'value-expense'
  });
  assert.match(bodyEl.innerHTML, /expense-group-row--dia5/);
  assert.match(bodyEl.innerHTML, /expense-group-row--dia20/);
  assert.match(bodyEl.innerHTML, /expense-group-row--none/);
  assert.match(bodyEl.innerHTML, /data-action="set-pay-period"/);
  assert.match(bodyEl.innerHTML, /pay-period-picker__btn--dia5 is-active/);
  assert.match(cardsEl.innerHTML, /expense-group-mobile--dia5/);
  assert.match(cardsEl.innerHTML, /expense-group-mobile--none/);

  // Quando todas as despesas já estão classificadas em Dia 5 ou Dia 20, "Sem período" some
  context.__renderExp({
    entries: [
      { id: '1', type: 'despesa', description: 'Aluguel', value: 1800, status: 'pago', pay_period: 'dia5' },
      { id: '2', type: 'despesa', description: 'Convênio', value: 600, status: 'pago', pay_period: 'dia20' }
    ],
    bodyEl, cardsEl, tableWrapper, emptyEl, valueClass: 'value-expense'
  });
  assert.match(bodyEl.innerHTML, /expense-group-row--dia5/);
  assert.match(bodyEl.innerHTML, /expense-group-row--dia20/);
  assert.doesNotMatch(bodyEl.innerHTML, /expense-group-row--none/, 'Sem período desaparece quando todas estão classificadas');
  assert.doesNotMatch(cardsEl.innerHTML, /expense-group-mobile--none/);
});

test('integração: formulário, edição, cópia de mês, eventos, histórico e CSS contemplam Dia 5 e Dia 20', async () => {
  const html = await read('index.html');
  const entries = await read('js/30-entries.js');
  const events = await read('js/70-events.js');
  const audit = await read('js/11-history-audit.js');
  const css = await read('style.css');

  assert.match(html, /id="inputPayPeriod"/);
  assert.match(html, /id="editPayPeriod"/);
  assert.match(html, /<th>Período<\/th>/);
  assert.match(entries, /pay_period, observation/);
  assert.match(events, /action === 'set-pay-period'/);
  assert.match(audit, /período \$\{labelA\} → \$\{labelD\}/);
  assert.match(css, /\.expense-group-bar\s*\{/);
  assert.match(css, /\.pay-period-picker\s*\{/);
});

test('layout da tabela de despesas usa colgroup e table-layout fixed para não gerar scroll horizontal no desktop', async () => {
  const html = await read('index.html');
  const css = await read('style.css');

  // Todas as 3 tabelas usam <colgroup> coerente com o número de colunas
  const expenseTableMatch = html.match(/<table class="entries-table entries-table--expense" id="expenseTable">([\s\S]*?)<\/table>/);
  assert.ok(expenseTableMatch, 'expenseTable deve ter a classe entries-table--expense');
  const expenseCols = expenseTableMatch[1].match(/<col class="col-[a-z]+">/g) || [];
  assert.equal(expenseCols.length, 9, 'tabela de despesas deve definir 9 colunas no colgroup');

  for (const id of ['incomeTable', 'investmentTable']) {
    const m = html.match(new RegExp(`<table class="entries-table" id="${id}">([\\s\\S]*?)<\\/table>`));
    assert.ok(m, `${id} encontrado`);
    const cols = m[1].match(/<col class="col-[a-z]+">/g) || [];
    assert.equal(cols.length, 8, `${id} deve definir 8 colunas no colgroup`);
  }

  // CSS fixa largura em 100% e soma das colunas fixas cabe nos containers xl (1082px) e xxl (1262px) com folga para Descrição
  assert.match(css, /\.entries-table\s*\{[^}]*table-layout:\s*fixed;/);

  const sumCols = (block) => {
    let total = 0;
    for (const [, px] of block.matchAll(/\.entries-table--expense col\.col-(?!desc\b)[a-z]+\s*\{\s*width:\s*(\d+)px;\s*\}/g)) {
      total += Number(px);
    }
    return total;
  };

  const xxlBlock = css.slice(css.indexOf('/* Tabela de despesas (9 colunas'), css.indexOf('.entries-table--expense thead th'));
  const xlBlock = css.slice(css.indexOf('@media (min-width: 1200px) and (max-width: 1399.98px)'));
  const sumXxl = sumCols(xxlBlock);
  const sumXl = sumCols(xlBlock);

  assert.ok(sumXxl > 0 && sumXxl <= 1050, `soma das colunas fixas em xxl (${sumXxl}px) deve deixar espaço amplo para Descrição dentro de ~1262px`);
  assert.ok(sumXl > 0 && sumXl <= 900, `soma das colunas fixas em xl (${sumXl}px) deve deixar espaço amplo para Descrição dentro de ~1082px`);
});
