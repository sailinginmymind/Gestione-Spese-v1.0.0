/* =========================================================
   CASA SMART v2.0 — script.js
   Architettura: DB → Motore Finanziario → Renderer → UI
   ========================================================= */

// ─── 1. DATABASE ──────────────────────────────────────────

const DB_VERSION = 2;

const INITIAL_DB = {
    version: DB_VERSION,
    inquilini: ["Inquilino 1", "Inquilino 2", "Inquilino 3"],
    categorie: [
        { id: "edison",     label: "Edison (Enel)", icon: "💡" },
        { id: "eni",        label: "Eni Gas",        icon: "🔥" },
        { id: "acque",      label: "Acque",          icon: "💧" },
        { id: "tari",       label: "TARI",           icon: "🗑️" },
        { id: "condo",      label: "Condominio",     icon: "🏢" },
        { id: "extra",      label: "Crediti/Extra",  icon: "🔧" }
    ],
    spese: [],
    tabAttivo: null  // verrà impostato al primo avvio
};

// Migrazione: se il localStorage ha dati vecchi (v1), li importiamo puliti
function loadDB() {
    const raw = localStorage.getItem('casaSmartDB_v2');
    if (raw) return JSON.parse(raw);

    // Tenta migrazione dalla v1
    const oldRaw = localStorage.getItem('gestioneCasaDB');
    if (oldRaw) {
        const old = JSON.parse(oldRaw);
        const migrated = { ...INITIAL_DB };
        migrated.spese = (old.spese || []).map(s => ({
            id: s.id || Date.now(),
            ts: s.dataInserimento || new Date().toISOString(),
            catId: old.categorie
                ? (old.categorie.find(c => c.label === s.categoria)?.id || 'extra')
                : normalizeCatId(s.categoria),
            desc: s.desc || '',
            importo: Number(s.importo) || 0,
            pagatore: s.pagatore || 'Proprietario',
            saldato: false
        }));
        if (old.inquilini) migrated.inquilini = old.inquilini;
        return migrated;
    }

    return JSON.parse(JSON.stringify(INITIAL_DB));
}

function normalizeCatId(str) {
    if (!str) return 'extra';
    const map = { 'edison (enel)': 'edison', 'eni': 'eni', 'acque': 'acque', 'tari': 'tari', 'condominio': 'condo', 'crediti': 'extra' };
    return map[str.toLowerCase()] || 'extra';
}

let db = loadDB();

// Imposta tab attivo al primo avvio
if (!db.tabAttivo && db.categorie.length > 0) {
    db.tabAttivo = db.categorie[0].id;
}

let pagatoreSelezionato = "Proprietario";

function saveDB() {
    localStorage.setItem('casaSmartDB_v2', JSON.stringify(db));
}


// ─── 2. MOTORE FINANZIARIO ────────────────────────────────
// SEPARATO dalla UI: tutti i calcoli avvengono qui.

/**
 * Calcola il saldo netto di una persona rispetto al Proprietario.
 * Convenzione: positivo = inquilino DEVE DARE al proprietario,
 *              negativo  = proprietario DEVE DARE all'inquilino.
 *
 * Per ogni spesa:
 *   - Se ha pagato il Proprietario: ogni inquilino deve la sua quota
 *   - Se ha pagato un inquilino X: il proprietario deve rimborsare X
 *     per la parte degli altri; X non deve nulla per la propria quota.
 */
function calcolaSaldoVersoProp(nomeInquilino) {
    const n = db.inquilini.length;
    if (n === 0) return 0;
    let debito = 0;

    db.spese.filter(s => !s.saldato).forEach(s => {
        const quota = s.importo / n;
        // Se l'inquilino ha già rimborsato questa specifica spesa, non la contiamo più nel debito
        const giaRimborsato = s.rimborsi && s.rimborsi.includes(nomeInquilino);

        if (s.pagatore === "Proprietario") {
            if (!giaRimborsato) debito += quota;
        } else if (s.pagatore === nomeInquilino) {
            debito -= (s.importo - quota);
        } else {
            if (!giaRimborsato) debito += quota;
        }
    });
    return debito;
}

/**
 * Matrice dei debiti minima — algoritmo greedy di settlement.
 * Ritorna un array di { da, a, importo } con il numero minimo di transazioni.
 */
