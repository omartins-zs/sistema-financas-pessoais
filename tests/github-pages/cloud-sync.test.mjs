import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const source = await readFile(new URL('../../cloud-sync.js', import.meta.url), 'utf8');

const createAppStorage = (meta = {}) => {
  const localValues = new Map([
    ['financas_casa_sync_meta', JSON.stringify(meta)]
  ]);
  const context = vm.createContext({
    FIREBASE_ENABLED: false,
    document: {
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: () => {},
      body: { classList: { toggle: () => {} } }
    },
    localStorage: {
      getItem: (key) => localValues.get(key) ?? null,
      setItem: (key, value) => localValues.set(key, String(value))
    },
    window: { addEventListener: () => {} },
    navigator: { onLine: true, userAgent: '' },
    console,
    setTimeout,
    clearTimeout
  });

  vm.runInContext(source, context, { filename: 'cloud-sync.js' });
  return vm.runInContext('AppStorage', context);
};

const createTransactionalStorage = async (initialRemote) => {
  const localValues = new Map();
  let currentRemote = initialRemote;
  let transactionAttempts = 0;
  let transactionWrites = 0;
  const docRef = {
    id: 'household',
    collection: () => ({ doc: () => ({ set: async () => {} }) })
  };
  const db = {
    enablePersistence: async () => {},
    collection: () => ({ doc: () => docRef }),
    runTransaction: async (callback) => {
      for (let attempt = 0; attempt < 2; attempt += 1) {
        let pendingWrite;
        const snapshotValue = currentRemote;
        const transaction = {
          get: async () => ({
            exists: Boolean(snapshotValue),
            data: () => ({ data: JSON.stringify(snapshotValue) })
          }),
          set: (_ref, value) => { transactionWrites += 1; pendingWrite = value; }
        };
        const result = await callback(transaction);
        transactionAttempts += 1;

        if (attempt === 0) {
          currentRemote = {
            ...currentRemote,
            '2026-12': [{ id: 'remote-new', description: 'Incluída durante conflito', _updatedAt: Date.now() }]
          };
          continue;
        }

        currentRemote = JSON.parse(pendingWrite.data);
        return result;
      }
    }
  };
  const auth = {
    currentUser: { uid: 'household', email: 'familia@example.test' },
    setPersistence: async () => {},
    onAuthStateChanged: (callback) => callback({ uid: 'household', email: 'familia@example.test' })
  };
  const firebase = {
    initializeApp: () => {},
    auth: () => auth,
    firestore: () => db
  };
  firebase.auth.Auth = { Persistence: { LOCAL: 'local' } };
  firebase.firestore.FieldValue = { serverTimestamp: () => 'server-time' };

  const toast = {
    classList: { add: () => {}, remove: () => {} },
    setAttribute: () => {},
    hidden: true
  };
  const context = vm.createContext({
    FIREBASE_ENABLED: true,
    firebaseConfig: {},
    firebase,
    document: {
      getElementById: () => null,
      createElement: () => toast,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: () => {},
      body: { classList: { toggle: () => {} }, appendChild: () => {} }
    },
    localStorage: {
      getItem: (key) => localValues.get(key) ?? null,
      setItem: (key, value) => localValues.set(key, String(value))
    },
    window: { addEventListener: () => {} },
    navigator: { onLine: true, userAgent: '' },
    TextEncoder,
    console: { warn: () => {}, error: () => {}, log: () => {} },
    setTimeout,
    clearTimeout
  });

  vm.runInContext(source, context, { filename: 'cloud-sync.js' });
  const storage = vm.runInContext('AppStorage', context);
  storage.init(() => {}, () => {});
  await new Promise((resolve) => setImmediate(resolve));

  return {
    storage,
    getRemote: () => currentRemote,
    getTransactionAttempts: () => transactionAttempts,
    getTransactionWrites: () => transactionWrites
  };
};

const plain = (value) => JSON.parse(JSON.stringify(value));

