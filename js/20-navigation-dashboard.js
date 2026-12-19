// ============================================
// IMask
// ============================================

const moneyMaskOptions = {
  mask: Number,
  scale: 2,
  thousandsSeparator: '.',
  radix: ',',
  // Não mapear "." para vírgula — no BR o ponto é separador de milhar
  mapToRadix: [],
  normalizeZeros: true,
  padFractionalZeros: false,
  min: 0,
  max: 999999999.99
};

const getMaskValue = (mask) => {
  const val = mask?.typedValue;
  return typeof val === 'number' && !Number.isNaN(val) ? Math.abs(val) : 0;
};

const initMoneyMasks = () => {
  maskAdd = IMask(dom.inputValue, moneyMaskOptions);
  maskEdit = IMask(dom.editValue, moneyMaskOptions);
};

const resetAddForm = () => {
  dom.formAdd.reset();
  dom.inputType.value = 'despesa';
  dom.inputStatus.value = 'nao_pago';
  dom.inputPerson.value = '';
  maskAdd.typedValue = 0;
  if (dom.inputPayPeriod) dom.inputPayPeriod.value = '';
  toggleInvestimentoField(dom.inputType, dom.inputCategory, dom.inputInvestimento, document.getElementById('btnManageCategories'));
  if (typeof togglePayPeriodField === 'function') togglePayPeriodField(dom.inputType, dom.inputPayPeriodWrap, dom.inputPayPeriod);
  toggleValorObrigatorio(dom.inputCategory, dom.inputValue);
  dom.inputDescription.focus();
};

const setMaskValue = (mask, value) => {
  mask.typedValue = value;
};

// ============================================
// Navegação
// ============================================

const populateSelectors = () => {
  dom.selectMonth.innerHTML = MESES
    .map((nome, i) => `<option value="${i}">${nome}</option>`)
    .join('');

  const startYear = 2020;
  const endYear = dayjs().year() + 3;

  dom.selectYear.innerHTML = Array.from(
    { length: endYear - startYear + 1 },
    (_, i) => endYear - i
  ).map((y) => `<option value="${y}">${y}</option>`).join('');

  syncSelectors();
};

// Quantos lançamentos usam cada categoria (todos os meses)
const contarUsoCategorias = () => {
  const uso = {};
  Object.keys(allData).filter((k) => /^\d{4}-\d{2}$/.test(k)).forEach((k) => {
    (allData[k] || []).forEach((e) => { uso[e.category] = (uso[e.category] || 0) + 1; });
  });
  return uso;
};

const renomearCategoriaNosDados = (de, para) => {
  const now = Date.now();
  const touchedIds = [];
  Object.keys(allData).filter((k) => /^\d{4}-\d{2}$/.test(k)).forEach((k) => {
    allData[k] = (allData[k] || []).map((e) => {
      if (e.category !== de) return e;
      touchedIds.push(e.id);
      const prevAt = Number(e._updatedAt) || 0;
      return { ...e, category: para, _updatedAt: Math.max(now, prevAt + 1) };
    });
    snapshotsMes[k] = cloneDados(allData[k]); // mudança já auditada pelo registro de categorias
  });
  if (touchedIds.length) desmarcarExclusaoIds(touchedIds);
};