function calcolaMatriceDebiti() {
    const n = db.inquilini.length;
    // Ritorna un oggetto vuoto strutturato se non ci sono inquilini
    if (n === 0) return { transazioni: [], saldi: {} }; 

    const partecipanti = ["Proprietario", ...db.inquilini];
    const saldi = {};
    partecipanti.forEach(p => { saldi[p] = 0; });

    db.spese.filter(s => !s.saldato).forEach(s => {
        const quota = s.importo / (n + 1); // +1 perché conta anche il proprietario
        
        if (saldi[s.pagatore] !== undefined) {
            saldi[s.pagatore] += s.importo;
        }
        db.inquilini.forEach(inq => { saldi[inq] -= quota; });
        saldi["Proprietario"] -= quota;
    });

    // Salviamo i saldi prima che l'algoritmo greedy li azzeri
    const saldiFinali = { ...saldi };

    const transazioni = [];
    const debitori  = Object.entries(saldi).filter(([,v]) => v < -0.005).map(([n,v]) => ({ n, v }));
    const creditori = Object.entries(saldi).filter(([,v]) => v >  0.005).map(([n,v]) => ({ n, v }));

    let i = 0, j = 0;
    while (i < debitori.length && j < creditori.length) {
        const importo = Math.min(-debitori[i].v, creditori[j].v);
        transazioni.push({ da: debitori[i].n, a: creditori[j].n, importo });
        debitori[i].v  += importo;
        creditori[j].v -= importo;
        if (Math.abs(debitori[i].v)  < 0.005) i++;
        if (Math.abs(creditori[j].v) < 0.005) j++;
    }

    return { transazioni, saldi: saldiFinali };
}

/**
 * Totale speso per categoria (attive).
 */
function totaleCategoriaAttivo(catId) {
    return db.spese
        .filter(s => s.catId === catId && !s.saldato)
        .reduce((acc, s) => acc + s.importo, 0);
}


// ─── 3. RENDERER ─────────────────────────────────────────

function render() {
    saveDB();
    renderTabs();
    renderTabTitle();
    renderContent();
    renderBilancioRapido();
    renderPulsantiPagatore();
    renderSelectCategorie();
}

function renderTabs() {
    const bar = document.getElementById('tab-bar');
    if (!bar) return;

    // 1. Genera i tab delle categorie
    const categorieTabs = db.categorie.map(cat => {
        const isActive = cat.id === db.tabAttivo;
        const tot = totaleCategoriaAttivo(cat.id);
        return `<button 
            class="tab-btn ${isActive ? 'active' : ''}" 
            onclick="switchTab('${cat.id}')">
            <span class="tab-icon">${cat.icon}</span>
            <span class="tab-label">${cat.label}</span>
            ${tot > 0 ? `<span class="tab-total">${tot.toFixed(0)}€</span>` : ''}
        </button>`;
    }).join('');

    // 2. Aggiungi i tab speciali (Riepilogo e Stats) in fondo
    bar.innerHTML = categorieTabs + `
        <button 
            class="tab-btn riepilogo-tab ${db.tabAttivo === '__riepilogo__' ? 'active' : ''}" 
            onclick="switchTab('__riepilogo__')">
            RIEPILOGO
        </button>
        <button 
            class="tab-btn ${db.tabAttivo === '__stats__' ? 'active' : ''}" 
            onclick="switchTab('__stats__')"
            style="border-left: 1px solid var(--ink-700); margin-left: 5px;">
            📊 STATS
        </button>
    `;
}

function renderTabTitle() {
    const titleEl = document.getElementById('tab-title');
    const countEl = document.getElementById('tab-count');
    if (db.tabAttivo === '__riepilogo__') {
        titleEl.textContent = 'Riepilogo Generale';
        countEl.textContent = '';
        return;
    }
    const cat = db.categorie.find(c => c.id === db.tabAttivo);
    if (!cat) return;
    const n = db.spese.filter(s => s.catId === db.tabAttivo && !s.saldato).length;
    titleEl.textContent = `${cat.icon} ${cat.label}`;
    countEl.textContent = n > 0 ? `${n} voc${n === 1 ? 'e' : 'i'}` : '';
}

function renderContent() {
    const container = document.getElementById('tabelle-scroll-area');
    if (db.tabAttivo === '__riepilogo__') {
        renderRiepilogo(container);
    } else {
        renderTabellaCategoria(container);
    }
}