test('merge mantém lançamentos de meses diferentes nos dois aparelhos', () => {
  const storage = createAppStorage();
  const local = { '2026-11': [{ id: 'nov-1', description: 'Conta de novembro', _updatedAt: 200 }] };
  const remote = { '2026-10': [{ id: 'out-1', description: 'Conta de outubro', _updatedAt: 100 }] };

  const merged = plain(storage.mergeAllData(local, remote));

  assert.equal(merged['2026-10'][0].id, 'out-1');
  assert.equal(merged['2026-11'][0].id, 'nov-1');
});

test('merge escolhe a versão mais recente do mesmo lançamento', () => {
  const storage = createAppStorage();
  const local = { '2026-11': [{ id: 'conta', description: 'Valor novo', _updatedAt: 200 }] };
  const remote = { '2026-11': [{ id: 'conta', description: 'Valor antigo', _updatedAt: 100 }] };

  const merged = plain(storage.mergeAllData(local, remote));

  assert.equal(merged['2026-11'][0].description, 'Valor novo');
  assert.equal(merged['2026-11'][0]._updatedAt, 200);
});

test('merge respeita tombstone e não ressuscita lançamento excluído', () => {
  const storage = createAppStorage();
  const deletedAt = Date.now() - 1_000;
  const local = { __app: { _deleted: { conta: deletedAt } }, '2026-11': [] };
  const remote = { '2026-11': [{ id: 'conta', description: 'Excluída', _updatedAt: deletedAt - 1 }] };

  const merged = plain(storage.mergeAllData(local, remote));

  assert.deepEqual(merged['2026-11'], []);
  assert.equal(merged.__app._deleted.conta, deletedAt);
});

test('merge une aportes distintos e preserva a edição mais recente do mesmo aporte', () => {
  const storage = createAppStorage();
  const local = {
    __app: {
      metas: [{
        id: 'meta-1',
        nome: 'Reserva',
        _updatedAt: 200,
        aportes: [
          { id: 'aporte-1', valor: 50, _updatedAt: 100 },
          { id: 'aporte-2', valor: 75, _updatedAt: 200 }
        ]
      }]
    }
  };
  const remote = {
    __app: {
      metas: [{
        id: 'meta-1',
        nome: 'Reserva antiga',
        _updatedAt: 100,
        aportes: [
          { id: 'aporte-1', valor: 40, _updatedAt: 90 },
          { id: 'aporte-3', valor: 25, _updatedAt: 150 }
        ]
      }]
    }
  };

  const merged = plain(storage.mergeAllData(local, remote));
  const meta = merged.__app.metas.find((item) => item.id === 'meta-1');
  const aportes = Object.fromEntries(meta.aportes.map((aporte) => [aporte.id, aporte.valor]));

  assert.equal(meta.nome, 'Reserva');
  assert.deepEqual(aportes, { 'aporte-1': 50, 'aporte-2': 75, 'aporte-3': 25 });
});

test('transação relê o Firestore em conflito e preserva o mês remoto novo e a edição local', async () => {
  const harness = await createTransactionalStorage({
    '2026-10': [{ id: 'remote-old', description: 'Outubro', _updatedAt: Date.now() - 10_000 }]
  });

  harness.storage.save({
    '2026-11': [{ id: 'local-new', description: 'Novembro', _updatedAt: Date.now() }]
  });
  const saved = await harness.storage.flush();
  const result = plain(harness.getRemote());

  assert.equal(saved, true);
  assert.equal(harness.getTransactionAttempts(), 2);
  assert.equal(result['2026-10'][0].id, 'remote-old');
  assert.equal(result['2026-11'][0].id, 'local-new');
  assert.equal(result['2026-12'][0].id, 'remote-new');
});

test('bloqueia documento acima do limite seguro antes de escrever e mantém a cópia local pendente', async () => {
  const harness = await createTransactionalStorage({
    '2026-10': [{ id: 'remote-old', description: 'Outubro', _updatedAt: Date.now() - 10_000 }]
  });
  const local = {
    '2026-11': [{
      id: 'local-too-large',
      description: 'ç'.repeat(470_000),
      _updatedAt: Date.now()
    }]
  };

  harness.storage.save(local);
  const saved = await harness.storage.flush();

  assert.equal(saved, false);
  assert.equal(harness.storage.isDirty(), true);
  assert.equal(harness.getTransactionWrites(), 0);
  assert.equal(harness.getRemote()['2026-10'][0].id, 'remote-old');
});