const gerenciarCategorias = async () => {
  const uso = contarUsoCategorias();
  const linhas = CATEGORIAS.map((cat, i) => {
    const comPapel = categoriasComPapel().has(cat);
    const usos = uso[cat] || 0;
    return `<div class="cat-manager__row" data-idx="${i}">
      <input type="text" class="cat-manager__name" value="${escapeAttr(cat)}" data-original="${escapeAttr(cat)}"
        title="${comPapel ? 'Pode renomear (corrige todos os meses). Não pode ser excluída: o app usa esta categoria.' : 'Renomear corrige todos os meses'}" aria-label="Nome da categoria">
      <span class="cat-manager__uso">${usos ? `${usos} uso(s)` : '—'}</span>
      ${comPapel
        ? '<span class="cat-manager__lock" title="Usada pelo app: pode renomear, não excluir"><i class="bi bi-lock-fill"></i></span>'
        : `<button type="button" class="cat-manager__del" data-del="${i}" title="Excluir (lançamentos vão para Outros)" aria-label="Excluir ${escapeAttr(cat)}"><i class="bi bi-trash"></i></button>`}
    </div>`;
  }).join('');

  const { value: resultado, isConfirmed } = await Swal.fire({
    title: 'Categorias',
    html: `<div class="cat-manager">
      ${linhas}
      <div class="cat-manager__row cat-manager__row--add">
        <input type="text" class="cat-manager__name" id="catNova" placeholder="Nova categoria" maxlength="40">
        <span class="cat-manager__uso"></span><span></span>
      </div>
      <p class="cat-manager__hint">Renomear corrige os lançamentos de <strong>todos os meses</strong> (vale para as de cartão também). Excluir manda os lançamentos para “${escapeHtml(catPapel('outros'))}”. As com cadeado o app usa internamente: dá para renomear, não excluir.</p>
    </div>`,
    width: '34rem',
    showCancelButton: true,
    confirmButtonText: 'Salvar',
    cancelButtonText: 'Cancelar',
    didOpen: () => {
      Swal.getPopup().querySelectorAll('[data-del]').forEach((btn) => {
        btn.addEventListener('click', () => {
          btn.closest('.cat-manager__row').classList.toggle('is-deleting');
        });
      });
    },
    preConfirm: () => {
      const popup = Swal.getPopup();
      const renames = [];
      const excluir = [];
      const finais = [];
      let erro = '';

      popup.querySelectorAll('.cat-manager__row:not(.cat-manager__row--add)').forEach((row) => {
        const input = row.querySelector('.cat-manager__name');
        const original = input.dataset.original;
        if (row.classList.contains('is-deleting')) { excluir.push(original); return; }
        const nome = input.value.trim();
        if (!nome) { erro = 'Categoria sem nome.'; return; }
        if (nome !== original) renames.push([original, nome]);
        finais.push(nome);
      });

      const nova = popup.querySelector('#catNova').value.trim();
      if (nova) finais.push(nova);

      const vistos = new Set();
      finais.forEach((n) => {
        const chave = n.toLowerCase();
        if (vistos.has(chave)) erro = `Categoria duplicada: ${n}`;
        vistos.add(chave);
      });
      if (erro) { Swal.showValidationMessage(erro); return false; }
      return { renames, excluir, nova, finais };
    }
  });
  if (!isConfirmed || !resultado) return;

  const { renames, excluir, nova, finais } = resultado;
  if (!renames.length && !excluir.length && !nova) return;

  renames.forEach(([de, para]) => {
    const papel = papelDaCategoria(de);
    if (papel) PAPEIS_CATEGORIA[papel] = para; // o papel acompanha o novo nome
    renomearCategoriaNosDados(de, para);
  });
  excluir.forEach((cat) => renomearCategoriaNosDados(cat, catPapel('outros')));
  CATEGORIAS = finais;
  const mudancas = [
    ...renames.map(([de, para]) => `renomeou “${de}” → “${para}”`),
    ...excluir.map((c) => `excluiu “${c}” (lançamentos → Outros)`),
    ...(nova ? [`adicionou “${nova}”`] : [])
  ];
  registrarHistoricoInfo(`Categorias: ${mudancas.join(' · ')}`);
  salvarCategorias();
  populateCategories();
  render();
  notify.success('Categorias atualizadas.');
};

const populateCategories = () => {
  const options = CATEGORIAS.map((c) => `<option value="${c}">${c}</option>`).join('');
  dom.inputCategory.innerHTML = options;
  dom.editCategory.innerHTML = options;
};