function renderTabellaCategoria(container) {
    const spese = db.spese.filter(s => s.catId === db.tabAttivo && !s.saldato);
    const archivio = db.spese.filter(s => s.catId === db.tabAttivo && s.saldato);

    if (spese.length === 0 && archivio.length === 0) {
        container.innerHTML = `<div class="empty-state">
            <p>Nessuna spesa registrata per questa categoria.</p>
        </div>`;
        return;
    }

    const n = db.inquilini.length;

    // --- NUOVA LOGICA: Calcolo totali per inquilino per QUESTA categoria ---
    const totaliInquilini = {};
    db.inquilini.forEach(nome => {
        let totalePersona = 0;
        spese.forEach(s => {
            const quota = s.importo / n;
            const rimborsato = s.rimborsi && s.rimborsi.includes(nome);
            const eIlPagatore = s.pagatore === nome;

            // Se non è il pagatore e non ha ancora rimborsato, aggiungiamo al totale "da dare"
            if (!eIlPagatore && !rimborsato) {
                totalePersona += quota;
            }
            // Se è il pagatore, tecnicamente il suo saldo per questa spesa è negativo (credito)
            // ma per chiarezza nel titolo di colonna mostriamo quanto deve ancora ricevere
            if (eIlPagatore) {
                // Calcoliamo quanto gli altri devono ancora a lui per questa spesa
                const quoteMancanti = db.inquilini.filter(inq => 
                    inq !== nome && !(s.rimborsi && s.rimborsi.includes(inq))
                ).length;
                totalePersona -= (quota * quoteMancanti);
            }
        });
        totaliInquilini[nome] = totalePersona;
    });

    const buildRows = (list) => list.map(s => {
        const quota = n > 0 ? (s.importo / n) : 0;
        const tsDate = new Date(s.ts).toLocaleDateString('it-IT', { day: '2-digit', month: 'short', year: '2-digit' });
        
        // Determiniamo se la riga è bloccata (archiviata)
        const isLocked = s.saldato;

        return `<tr class="${isLocked ? 'row-saldato' : ''}">
            <td>
                <strong>${escapeHtml(s.desc)}</strong>
                <small class="ts-label">${tsDate}</small>
            </td>
            <td class="mono">${s.importo.toFixed(2)} €</td>
            ${db.inquilini.map((nome, i) => {
                const pagatoDaLui = s.pagatore === nome;
                const rimborsato = s.rimborsi && s.rimborsi.includes(nome);
                
                // Se la riga è bloccata, rimuoviamo l'attributo onclick e aggiungiamo una classe CSS
                const clickHandler = isLocked ? '' : `onclick="toggleRimborso(${s.id}, '${escapeHtml(nome)}') CantClick"`;
                const disabledClass = isLocked ? 'is-disabled' : '';

                return `
    <td class="col-inq col-i${i+1}" data-label="${escapeHtml(nome)}">
        ${pagatoDaLui ? 
            `<div class="quota-static">
                <span class="quota">${quota.toFixed(2)}</span>
                <span class="badge-pagatore-main">PAGATO</span>
             </div>` 
            : 
            `<button class="btn-rimborso ${rimborsato ? 'is-paid' : 'is-pending'} ${disabledClass}" 
                     ${isLocked ? 'disabled' : `onclick="toggleRimborso(${s.id}, '${escapeHtml(nome)}')"`}>
                <span class="quota">${quota.toFixed(2)}€</span>
                <span class="status-text">${rimborsato ? '✅ PAGATO' : '🕒 DA PAGARE'}</span>
            </button>`
        }
    </td>`;
            }).join('')}
            <td class="actions-col">
                <span class="badge-pagatore">${escapeHtml(s.pagatore)}</span>
                <div class="action-btns">
                    ${!isLocked ? `
                        <button class="btn-icon btn-archive" title="Archivia" onclick="archiviaSpesa(${s.id})">✓</button>
                        <button class="btn-icon btn-del" title="Elimina" onclick="eliminaSpesa(${s.id})">🗑</button>
                    ` : `
                        <span class="lock-icon" title="Archiviato - Non modificabile">🔒</span>
                    `}
                </div>
            </td>
        </tr>`;
    }).join('');

    container.innerHTML = `
        <table class="data-table">
            <thead>
                <tr>
                    <th>Periodo</th>
                    <th>Totale</th>
                    ${db.inquilini.map((n, i) => {
                        const tot = totaliInquilini[n];
                        const cls = tot > 0 ? 'header-debito' : tot < 0 ? 'header-credito' : '';
                        return `
                        <th class="col-inq col-i${i+1}">
                            <div class="header-name">${escapeHtml(n)}</div>
                            <div class="header-tot-cat ${cls}">${tot.toFixed(2)}€</div>
                        </th>`;
                    }).join('')}
                    <th>Azioni</th>
                </tr>
            </thead>
            <tbody>${buildRows(spese)}</tbody>
        </table>
        ${archivio.length > 0 ? `
        <details class="archivio-section">
            <summary>Archivio saldato (${archivio.length})</summary>
            <table class="data-table">
                <thead>
                    <tr>
                        <th>Periodo</th>
                        <th>Totale</th>
                        ${db.inquilini.map((n, i) => `<th class="col-inq col-i${i+1}">${escapeHtml(n)}</th>`).join('')}
                        <th>Azioni</th>
                    </tr>
                </thead>
                <tbody>${buildRows(archivio)}</tbody>
            </table>
        </details>` : ''}`;
}

