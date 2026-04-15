const StatsEngine = {
    myCharts: {},

    getDB() {
        if (window.db && window.db.spese) return window.db;
        const saved = localStorage.getItem('casaSmartDB_v2');
        return saved ? JSON.parse(saved) : null;
    },

   // 1. KPI in alto (Media e Risparmio)
    updateKPI() {
        const database = this.getDB();
        if (!database || !database.spese.length) return;

        const ora = new Date();
        const mCurr = ora.getMonth();
        const yCurr = ora.getFullYear();

        // Calcolo mese precedente per il confronto
        let mPrev = mCurr - 1;
        let yPrev = yCurr;
        if (mCurr === 0) { mPrev = 11; yPrev = yCurr - 1; }

        const estrai = (s) => parseFloat(s.importo) || 0;

        // Totale Mese Corrente
        const totCurr = database.spese
            .filter(s => { const d = new Date(s.ts); return d.getMonth() === mCurr && d.getFullYear() === yCurr; })
            .reduce((acc, s) => acc + estrai(s), 0);

        // Totale Mese Scorso
        const totPrev = database.spese
            .filter(s => { const d = new Date(s.ts); return d.getMonth() === mPrev && d.getFullYear() === yPrev; })
            .reduce((acc, s) => acc + estrai(s), 0);

        // Media storica
        const totStorico = database.spese.reduce((acc, s) => acc + estrai(s), 0);
        const mesiUnici = [...new Set(database.spese.map(s => {
            const d = new Date(s.ts); return d.getMonth() + '-' + d.getFullYear();
        }))].length || 1;
        const media = totStorico / mesiUnici;

        // Aggiornamento UI
        document.getElementById('stat-media').textContent = media.toFixed(2) + " €";
        
        const elRisparmio = document.getElementById('stat-risparmio');
        if (elRisparmio) {
            if (totPrev > 0) {
                const diff = ((totCurr - totPrev) / totPrev) * 100;
                const simbolo = diff <= 0 ? "↓" : "↑";
                const colore = diff <= 0 ? "#4ade80" : "#f87171"; // Verde se cala, Rosso se sale
                elRisparmio.textContent = `${Math.abs(diff).toFixed(1)}% ${simbolo}`;
                elRisparmio.style.color = colore;
            } else {
                elRisparmio.textContent = totCurr > 0 ? "Dato Iniziale" : "--";
                elRisparmio.style.color = "var(--ink-500)";
            }
        }
    },

    // 2. RIPARTIZIONE MENSILE CON PERCENTUALI
    renderPie(ctx) {
        const database = this.getDB();
        if (!database) return;

        const ora = new Date();
        const mCurr = ora.getMonth();
        const yCurr = ora.getFullYear();

        // Filtriamo SOLO le spese del mese corrente
        const speseMese = database.spese.filter(s => {
            const d = new Date(s.ts);
            return d.getMonth() === mCurr && d.getFullYear() === yCurr;
        });

        const totaleMese = speseMese.reduce((acc, s) => acc + (parseFloat(s.importo) || 0), 0);

        const labels = [];
        const data = [];
        const colors = ['#6366f1', '#8b5cf6', '#ec4899', '#f43f5e', '#f59e0b', '#10b981'];

        database.categorie.forEach(cat => {
            const sommaCat = speseMese
                .filter(s => s.catId === cat.id)
                .reduce((acc, s) => acc + (parseFloat(s.importo) || 0), 0);
            
            if (sommaCat > 0) {
                const percentuale = ((sommaCat / totaleMese) * 100).toFixed(1);
                labels.push(`${cat.label} (${percentuale}%)`);
                data.push(sommaCat);
            }
        });

        if (this.myCharts.pie) this.myCharts.pie.destroy();
        this.myCharts.pie = new Chart(ctx, {
            type: 'doughnut',
            data: {
                labels: labels,
                datasets: [{ data: data, backgroundColor: colors, borderWidth: 0 }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { position: 'bottom', labels: { color: '#94a3b8', font: { size: 11 } } },
                    tooltip: {
                        callbacks: {
                            label: (item) => ` ${item.raw.toFixed(2)} €`
                        }
                    }
                }
            }
        });
    },

    // 3. TREND CON SELETTORE PERIODO
renderTrend(ctx) {
    const database = this.getDB();
    if (!database) return;

    const selector = document.getElementById('period-selector');
    let mesiDaMostrare = selector ? selector.value : 6;
    
    // --- NUOVA LOGICA SELETTORE ---
    if (mesiDaMostrare === 'all') {
        const chiaviMesi = [...new Set(database.spese.map(s => {
            const d = new Date(s.ts); return d.getMonth() + '-' + d.getFullYear();
        }))];
        mesiDaMostrare = chiaviMesi.length;
    } else if (mesiDaMostrare === 'current_year') {
        // Prende i mesi trascorsi dall'inizio dell'anno (es. Aprile = 4)
        mesiDaMostrare = new Date().getMonth() + 1;
    }
    // ------------------------------

    const labels = [];
    const valori = [];

    for (let i = mesiDaMostrare - 1; i >= 0; i--) {
        const d = new Date();
        d.setMonth(d.getMonth() - i);
        const l = d.toLocaleString('it-IT', { month: 'short', year: '2-digit' });
        labels.push(l);

        const somma = database.spese.reduce((acc, s) => {
            const dS = new Date(s.ts);
            const lS = dS.toLocaleString('it-IT', { month: 'short', year: '2-digit' });
            return lS === l ? acc + (parseFloat(s.importo) || 0) : acc;
        }, 0);
        valori.push(somma);
    }

    if (this.myCharts.trend) this.myCharts.trend.destroy();
    this.myCharts.trend = new Chart(ctx, {
        type: 'line',
        data: {
            labels: labels,
            datasets: [{
                label: 'Spesa Totale',
                data: valori,
                borderColor: '#10b981',
                backgroundColor: 'rgba(16, 185, 129, 0.1)',
                fill: true,
                tension: 0.4
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            // AGGIUNTO PADDING TOP PER STACCARE IL GRAFICO DAL SELETTORE
            layout: {
                padding: { top: 30 }
            },
            plugins: { legend: { display: false } },
            scales: { 
                y: { beginAtZero: true, ticks: { color: '#94a3b8' } },
                x: { ticks: { color: '#94a3b8' } }
            }
        }
    });
},

    renderAll() {
        this.updateKPI();
        const c1 = document.getElementById('chartCategorie');
        const c2 = document.getElementById('chartTrend');
        if (c1) this.renderPie(c1.getContext('2d'));
        if (c2) this.renderTrend(c2.getContext('2d'));
    }
};

// Intercettore Tab
const originalSwitchTab = window.switchTab;
window.switchTab = (id) => {
    if (typeof originalSwitchTab === 'function') originalSwitchTab(id);
    if (id === '__stats__') {
        document.getElementById('stats-container').style.display = 'block';
        document.getElementById('tabelle-scroll-area').style.display = 'none';
        StatsEngine.renderAll();
    } else {
        document.getElementById('stats-container').style.display = 'none';
        document.getElementById('tabelle-scroll-area').style.display = 'block';
    }
};