const populatePersonSelect = () => {
  const options = [
    '<option value="">Quem paga/recebe?</option>',
    ...Object.entries(PERSON_LABELS).map(
      ([val, label]) => `<option value="${val}">${label}</option>`
    )
  ].join('');
  dom.inputPerson.innerHTML = options;
  dom.editPerson.innerHTML = options;
};

const mapPerson = (raw) => {
  const text = String(raw ?? '').trim();
  if (!text) return '';
  const key = text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (PERSON_MAP[key]) return PERSON_MAP[key];
  if (key.includes('gab')) return 'gabriel';
  if (key.includes('bab') || key.includes('barb') || key.includes('bibi')) return 'barbara';
  if (key.includes('famil')) return 'familia';
  if (key.includes('casa') || key.includes('amb')) return 'casa';
  return '';
};

const renderPersonTag = (person) => {
  if (!person || !PERSON_LABELS[person]) {
    return '<span class="text-muted">—</span>';
  }
  return `<span class="person-tag person-tag--${person}">${PERSON_LABELS[person]}</span>`;
};

const syncSelectors = () => {
  dom.selectMonth.value = currentDate.month();
  dom.selectYear.value = currentDate.year();
  dom.currentMonthLabel.textContent = getMonthLabel();
};

const navigateMonth = (direction) => {
  currentDate = currentDate.add(direction, 'month');
  syncSelectors();
  render();
};

const onMonthChange = () => {
  currentDate = currentDate
    .month(parseInt(dom.selectMonth.value))
    .year(parseInt(dom.selectYear.value));
  syncSelectors();
  render();
};

// ============================================
// Cálculos
// ============================================

// Cartão com terceiros entra pelo valor sem terceiros (valorContabil, em 00-core.js)
const calculateSummary = (entries) =>
  entries.reduce(
    (acc, entry) => {
      const { type, status, person } = entry;
      const value = typeof valorContabil === 'function' ? valorContabil(entry) : entry.value;
      if (type === 'entrada') acc.income += value;
      else if (type === 'investimento') acc.investment += value;
      else if (type === 'resgate') acc.investment -= value;
      else acc.expense += value;

      if (type !== 'entrada' && type !== 'resgate') {
        if (status === 'pago') acc.paid += value;
        else if (status === 'reservado') acc.reserved += value;
        else acc.unpaid += value;
      }

      if (status === 'pago' && type !== 'resgate') {
        if (person === 'gabriel') {
          if (type === 'entrada') acc.gabrielIncome += value;
          else acc.gabrielExpense += value;
        } else if (person === 'barbara') {
          if (type === 'entrada') acc.barbaraIncome += value;
          else acc.barbaraExpense += value;
        }
      }

      return acc;
    },
    {
      income: 0, expense: 0, investment: 0, paid: 0, reserved: 0, unpaid: 0,
      gabrielIncome: 0, gabrielExpense: 0, barbaraIncome: 0, barbaraExpense: 0
    }
  );

const getMonthBalances = (summary) => {
  const afterExpenses = summary.income - summary.expense;
  const surplus = afterExpenses - summary.investment;
  return { afterExpenses, surplus };
};

// ============================================
// Orçamento semanal (ciclo de fechamento do cartão)
// ============================================

const WEEKLY_BUDGET_DEFAULT_CLOSING_DAY = 3;
const WEEKDAY_SHORT_LABELS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const WEEKDAY_FULL_LABELS = [
  'domingo', 'segunda-feira', 'terça-feira', 'quarta-feira',
  'quinta-feira', 'sexta-feira', 'sábado'
];

const normalizeClosingDay = (day) => {
  const parsed = Number.parseInt(day, 10);
  if (!Number.isFinite(parsed) || parsed < 1 || parsed > 31) {
    return WEEKLY_BUDGET_DEFAULT_CLOSING_DAY;
  }
  return parsed;
};