function renderRiepilogo(container) {
    const totaleGenerale = db.spese.filter(s => !s.saldato).reduce((a, s) => a + s.importo, 0);
    const n = db.inquilini.length;

    const byCategory = db.categorie.map(cat => {
        const tot = totaleCategoriaAttivo(cat.id);
        const pct = totaleGenerale > 0 ? ((tot / totaleGenerale) * 100).toFixed(0) : 0;
        return tot > 0 ? `
        <tr>
            <td>${cat.icon} ${escapeHtml(cat.label)}</td>
            <td class="mono">${tot.toFixed(2)} €</td>
            <td>
                <div class="progress-bar">
                    <div class="progress-fill" style="width:${pct}%"></div>
                </div>
            </td>
        </tr>` : '';
    }).join('');

    const saldoRows = db.inquilini.map(nome => {
        const saldo = calcolaSaldoVersoProp(nome);
        const cls = saldo > 0.005 ? 'saldo-debito' : saldo < -0.005 ? 'saldo-credito' : 'saldo-zero';
        const label = saldo > 0.005 ? 'deve dare' : saldo < -0.005 ? 'deve avere' : 'in pari';
        return `<tr>
            <td><strong>${escapeHtml(nome)}</strong></td>
            <td class="${cls} mono">${Math.abs(saldo).toFixed(2)} €</td>
            <td><span class="status-badge ${cls}">${label}</span></td>
        </tr>`;
    }).join('');

    container.innerHTML = `
        <div class="riepilogo-grid">
            <div class="riepilogo-card">
                <h4 class="card-title">Totale Spese Attive</h4>
                <div class="big-number">${totaleGenerale.toFixed(2)} €</div>
                <div class="sub-info">Quota media per inquilino: <strong>${n > 0 ? (totaleGenerale / n).toFixed(2) : '—'} €</strong></div>
            </div>
            <div class="riepilogo-card">
                <h4 class="card-title">Ripartizione per Categoria</h4>
                <table class="inner-table">${byCategory}</table>
            </div>
            <div class="riepilogo-card full-width">
                <h4 class="card-title">Saldo Netto Inquilini ↔ Proprietario</h4>
                <table class="inner-table">${saldoRows}</table>
            </div>
        </div>`;
}

function renderBilancioRapido() {
    const box = document.getElementById('bilancio-rapido');
    box.innerHTML = db.inquilini.map(n => {
        const saldo = calcolaSaldoVersoProp(n);
        const cls = saldo > 0.005 ? 'debito' : saldo < -0.005 ? 'credito' : '';
        const sign = saldo > 0.005 ? '+' : '';
        return `<div class="balance-row">
            <span class="balance-name">${escapeHtml(n)}</span>
            <strong class="balance-val ${cls}">${sign}${saldo.toFixed(2)}€</strong>
        </div>`;
    }).join('') || '<p class="muted-text">Nessun inquilino.</p>';
}

function renderPulsantiPagatore() {
    const container = document.getElementById('payer-group');
    const opzioni = ["Proprietario", ...db.inquilini];
    container.innerHTML = opzioni.map(nome => `
        <button type="button" 
            class="payer-btn ${pagatoreSelezionato === nome ? 'selected' : ''}" 
            onclick="selezionaPagatore('${escapeHtml(nome)}')">${escapeHtml(nome)}</button>
    `).join('');
}

function renderSelectCategorie() {
    const sel = document.getElementById('categoria');
    sel.innerHTML = db.categorie.map(c =>
        `<option value="${c.id}">${c.icon} ${escapeHtml(c.label)}</option>`
    ).join('');
}