test('carro desatualizado em um aparelho recebe o valor mais novo da nuvem', () => {
  const storage = createAppStorage({ syncedAt: 500, dirty: false });
  const local = { __app: { carro: [{ id: 'carro-1', nome: 'Onix', valorTotal: 1000, pagamentos: [], _updatedAt: 100 }] } };
  const remote = { __app: { carro: [{ id: 'carro-1', nome: 'Onix', valorTotal: 1000, pagamentos: [{ id: 'p1', valor: 650 }], _updatedAt: 400 }] } };

  // Aparelho sem edição pendente: a nuvem vence (antes a cópia local sempre vencia)
  const merged = plain(storage.mergeAllData(local, remote, false));
  const carro = merged.__app.carro[0];

  assert.equal(carro._updatedAt, 400);
  assert.deepEqual(carro.pagamentos.map((p) => p.id), ['p1']);
});

test('carro: une pagamentos registrados em aparelhos diferentes e respeita exclusão', () => {
  const storage = createAppStorage();
  const deletedAt = Date.now() - 1_000;
  const local = {
    __app: {
      _deleted: { 'p-excluido': deletedAt },
      carro: [{ id: 'carro-1', valorTotal: 1000, _updatedAt: 300, pagamentos: [{ id: 'p-local', valor: 100 }] }]
    }
  };
  const remote = {
    __app: {
      carro: [{ id: 'carro-1', valorTotal: 1000, _updatedAt: 200, pagamentos: [{ id: 'p-remoto', valor: 200 }, { id: 'p-excluido', valor: 50 }] }]
    }
  };

  const merged = plain(storage.mergeAllData(local, remote));
  const ids = merged.__app.carro[0].pagamentos.map((p) => p.id).sort();

  assert.deepEqual(ids, ['p-local', 'p-remoto']);
});

test('coleções novas de __app com itens id também são mescladas item a item', () => {
  const storage = createAppStorage();
  const local = { __app: { novaColecao: [{ id: 'a', v: 1, _updatedAt: 100 }] } };
  const remote = { __app: { novaColecao: [{ id: 'b', v: 2, _updatedAt: 100 }] } };

  const merged = plain(storage.mergeAllData(local, remote));

  assert.deepEqual(merged.__app.novaColecao.map((x) => x.id).sort(), ['a', 'b']);
});

test('aparelho sem cópia local cuja primeira leitura da nuvem falha busca de novo sozinho e mostra os dados', async () => {
  const localValues = new Map();
  const remoteData = { '2026-12': [{ id: 'conta-1', description: 'Luz', _updatedAt: 100 }] };
  let getCalls = 0;
  const docRef = {
    get: async () => {
      getCalls += 1;
      if (getCalls <= 2) { const e = new Error('client is offline'); e.code = 'unavailable'; throw e; }
      return { exists: true, data: () => ({ data: JSON.stringify(remoteData) }) };
    },
    onSnapshot: () => () => {},
    collection: () => ({ doc: () => ({ set: async () => {} }) })
  };
  const db = { enablePersistence: async () => {}, collection: () => ({ doc: () => docRef }) };
  const auth = {
    currentUser: { uid: 'household', email: 'familia@example.test' },
    setPersistence: async () => {},
    onAuthStateChanged: (cb) => cb({ uid: 'household', email: 'familia@example.test' })
  };
  const firebase = { initializeApp: () => {}, auth: () => auth, firestore: () => db };
  firebase.auth.Auth = { Persistence: { LOCAL: 'local' } };
  firebase.firestore.FieldValue = { serverTimestamp: () => 'server-time' };
  const toast = { classList: { add: () => {}, remove: () => {} }, setAttribute: () => {}, hidden: true };
  const fastTimeout = (fn, ms) => setTimeout(fn, Math.min(ms, 5));
  const context = vm.createContext({
    FIREBASE_ENABLED: true,
    firebaseConfig: {},
    firebase,
    document: {
      getElementById: () => null,
      createElement: () => toast,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: () => {},
      body: { classList: { toggle: () => {} }, appendChild: () => {} }
    },
    localStorage: { getItem: (k) => localValues.get(k) ?? null, setItem: (k, v) => localValues.set(k, String(v)) },
    window: { addEventListener: () => {} },
    navigator: { onLine: true, userAgent: '' },
    TextEncoder,
    console: { warn: () => {}, error: () => {}, log: () => {} },
    setTimeout: fastTimeout,
    clearTimeout
  });
  vm.runInContext(source, context, { filename: 'cloud-sync.js' });
  const storage = vm.runInContext('AppStorage', context);

  let recebido = null;
  storage.init(() => {}, (data) => { recebido = data; });
  await new Promise((resolve) => setImmediate(resolve));

  const inicial = await storage.load();
  assert.deepEqual(plain(inicial), {});

  for (let i = 0; i < 50 && !recebido; i += 1) await new Promise((r) => setTimeout(r, 5));
  assert.ok(recebido, 'os dados da nuvem chegaram depois da nova tentativa');
  assert.equal(recebido['2026-12'][0].id, 'conta-1');
});