const getWeeklyBudgetConfig = () => {
  const raw = allData?.__app?.orcamentoSemanal;
  const fechamento = normalizeClosingDay(raw?.fechamento);
  const modo = raw?.modo === 'igual' ? 'igual' : 'proporcional';
  const porMes = (raw?.porMes && typeof raw.porMes === 'object') ? raw.porMes : {};
  return { fechamento, modo, porMes };
};

const getCustomWeeklyDistribute = (monthKey) => {
  const entry = getWeeklyBudgetConfig().porMes?.[monthKey];
  if (!entry || entry.valor === null || entry.valor === undefined) return null;
  const num = Number(entry.valor);
  return Number.isFinite(num) && num >= 0 ? arredondaCentavos(num) : null;
};

const saveWeeklyBudgetConfig = ({ fechamento, modo, monthKey, customValor } = {}) => {
  if (!allData.__app || typeof allData.__app !== 'object') allData.__app = {};
  const atual = allData.__app.orcamentoSemanal && typeof allData.__app.orcamentoSemanal === 'object'
    ? JSON.parse(JSON.stringify(allData.__app.orcamentoSemanal))
    : {};
  const now = Math.max(Date.now(), (Number(atual._updatedAt) || 0) + 1);
  const porMes = (atual.porMes && typeof atual.porMes === 'object') ? { ...atual.porMes } : {};

  if (fechamento !== undefined) {
    atual.fechamento = normalizeClosingDay(fechamento);
  } else if (atual.fechamento === undefined) {
    atual.fechamento = WEEKLY_BUDGET_DEFAULT_CLOSING_DAY;
  }

  if (modo === 'igual' || modo === 'proporcional') {
    atual.modo = modo;
  } else if (!atual.modo) {
    atual.modo = 'proporcional';
  }

  if (monthKey) {
    const prevMonthAt = Number(porMes[monthKey]?._updatedAt) || 0;
    const monthStamp = Math.max(now, prevMonthAt + 1);
    if (customValor === null) {
      porMes[monthKey] = { valor: null, _updatedAt: monthStamp };
    } else if (customValor !== undefined && Number.isFinite(Number(customValor))) {
      porMes[monthKey] = { valor: Math.max(0, arredondaCentavos(Number(customValor))), _updatedAt: monthStamp };
    }
  }

  allData.__app.orcamentoSemanal = {
    ...atual,
    porMes,
    _updatedAt: now
  };
  saveData();
};

const getBillingCycleRange = (monthDate, closingDay = WEEKLY_BUDGET_DEFAULT_CLOSING_DAY) => {
  const closing = normalizeClosingDay(closingDay);
  const base = dayjs(monthDate).startOf('month');
  let start;
  let end;

  if (closing >= 31) {
    start = base.startOf('month');
    end = base.endOf('month').startOf('day');
  } else {
    const daysInBase = base.daysInMonth();
    start = closing >= daysInBase
      ? base.add(1, 'month').startOf('month')
      : base.date(closing + 1).startOf('day');
    const nextMonth = base.add(1, 'month');
    end = nextMonth.date(Math.min(closing, nextMonth.daysInMonth())).startOf('day');
  }

  const totalDays = end.diff(start, 'day') + 1;
  return { start, end, totalDays, closingDay: closing };
};