function renderModaleInquilini() {
    const list = document.getElementById('inquilini-list');
    list.innerHTML = db.inquilini.map((nome, i) => `
        <div class="tag-item">
            <span>${escapeHtml(nome)}</span>
            <button class="tag-remove" onclick="removeInquilino(${i})" title="Rimuovi">×</button>
        </div>`).join('') || '<p class="muted-text">Nessun inquilino.</p>';
}

function renderModaleCategorie() {
    const list = document.getElementById('categorie-list');
    list.innerHTML = db.categorie.map((c, i) => `
        <div class="tag-item">
            <span>${c.icon} ${escapeHtml(c.label)}</span>
            <button class="tag-remove" onclick="removeCategoria(${i})" title="Rimuovi">×</button>
        </div>`).join('');
}

function renderMatriceDebiti() {
    const { transazioni, saldi } = calcolaMatriceDebiti();
    const body = document.getElementById('matrix-body');
    
    let html = `<p class="matrix-intro">Transazioni minime per azzerare tutti i saldi:</p>
                <div class="transaction-list">`;

    // Mostra le transazioni attive
    if (transazioni.length > 0) {
        html += transazioni.map(t => `
            <div class="transaction-row">
                <span class="t-da">${escapeHtml(t.da)}</span>
                <span class="t-arrow">→</span>
                <span class="t-a">${escapeHtml(t.a)}</span>
                <strong class="t-amount">${t.importo.toFixed(2)} €</strong>
            </div>`).join('');
    } else {
        html += `<p class="muted-text" style="text-align:center; padding: 10px;">Nessun debito monetario attivo.</p>`;
    }
    
    html += `</div>`; // Chiude transaction-list

    const inPari = Object.entries(saldi).filter(([nome, valore]) => Math.abs(valore) < 0.005);
    
    if (inPari.length > 0) {
        html += `<div style="margin-top: 20px; border-top: 1px solid var(--ink-200); padding-top: 15px;">
                    <p class="matrix-intro" style="font-size: 0.85em; opacity: 0.7;">Posizioni in pareggio:</p>
                    <div style="display: flex; flex-wrap: wrap; gap: 8px;">
                        ${inPari.map(([nome]) => `
                            <span style="background: var(--ink-100); padding: 4px 10px; border-radius: 20px; font-size: 12px; color: var(--ink-500);">
                                ✅ ${escapeHtml(nome)}
                            </span>
                        `).join('')}
                    </div>
                 </div>`;
    }

    body.innerHTML = html;
}

// ─── 4. AZIONI UTENTE ─────────────────────────────────────

window.selezionaPagatore = (nome) => {
    pagatoreSelezionato = nome;
    renderPulsantiPagatore();
};

document.getElementById('addBtn').onclick = () => {
    const amountEl = document.getElementById('amount');
    const descEl   = document.getElementById('desc');
    const catEl    = document.getElementById('categoria');

    const importo = parseFloat(amountEl.value);
    const desc    = descEl.value.trim();
    const catId   = catEl.value;

    if (!desc || desc.length < 2) {
        showToast('Inserisci una descrizione valida (min 2 caratteri).', 'error');
        return;
    }
    if (isNaN(importo) || importo <= 0) {
        showToast("L'importo deve essere maggiore di zero.", 'error');
        return;
    }
    if (!catId) {
        showToast('Seleziona una categoria.', 'error');
        return;
    }

    db.spese.push({
        id: Date.now(),
        ts: new Date().toISOString(),
        catId,
        desc,
        importo,
        pagatore: pagatoreSelezionato,
        saldato: false,
        rimborsi: []
    });

    amountEl.value = '';
    descEl.value   = '';
    showToast('Spesa registrata.', 'success');
    render();
};

window.switchTab = (id) => {
    db.tabAttivo = id;
    render();
    
    // Attiva la dashboard se siamo sul tab stats
    if (window.aggiornaGrafici) {
        window.aggiornaGrafici(id);
    }
};

window.eliminaSpesa = (id) => {
    if (!confirm('Eliminare questa spesa definitivamente?')) return;
    db.spese = db.spese.filter(s => s.id !== id);
    render();
};

window.archiviaSpesa = (id) => {
    const s = db.spese.find(s => s.id === id);
    if (s) { s.saldato = true; render(); }
};

window.resetTotale = () => {
    if (!confirm('Attenzione: questa operazione cancellerà tutte le spese. Continuare?')) return;
    db.spese = [];
    render();
    showToast('Dati azzerati.', 'success');
};