test('se a nuvem continua sem responder e não há nada pendente, recarrega a página uma única vez', async () => {
  const localValues = new Map();
  const session = new Map();
  let reloads = 0;
  const docRef = {
    get: async () => { const e = new Error('IndexedDB closed'); e.code = 'unavailable'; throw e; },
    onSnapshot: () => () => {},
    collection: () => ({ doc: () => ({ set: async () => {} }) })
  };
  const db = { enablePersistence: async () => {}, collection: () => ({ doc: () => docRef }) };
  const auth = {
    currentUser: { uid: 'household', email: 'familia@example.test' },
    setPersistence: async () => {},
    onAuthStateChanged: (cb) => cb({ uid: 'household', email: 'familia@example.test' })
  };
  const firebase = { initializeApp: () => {}, auth: () => auth, firestore: () => db };
  firebase.auth.Auth = { Persistence: { LOCAL: 'local' } };
  firebase.firestore.FieldValue = { serverTimestamp: () => 'server-time' };
  const toast = { classList: { add: () => {}, remove: () => {} }, setAttribute: () => {}, hidden: true };
  const context = vm.createContext({
    FIREBASE_ENABLED: true,
    firebaseConfig: {},
    firebase,
    document: {
      getElementById: () => null,
      createElement: () => toast,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: () => {},
      body: { classList: { toggle: () => {} }, appendChild: () => {} }
    },
    localStorage: { getItem: (k) => localValues.get(k) ?? null, setItem: (k, v) => localValues.set(k, String(v)) },
    sessionStorage: { getItem: (k) => session.get(k) ?? null, setItem: (k, v) => session.set(k, String(v)) },
    window: { addEventListener: () => {}, location: { reload: () => { reloads += 1; } } },
    navigator: { onLine: true, userAgent: '' },
    TextEncoder,
    console: { warn: () => {}, error: () => {}, log: () => {} },
    setTimeout: (fn, ms) => setTimeout(fn, Math.min(ms, 5)),
    clearTimeout
  });
  vm.runInContext(source, context, { filename: 'cloud-sync.js' });
  const storage = vm.runInContext('AppStorage', context);
  storage.init(() => {}, () => {});
  await new Promise((resolve) => setImmediate(resolve));

  await storage.load();
  for (let i = 0; i < 80 && reloads === 0; i += 1) await new Promise((r) => setTimeout(r, 5));
  await new Promise((r) => setTimeout(r, 60));

  assert.equal(reloads, 1);
});

