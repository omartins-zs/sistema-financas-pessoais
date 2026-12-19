import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const read = (path) => readFile(new URL(`../../${path}`, import.meta.url), 'utf8');
const plain = (value) => JSON.parse(JSON.stringify(value));

const slice = (source, startMarker, endMarker) => {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start);
  assert.notEqual(start, -1, `trecho não encontrado: ${startMarker}`);
  assert.notEqual(end, -1, `fim do trecho não encontrado: ${endMarker}`);
  return source.slice(start, end);
};

// Shim fiel do dayjs usado no navegador (opera em UTC puro para evitar fuso)
const createDayjs = (defaultNowIso = '2026-12-08') => {
  const pad2 = (n) => String(n).padStart(2, '0');
  const wrap = (utcMs) => {
    const dt = new Date(utcMs);
    const y = dt.getUTCFullYear();
    const m = dt.getUTCMonth();
    const d = dt.getUTCDate();
    return {
      _ms: Date.UTC(y, m, d),
      startOf(unit) {
        if (unit === 'month') return wrap(Date.UTC(y, m, 1));
        return wrap(Date.UTC(y, m, d));
      },
      endOf(unit) {
        if (unit === 'month') return wrap(Date.UTC(y, m + 1, 0));
        return wrap(Date.UTC(y, m, d));
      },
      daysInMonth() {
        return new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
      },
      date(day) {
        return wrap(Date.UTC(y, m, day));
      },
      add(n, unit) {
        if (unit === 'month') {
          const targetMonthStart = new Date(Date.UTC(y, m + n, 1));
          const maxDay = new Date(Date.UTC(targetMonthStart.getUTCFullYear(), targetMonthStart.getUTCMonth() + 1, 0)).getUTCDate();
          return wrap(Date.UTC(targetMonthStart.getUTCFullYear(), targetMonthStart.getUTCMonth(), Math.min(d, maxDay)));
        }
        return wrap(Date.UTC(y, m, d + n));
      },
      diff(other, unit) {
        assert.equal(unit, 'day');
        return Math.round((this._ms - other._ms) / 86400000);
      },
      isBefore(other) {
        return this._ms < other._ms;
      },
      isAfter(other) {
        return this._ms > other._ms;
      },
      isSame(other, unit) {
        assert.equal(unit, 'day');
        return this._ms === other._ms;
      },
      day() {
        return new Date(this._ms).getUTCDay();
      },
      format(fmt) {
        if (fmt === 'YYYY-MM-DD') return `${y}-${pad2(m + 1)}-${pad2(d)}`;
        if (fmt === 'YYYY-MM') return `${y}-${pad2(m + 1)}`;
        if (fmt === 'DD/MM') return `${pad2(d)}/${pad2(m + 1)}`;
        if (fmt === 'DD') return pad2(d);
        throw new Error(`Formato não suportado no shim: ${fmt}`);
      }
    };
  };

  const dayjs = (input) => {
    if (input && typeof input === 'object' && typeof input._ms === 'number') {
      return wrap(input._ms);
    }
    const str = String(input || defaultNowIso);
    const match = str.match(/^(\d{4})-(\d{2})(?:-(\d{2}))?/);
    assert.ok(match, `data inválida no teste: ${str}`);
    return wrap(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3] || 1)));
  };
  return dayjs;
};

const loadWeeklyBudget = async (todayIso = '2026-12-08') => {
  const core = await read('js/00-core.js');
  const nav = await read('js/20-navigation-dashboard.js');
  const coreHelpers = slice(core, 'const isCreditCardEntry =', 'const personFromCardCategory =');
  const calcSection = slice(nav, '// Cartão com terceiros entra pelo valor sem terceiros', 'const splitEntries =');

  let saves = 0;
  const context = {
    allData: {},
    dayjs: createDayjs(todayIso),
    catPapel: (papel) => ({
      cartaoGabriel: 'Cartão de crédito Gabriel',
      cartaoBabi: 'Cartão de crédito Babi',
      cartao: 'Cartão de crédito'
    })[papel] || papel,
    generateId: () => 'id-1',
    saveData: () => { saves += 1; }
  };

  runInNewContext(`${coreHelpers}\n${calcSection}\nglobalThis.__wb = {
    calculateSummary,
    normalizeClosingDay,
    getBillingCycleRange,
    buildBillingCycleWeeks,
    distributeWeeklyAmounts,
    calculateWeeklyBudget,
    getWeeklyBudgetConfig,
    getCustomWeeklyDistribute,
    saveWeeklyBudgetConfig
  };`, context);

  return { ...context.__wb, context, getSaves: () => saves };
};

