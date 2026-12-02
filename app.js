'use strict';
/* Pedidos — app de pedidos para fornecedores via WhatsApp.
   Tudo roda no próprio aparelho: dados salvos no localStorage, sem servidor. */

(() => {
  const KEY = 'pedidos.v1';
  const UNITS = {
    un: { short: 'un', one: 'unidade', many: 'unidades', label: 'Unidade' },
    cx: { short: 'cx', one: 'caixa', many: 'caixas', label: 'Caixa' },
    fd: { short: 'fd', one: 'fardo', many: 'fardos', label: 'Fardo' },
  };
  const MAX_QTY = 99999;

  // ---------- Estado ----------
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

  function seed() {
    const ed = { id: uid(), name: 'Edmilson', phone: '2799259237' };
    const mk = (name, unit, category) => ({ id: uid(), name, unit, category, suppliers: [] });
    return {
      suppliers: [ed],
      products: [
        mk('Coca-Cola 2L', 'fd', 'Bebidas'),
        mk('Guaraná 2L', 'fd', 'Bebidas'),
        mk('Água mineral 500ml', 'fd', 'Bebidas'),
        mk('Arroz 5kg', 'fd', 'Mercearia'),
        mk('Feijão 1kg', 'fd', 'Mercearia'),
        mk('Óleo de soja 900ml', 'cx', 'Mercearia'),
        mk('Detergente 500ml', 'cx', 'Limpeza'),
      ],
      drafts: {},
      history: [],
      settings: { storeName: '' },
      current: ed.id,
    };
  }

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return seed();
      return sanitize(JSON.parse(raw));
    } catch (e) {
      console.error(e);
      return seed();
    }
  }

  // Garante formato válido (também usado ao importar backup)
  function sanitize(d) {
    if (!d || typeof d !== 'object') throw new Error('Arquivo inválido');
    const str = (v, max = 120) => String(v ?? '').slice(0, max);
    const suppliers = (Array.isArray(d.suppliers) ? d.suppliers : [])
      .filter(s => s && s.id && s.name)
      .map(s => ({ id: str(s.id, 40), name: str(s.name, 60), phone: str(s.phone, 30) }));
    const sIds = new Set(suppliers.map(s => s.id));
    const products = (Array.isArray(d.products) ? d.products : [])
      .filter(p => p && p.id && p.name)
      .map(p => ({
        id: str(p.id, 40), name: str(p.name, 80), category: str(p.category, 40),
        unit: UNITS[p.unit] ? p.unit : 'un',
        suppliers: (Array.isArray(p.suppliers) ? p.suppliers : []).filter(x => sIds.has(x)),
      }));
    const pIds = new Set(products.map(p => p.id));
    const drafts = {};
    if (d.drafts && typeof d.drafts === 'object') {
      for (const [sid, items] of Object.entries(d.drafts)) {
        if (!sIds.has(sid) || !items || typeof items !== 'object') continue;
        drafts[sid] = {};
        for (const [pid, it] of Object.entries(items)) {
          const q = Math.floor(Number(it && it.qty));
          if (pIds.has(pid) && q > 0 && UNITS[it.unit]) drafts[sid][pid] = { qty: Math.min(q, MAX_QTY), unit: it.unit };
        }
      }
    }
    const history = (Array.isArray(d.history) ? d.history : []).slice(0, 300).map(h => ({
      id: str(h.id, 40) || uid(), supplierId: str(h.supplierId, 40), supplierName: str(h.supplierName, 60),
      phone: str(h.phone, 30), date: Number(h.date) || Date.now(), note: str(h.note, 500),
      items: (Array.isArray(h.items) ? h.items : []).map(i => ({
        productId: str(i.productId, 40), name: str(i.name, 80),
        qty: Math.max(1, Math.floor(Number(i.qty)) || 1), unit: UNITS[i.unit] ? i.unit : 'un',
      })),
    }));
    return {
      suppliers, products, drafts, history,
      settings: { storeName: str(d.settings && d.settings.storeName, 60) },
      current: sIds.has(d.current) ? d.current : (suppliers[0] && suppliers[0].id) || null,
    };
  }

  let db = load();
  const save = () => {
    try { localStorage.setItem(KEY, JSON.stringify(db)); }
    catch (e) { toast('Não foi possível salvar (armazenamento cheio?)'); }
  };
  save();

  // ---------- Utilidades ----------
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const byName = (a, b) => a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' });
  const initials = n => n.trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase();
  const qtyShort = (q, u) => `${q} ${UNITS[u].short}`;
  const qtyLong = (q, u) => `${q} ${q === 1 ? UNITS[u].one : UNITS[u].many}`;
  const fmtDate = t => new Date(t).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const supplier = id => db.suppliers.find(s => s.id === id);
  const product = id => db.products.find(p => p.id === id);
  const draft = sid => (db.drafts[sid] ||= {});
  const draftCount = sid => Object.keys(db.drafts[sid] || {}).length;

  function waNumber(phone) {
    let d = String(phone).replace(/\D/g, '').replace(/^0+/, '');
    if (d.length === 10 || d.length === 11) d = '55' + d;
    return d;
  }
  const validPhone = p => { const n = waNumber(p); return n.length >= 12 && n.length <= 13; };
  const fmtPhone = p => {
    const d = String(p).replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '');
    if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
    if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
    return p;
  };

  let toastTimer;
  function toast(msg, actionLabel, action) {
    const t = $('#toast');
    t.innerHTML = `<span>${esc(msg)}</span>` + (actionLabel ? `<button>${esc(actionLabel)}</button>` : '');
    t.hidden = false;
    if (actionLabel) t.querySelector('button').onclick = () => { t.hidden = true; action(); };
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (t.hidden = true), actionLabel ? 5000 : 2500);
  }

  function vibrate() { try { navigator.vibrate && navigator.vibrate(12); } catch (_) {} }

  // ---------- Navegação ----------
  let tab = 'pedido';
  const ui = { search: '', prodSearch: '', showAll: false };
  const TITLES = { pedido: 'Fazer pedido', produtos: 'Produtos', fornecedores: 'Fornecedores', historico: 'Histórico', ajustes: 'Ajustes' };

  function go(t) {
    tab = t;
    document.querySelectorAll('.tabbar button').forEach(b => b.classList.toggle('active', b.dataset.tab === t));
    window.scrollTo(0, 0);
    render();
  }

  function render() {
    $('#title').textContent = TITLES[tab];
    const top = $('#topAction');
    top.hidden = !(tab === 'produtos' || tab === 'fornecedores');
    top.textContent = '+';
    top.setAttribute('aria-label', tab === 'produtos' ? 'Novo produto' : 'Novo fornecedor');
    const v = $('#view');
    ({ pedido: viewPedido, produtos: viewProdutos, fornecedores: viewFornecedores, historico: viewHistorico, ajustes: viewAjustes })[tab](v);
    updateCartBar();
  }

  function updateCartBar() {
    const n = tab === 'pedido' && db.current ? draftCount(db.current) : 0;
    $('#cartBar').hidden = n === 0 || !$('#sheet').hidden;
    $('#cartCount').textContent = n === 1 ? '1 item' : `${n} itens`;
  }

  const searchBox = (id, value, ph) => `
    <label class="search">
      <svg viewBox="0 0 24 24"><path d="M10 2a8 8 0 0 1 6.32 12.9l5.39 5.4-1.41 1.4-5.4-5.39A8 8 0 1 1 10 2Zm0 2a6 6 0 1 0 0 12 6 6 0 0 0 0-12Z"/></svg>
      <input id="${id}" type="search" placeholder="${esc(ph)}" value="${esc(value)}" autocomplete="off" enterkeyhint="search">
      ${value ? `<button class="clear" data-act="clear-search" data-target="${id}" aria-label="Limpar">×</button>` : ''}
    </label>`;

  function groupByCategory(list) {
    const groups = new Map();
    list.slice().sort(byName).forEach(p => {
      const c = p.category.trim() || 'Sem categoria';
      if (!groups.has(c)) groups.set(c, []);
      groups.get(c).push(p);
    });
    return [...groups.entries()].sort((a, b) =>
      a[0] === 'Sem categoria' ? 1 : b[0] === 'Sem categoria' ? -1 : a[0].localeCompare(b[0], 'pt-BR'));
  }

  // ---------- Tela: Pedido ----------
  function viewPedido(v) {
    if (!db.suppliers.length) {
      v.innerHTML = `<div class="empty"><b>Nenhum fornecedor ainda</b>Cadastre um fornecedor com o WhatsApp dele para começar.<button class="btn" data-act="new-supplier">Cadastrar fornecedor</button></div>`;
      return;
    }
    if (!supplier(db.current)) db.current = db.suppliers[0].id;
    const sid = db.current;
    const d = draft(sid);
    const chips = db.suppliers.slice().sort(byName).map(s => {
      const n = draftCount(s.id);
      return `<button class="chip ${s.id === sid ? 'active' : ''}" data-act="pick-supplier" data-id="${esc(s.id)}">${esc(s.name)}${n ? `<span class="dot">${n}</span>` : ''}</button>`;
    }).join('');

    const q = norm(ui.search.trim());
    const forSupplier = p => !p.suppliers.length || p.suppliers.includes(sid) || d[p.id];
    let list = db.products.filter(p => ui.showAll || forSupplier(p));
    const hidden = db.products.length - list.length;
    if (q) list = list.filter(p => norm(p.name + ' ' + p.category).includes(q));

    let body;
    if (!db.products.length) {
      body = `<div class="empty"><b>Nenhum produto cadastrado</b>Cadastre seus produtos para montar os pedidos.<button class="btn" data-act="new-product">Cadastrar produto</button></div>`;
    } else if (!list.length) {
      body = `<div class="empty"><b>Nada encontrado</b>${q ? `Nenhum produto com “${esc(ui.search)}”.<button class="btn secondary" data-act="new-product" data-name="${esc(ui.search)}">Cadastrar “${esc(ui.search)}”</button>` : ''}</div>`;
    } else {
      body = groupByCategory(list).map(([cat, items]) => `
        <div class="group-title">${esc(cat)}</div>
        ${items.map(p => {
          const it = d[p.id];
          return `<button class="item ${it ? 'selected' : ''}" data-act="qty" data-id="${esc(p.id)}">
            <div class="info"><div class="name">${esc(p.name)}</div><div class="sub">Pedido em ${UNITS[p.unit].many}</div></div>
            ${it ? `<span class="qty-badge">${esc(qtyShort(it.qty, it.unit))}</span>` : '<span class="plus">+</span>'}
          </button>`;
        }).join('')}`).join('');
    }
    const toggle = (hidden > 0 || ui.showAll) && db.products.length
      ? `<button class="btn ghost" data-act="toggle-all">${ui.showAll ? 'Mostrar só os produtos deste fornecedor' : `Mostrar todos os produtos (${hidden} de outros fornecedores)`}</button>` : '';

    v.innerHTML = `<div class="chips">${chips}</div>${searchBox('search', ui.search, 'Buscar produto…')}<div class="list">${body}</div>${toggle}`;
  }

  function openQty(pid) {
    const p = product(pid);
    if (!p) return;
    const sid = db.current;
    const existing = draft(sid)[pid];
    let unit = existing ? existing.unit : p.unit;
    openSheet(`
      <h2>${esc(p.name)}</h2>
      <p class="hint">Pedido para ${esc(supplier(sid).name)}</p>
      <div class="seg" role="radiogroup">
        ${Object.entries(UNITS).map(([k, u]) => `<button type="button" data-unit="${k}" class="${k === unit ? 'active' : ''}">${u.label}</button>`).join('')}
      </div>
      <form id="qtyForm" autocomplete="off">
        <div class="stepper">
          <button type="button" data-step="-1" aria-label="Diminuir">−</button>
          <input id="qtyInput" type="text" inputmode="numeric" pattern="[0-9]*" value="${existing ? existing.qty : ''}" placeholder="0" aria-label="Quantidade" enterkeyhint="done">
          <button type="button" data-step="1" aria-label="Aumentar">+</button>
        </div>
        <div class="quick">${[1, 2, 5, 10, 20].map(n => `<button type="button" data-set="${n}">${n}</button>`).join('')}</div>
        <div class="row">
          ${existing ? '<button type="button" class="btn danger" data-act="remove-item">Remover</button>' : ''}
          <button type="submit" class="btn">${existing ? 'Atualizar' : 'Adicionar'}</button>
        </div>
      </form>`);
    const input = $('#qtyInput');
    const sheet = $('#sheet');
    const getQ = () => Math.min(MAX_QTY, Math.max(0, parseInt(input.value.replace(/\D/g, ''), 10) || 0));
    input.addEventListener('input', () => { input.value = input.value.replace(/\D/g, '').slice(0, 5); });
    sheet.querySelectorAll('[data-unit]').forEach(b => b.onclick = () => {
      unit = b.dataset.unit;
      sheet.querySelectorAll('[data-unit]').forEach(x => x.classList.toggle('active', x === b));
      vibrate();
    });
    sheet.querySelectorAll('[data-step]').forEach(b => b.onclick = () => {
      input.value = Math.max(0, getQ() + Number(b.dataset.step)) || '';
      vibrate();
    });
    sheet.querySelectorAll('[data-set]').forEach(b => b.onclick = () => { input.value = b.dataset.set; vibrate(); input.focus(); });
    const rm = sheet.querySelector('[data-act="remove-item"]');
    if (rm) rm.onclick = () => { delete draft(sid)[pid]; save(); closeSheet(); render(); };
    $('#qtyForm').onsubmit = e => {
      e.preventDefault();
      const q = getQ();
      if (q <= 0) { delete draft(sid)[pid]; }
      else draft(sid)[pid] = { qty: q, unit };
      save(); vibrate(); closeSheet(); render();
      if (q > 0 && ui.search) {
        ui.search = ''; render();
        const s = $('#search'); if (s) s.focus();
      }
    };
    setTimeout(() => { input.focus(); input.select(); }, 60);
  }

  function buildMessage(sid, items, note) {
    const s = supplier(sid) || { name: '' };
    const store = db.settings.storeName.trim();
    const lines = items.map(i => `• ${qtyLong(i.qty, i.unit)} — ${i.name}`);
    let msg = `Olá, ${s.name}! Segue o pedido${store ? ` da *${store}*` : ''}:\n\n${lines.join('\n')}`;
    if (note && note.trim()) msg += `\n\n*Obs.:* ${note.trim()}`;
    msg += `\n\nTotal: ${items.length} ${items.length === 1 ? 'item' : 'itens'}\nObrigado!`;
    return msg;
  }

  function draftItems(sid) {
    return Object.entries(draft(sid))
      .map(([pid, it]) => ({ productId: pid, name: (product(pid) || {}).name, qty: it.qty, unit: it.unit }))
      .filter(i => i.name)
      .sort(byName);
  }

  function openWhatsApp(phone, msg) {
    const url = `https://wa.me/${waNumber(phone)}?text=${encodeURIComponent(msg)}`;
    const a = document.createElement('a');
    a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer';
    document.body.appendChild(a); a.click(); a.remove();
  }

  function openReview() {
    const sid = db.current;
    const s = supplier(sid);
    const items = draftItems(sid);
    if (!items.length) return;
    openSheet(`
      <h2>Pedido para ${esc(s.name)}</h2>
      <p class="hint">${s.phone ? `WhatsApp ${esc(fmtPhone(s.phone))}` : 'Sem WhatsApp cadastrado'} · ${items.length} ${items.length === 1 ? 'item' : 'itens'}</p>
      <div class="review">
        ${items.map(i => `<div class="review-line">
          <span class="q">${esc(qtyShort(i.qty, i.unit))}</span>
          <span class="n">${esc(i.name)}</span>
          <button data-edit="${esc(i.productId)}" aria-label="Editar">✎</button>
          <button data-del="${esc(i.productId)}" aria-label="Remover">×</button>
        </div>`).join('')}
      </div>
      <label class="field"><span>Observação (opcional)</span><textarea id="note" rows="2" maxlength="500" placeholder="Ex.: entregar até sexta"></textarea></label>
      <button class="btn wa" id="sendBtn">
        <svg viewBox="0 0 24 24"><path fill="currentColor" d="M12.04 2a9.9 9.9 0 0 0-8.5 15l-1.4 5 5.2-1.36A9.9 9.9 0 1 0 12.04 2Z"/></svg>
        Enviar pelo WhatsApp
      </button>
      <div class="row" style="margin-top:8px">
        <button class="btn ghost" id="copyBtn">Copiar texto</button>
        <button class="btn ghost" id="clearBtn">Limpar pedido</button>
      </div>`);
    const sheet = $('#sheet');
    sheet.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => { closeSheet(true); openQty(b.dataset.edit); });
    sheet.querySelectorAll('[data-del]').forEach(b => b.onclick = () => {
      delete draft(sid)[b.dataset.del]; save();
      if (draftCount(sid)) { closeSheet(true); openReview(); } else { closeSheet(); }
      render();
    });
    $('#copyBtn').onclick = async () => {
      const msg = buildMessage(sid, items, $('#note').value);
      try { await navigator.clipboard.writeText(msg); toast('Texto copiado'); } catch (_) { toast('Não foi possível copiar'); }
    };
    $('#clearBtn').onclick = () => {
      const backup = { ...draft(sid) };
      db.drafts[sid] = {}; save(); closeSheet(); render();
      toast('Pedido limpo', 'Desfazer', () => { db.drafts[sid] = backup; save(); render(); });
    };
    $('#sendBtn').onclick = () => {
      if (!validPhone(s.phone)) {
        toast('Cadastre um WhatsApp válido para este fornecedor');
        closeSheet(); editSupplier(sid); return;
      }
      const note = $('#note').value;
      const msg = buildMessage(sid, items, note);
      db.history.unshift({ id: uid(), supplierId: sid, supplierName: s.name, phone: s.phone, date: Date.now(), note: note.trim(), items });
      db.history = db.history.slice(0, 300);
      db.drafts[sid] = {};
      save();
      openWhatsApp(s.phone, msg);
      closeSheet(); render();
      toast('Pedido enviado e salvo no histórico');
    };
  }

  // ---------- Tela: Produtos ----------
  function viewProdutos(v) {
    const q = norm(ui.prodSearch.trim());
    const list = db.products.filter(p => !q || norm(p.name + ' ' + p.category).includes(q));
    let body;
    if (!db.products.length) body = `<div class="empty"><b>Nenhum produto</b>Toque em + para cadastrar ou cole uma lista de uma vez.</div>`;
    else if (!list.length) body = `<div class="empty"><b>Nada encontrado</b></div>`;
    else body = groupByCategory(list).map(([cat, items]) => `
      <div class="group-title">${esc(cat)} · ${items.length}</div>
      ${items.map(p => {
        const sup = p.suppliers.length ? p.suppliers.map(id => (supplier(id) || {}).name).filter(Boolean).join(', ') : 'Todos os fornecedores';
        return `<button class="item" data-act="edit-product" data-id="${esc(p.id)}">
          <div class="info"><div class="name">${esc(p.name)}</div><div class="sub">${esc(UNITS[p.unit].label)} · ${esc(sup)}</div></div>
          <span class="chev">›</span></button>`;
      }).join('')}`).join('');
    v.innerHTML = `${searchBox('prodSearch', ui.prodSearch, 'Buscar produto…')}
      <div class="row" style="margin-bottom:12px">
        <button class="btn secondary" data-act="new-product">+ Novo produto</button>
        <button class="btn secondary" data-act="bulk-products">Colar lista</button>
      </div>
      <div class="list">${body}</div>`;
  }

  function categories() {
    return [...new Set(db.products.map(p => p.category.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }

  function supplierChecks(selected) {
    if (!db.suppliers.length) return '<small>Cadastre fornecedores para vincular.</small>';
    return `<div class="checks">${db.suppliers.slice().sort(byName).map(s =>
      `<label><input type="checkbox" name="sup" value="${esc(s.id)}" ${selected.includes(s.id) ? 'checked' : ''}>${esc(s.name)}</label>`).join('')}</div>`;
  }

  function editProduct(id, presetName = '') {
    const p = id ? product(id) : null;
    let unit = p ? p.unit : (editProduct.lastUnit || 'un');
    const lastCat = editProduct.lastCat || '';
    openSheet(`
      <h2>${p ? 'Editar produto' : 'Novo produto'}</h2>
      <form id="prodForm" autocomplete="off">
        <label class="field"><span>Nome</span><input id="pName" required maxlength="80" value="${esc(p ? p.name : presetName)}" placeholder="Ex.: Coca-Cola 2L" enterkeyhint="done"></label>
        <label class="field"><span>Categoria (opcional)</span><input id="pCat" list="catList" maxlength="40" value="${esc(p ? p.category : lastCat)}" placeholder="Ex.: Bebidas">
          <datalist id="catList">${categories().map(c => `<option value="${esc(c)}">`).join('')}</datalist></label>
        <div class="field"><span>Unidade padrão</span>
          <div class="seg">${Object.entries(UNITS).map(([k, u]) => `<button type="button" data-unit="${k}" class="${k === unit ? 'active' : ''}">${u.label}</button>`).join('')}</div>
        </div>
        <div class="field"><span>Fornecedores que vendem</span>${supplierChecks(p ? p.suppliers : [])}
          <small>Nenhum marcado = aparece para todos.</small></div>
        <button type="submit" class="btn">Salvar</button>
        ${p ? '' : '<button type="button" class="btn secondary" id="saveNext" style="margin-top:8px">Salvar e cadastrar outro</button>'}
        ${p ? '<button type="button" class="btn danger" id="delProd" style="margin-top:8px">Excluir produto</button>' : ''}
      </form>`);
    const sheet = $('#sheet');
    sheet.querySelectorAll('[data-unit]').forEach(b => b.onclick = () => {
      unit = b.dataset.unit;
      sheet.querySelectorAll('[data-unit]').forEach(x => x.classList.toggle('active', x === b));
    });
    const doSave = again => {
      const name = $('#pName').value.trim();
      if (!name) { $('#pName').focus(); return; }
      const dup = db.products.find(x => norm(x.name) === norm(name) && x.id !== id);
      if (dup) { toast('Já existe um produto com esse nome'); $('#pName').focus(); return; }
      const data = {
        name, category: $('#pCat').value.trim(), unit,
        suppliers: [...sheet.querySelectorAll('input[name="sup"]:checked')].map(i => i.value),
      };
      if (p) Object.assign(p, data); else db.products.push({ id: uid(), ...data });
      editProduct.lastUnit = unit; editProduct.lastCat = data.category;
      save();
      if (again) { closeSheet(true); editProduct(null); toast(`“${name}” salvo`); }
      else { closeSheet(); toast(p ? 'Produto atualizado' : 'Produto cadastrado'); }
      render();
    };
    $('#prodForm').onsubmit = e => { e.preventDefault(); doSave(false); };
    const next = $('#saveNext'); if (next) next.onclick = () => doSave(true);
    const del = $('#delProd');
    if (del) del.onclick = () => {
      const idx = db.products.indexOf(p);
      const removedDrafts = {};
      db.products.splice(idx, 1);
      for (const [sid, items] of Object.entries(db.drafts)) if (items[p.id]) { removedDrafts[sid] = items[p.id]; delete items[p.id]; }
      save(); closeSheet(); render();
      toast('Produto excluído', 'Desfazer', () => {
        db.products.splice(idx, 0, p);
        for (const [sid, it] of Object.entries(removedDrafts)) draft(sid)[p.id] = it;
        save(); render();
      });
    };
    if (!p) setTimeout(() => $('#pName').focus(), 60);
  }

  function bulkProducts() {
    openSheet(`
      <h2>Colar lista de produtos</h2>
      <p class="hint">Um produto por linha. Ótimo para cadastrar tudo de uma vez.</p>
      <form id="bulkForm">
        <label class="field"><textarea id="bulkText" rows="8" placeholder="Coca-Cola 2L&#10;Guaraná 2L&#10;Água 500ml"></textarea></label>
        <label class="field"><span>Categoria (opcional)</span><input id="bulkCat" list="catList2" maxlength="40">
          <datalist id="catList2">${categories().map(c => `<option value="${esc(c)}">`).join('')}</datalist></label>
        <div class="field"><span>Unidade padrão</span>
          <div class="seg">${Object.entries(UNITS).map(([k, u]) => `<button type="button" data-unit="${k}" class="${k === 'un' ? 'active' : ''}">${u.label}</button>`).join('')}</div></div>
        <div class="field"><span>Fornecedores que vendem</span>${supplierChecks([])}</div>
        <button type="submit" class="btn">Cadastrar</button>
      </form>`);
    const sheet = $('#sheet');
    let unit = 'un';
    sheet.querySelectorAll('[data-unit]').forEach(b => b.onclick = () => {
      unit = b.dataset.unit;
      sheet.querySelectorAll('[data-unit]').forEach(x => x.classList.toggle('active', x === b));
    });
    $('#bulkForm').onsubmit = e => {
      e.preventDefault();
      const existing = new Set(db.products.map(p => norm(p.name)));
      const cat = $('#bulkCat').value.trim();
      const sups = [...sheet.querySelectorAll('input[name="sup"]:checked')].map(i => i.value);
      let added = 0, skipped = 0;
      $('#bulkText').value.split('\n').map(l => l.replace(/^[\s•\-*\d.)]+/, '').trim().slice(0, 80)).filter(Boolean).forEach(name => {
        if (existing.has(norm(name))) { skipped++; return; }
        existing.add(norm(name));
        db.products.push({ id: uid(), name, category: cat, unit, suppliers: sups });
        added++;
      });
      save(); closeSheet(); render();
      toast(`${added} cadastrado(s)${skipped ? `, ${skipped} já existia(m)` : ''}`);
    };
    setTimeout(() => $('#bulkText').focus(), 60);
  }

  // ---------- Tela: Fornecedores ----------
  function viewFornecedores(v) {
    const list = db.suppliers.slice().sort(byName);
    v.innerHTML = list.length ? `<div class="list">${list.map(s => `
      <button class="item" data-act="edit-supplier" data-id="${esc(s.id)}">
        <span class="avatar">${esc(initials(s.name))}</span>
        <div class="info"><div class="name">${esc(s.name)}</div><div class="sub">${s.phone ? esc(fmtPhone(s.phone)) : 'Sem WhatsApp'}${validPhone(s.phone) ? '' : ' ⚠️'}</div></div>
        <span class="chev">›</span></button>`).join('')}</div>`
      : `<div class="empty"><b>Nenhum fornecedor</b>Toque em + para cadastrar.<button class="btn" data-act="new-supplier">Cadastrar fornecedor</button></div>`;
  }

  function editSupplier(id) {
    const s = id ? supplier(id) : null;
    openSheet(`
      <h2>${s ? 'Editar fornecedor' : 'Novo fornecedor'}</h2>
      <form id="supForm" autocomplete="off">
        <label class="field"><span>Nome</span><input id="sName" required maxlength="60" value="${esc(s ? s.name : '')}" placeholder="Ex.: Edmilson"></label>
        <label class="field"><span>WhatsApp (com DDD)</span><input id="sPhone" type="tel" inputmode="tel" maxlength="30" value="${esc(s ? s.phone : '')}" placeholder="(27) 99999-9999">
          <small>O pedido é enviado para este número.</small></label>
        <button type="submit" class="btn">Salvar</button>
        ${s ? '<button type="button" class="btn secondary" id="testWa" style="margin-top:8px">Abrir conversa no WhatsApp</button>' : ''}
        ${s ? '<button type="button" class="btn danger" id="delSup" style="margin-top:8px">Excluir fornecedor</button>' : ''}
      </form>`);
    $('#supForm').onsubmit = e => {
      e.preventDefault();
      const name = $('#sName').value.trim();
      const phone = $('#sPhone').value.trim();
      if (!name) return $('#sName').focus();
      if (!validPhone(phone)) { toast('WhatsApp inválido. Use DDD + número.'); return $('#sPhone').focus(); }
      if (s) Object.assign(s, { name, phone });
      else { const n = { id: uid(), name, phone }; db.suppliers.push(n); if (!db.current) db.current = n.id; }
      save(); closeSheet(); render();
      toast(s ? 'Fornecedor atualizado' : 'Fornecedor cadastrado');
    };
    const t = $('#testWa');
    if (t) t.onclick = () => validPhone(s.phone) ? openWhatsApp(s.phone, '') : toast('WhatsApp inválido');
    const del = $('#delSup');
    if (del) del.onclick = () => {
      if (!confirm(`Excluir o fornecedor ${s.name}? O histórico de pedidos é mantido.`)) return;
      db.suppliers = db.suppliers.filter(x => x.id !== s.id);
      delete db.drafts[s.id];
      db.products.forEach(p => { p.suppliers = p.suppliers.filter(x => x !== s.id); });
      if (db.current === s.id) db.current = db.suppliers[0] ? db.suppliers[0].id : null;
      save(); closeSheet(); render(); toast('Fornecedor excluído');
    };
    if (!s) setTimeout(() => $('#sName').focus(), 60);
  }

  // ---------- Tela: Histórico ----------
  function viewHistorico(v) {
    if (!db.history.length) {
      v.innerHTML = `<div class="empty"><b>Nenhum pedido enviado</b>Os pedidos enviados aparecem aqui para você repetir ou reenviar.</div>`;
      return;
    }
    v.innerHTML = db.history.map(h => `
      <div class="card">
        <h3>${esc(h.supplierName)}</h3>
        <p>${esc(fmtDate(h.date))} · ${h.items.length} ${h.items.length === 1 ? 'item' : 'itens'}</p>
        <div class="hist-items">${h.items.map(i => esc(`${qtyShort(i.qty, i.unit)} — ${i.name}`)).join('\n')}${h.note ? `\n<i>Obs.: ${esc(h.note)}</i>` : ''}</div>
        <div class="row">
          <button class="btn secondary" data-act="repeat" data-id="${esc(h.id)}">Repetir pedido</button>
          <button class="btn ghost" data-act="del-hist" data-id="${esc(h.id)}">Apagar</button>
        </div>
      </div>`).join('');
  }

  function repeatOrder(hid) {
    const h = db.history.find(x => x.id === hid);
    if (!h) return;
    let sid = h.supplierId;
    if (!supplier(sid)) { toast('Esse fornecedor foi excluído'); return; }
    const d = draft(sid);
    let missing = 0;
    h.items.forEach(i => {
      const p = product(i.productId) || db.products.find(x => norm(x.name) === norm(i.name));
      if (p) d[p.id] = { qty: i.qty, unit: i.unit }; else missing++;
    });
    db.current = sid; save();
    go('pedido');
    toast(missing ? `Pedido carregado (${missing} produto(s) não existem mais)` : 'Pedido carregado — ajuste e envie');
  }

  // ---------- Tela: Ajustes ----------
  let installEvt = null;
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; if (tab === 'ajustes') render(); });

  function viewAjustes(v) {
    const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
    v.innerHTML = `
      <div class="card">
        <h3>Nome do seu comércio</h3>
        <p>Aparece na mensagem do pedido (opcional).</p>
        <label class="field" style="margin:0"><input id="storeName" maxlength="60" value="${esc(db.settings.storeName)}" placeholder="Ex.: Mercadinho do Thiago"></label>
      </div>
      ${standalone ? '' : `<div class="card">
        <h3>Instalar no celular</h3>
        <p>${installEvt ? 'Instale como aplicativo para abrir direto da tela inicial.' : 'No iPhone: toque em Compartilhar → “Adicionar à Tela de Início”. No Android: menu ⋮ → “Instalar app”.'}</p>
        ${installEvt ? '<button class="btn" data-act="install">Instalar aplicativo</button>' : ''}
      </div>`}
      <div class="card">
        <h3>Backup dos dados</h3>
        <p>Seus dados ficam salvos neste aparelho. Faça backup para não perder ou para passar para outro celular.</p>
        <div class="row">
          <button class="btn secondary" data-act="export">Salvar backup</button>
          <button class="btn secondary" data-act="import">Restaurar</button>
        </div>
        <input type="file" id="importFile" accept="application/json,.json" hidden>
      </div>
      <div class="card">
        <h3>Apagar tudo</h3>
        <p>Remove fornecedores, produtos, pedidos e histórico deste aparelho.</p>
        <button class="btn danger" data-act="reset">Apagar todos os dados</button>
      </div>
      <p class="hint" style="text-align:center;color:var(--muted);font-size:13px">${db.suppliers.length} fornecedor(es) · ${db.products.length} produto(s) · ${db.history.length} pedido(s)</p>`;
    $('#storeName').addEventListener('input', e => { db.settings.storeName = e.target.value.slice(0, 60); save(); });
    $('#importFile').addEventListener('change', importBackup);
  }

  function exportBackup() {
    const blob = new Blob([JSON.stringify(db, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `pedidos-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast('Backup salvo');
  }

  function importBackup(e) {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    if (f.size > 5 * 1024 * 1024) return toast('Arquivo muito grande');
    const r = new FileReader();
    r.onload = () => {
      try {
        const data = sanitize(JSON.parse(r.result));
        if (!confirm(`Restaurar backup com ${data.suppliers.length} fornecedor(es) e ${data.products.length} produto(s)? Os dados atuais serão substituídos.`)) return;
        db = data; save(); render(); toast('Backup restaurado');
      } catch (_) { toast('Arquivo de backup inválido'); }
    };
    r.readAsText(f);
  }

  // ---------- Bottom sheet ----------
  let sheetOpen = false;
  function openSheet(html) {
    const sheet = $('#sheet');
    sheet.innerHTML = `<div class="grab"></div>${html}`;
    sheet.hidden = false;
    $('#sheetBackdrop').hidden = false;
    $('#cartBar').hidden = true;
    if (!sheetOpen) { history.pushState({ sheet: true }, ''); sheetOpen = true; }
  }
  function closeSheet(keepHistory) {
    $('#sheet').hidden = true;
    $('#sheetBackdrop').hidden = true;
    if (document.activeElement) document.activeElement.blur();
    if (!keepHistory && sheetOpen) { sheetOpen = false; history.back(); }
    updateCartBar();
  }
  window.addEventListener('popstate', () => {
    if (sheetOpen) { sheetOpen = false; closeSheet(true); }
  });
  $('#sheetBackdrop').addEventListener('click', () => closeSheet());
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#sheet').hidden) closeSheet(); });

  // ---------- Eventos ----------
  document.querySelector('.tabbar').addEventListener('click', e => {
    const b = e.target.closest('button[data-tab]');
    if (b) go(b.dataset.tab);
  });
  $('#topAction').addEventListener('click', () => tab === 'produtos' ? editProduct(null) : editSupplier(null));
  $('#cartBtn').addEventListener('click', openReview);

  $('#view').addEventListener('click', e => {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const id = el.dataset.id;
    switch (el.dataset.act) {
      case 'pick-supplier': db.current = id; save(); vibrate(); render(); break;
      case 'qty': openQty(id); break;
      case 'toggle-all': ui.showAll = !ui.showAll; render(); break;
      case 'new-product': editProduct(null, el.dataset.name || ''); break;
      case 'edit-product': editProduct(id); break;
      case 'bulk-products': bulkProducts(); break;
      case 'new-supplier': editSupplier(null); break;
      case 'edit-supplier': editSupplier(id); break;
      case 'repeat': repeatOrder(id); break;
      case 'del-hist': {
        const idx = db.history.findIndex(h => h.id === id);
        if (idx < 0) break;
        const [h] = db.history.splice(idx, 1); save(); render();
        toast('Pedido apagado do histórico', 'Desfazer', () => { db.history.splice(idx, 0, h); save(); render(); });
        break;
      }
      case 'clear-search': {
        e.preventDefault();
        if (el.dataset.target === 'search') ui.search = ''; else ui.prodSearch = '';
        render(); const i = $('#' + el.dataset.target); if (i) i.focus();
        break;
      }
      case 'export': exportBackup(); break;
      case 'import': $('#importFile').click(); break;
      case 'install': if (installEvt) { installEvt.prompt(); installEvt = null; } break;
      case 'reset':
        if (confirm('Apagar TODOS os dados deste aparelho? Isso não pode ser desfeito.')) {
          localStorage.removeItem(KEY);
          db = { suppliers: [], products: [], drafts: {}, history: [], settings: { storeName: '' }, current: null };
          save(); render(); toast('Dados apagados');
        }
        break;
    }
  });

  // Busca: atualiza só a lista mantendo o foco no campo
  $('#view').addEventListener('input', e => {
    if (e.target.id !== 'search' && e.target.id !== 'prodSearch') return;
    const id = e.target.id;
    if (id === 'search') ui.search = e.target.value; else ui.prodSearch = e.target.value;
    const pos = e.target.selectionStart;
    render();
    const i = $('#' + id);
    if (i) { i.focus(); try { i.setSelectionRange(pos, pos); } catch (_) {} }
  });

  // Mantém dados sincronizados entre abas abertas
  window.addEventListener('storage', e => { if (e.key === KEY) { db = load(); render(); } });

  // Offline / instalável
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }

  render();
})();