window.stampaReport = () => window.print();

// INQUILINI
window.addInquilino = () => {
    const input = document.getElementById('new-inquilino');
    const nome  = input.value.trim();
    if (!nome || nome.length < 2) { showToast('Nome non valido.', 'error'); return; }
    if (db.inquilini.includes(nome)) { showToast('Inquilino già presente.', 'error'); return; }
    db.inquilini.push(nome);
    input.value = '';
    renderModaleInquilini();
    render();
};

window.removeInquilino = (i) => {
    const nome = db.inquilini[i];
    if (!confirm(`Rimuovere "${nome}"? Le spese associate non verranno cancellate.`)) return;
    db.inquilini.splice(i, 1);
    if (pagatoreSelezionato === nome) pagatoreSelezionato = "Proprietario";
    renderModaleInquilini();
    render();
};

// CATEGORIE
window.addCategoria = () => {
    const labelEl = document.getElementById('new-cat-label');
    const iconEl  = document.getElementById('new-cat-icon');
    const label   = labelEl.value.trim();
    const icon    = iconEl.value.trim() || '📋';
    if (!label || label.length < 2) { showToast('Nome non valido.', 'error'); return; }
    const id = label.toLowerCase().replace(/\s+/g, '_').replace(/[^a-z0-9_]/g, '');
    if (db.categorie.find(c => c.id === id)) { showToast('Categoria già esistente.', 'error'); return; }
    db.categorie.push({ id, label, icon });
    labelEl.value = ''; iconEl.value = '';
    renderModaleCategorie();
    render();
};

window.removeCategoria = (i) => {
    const cat = db.categorie[i];
    const inUso = db.spese.some(s => s.catId === cat.id);
    if (inUso && !confirm(`La categoria "${cat.label}" ha spese associate. Rimuovere ugualmente?`)) return;
    if (!inUso && !confirm(`Rimuovere "${cat.label}"?`)) return;
    db.categorie.splice(i, 1);
    if (db.tabAttivo === cat.id) db.tabAttivo = db.categorie[0]?.id || '__riepilogo__';
    renderModaleCategorie();
    render();
};


// ─── 5. MODALI ────────────────────────────────────────────

window.openModal = (id) => {
    if (id === 'inquiliniModal') renderModaleInquilini();
    if (id === 'categorieModal') renderModaleCategorie();
    if (id === 'debitMatrix')    renderMatriceDebiti();
    document.getElementById(id).classList.add('open');
};

window.closeModal = (id) => {
    document.getElementById(id).classList.remove('open');
};

// Chiudi cliccando fuori dal modal box
document.querySelectorAll('.modal-overlay').forEach(overlay => {
    overlay.addEventListener('click', e => {
        if (e.target === overlay) overlay.classList.remove('open');
    });
});


// ─── 6. UTILITY ──────────────────────────────────────────

function escapeHtml(str) {
    if (typeof str !== 'string') return '';
    return str.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

function showToast(msg, type = 'info') {
    const existing = document.querySelector('.toast');
    if (existing) existing.remove();
    const t = document.createElement('div');
    t.className = `toast toast-${type}`;
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(() => t.classList.add('toast-visible'), 10);
    setTimeout(() => { t.classList.remove('toast-visible'); setTimeout(() => t.remove(), 300); }, 2800);
}

// --- LOGICA RIMBORSI (FLAG) ---

window.toggleRimborso = (spesaId, nomeInquilino) => {
    const spesa = db.spese.find(s => s.id === spesaId);
    if (!spesa) return;
    
    // Se l'inquilino è colui che ha pagato il totale, non serve il flag
    if (spesa.pagatore === nomeInquilino) return;

    // Inizializza l'array rimborsi se non esiste (per spese vecchie)
    if (!spesa.rimborsi) spesa.rimborsi = [];

    const index = spesa.rimborsi.indexOf(nomeInquilino);
    if (index > -1) {
        // Rimuove il flag se già presente
        spesa.rimborsi.splice(index, 1);
        showToast(`Rimborso rimosso per ${nomeInquilino}`, 'info');
    } else {
        // Aggiunge il flag
        spesa.rimborsi.push(nomeInquilino);
        showToast(`Rimborso confermato per ${nomeInquilino}`, 'success');
    }
    
    render(); // Riesegue il calcolo dei saldi e aggiorna la UI
};

// ─── AVVIO ────────────────────────────────────────────────
render();