const buildBillingCycleWeeks = (monthDate, closingDay = WEEKLY_BUDGET_DEFAULT_CLOSING_DAY, referenceDate = dayjs()) => {
  const cycle = getBillingCycleRange(monthDate, closingDay);
  const today = dayjs(referenceDate).startOf('day');
  const weeks = [];
  let cursor = cycle.start;
  let index = 1;

  while (!cursor.isAfter(cycle.end)) {
    const candidateEnd = cursor.add(6, 'day');
    const weekEnd = candidateEnd.isAfter(cycle.end) ? cycle.end : candidateEnd;
    const days = weekEnd.diff(cursor, 'day') + 1;

    let status = 'futura';
    let currentDayInWeek = 0;
    let remainingDaysInWeek = days;
    let daysUntilStart = 0;
    let progressPercent = 0;

    if (today.isBefore(cursor)) {
      status = 'futura';
      daysUntilStart = cursor.diff(today, 'day');
    } else if (today.isAfter(weekEnd)) {
      status = 'concluida';
      currentDayInWeek = days;
      remainingDaysInWeek = 0;
      progressPercent = 100;
    } else {
      status = 'atual';
      currentDayInWeek = today.diff(cursor, 'day') + 1;
      remainingDaysInWeek = days - currentDayInWeek;
      progressPercent = Math.round((currentDayInWeek / days) * 100);
    }

    const dayItems = [];
    for (let offset = 0; offset < days; offset += 1) {
      const d = cursor.add(offset, 'day');
      const state = d.isBefore(today) ? 'passado' : d.isSame(today, 'day') ? 'hoje' : 'futuro';
      dayItems.push({
        dayNum: d.format('DD'),
        dateLabel: d.format('DD/MM'),
        weekdayShort: WEEKDAY_SHORT_LABELS[d.day()],
        weekdayFull: WEEKDAY_FULL_LABELS[d.day()],
        state
      });
    }

    weeks.push({
      index,
      start: cursor,
      end: weekEnd,
      startIso: cursor.format('YYYY-MM-DD'),
      endIso: weekEnd.format('YYYY-MM-DD'),
      startLabel: cursor.format('DD/MM'),
      endLabel: weekEnd.format('DD/MM'),
      rangeLabel: `${cursor.format('DD/MM')} a ${weekEnd.format('DD/MM')}`,
      days,
      status,
      currentDayInWeek,
      remainingDaysInWeek,
      daysUntilStart,
      progressPercent,
      dayItems
    });

    cursor = weekEnd.add(1, 'day');
    index += 1;
  }

  let cycleStatus = 'antes';
  let cycleElapsedDays = 0;
  let cycleRemainingDays = cycle.totalDays;
  let cycleProgressPercent = 0;
  let daysUntilCycleStart = 0;

  if (today.isBefore(cycle.start)) {
    cycleStatus = 'antes';
    daysUntilCycleStart = cycle.start.diff(today, 'day');
  } else if (today.isAfter(cycle.end)) {
    cycleStatus = 'encerrado';
    cycleElapsedDays = cycle.totalDays;
    cycleRemainingDays = 0;
    cycleProgressPercent = 100;
  } else {
    cycleStatus = 'em_andamento';
    cycleElapsedDays = today.diff(cycle.start, 'day') + 1;
    cycleRemainingDays = cycle.totalDays - cycleElapsedDays;
    cycleProgressPercent = Math.round((cycleElapsedDays / cycle.totalDays) * 100);
  }

  const currentWeek = weeks.find((w) => w.status === 'atual') || null;
  const remainingWeeksCount = weeks.filter((w) => w.status === 'atual' || w.status === 'futura').length;

  return {
    ...cycle,
    startLabel: cycle.start.format('DD/MM'),
    endLabel: cycle.end.format('DD/MM'),
    cycleRangeLabel: `${cycle.start.format('DD/MM')} a ${cycle.end.format('DD/MM')}`,
    today,
    todayLabel: today.format('DD/MM'),
    todayWeekday: WEEKDAY_FULL_LABELS[today.day()],
    todayWeekdayShort: WEEKDAY_SHORT_LABELS[today.day()],
    cycleStatus,
    cycleElapsedDays,
    cycleRemainingDays,
    cycleProgressPercent,
    daysUntilCycleStart,
    currentWeekIndex: currentWeek ? currentWeek.index : null,
    remainingWeeksCount,
    weeks
  };
};