test('ciclo do cartão fecha dia 3: fevereiro gera 4 semanas exatas (04/02 a 03/03)', async () => {
  const wb = await loadWeeklyBudget('2026-02-12');
  const cycle = wb.buildBillingCycleWeeks('2026-02-01', 3, '2026-02-12');

  assert.equal(cycle.cycleRangeLabel, '04/02 a 03/03');
  assert.equal(cycle.totalDays, 28);
  assert.equal(cycle.weeks.length, 4);
  assert.deepEqual(
    plain(cycle.weeks.map((w) => [w.rangeLabel, w.days])),
    [
      ['04/02 a 10/02', 7],
      ['11/02 a 17/02', 7],
      ['18/02 a 24/02', 7],
      ['25/02 a 03/03', 7]
    ]
  );
});

test('ciclo de dezembro vira o ano corretamente (04/12 a 03/01, 31 dias, 5 semanas)', async () => {
  const wb = await loadWeeklyBudget('2026-12-08');
  const cycle = wb.buildBillingCycleWeeks('2026-12-01', 3, '2026-12-08');

  assert.equal(cycle.cycleRangeLabel, '04/12 a 03/01');
  assert.equal(cycle.totalDays, 31);
  assert.equal(cycle.weeks.length, 5);
  assert.deepEqual(
    plain(cycle.weeks.map((w) => [w.rangeLabel, w.days])),
    [
      ['04/12 a 10/12', 7],
      ['11/12 a 17/12', 7],
      ['18/12 a 24/12', 7],
      ['25/12 a 31/12', 7],
      ['01/01 a 03/01', 3]
    ]
  );
});

test('exemplo do usuário: entrada 10.000 e gastos 6.000 (pagos, reservados e não pagos) sobra 4.000 = 1.000/semana em 4 semanas', async () => {
  const wb = await loadWeeklyBudget('2026-02-12');
  const entries = [
    { id: '1', description: 'Salário Gabriel', type: 'entrada', status: 'pago', value: 6000, category: 'Salário', person: 'gabriel' },
    { id: '2', description: 'Salário Bárbara', type: 'entrada', status: 'nao_pago', value: 4000, category: 'Salário', person: 'barbara' },
    { id: '3', description: 'Aluguel', type: 'despesa', status: 'pago', value: 2500, category: 'Moradia', person: 'casa' },
    { id: '4', description: 'Luz', type: 'despesa', status: 'reservado', value: 500, category: 'Contas', person: 'casa' },
    {
      id: '5',
      description: 'Nubank',
      type: 'despesa',
      status: 'nao_pago',
      value: 2300,
      category: 'Cartão de crédito Gabriel',
      person: 'gabriel',
      terceiros: [{ id: 't1', descricao: 'Presente', pessoa: 'Pai', valor: 300 }]
    },
    { id: '6', description: 'Reserva', type: 'investimento', status: 'nao_pago', value: 1000, category: 'Investimentos', person: 'familia' }
  ];

  // Entradas: 10.000 · Despesas sem terceiros: 2500 + 500 + 2000 = 5000 · Investimentos: 1000 -> Gastos totais = 6.000 -> Margem = 4.000
  const planProp = wb.calculateWeeklyBudget(entries, '2026-02-01', {
    closingDay: 3,
    mode: 'proporcional',
    referenceDate: '2026-02-12'
  });

  assert.equal(planProp.entradas, 10000);
  assert.equal(planProp.gastos, 6000);
  assert.equal(planProp.margemDisponivel, 4000);
  assert.equal(planProp.valorDistribuir, 4000);
  assert.equal(planProp.sobraNoMes, 0);
  assert.deepEqual(plain(planProp.weeks.map((w) => w.amount)), [1000, 1000, 1000, 1000]);

  const planIgual = wb.calculateWeeklyBudget(entries, '2026-02-01', {
    closingDay: 3,
    mode: 'igual',
    referenceDate: '2026-02-12'
  });
  assert.deepEqual(plain(planIgual.weeks.map((w) => w.amount)), [1000, 1000, 1000, 1000]);
});