test('cache local vazio (fromCache sem exists) não finge nuvem vazia: tenta de novo até o servidor responder', async () => {
  const localValues = new Map();
  const remoteData = { '2026-12': [{ id: 'aluguel-1', description: 'Aluguel', _updatedAt: 200 }] };
  let serverCalls = 0;
  let dbSettingsApplied = null;
  const docRef = {
    get: async (opts) => {
      if (opts?.source === 'server') {
        serverCalls += 1;
        if (serverCalls === 1) {
          const e = new Error('timeout');
          e.code = 'unavailable';
          throw e;
        }
        return { exists: true, metadata: { fromCache: false }, data: () => ({ data: JSON.stringify(remoteData) }) };
      }
      // Fallback do cache local em aparelho novo devolve documento inexistente do cache
      return { exists: false, metadata: { fromCache: true }, data: () => undefined };
    },
    onSnapshot: () => () => {},
    collection: () => ({ doc: () => ({ set: async () => {} }) })
  };
  const db = {
    settings: (cfg) => { dbSettingsApplied = cfg; },
    enablePersistence: async () => {},
    collection: () => ({ doc: () => docRef })
  };
  const auth = {
    currentUser: { uid: 'household', email: 'familia@example.test' },
    setPersistence: async () => {},
    onAuthStateChanged: (cb) => cb({ uid: 'household', email: 'familia@example.test' })
  };
  const firebase = { initializeApp: () => {}, auth: () => auth, firestore: () => db };
  firebase.auth.Auth = { Persistence: { LOCAL: 'local' } };
  firebase.firestore.FieldValue = { serverTimestamp: () => 'server-time' };
  const toast = { classList: { add: () => {}, remove: () => {} }, setAttribute: () => {}, hidden: true };
  const context = vm.createContext({
    FIREBASE_ENABLED: true,
    firebaseConfig: {},
    firebase,
    document: {
      getElementById: () => null,
      createElement: () => toast,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: () => {},
      body: { classList: { toggle: () => {} }, appendChild: () => {} }
    },
    localStorage: { getItem: (k) => localValues.get(k) ?? null, setItem: (k, v) => localValues.set(k, String(v)) },
    window: { addEventListener: () => {} },
    navigator: { onLine: true, userAgent: '' },
    TextEncoder,
    console: { warn: () => {}, error: () => {}, log: () => {} },
    setTimeout: (fn, ms) => setTimeout(fn, Math.min(ms, 5)),
    clearTimeout
  });
  vm.runInContext(source, context, { filename: 'cloud-sync.js' });
  const storage = vm.runInContext('AppStorage', context);

  let recebido = null;
  storage.init(() => {}, (data) => { recebido = data; });
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(dbSettingsApplied?.experimentalAutoDetectLongPolling, true, 'ativa long-polling automático para redes móveis');

  const inicial = await storage.load();
  assert.deepEqual(plain(inicial), {});

  for (let i = 0; i < 60 && !recebido; i += 1) await new Promise((r) => setTimeout(r, 5));
  assert.ok(recebido, 'dados do servidor chegam após ignorar cache local vazio');
  assert.equal(recebido['2026-12'][0].id, 'aluguel-1');
});