const distributeWeeklyAmounts = (totalToDistribute, weeks, mode = 'proporcional') => {
  if (!Array.isArray(weeks) || !weeks.length) return [];
  const totalCents = Math.max(0, Math.round((Number(totalToDistribute) || 0) * 100));
  if (totalCents === 0) return weeks.map(() => 0);

  if (mode === 'igual') {
    const base = Math.floor(totalCents / weeks.length);
    const remainder = totalCents - base * weeks.length;
    return weeks.map((_, i) => (base + (i < remainder ? 1 : 0)) / 100);
  }

  const totalDays = weeks.reduce((sum, w) => sum + (Number(w.days) || 0), 0);
  if (totalDays <= 0) return weeks.map(() => 0);

  const shares = weeks.map((w, idx) => {
    const exact = (totalCents * w.days) / totalDays;
    const floor = Math.floor(exact);
    return { idx, floor, frac: exact - floor };
  });

  let remaining = totalCents - shares.reduce((sum, s) => sum + s.floor, 0);
  const byFrac = [...shares].sort((a, b) => (b.frac - a.frac) || (a.idx - b.idx));
  for (let i = 0; i < remaining; i += 1) {
    byFrac[i].floor += 1;
  }

  return shares.map((s) => s.floor / 100);
};

// Diferente dos cards individuais (Gabriel/Bárbara), aqui entram TODOS os gastos
// e aportes líquidos do mês — pagos, reservados e não pagos — para mostrar a
// margem real disponível até o fechamento do cartão.
const calculateWeeklyBudget = (entries, monthDate, options = {}) => {
  const {
    closingDay = WEEKLY_BUDGET_DEFAULT_CLOSING_DAY,
    mode = 'proporcional',
    customDistribuir = null,
    referenceDate = dayjs()
  } = options;

  const summary = calculateSummary(entries);
  const entradas = arredondaCentavos(summary.income);
  const gastos = arredondaCentavos(summary.expense + summary.investment);
  const margemDisponivel = arredondaCentavos(entradas - gastos);

  const hasCustomDistribuir = customDistribuir !== null && customDistribuir !== undefined && Number.isFinite(Number(customDistribuir));
  const valorDistribuir = hasCustomDistribuir
    ? Math.max(0, arredondaCentavos(Number(customDistribuir)))
    : Math.max(0, margemDisponivel);
  const sobraNoMes = arredondaCentavos(margemDisponivel - valorDistribuir);

  const cycle = buildBillingCycleWeeks(monthDate, closingDay, referenceDate);
  const amounts = distributeWeeklyAmounts(valorDistribuir, cycle.weeks, mode);
  const weeks = cycle.weeks.map((week, i) => {
    const amount = amounts[i] ?? 0;
    const dailyRate = week.days > 0 ? arredondaCentavos(amount / week.days) : 0;
    return { ...week, amount, dailyRate };
  });

  return {
    entradas,
    gastos,
    despesas: arredondaCentavos(summary.expense),
    investimentos: arredondaCentavos(summary.investment),
    margemDisponivel,
    valorDistribuir,
    hasCustomDistribuir,
    sobraNoMes,
    mode: mode === 'igual' ? 'igual' : 'proporcional',
    ...cycle,
    weeks
  };
};

const splitEntries = (entries) => ({
  income: entries
    .filter((e) => e.type === 'entrada')
    .sort(sortByPersonThenDescription),
  expense: entries
    .filter((e) => e.type === 'despesa')
    .sort(sortByPersonThenDescription),
  investment: entries
    .filter((e) => e.type === 'investimento' || e.type === 'resgate')
    .sort(sortByPersonThenDescription)
});