test('divisão proporcional e igual fecham exatamente nos centavos em ciclos de 31 dias', async () => {
  const wb = await loadWeeklyBudget('2026-12-08');
  const entries = [
    { id: '1', description: 'Entradas', type: 'entrada', status: 'pago', value: 10000, category: 'Salário' },
    { id: '2', description: 'Contas', type: 'despesa', status: 'nao_pago', value: 6000, category: 'Moradia' }
  ];

  const prop = wb.calculateWeeklyBudget(entries, '2026-12-01', { closingDay: 3, mode: 'proporcional', referenceDate: '2026-12-08' });
  const somaProp = Math.round(prop.weeks.reduce((acc, w) => acc + w.amount, 0) * 100) / 100;
  assert.equal(somaProp, 4000);
  assert.ok(prop.weeks[0].amount > prop.weeks[4].amount, 'semana de 7 dias recebe mais que a de 3 dias no modo proporcional');
  assert.equal(prop.weeks[4].days, 3);

  const igual = wb.calculateWeeklyBudget(entries, '2026-12-01', { closingDay: 3, mode: 'igual', referenceDate: '2026-12-08' });
  assert.deepEqual(plain(igual.weeks.map((w) => w.amount)), [800, 800, 800, 800, 800]);
});

test('valor personalizado para distribuir calcula sobra no mês e margem negativa zera as semanas', async () => {
  const wb = await loadWeeklyBudget('2026-02-12');
  const entriesPos = [
    { id: '1', description: 'Salário', type: 'entrada', status: 'pago', value: 10000, category: 'Salário' },
    { id: '2', description: 'Gastos', type: 'despesa', status: 'nao_pago', value: 6000, category: 'Moradia' }
  ];

  const custom = wb.calculateWeeklyBudget(entriesPos, '2026-02-01', {
    closingDay: 3,
    mode: 'igual',
    customDistribuir: 3200,
    referenceDate: '2026-02-12'
  });
  assert.equal(custom.valorDistribuir, 3200);
  assert.equal(custom.sobraNoMes, 800);
  assert.deepEqual(plain(custom.weeks.map((w) => w.amount)), [800, 800, 800, 800]);

  const entriesNeg = [
    { id: '1', description: 'Salário', type: 'entrada', status: 'pago', value: 4000, category: 'Salário' },
    { id: '2', description: 'Gastos', type: 'despesa', status: 'nao_pago', value: 5200, category: 'Moradia' }
  ];
  const deficit = wb.calculateWeeklyBudget(entriesNeg, '2026-02-01', { closingDay: 3, referenceDate: '2026-02-12' });
  assert.equal(deficit.margemDisponivel, -1200);
  assert.equal(deficit.valorDistribuir, 0);
  assert.equal(deficit.sobraNoMes, -1200);
  assert.deepEqual(plain(deficit.weeks.map((w) => w.amount)), [0, 0, 0, 0]);
});

test('progresso semanal identifica o dia exato da semana atual, semanas concluídas e futuras', async () => {
  const wb = await loadWeeklyBudget('2026-12-08');
  const emAndamento = wb.buildBillingCycleWeeks('2026-12-01', 3, '2026-12-08');

  assert.equal(emAndamento.cycleStatus, 'em_andamento');
  assert.equal(emAndamento.cycleElapsedDays, 5);
  assert.equal(emAndamento.cycleRemainingDays, 26);
  assert.equal(emAndamento.currentWeekIndex, 1);

  const sem1 = emAndamento.weeks[0];
  assert.equal(sem1.status, 'atual');
  assert.equal(sem1.currentDayInWeek, 5);
  assert.equal(sem1.remainingDaysInWeek, 2);
  assert.equal(sem1.progressPercent, 71);
  assert.equal(sem1.dayItems[4].dayNum, '08');
  assert.equal(sem1.dayItems[4].weekdayShort, 'Ter');
  assert.equal(sem1.dayItems[4].state, 'hoje');
  assert.equal(sem1.dayItems[3].state, 'passado');
  assert.equal(sem1.dayItems[5].state, 'futuro');
  assert.equal(emAndamento.weeks[1].status, 'futura');
  assert.equal(emAndamento.weeks[1].daysUntilStart, 3);

  const meioCiclo = wb.buildBillingCycleWeeks('2026-12-01', 3, '2026-12-20');
  assert.deepEqual(plain(meioCiclo.weeks.map((w) => w.status)), ['concluida', 'concluida', 'atual', 'futura', 'futura']);
  assert.equal(meioCiclo.weeks[0].progressPercent, 100);
  assert.equal(meioCiclo.weeks[2].currentDayInWeek, 3);

  const antes = wb.buildBillingCycleWeeks('2026-12-01', 3, '2026-12-02');
  assert.equal(antes.cycleStatus, 'antes');
  assert.equal(antes.daysUntilCycleStart, 2);
  assert.ok(antes.weeks.every((w) => w.status === 'futura' && w.progressPercent === 0));

  const encerrado = wb.buildBillingCycleWeeks('2026-12-01', 3, '2027-01-10');
  assert.equal(encerrado.cycleStatus, 'encerrado');
  assert.ok(encerrado.weeks.every((w) => w.status === 'concluida' && w.progressPercent === 100));
});