test('quando o SDK do Firestore devolve exists=false falsamente, confirma via API REST e carrega os dados reais', async () => {
  const localValues = new Map();
  const remoteData = {
    '2026-12': [{ id: 'salario-1', description: 'Salário', _updatedAt: 500 }],
    __app: { carro: [{ id: 'carro-1', valorTotal: 1000, pagamentos: [{ id: 'p1', valor: 650 }], _updatedAt: 500 }] }
  };
  let enablePersistenceCalled = false;
  let restUrlCalled = '';
  const docRef = {
    // Reproduz exatamente o bug visto no Chrome após limpar cookies: SDK responde exists=false, fromCache=false
    get: async () => ({ exists: false, metadata: { fromCache: false }, data: () => undefined }),
    onSnapshot: () => () => {},
    collection: () => ({ doc: () => ({ set: async () => {} }) })
  };
  const db = {
    settings: () => {},
    enablePersistence: async () => { enablePersistenceCalled = true; },
    collection: () => ({ doc: () => docRef })
  };
  const auth = {
    currentUser: {
      uid: 'uid-casal',
      email: 'familia@example.test',
      getIdToken: async () => 'token-valido'
    },
    setPersistence: async () => {},
    onAuthStateChanged: (cb) => cb(auth.currentUser)
  };
  const firebase = { initializeApp: () => {}, auth: () => auth, firestore: () => db };
  firebase.auth.Auth = { Persistence: { LOCAL: 'local' } };
  firebase.firestore.FieldValue = { serverTimestamp: () => 'server-time' };
  const toast = { classList: { add: () => {}, remove: () => {} }, setAttribute: () => {}, hidden: true };

  const context = vm.createContext({
    FIREBASE_ENABLED: true,
    firebaseConfig: { projectId: 'financas-da-casa-c72c9' },
    firebase,
    fetch: async (url, opts) => {
      restUrlCalled = url;
      assert.equal(opts.headers.Authorization, 'Bearer token-valido');
      return {
        ok: true,
        status: 200,
        json: async () => ({
          fields: {
            data: { stringValue: JSON.stringify(remoteData) },
            appVersion: { stringValue: '20261219-2303' }
          }
        })
      };
    },
    AbortController,
    document: {
      getElementById: () => null,
      createElement: () => toast,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: () => {},
      body: { classList: { toggle: () => {} }, appendChild: () => {} }
    },
    localStorage: { getItem: (k) => localValues.get(k) ?? null, setItem: (k, v) => localValues.set(k, String(v)) },
    window: { addEventListener: () => {} },
    navigator: { onLine: true, userAgent: '' },
    TextEncoder,
    console: { warn: () => {}, error: () => {}, log: () => {} },
    setTimeout,
    clearTimeout
  });
  vm.runInContext(source, context, { filename: 'cloud-sync.js' });
  const storage = vm.runInContext('AppStorage', context);

  storage.init(() => {}, () => {});
  await new Promise((resolve) => setImmediate(resolve));

  const loaded = plain(await storage.load());

  assert.equal(enablePersistenceCalled, false, 'não ativa enablePersistence (evita corrupção do IndexedDB do SDK)');
  assert.match(restUrlCalled, /firestore\.googleapis\.com\/v1\/projects\/financas-da-casa-c72c9\/databases\/\(default\)\/documents\/financas\/uid-casal$/);
  assert.equal(loaded['2026-12'][0].id, 'salario-1');
  assert.equal(loaded.__app.carro[0].pagamentos[0].valor, 650);
});

test('quando a API REST confirma 404 (conta nova de verdade), carga retorna vazio sem erro', async () => {
  const localValues = new Map();
  const docRef = {
    get: async () => ({ exists: false, metadata: { fromCache: false }, data: () => undefined }),
    onSnapshot: () => () => {},
    collection: () => ({ doc: () => ({ set: async () => {} }) })
  };
  const db = { settings: () => {}, collection: () => ({ doc: () => docRef }) };
  const auth = {
    currentUser: { uid: 'uid-novo', email: 'novo@example.test', getIdToken: async () => 'tok' },
    setPersistence: async () => {},
    onAuthStateChanged: (cb) => cb(auth.currentUser)
  };
  const firebase = { initializeApp: () => {}, auth: () => auth, firestore: () => db };
  firebase.auth.Auth = { Persistence: { LOCAL: 'local' } };
  firebase.firestore.FieldValue = { serverTimestamp: () => 'server-time' };
  const toast = { classList: { add: () => {}, remove: () => {} }, setAttribute: () => {}, hidden: true };

  const context = vm.createContext({
    FIREBASE_ENABLED: true,
    firebaseConfig: { projectId: 'financas-da-casa-c72c9' },
    firebase,
    fetch: async () => ({ ok: false, status: 404 }),
    AbortController,
    document: {
      getElementById: () => null,
      createElement: () => toast,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: () => {},
      body: { classList: { toggle: () => {} }, appendChild: () => {} }
    },
    localStorage: { getItem: (k) => localValues.get(k) ?? null, setItem: (k, v) => localValues.set(k, String(v)) },
    window: { addEventListener: () => {} },
    navigator: { onLine: true, userAgent: '' },
    TextEncoder,
    console: { warn: () => {}, error: () => {}, log: () => {} },
    setTimeout,
    clearTimeout
  });
  vm.runInContext(source, context, { filename: 'cloud-sync.js' });
  const storage = vm.runInContext('AppStorage', context);

  storage.init(() => {}, () => {});
  await new Promise((resolve) => setImmediate(resolve));

  const loaded = plain(await storage.load());
  assert.deepEqual(loaded, {});
});
