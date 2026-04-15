/* =========================================================
   CASA SMART — seed_5_anni.js (600 Spese)
   Genera una cronologia dal 2021 ad Aprile 2026
   ========================================================= */

window.caricaDatiEsempio = () => {
    const conferma = confirm("ATTENZIONE: Stai per generare 600 spese (5 anni). Vuoi procedere?");
    if (!conferma) return;

    const inquilini = ["Luca", "Marco", "Sara"];
    const categorieDef = [
        { id: "edison", label: "Edison (Enel)", icon: "💡" },
        { id: "eni",    label: "Eni Gas",        icon: "🔥" },
        { id: "acque",  label: "Acque",          icon: "💧" },
        { id: "tari",   label: "TARI",           icon: "🗑️" },
        { id: "condo",  label: "Condominio",     icon: "🏢" },
        { id: "extra",  label: "Crediti/Extra",  icon: "🔧" }
    ];

    const speseGenerate = [];
    const oggi = new Date(); // Aprile 2026

    // Generiamo circa 10 spese al mese per 60 mesi (5 anni) = 600 spese
    for (let i = 0; i < 600; i++) {
        const dataSpesa = new Date(oggi.getTime());
        
        // Andiamo indietro di circa 3 giorni per ogni spesa
        dataSpesa.setDate(oggi.getDate() - (i * 3)); 
        
        const cat = categorieDef[i % categorieDef.length];
        const mese = dataSpesa.getMonth();
        
        // --- SIMULAZIONE REALISTICA ---
        // 1. Stagionalità: Luce e Gas costano di più in inverno (Nov-Feb)
        let moltiplicatore = (mese >= 10 || mese <= 1) ? 1.6 : 1.0;
        
        // 2. Inflazione: Le spese nel 2021 costavano meno che nel 2026
        const anniFa = oggi.getFullYear() - dataSpesa.getFullYear();
        let fattoreInflazione = 1 - (anniFa * 0.05); // -5% per ogni anno andando a ritroso
        
        const importoBase = parseFloat(((Math.random() * (80 - 40) + 40) * moltiplicatore * fattoreInflazione).toFixed(2));

        speseGenerate.push({
            id: Date.now() - (i * 1000),
            ts: dataSpesa.toISOString(),
            catId: cat.id,
            desc: `${cat.label} - Storico ${5000 + i}`,
            importo: importoBase,
            pagatore: "Proprietario",
            saldato: i > 20, // Solo le ultime 20 sono aperte
            rimborsi: []
        });
    }

    const seedData = {
        version: 2,
        tabAttivo: "edison",
        inquilini: inquilini,
        categorie: categorieDef,
        spese: speseGenerate
    };

    localStorage.setItem('casaSmartDB_v2', JSON.stringify(seedData));
    alert("Simulazione 5 Anni Completata! 600 spese generate.");
    window.location.reload();
};