test('mergeAllData sincroniza configuração do orçamento semanal por timestamp sem sobrescrever outro mês', async () => {
  const source = await read('cloud-sync.js');
  const storage = new Map();
  const context = {
    FIREBASE_ENABLED: false,
    document: {
      body: { classList: { toggle() {} }, appendChild() {} },
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener() {}
    },
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: (k) => storage.delete(k)
    },
    navigator: { onLine: true, userAgent: 'node' },
    console, Date, setTimeout, clearTimeout
  };
  context.window = context;
  runInNewContext(`${source}\nglobalThis.__AppStorage = AppStorage;`, context);

  const local = {
    '2026-12': [{ id: 'a', description: 'Salário', value: 10000, type: 'entrada', status: 'pago', _updatedAt: 1000 }],
    __app: {
      orcamentoSemanal: {
        fechamento: 3,
        modo: 'proporcional',
        porMes: {
          '2026-12': { valor: 3500, _updatedAt: 2000 }
        },
        _updatedAt: 2000
      }
    }
  };
  const remote = {
    '2026-12': [{ id: 'a', description: 'Salário', value: 10000, type: 'entrada', status: 'pago', _updatedAt: 1000 }],
    __app: {
      orcamentoSemanal: {
        fechamento: 5,
        modo: 'igual',
        porMes: {
          '2026-11': { valor: 2000, _updatedAt: 1500 },
          '2026-12': { valor: 3000, _updatedAt: 1800 }
        },
        _updatedAt: 2500
      }
    }
  };

  const merged = context.__AppStorage.mergeAllData(local, remote, true);
  assert.equal(merged.__app.orcamentoSemanal.fechamento, 5, 'fechamento mais recente da nuvem vence');
  assert.equal(merged.__app.orcamentoSemanal.modo, 'igual', 'modo mais recente da nuvem vence');
  assert.equal(merged.__app.orcamentoSemanal.porMes['2026-12'].valor, 3500, 'override mais novo de dezembro no local vence');
  assert.equal(merged.__app.orcamentoSemanal.porMes['2026-11'].valor, 2000, 'override de novembro vindo da nuvem é mantido');
});