// Agrupa as despesas nas subseções Dia 5, Dia 20 e Sem período (com subtotais contabilizando cartão sem terceiros)
const groupExpensesByPayPeriod = (expenses = []) => {
  const defs = [
    { key: 'dia5', label: 'Dia 5', icon: 'calendar-check', hint: 'Gastos pagos no dia 5' },
    { key: 'dia20', label: 'Dia 20', icon: 'calendar2-check', hint: 'Gastos pagos no dia 20' },
    { key: '', label: 'Sem período', icon: 'inbox', hint: 'Toque em Dia 5 ou Dia 20 para organizar' }
  ];
  const valorDe = (entry) => (typeof valorContabil === 'function' ? valorContabil(entry) : (Number(entry?.value) || 0));
  const arredonda = (v) => Math.round((Number(v) || 0) * 100) / 100;

  return defs.map((def) => {
    const items = expenses.filter((e) => (typeof normalizePayPeriod === 'function' ? normalizePayPeriod(e?.pay_period) : (e?.pay_period || '')) === def.key);
    const subtotal = arredonda(items.reduce((acc, e) => acc + valorDe(e), 0));
    const paid = arredonda(items.filter((e) => e.status === 'pago').reduce((acc, e) => acc + valorDe(e), 0));
    return { ...def, entries: items, subtotal, paid };
  });
};

const getExpensesByCategory = (entries) =>
  entries
    .filter((e) => e.type === 'despesa')
    .reduce((acc, entry) => {
      acc[entry.category] = (acc[entry.category] ?? 0) + (typeof valorContabil === 'function' ? valorContabil(entry) : entry.value);
      return acc;
    }, {});

const entryToRow = (entry) => [
  entry.description,
  PERSON_LABELS[entry.person] ?? '',
  entry.category,
  TYPE_LABELS[entry.type],
  formatValuePlain(entry.value),
  STATUS_LABELS[entry.status],
  entry.observation ?? ''
];

// ============================================
// Gráficos
// ============================================

const destroyChart = (chart) => {
  if (chart) chart.destroy();
};

const updateCharts = (entries) => {
  const summary = calculateSummary(entries);
  const byCategory = getExpensesByCategory(entries);
  const { grid, text } = getChartTheme();

  destroyChart(chartIncomeExpense);
  destroyChart(chartCategories);

  chartIncomeExpense = new Chart($('#chartIncomeExpense'), {
    type: 'bar',
    data: {
      labels: ['Entradas', 'Despesas', 'Investimentos'],
      datasets: [{
        data: [summary.income, summary.expense, summary.investment],
        backgroundColor: ['#10b981', '#ef4444', '#8b5cf6'],
        borderRadius: 8
      }]
    },
    options: {
      responsive: true,
      plugins: {
        legend: { display: false },
        tooltip: { callbacks: { label: (ctx) => formatCurrency(ctx.raw) } }
      },
      scales: {
        x: { ticks: { color: text }, grid: { color: grid } },
        y: {
          beginAtZero: true,
          ticks: { color: text, callback: (v) => formatCurrency(v) },
          grid: { color: grid }
        }
      }
    }
  });

  const catLabels = Object.keys(byCategory);
  const catValues = Object.values(byCategory);

  chartCategories = new Chart($('#chartCategories'), {
    type: 'doughnut',
    data: {
      labels: catLabels.length ? catLabels : ['Sem despesas'],
      datasets: [{
        data: catValues.length ? catValues : [1],
        backgroundColor: catLabels.length
          ? CHART_COLORS.slice(0, catLabels.length)
          : ['#64748b'],
        borderWidth: 0
      }]
    },
    options: {
      responsive: true,
      plugins: {
        legend: {
          position: 'bottom',
          labels: { boxWidth: 12, padding: 10, font: { size: 11 }, color: text }
        },
        tooltip: {
          callbacks: {
            label: (ctx) => {
              if (!catValues.length) return 'Nenhuma despesa';
              const total = catValues.reduce((a, b) => a + b, 0);
              return `${formatCurrency(ctx.raw)} (${((ctx.raw / total) * 100).toFixed(1)}%)`;
            }
          }
        }
      }
    }
  });
};