test('tela: card de orçamento semanal possui controles, grade semanal e regra explícita de todos os gastos', async () => {
  const html = await read('index.html');
  const css = await read('style.css');

  assert.match(html, /id="weeklyBudgetSection"/);
  assert.match(html, /data-bs-toggle="collapse"[\s\S]*data-bs-target="#weeklyBudgetCollapse"[\s\S]*aria-expanded="false"/);
  assert.match(html, /<div class="collapse" id="weeklyBudgetCollapse">/);
  assert.match(html, /<!--[\s\S]*<section[^>]*id="weeklyBudgetSection"[\s\S]*<\/section>[\s\S]*-->/, 'seção fica comentada enquanto desativada');
  assert.ok(html.indexOf('id="formAdd"') < html.indexOf('id="weeklyBudgetSection"'), 'Novo lançamento vem antes do Orçamento Semanal');
  assert.match(html, /id="weeklyDistributeInput"/);
  assert.match(html, /id="weeklyClosingDayInput"[^>]*value="3"/);
  assert.match(html, /id="weeklyBudgetGrid"/);
  assert.match(html, /inclui pagos, reservados e não pagos/i);
  assert.match(css, /\.weekly-budget\s*\{/);
  assert.match(css, /\.weekly-budget__toggle\s*\{/);
  assert.match(css, /\.weekly-budget__chevron\s*\{/);
  assert.match(css, /\.week-card--atual\s*\{/);
  assert.match(css, /\.week-card__progress\s*\{/);
});

test('renderWeeklyBudget desenha margem, datas do ciclo, barra de progresso e dia atual na semana', async () => {
  const core = await read('js/00-core.js');
  const nav = await read('js/20-navigation-dashboard.js');
  const renderSrc = await read('js/60-render.js');
  const coreHelpers = slice(core, 'const isCreditCardEntry =', 'const personFromCardCategory =');
  const calcSection = slice(nav, '// Cartão com terceiros entra pelo valor sem terceiros', 'const splitEntries =');
  const renderSection = slice(renderSrc, 'const renderWeekCard =', 'const updateSummary =');

  const makeEl = () => ({
    textContent: '',
    innerHTML: '',
    value: '',
    className: '',
    hidden: false,
    style: {},
    attrs: {},
    classes: new Set(),
    classList: {
      toggle(name, force) {
        if (force) this._owner.classes.add(name);
        else this._owner.classes.delete(name);
      }
    },
    setAttribute(k, v) { this.attrs[k] = v; }
  });
  const bindEl = () => { const el = makeEl(); el.classList._owner = el; return el; };

  const dom = {
    weeklyBudgetCard: bindEl(),
    weeklyClosingDayLabel: bindEl(),
    weeklyAvailableMargin: bindEl(),
    weeklyMarginBreakdown: bindEl(),
    weeklyDistributeInput: bindEl(),
    btnWeeklyResetDistribute: bindEl(),
    weeklyClosingDayInput: bindEl(),
    weeklyMonthRemainder: bindEl(),
    weeklyCycleTitle: bindEl(),
    weeklyCycleStatus: bindEl(),
    weeklyCycleFill: bindEl(),
    weeklyBudgetGrid: bindEl()
  };

  const modeButtons = ['proporcional', 'igual'].map((m) => ({ ...bindEl(), dataset: { weeklyMode: m } }));
  const dayjs = createDayjs('2026-12-08');
  const context = {
    allData: { __app: { orcamentoSemanal: { fechamento: 3, modo: 'igual', porMes: {} } } },
    currentDate: dayjs('2026-12-01'),
    dayjs,
    dom,
    document: {
      activeElement: null,
      querySelectorAll: (sel) => (sel === '[data-weekly-mode]' ? modeButtons : [])
    },
    getMonthKey: (d) => d.format('YYYY-MM'),
    formatCurrency: (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }),
    formatValuePlain: (v) => v.toFixed(2).replace('.', ','),
    escapeHtml: (s) => String(s ?? ''),
    escapeAttr: (s) => String(s ?? '').replace(/"/g, '&quot;'),
    catPapel: (p) => p,
    generateId: () => 'id-1',
    saveData: () => {}
  };

  runInNewContext(`${coreHelpers}\n${calcSection}\n${renderSection}\nglobalThis.__renderWeeklyBudget = renderWeeklyBudget;`, context);

  const entries = [
    { id: '1', description: 'Salário', type: 'entrada', status: 'pago', value: 10000, category: 'Salário' },
    { id: '2', description: 'Despesas', type: 'despesa', status: 'nao_pago', value: 6000, category: 'Moradia' }
  ];

  context.__renderWeeklyBudget(entries);
  assert.match(dom.weeklyAvailableMargin.textContent, /4\.000,00/);
  assert.match(dom.weeklyMonthRemainder.textContent, /0,00/);
  assert.equal(dom.weeklyClosingDayLabel.textContent, '3');
  assert.equal(dom.btnWeeklyResetDistribute.hidden, true);
  assert.match(dom.weeklyCycleTitle.textContent, /5 semanas · Ciclo 04\/12 a 03\/01/);
  assert.match(dom.weeklyCycleStatus.textContent, /Dia 5 de 31/);
  assert.equal(dom.weeklyCycleFill.style.width, '16%');
  assert.match(dom.weeklyBudgetGrid.innerHTML, /04\/12 a 10\/12/);
  assert.match(dom.weeklyBudgetGrid.innerHTML, /01\/01 a 03\/01/);
  assert.match(dom.weeklyBudgetGrid.innerHTML, /week-card--atual/);
  assert.match(dom.weeklyBudgetGrid.innerHTML, /Dia 5 de 7 · Ter, 08\/12 · faltam 2 dias/);
  assert.match(dom.weeklyBudgetGrid.innerHTML, /800,00/);
  assert.match(dom.weeklyBudgetGrid.innerHTML, /week-card__day--hoje[\s\S]*<b>08<\/b>/);

  // Preview com valor personalizado menor que a margem: sobra R$ 1.000,00 e mostra botão "Usar total"
  context.__renderWeeklyBudget(entries, 3000);
  assert.match(dom.weeklyMonthRemainder.textContent, /1\.000,00/);
  assert.equal(dom.btnWeeklyResetDistribute.hidden, false);
  assert.match(dom.weeklyBudgetGrid.innerHTML, /600,00/);

  // Com o bloco comentado no HTML (elementos ausentes no DOM), renderWeeklyBudget retorna sem erro
  dom.weeklyBudgetCard = null;
  dom.weeklyBudgetGrid = null;
  assert.doesNotThrow(() => context.__renderWeeklyBudget(entries));
});
