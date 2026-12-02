// Aule libere: legge dal vivo le prenotazioni pubbliche di University Planner (Cineca)
// e mostra le aule senza prenotazioni nell'orario scelto.
(() => {
    const radice = document.querySelector('[data-aule]');
    if (!radice) return;

    const API = 'https://unical.prod.up.cineca.it/api';
    const INIZIO_LINEA = 8 * 60;
    const FINE_LINEA = 20 * 60;
    const AGGIORNA_OGNI = 10 * 60 * 1000;
    const CHIAVE_AULE = 'aule-libere:aule:v1';
    const CHIAVE_EDIFICI = 'aule-libere:edifici:v1';
    const UNA_SETTIMANA = 7 * 24 * 60 * 60 * 1000;
    const CHIAVE_FILTRI = 'aule-libere:filtri:v2';
    const CHIAVE_PANNELLO = 'aule-libere:pannello:v1';

    const giorniSettimana = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'];
    const mesi = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno',
        'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];

    // Tipi di spazio, dal nome dell'aula. L'ordine conta: vince la prima regola che corrisponde.
    // Per laboratori, aule per lezioni e sale seminari il nome può essere corretto dall'uso reale (vedi tipoDi).
    const tipi = [
        { id: 'studio', nome: 'Aula studio', regola: /aula studio|sala studio|studenti/i, attivo: true },
        { id: 'informatica', nome: 'Aula informatica', regola: /informatic|labinfo|multimedial|e-learning|self study/i, attivo: true },
        { id: 'lingue', nome: 'Aula linguistica', regola: /lingue|\bcla\b/i, attivo: true },
        { id: 'sport', nome: 'Impianto sportivo', regola: /chiodo|padel|palacus/i, attivo: false },
        { id: 'laboratorio', nome: 'Laboratorio', regola: /laborat|^lab|giudalab|restauro/i, attivo: false },
        { id: 'seminari', nome: 'Sala seminari e riunioni', regola: /seminari|conferenz|riunion|consiglio|stampa|university club|collaborativa|^sala/i, attivo: true },
        { id: 'lezioni', nome: 'Aula per lezioni', regola: /.*/, attivo: true }
    ];
    const esclusi = /nessun|online|esterna|studio docente|spazio mostre/i;

    const sigle = [
        ['Ingegneria Informatica', 'DIMES'], ['Farmacia', 'DFSSN'], ['Aziendali', 'DiScAG'],
        ['Biologia', 'DiBEST'], ['Meccanica', 'DIMEG'], ['Matematica', 'DeMaCS'],
        ['Politiche', 'DiSPeS'], ['Culture, Educazione', 'DiCES'], ['Studi Umanistici', 'DiSU'],
        ['Fisica', 'Fisica'], ['Ingegneria Civile', 'DINCI'], ['Economia', 'DESF'],
        ['Chimica', 'CTC'], ['Ambiente', 'DIAm']
    ];
    const sigla = (nome) => (sigle.find(([parte]) => nome.includes(parte)) || [null, nome])[1];
    const nomeBreve = (nome) => nome
        .replace(/^Dipartimento di /, '')
        .replace(/\s*-\s*\(?(DiCES|DESF|DIAm)\)?\s*$/, '')
        .replace(/\s*"Giovanni Anania"/, '');

    const el = (selettore) => radice.querySelector(selettore);
    const campi = {
        modulo: el('[data-filtri]'),
        giorno: el('[data-giorno]'),
        da: el('[data-da]'),
        a: el('[data-a]'),
        adesso: el('[data-adesso]'),
        tipi: el('[data-tipi]'),
        posti: el('[data-posti]'),
        postiMin: el('[data-posti-min]'),
        postiMax: el('[data-posti-max]'),
        dipartimento: el('[data-dipartimento]'),
        edificio: el('[data-edificio]'),
        cerca: el('[data-cerca]'),
        ordine: el('[data-ordine]'),
        sintesi: el('[data-sintesi]'),
        quando: el('[data-quando]'),
        stato: el('[data-stato]'),
        statoTesto: el('[data-stato-testo]'),
        riprova: el('[data-riprova]'),
        elenco: el('[data-elenco]'),
        vuoto: el('[data-vuoto]'),
        mai: el('[data-mai]'),
        maiNumero: el('[data-mai-numero]'),
        maiElenco: el('[data-mai-elenco]'),
        panoramica: el('[data-panoramica]'),
        panoramicaNota: el('[data-panoramica-nota]'),
        panoramicaTabella: el('[data-panoramica-tabella]'),
        pannello: el('[data-pannello]'),
        attivi: el('[data-attivi]'),
        rimuovi: el('[data-rimuovi]')
    };

    // ---------------------------------------------------------------- tempo

    // Ore e date sempre nel fuso di Roma, qualunque sia quello del dispositivo.
    const formatoRoma = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
    });
    const roma = (data) => {
        const p = Object.fromEntries(formatoRoma.formatToParts(data).map((x) => [x.type, x.value]));
        return { giorno: `${p.year}-${p.month}-${p.day}`, minuti: Number(p.hour) * 60 + Number(p.minute) };
    };
    const orario = (minuti) => `${String(Math.floor(minuti / 60)).padStart(2, '0')}:${String(minuti % 60).padStart(2, '0')}`;
    const dataUTC = (giorno) => {
        const [anno, mese, numero] = giorno.split('-').map(Number);
        return new Date(Date.UTC(anno, mese - 1, numero));
    };
    const spostaGiorno = (giorno, delta) => {
        const data = dataUTC(giorno);
        data.setUTCDate(data.getUTCDate() + delta);
        return data.toISOString().slice(0, 10);
    };
    const settimana = (giorno) => {
        const lunedi = spostaGiorno(giorno, -((dataUTC(giorno).getUTCDay() + 6) % 7));
        return Array.from({ length: 7 }, (_, i) => spostaGiorno(lunedi, i));
    };
    const giornoEsteso = (giorno) => {
        const data = dataUTC(giorno);
        return `${giorniSettimana[data.getUTCDay()]} ${data.getUTCDate()} ${mesi[data.getUTCMonth()]}`;
    };
    const numero = (valore) => valore.toLocaleString('it-IT');

    // ---------------------------------------------------------------- dati

    const aule = new Map();          // id -> { id, nome, edificio, posti, tipoNome }
    const nomiEdifici = new Map();   // codice (ED_007) -> nome (Cubo 15C)
    const prenotazioni = new Map();  // giorno -> Map(id -> [{ inizio, fine, titolo }])
    const orePerDipartimento = new Map(); // giorno -> Map(id -> Map(dipartimento -> ore))
    const orePerAttivita = new Map();     // giorno -> Map(id -> Map(attività -> ore))
    const giorniCaricati = new Map();     // giorno -> Promise
    let aggiornatoAlle = null;

    // Un secondo tentativo dopo un errore di rete o del server, poi si rinuncia.
    const scarica = async (url, tentativi = 2) => {
        try {
            const risposta = await fetch(url);
            if (!risposta.ok) throw new Error(`Il sistema orari ha risposto ${risposta.status}`);
            return await risposta.json();
        } catch (errore) {
            if (tentativi <= 1) throw errore;
            await new Promise((fatto) => setTimeout(fatto, 1500));
            return scarica(url, tentativi - 1);
        }
    };

    const leggiMemoria = (chiave) => {
        try {
            return JSON.parse(localStorage.getItem(chiave));
        } catch {
            return null;
        }
    };
    const scriviMemoria = (chiave, valore) => {
        try {
            localStorage.setItem(chiave, JSON.stringify(valore));
        } catch {
            // Senza memoria del browser la pagina funziona lo stesso.
        }
    };

    // L'elenco delle aule cambia di rado: si tiene in memoria per una settimana.
    // L'autocompletamento restituisce al massimo 100 voci, quindi si cerca per prefisso del codice.
    const caricaAule = async () => {
        const salvate = leggiMemoria(CHIAVE_AULE);
        if (salvate && Date.now() - salvate.salvate < UNA_SETTIMANA) return salvate.aule;

        const cerca = async (prefisso) => {
            const parametri = new URLSearchParams({ lookupFields: '["codice"]', valore: prefisso, limit: '100' });
            const trovate = await scarica(`${API}/Aule/getPerAutoCompletePublic?${parametri}`);
            if (trovate.length < 100) return trovate;
            const parti = await Promise.all([...'0123456789'].map((cifra) => cerca(prefisso + cifra)));
            return parti.flat();
        };
        const parti = await Promise.all([...'0123456789'].map((cifra) => cerca(`AU_0${cifra}`)));
        const elenco = parti.flat().map(({ id, codice, descrizione, capienza }) => ({ id, codice, descrizione, capienza }));
        scriviMemoria(CHIAVE_AULE, { salvate: Date.now(), aule: elenco });
        return elenco;
    };

    const tipoDalNome = (nome) => tipi.find((tipo) => tipo.regola.test(nome)).id;

    const registraAula = (id, nome, edificio, posti) => {
        const esistente = aule.get(id);
        if (esistente) {
            if (edificio && !esistente.edificio) esistente.edificio = edificio;
            if (nome && !esistente.nome) esistente.nome = nome;
            return esistente;
        }
        const aula = { id, nome, edificio, posti, tipoNome: tipoDalNome(nome), esclusa: esclusi.test(nome) || posti >= 999 };
        aule.set(id, aula);
        return aula;
    };

    const caricaGiorno = (giorno) => {
        if (giorniCaricati.has(giorno)) return giorniCaricati.get(giorno);
        const promessa = (async () => {
            const dati = await scarica(`${API}/Impegni/getImpegniPublic?dataInizio=${giorno}T00:00:00.000Z&dataFine=${giorno}T23:00:00.000Z&limit=5000`);
            const delGiorno = new Map();
            const ore = new Map();
            const attivita = new Map();

            for (const impegno of dati) {
                if (impegno.stato === 'A') continue;
                const inizio = roma(new Date(impegno.dataInizio));
                const fine = roma(new Date(impegno.dataFine));
                if (inizio.giorno !== giorno) continue;
                const minutiFine = fine.giorno === giorno ? fine.minuti : 24 * 60;
                const dettagli = impegno.evento?.dettagliDidattici || [];
                const titolo = dettagli[0]?.nome || impegno.evento?.tipoEvento?.descrizione || 'Prenotazione';
                const dipartimenti = new Set(dettagli.map((d) => d.unitaOrganizzativa?.descrizione).filter(Boolean));
                const tipoAttivita = impegno.evento?.tipoAttivita?.descrizione || impegno.evento?.tipoEvento?.descrizione || 'Altro';

                for (const spazio of impegno.aule || []) {
                    if (spazio.edificio?.codice && spazio.edificio.descrizione) nomiEdifici.set(spazio.edificio.codice, spazio.edificio.descrizione.trim());
                    registraAula(spazio.id, (spazio.descrizione || '').trim(), (spazio.edificio?.descrizione || '').trim(), null);
                    if (!delGiorno.has(spazio.id)) delGiorno.set(spazio.id, []);
                    delGiorno.get(spazio.id).push({ inizio: inizio.minuti, fine: minutiFine, titolo });
                    if (!ore.has(spazio.id)) ore.set(spazio.id, new Map());
                    const perAula = ore.get(spazio.id);
                    for (const dipartimento of dipartimenti) {
                        perAula.set(dipartimento, (perAula.get(dipartimento) || 0) + (minutiFine - inizio.minuti) / 60);
                    }
                    if (!attivita.has(spazio.id)) attivita.set(spazio.id, new Map());
                    const usi = attivita.get(spazio.id);
                    usi.set(tipoAttivita, (usi.get(tipoAttivita) || 0) + (minutiFine - inizio.minuti) / 60);
                }
            }
            delGiorno.forEach((elenco) => elenco.sort((x, y) => x.inizio - y.inizio));
            prenotazioni.set(giorno, delGiorno);
            orePerDipartimento.set(giorno, ore);
            orePerAttivita.set(giorno, attivita);
            aggiornatoAlle = new Date();
        })();
        giorniCaricati.set(giorno, promessa);
        promessa.catch(() => giorniCaricati.delete(giorno));
        return promessa;
    };

    // Somma le ore per dipartimento nei giorni già caricati della settimana.
    const dipartimentoDi = (id, giorno) => {
        const ore = new Map();
        for (const g of settimana(giorno)) {
            orePerDipartimento.get(g)?.get(id)?.forEach((valore, nome) => ore.set(nome, (ore.get(nome) || 0) + valore));
        }
        if (!ore.size) return null;
        let totale = 0;
        let migliore = null;
        for (const [nome, valore] of ore) {
            totale += valore;
            if (!migliore || valore > migliore.ore) migliore = { nome, ore: valore };
        }
        return { nome: migliore.nome, quota: Math.round((migliore.ore / totale) * 100) };
    };

    // Il tipo dal nome, corretto da come l'aula è stata usata nella settimana:
    // almeno 4 ore di attività didattica, di cui il 60% laboratori (laboratorio) o lezioni (aula per lezioni).
    // Studio, informatica, lingue e impianti sportivi restano quelli del nome.
    const tipoDi = (aula, giorno) => {
        if (['studio', 'informatica', 'lingue', 'sport'].includes(aula.tipoNome)) return aula.tipoNome;
        const usi = new Map();
        for (const g of settimana(giorno)) {
            orePerAttivita.get(g)?.get(aula.id)?.forEach((valore, nome) => usi.set(nome, (usi.get(nome) || 0) + valore));
        }
        const laboratori = usi.get('Laboratorio') || 0;
        const lezioni = (usi.get('Lezione') || 0) + (usi.get('Esercitazione') || 0) + (usi.get('Seminario') || 0);
        const totale = laboratori + lezioni;
        if (totale >= 4) {
            if (laboratori / totale >= 0.6) return 'laboratorio';
            if (lezioni / totale >= 0.6) return aula.tipoNome === 'seminari' ? 'seminari' : 'lezioni';
        }
        return aula.tipoNome;
    };

    const prenotateNellaSettimana = (giorno) => {
        const ids = new Set();
        settimana(giorno).forEach((g) => orePerDipartimento.get(g)?.forEach((_, id) => ids.add(id)));
        return ids;
    };

    // ---------------------------------------------------------------- filtri

    const opzioniOrario = () => {
        const voci = [];
        for (let minuti = 7 * 60; minuti <= 21 * 60; minuti += 30) voci.push(minuti);
        campi.da.innerHTML = voci.slice(0, -1).map((m) => `<option value="${m}">${orario(m)}</option>`).join('');
        campi.a.innerHTML = voci.slice(1).map((m) => `<option value="${m}">${orario(m)}</option>`).join('');
    };

    campi.tipi.innerHTML = tipi.map((tipo) => `
        <label class="aule-scelta" for="aule-tipo-${tipo.id}">
            <input id="aule-tipo-${tipo.id}" type="checkbox" value="${tipo.id}"${tipo.attivo ? ' checked' : ''}>
            <span>${tipo.nome}</span>
        </label>`).join('');

    // Posti: un intervallo da-a (vuoto = senza limite). Le fasce rapide sono scorciatoie che riempiono le due caselle,
    // e la fascia resta accesa solo se l'intervallo scritto coincide con lei.
    const intero = (campo) => (campo.value === '' ? null : Math.max(0, Math.round(Number(campo.value))));
    const postiScelti = () => {
        const min = intero(campi.postiMin);
        const max = intero(campi.postiMax);
        return { min: Math.min(min ?? 0, max ?? Infinity), max: Math.max(min ?? 0, max ?? Infinity) };
    };
    const segnaFascia = () => {
        const chiave = `${intero(campi.postiMin) || ''}-${intero(campi.postiMax) ?? ''}`;
        campi.posti.querySelectorAll('input').forEach((voce) => {
            voce.checked = voce.value === chiave;
        });
    };
    const scegliPosti = (min, max) => {
        campi.postiMin.value = min ? String(min) : '';
        campi.postiMax.value = max === null || max === undefined || max === Infinity ? '' : String(max);
        segnaFascia();
    };
    const nellIntervallo = (aula, f) => (f.posti.min === 0 && f.posti.max === Infinity)
        || (aula.posti !== null && aula.posti >= f.posti.min && aula.posti <= f.posti.max);

    const orarioAdesso = () => {
        const ora = roma(new Date());
        const da = Math.min(Math.max(Math.floor(ora.minuti / 30) * 30, 7 * 60), 20 * 60 + 30);
        return { giorno: ora.giorno, da, a: Math.min(da + 60, 21 * 60) };
    };
    let orarioScelto = false; // diventa vero quando chi visita cambia giorno o orario, falso con "Adesso"
    const impostaAdesso = () => {
        orarioScelto = false;
        const { giorno, da, a } = orarioAdesso();
        campi.giorno.value = giorno;
        campi.da.value = String(da);
        campi.a.value = String(a);
    };

    const filtri = () => ({
        giorno: campi.giorno.value,
        da: Number(campi.da.value),
        a: Number(campi.a.value),
        tipi: new Set([...campi.tipi.querySelectorAll('input:checked')].map((casella) => casella.value)),
        posti: postiScelti(),
        dipartimento: campi.dipartimento.value,
        edificio: campi.edificio.value,
        cerca: campi.cerca.value.trim().toLocaleLowerCase('it'),
        ordine: campi.ordine.value
    });

    const salvaFiltri = () => {
        const f = filtri();
        scriviMemoria(CHIAVE_FILTRI, { tipi: [...f.tipi], postiMin: f.posti.min, postiMax: f.posti.max === Infinity ? null : f.posti.max, dipartimento: f.dipartimento, edificio: f.edificio, ordine: f.ordine });
    };

    const ripristinaFiltri = () => {
        const salvati = leggiMemoria(CHIAVE_FILTRI);
        if (!salvati) return;
        campi.tipi.querySelectorAll('input').forEach((casella) => {
            casella.checked = salvati.tipi.includes(casella.value);
        });
        if ('postiMin' in salvati) scegliPosti(salvati.postiMin, salvati.postiMax);
        else scegliPosti(salvati.posti || 0, null); // memoria della versione con le sole soglie minime
        campi.ordine.value = salvati.ordine || 'edificio';
        campi.dipartimento.dataset.salvato = salvati.dipartimento || '';
        campi.edificio.dataset.salvato = salvati.edificio || '';
    };

    const ordineEdificio = (nome) => {
        const cubo = /^Cubo\s*(\d+)\s*([A-Z]?)/i.exec(nome);
        return cubo ? `0${cubo[1].padStart(3, '0')}${cubo[2]}` : `1${nome}`;
    };

    const aggiornaScelte = (giorno) => {
        const dipartimenti = new Set();
        const edifici = new Set();
        aule.forEach((aula) => {
            if (aula.esclusa) return;
            const dip = dipartimentoDi(aula.id, giorno);
            if (dip) dipartimenti.add(dip.nome);
            if (aula.edificio) edifici.add(aula.edificio);
        });
        const riempi = (select, valori, etichetta) => {
            const scelto = select.value || select.dataset.salvato || '';
            select.innerHTML = '<option value="">Tutti</option>' + valori
                .map((valore) => `<option value="${testo(valore)}">${testo(etichetta(valore))}</option>`).join('');
            select.value = valori.includes(scelto) ? scelto : '';
        };
        riempi(campi.dipartimento, [...dipartimenti].sort((x, y) => nomeBreve(x).localeCompare(nomeBreve(y), 'it')),
            (nome) => `${nomeBreve(nome)} (${sigla(nome)})`);
        riempi(campi.edificio, [...edifici].sort((x, y) => ordineEdificio(x).localeCompare(ordineEdificio(y), 'it')), (nome) => nome);
    };

    // ---------------------------------------------------------------- disegno

    const testo = (valore) => String(valore).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
    const nomeTipo = (id) => tipi.find((tipo) => tipo.id === id).nome;
    const posizione = (minuti) => `${((Math.min(Math.max(minuti, INIZIO_LINEA), FINE_LINEA) - INIZIO_LINEA) / (FINE_LINEA - INIZIO_LINEA)) * 100}%`;
    const scalaOre = '<span class="aule-ore" aria-hidden="true"><i>8</i><i>10</i><i>12</i><i>14</i><i>16</i><i>18</i><i>20</i></span>';

    // La giornata dalle 8 alle 20: blocchi scuri = prenotata, riquadro rosso = orario scelto.
    const linea = (occupazioni, f) => {
        const blocchi = occupazioni
            .filter((p) => p.fine > INIZIO_LINEA && p.inizio < FINE_LINEA)
            .map((p) => `<i class="aule-blocco" style="left:${posizione(p.inizio)};right:calc(100% - ${posizione(p.fine)})" title="${testo(`${orario(p.inizio)}–${orario(p.fine)} · ${p.titolo}`)}"></i>`)
            .join('');
        const descrizione = occupazioni.length
            ? `Prenotata ${occupazioni.map((p) => `dalle ${orario(p.inizio)} alle ${orario(p.fine)}`).join(', ')}`
            : 'Nessuna prenotazione in giornata';
        return `<span class="aule-linea" role="img" aria-label="${descrizione}"><i class="aule-finestra" style="left:${posizione(f.da)};right:calc(100% - ${posizione(f.a)})"></i>${blocchi}</span>`;
    };

    // "Cubo 15C" -> "15C"; gli altri edifici restano col nome intero.
    const cuboBreve = (edificio) => (edificio || 'n.d.').replace(/^Cubo\s*/i, '').trim();

    // Una riga della tabella: cubo, aula, tipo, dipartimento, posti, giornata. La prima aula di ogni cubo apre un nuovo gruppo (linea più scura).
    // Su smartphone le colonne spariscono e cubo, tipo, dipartimento e posti si leggono sotto il nome (aule-meta).
    const riga = ({ aula, tipo, dip, occupazioni }, nuovoGruppo, f) => {
        const meta = [aula.edificio || 'Cubo n.d.', nomeTipo(tipo), dip ? sigla(dip.nome) : 'dip. n.d.', `${aula.posti || 'n.d.'} posti`].filter(Boolean).join(' · ');
        return `<tr class="aule-riga${nuovoGruppo ? ' aule-riga--gruppo' : ''}">
            <td class="aule-cubo">${testo(cuboBreve(aula.edificio))}</td>
            <th class="aule-nome" scope="row">
                <strong>${testo(aula.nome)}</strong>
                <small class="aule-meta">${testo(meta)}</small>
            </th>
            <td class="aule-tipo">${testo(nomeTipo(tipo))}</td>
            <td class="aule-dip">${dip ? `<abbr title="${testo(nomeBreve(dip.nome))}: ${dip.quota}% delle ore di lezione della settimana">${testo(sigla(dip.nome))}</abbr>` : '<span class="aule-tenue">n.d.</span>'}</td>
            <td class="aule-posti">${aula.posti ? aula.posti : '<span class="aule-tenue">n.d.</span>'}</td>
            <td class="aule-giornata">${linea(occupazioni, f)}</td>
        </tr>`;
    };

    // Prospetto della giornata scelta, ora per ora, uguale per tutti: non segue i filtri.
    // Stesso perimetro del report: aule prenotate nella settimana, da 20 posti in su, esclusi laboratori e impianti sportivi.
    // Un'aula è libera in un'ora se non ha prenotazioni che la toccano, anche solo per un quarto d'ora.
    const fasce = [
        { nome: 'Meno di 100', min: 0, max: 99 },
        { nome: '100–199', min: 100, max: 199 },
        { nome: '200 e oltre', min: 200, max: Infinity }
    ];
    const disegnaPanoramica = (f) => {
        const delGiorno = prenotazioni.get(f.giorno);
        const prenotate = prenotateNellaSettimana(f.giorno);
        const base = [...aule.values()].filter((aula) => !aula.esclusa && prenotate.has(aula.id) && aula.posti >= 20
            && !['laboratorio', 'sport'].includes(tipoDi(aula, f.giorno)));
        campi.panoramica.hidden = !base.length;
        if (!base.length) return;
        const perFascia = fasce.map((fascia) => base.filter((aula) => aula.posti >= fascia.min && aula.posti <= fascia.max));
        const postiTotali = base.reduce((somma, aula) => somma + aula.posti, 0);
        const quota = (parte, totale) => (totale ? Math.round((parte / totale) * 100) : 0);
        const cella = (n, totale) => `${numero(n)} <span class="aule-tenue">(${quota(n, totale)}%)</span>`;

        const righe = [];
        for (let ora = 8; ora <= 18; ora += 1) {
            const libera = (aula) => !(delGiorno.get(aula.id) || []).some((p) => p.inizio < (ora + 1) * 60 && p.fine > ora * 60);
            const libere = perFascia.map((gruppo) => gruppo.filter(libera));
            const totale = libere.reduce((somma, gruppo) => somma + gruppo.length, 0);
            const posti = libere.flat().reduce((somma, aula) => somma + aula.posti, 0);
            const scelta = ora * 60 < f.a && (ora + 1) * 60 > f.da;
            righe.push(`<tr${scelta ? ' class="aule-panoramica-scelta"' : ''}>
                <th scope="row"><button type="button" class="aule-panoramica-ora" data-ora="${ora}" title="Mostra le aule libere dalle ${orario(ora * 60)} alle ${orario((ora + 1) * 60)}">${orario(ora * 60)}</button></th>
                ${libere.map((gruppo, i) => `<td class="aule-panoramica-fascia">${cella(gruppo.length, perFascia[i].length)}</td>`).join('')}
                <td>${cella(totale, base.length)}</td>
                <td>${cella(posti, postiTotali)}</td>
            </tr>`);
        }
        const giorno = giornoEsteso(f.giorno);
        campi.panoramicaNota.textContent = `${giorno[0].toUpperCase()}${giorno.slice(1)}: quante aule sono libere ogni ora, su ${numero(base.length)} aule usate per la didattica questa settimana (da 20 posti in su, laboratori esclusi). Non segue i filtri. Tocca un'ora per vedere quali sono.`;
        campi.panoramicaTabella.innerHTML = `<table class="aule-panoramica-griglia">
            <thead><tr>
                <th scope="col">Ora</th>
                ${fasce.map((fascia, i) => `<th scope="col" class="aule-panoramica-fascia">${fascia.nome} <span>(su ${numero(perFascia[i].length)})</span></th>`).join('')}
                <th scope="col">Aule libere <span>(su ${numero(base.length)})</span></th>
                <th scope="col">Posti liberi <span>(su ${numero(postiTotali)})</span></th>
            </tr></thead>
            <tbody>${righe.join('')}</tbody>
        </table>`;
    };

    // Quanti filtri sono diversi da quelli di partenza (l'orario conta come uno se scelto a mano; l'ordine non è un filtro).
    const tipiIniziali = tipi.filter((tipo) => tipo.attivo).map((tipo) => tipo.id).sort().join();
    const aggiornaAttivi = () => {
        const f = filtri();
        const attivi = [
            orarioScelto,
            [...f.tipi].sort().join() !== tipiIniziali,
            f.posti.min !== 0 || f.posti.max !== Infinity,
            Boolean(f.dipartimento),
            Boolean(f.edificio),
            Boolean(f.cerca)
        ].filter(Boolean).length;
        campi.attivi.hidden = !attivi;
        campi.attivi.textContent = attivi === 1 ? '1 attivo' : `${attivi} attivi`;
        campi.rimuovi.hidden = !attivi;
    };

    const rimuoviFiltri = () => {
        impostaAdesso();
        campi.tipi.querySelectorAll('input').forEach((casella) => {
            casella.checked = tipi.find((tipo) => tipo.id === casella.value).attivo;
        });
        scegliPosti(0, null);
        [campi.dipartimento, campi.edificio].forEach((select) => {
            select.value = '';
            delete select.dataset.salvato;
        });
        campi.cerca.value = '';
        carica();
    };

    const disegna = () => {
        aggiornaAttivi();
        const f = filtri();
        if (!prenotazioni.has(f.giorno)) return;
        if (f.a <= f.da) {
            campi.a.value = String(Math.min(f.da + 60, 21 * 60));
            return disegna();
        }
        salvaFiltri();
        disegnaPanoramica(f);
        const delGiorno = prenotazioni.get(f.giorno);
        const prenotate = prenotateNellaSettimana(f.giorno);

        const libere = [];
        aule.forEach((aula) => {
            if (aula.esclusa || !prenotate.has(aula.id)) return;
            const tipo = tipoDi(aula, f.giorno);
            if (!f.tipi.has(tipo)) return;
            if (!nellIntervallo(aula, f)) return;
            if (f.edificio && aula.edificio !== f.edificio) return;
            const dip = dipartimentoDi(aula.id, f.giorno);
            if (f.dipartimento && dip?.nome !== f.dipartimento) return;
            if (f.cerca && !`${aula.nome} ${aula.edificio}`.toLocaleLowerCase('it').includes(f.cerca)) return;
            const occupazioni = delGiorno.get(aula.id) || [];
            if (occupazioni.some((p) => p.inizio < f.a && p.fine > f.da)) return;
            const prossima = occupazioni.find((p) => p.inizio >= f.a);
            libere.push({ aula, tipo, dip, prossima, liberaFino: prossima ? prossima.inizio : null, occupazioni });
        });

        const durata = (voce) => (voce.liberaFino ?? 24 * 60) - f.da;
        const ordini = {
            durata: (x, y) => durata(y) - durata(x) || (y.aula.posti || 0) - (x.aula.posti || 0),
            posti: (x, y) => (y.aula.posti || 0) - (x.aula.posti || 0),
            edificio: (x, y) => ordineEdificio(x.aula.edificio).localeCompare(ordineEdificio(y.aula.edificio), 'it') || x.aula.nome.localeCompare(y.aula.nome, 'it')
        };
        const ordina = (voci) => voci.sort(ordini[f.ordine] || ordini.edificio);
        ordina(libere);

        const posti = libere.reduce((somma, voce) => somma + (voce.aula.posti || 0), 0);
        campi.sintesi.textContent = libere.length === 1 ? '1 aula libera' : `${numero(libere.length)} aule libere`;
        campi.quando.textContent = `${numero(posti)} posti · ${giornoEsteso(f.giorno)}, ${orario(f.da)}–${orario(f.a)}`
            + (aggiornatoAlle ? ` · aggiornato alle ${aggiornatoAlle.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}` : '');

        // Ordinando per edificio una linea più scura separa un cubo dall'altro.
        const perEdificio = f.ordine === 'edificio';
        const tabella = (voci) => `<table class="aule-tabella">
            <thead><tr>
                <th scope="col" class="aule-cubo">Cubo</th>
                <th scope="col" class="aule-nome">Aula</th>
                <th scope="col" class="aule-tipo">Tipo</th>
                <th scope="col" class="aule-dip">Dip.</th>
                <th scope="col" class="aule-posti">Posti</th>
                <th scope="col" class="aule-giornata"><span class="aule-nascosto">Giornata dalle 8 alle 20</span>${scalaOre}</th>
            </tr></thead>
            <tbody>${voci.map((voce, i) => riga(voce, !perEdificio || i === 0 || voce.aula.edificio !== voci[i - 1].aula.edificio, f)).join('')}</tbody>
        </table>`;
        campi.elenco.innerHTML = libere.length ? tabella(libere) : '';
        campi.vuoto.hidden = libere.length > 0;

        // Gli spazi mai prenotati nella settimana, a parte ma nella stessa tabella: senza lezioni non c'è un dipartimento,
        // quindi il filtro per dipartimento li nasconde tutti.
        const mai = [...aule.values()].filter((aula) => !aula.esclusa && aula.posti && !prenotate.has(aula.id)
            && f.tipi.has(aula.tipoNome) && nellIntervallo(aula, f)
            && (!f.edificio || aula.edificio === f.edificio)
            && (!f.cerca || `${aula.nome} ${aula.edificio}`.toLocaleLowerCase('it').includes(f.cerca)))
            .map((aula) => ({ aula, tipo: aula.tipoNome, dip: null, prossima: null, liberaFino: null, occupazioni: [] }));
        const settimanaCompleta = settimana(f.giorno).every((giorno) => prenotazioni.has(giorno));
        campi.mai.hidden = !settimanaCompleta || !mai.length || Boolean(f.dipartimento);
        campi.maiNumero.textContent = mai.length;
        campi.maiElenco.innerHTML = mai.length ? tabella(ordina(mai)) : '';
    };

    // ---------------------------------------------------------------- caricamento

    const mostraStato = (messaggio, errore = false) => {
        campi.stato.hidden = !messaggio;
        campi.statoTesto.textContent = messaggio || '';
        campi.riprova.hidden = !errore;
        campi.stato.classList.toggle('aule-stato--errore', errore);
    };

    let richiesta = 0;
    const carica = async () => {
        const giorno = campi.giorno.value;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(giorno)) return;
        const questa = ++richiesta;
        try {
            if (!prenotazioni.has(giorno)) {
                mostraStato(`Scarico le prenotazioni di ${giornoEsteso(giorno)}…`);
                campi.elenco.innerHTML = '';
            }
            await Promise.all([caricaElencoAule(), caricaGiorno(giorno)]);
            if (questa !== richiesta) return;
            const restanti = settimana(giorno).filter((g) => !prenotazioni.has(g));
            mostraStato(restanti.length ? 'Completo il dipartimento delle aule con le lezioni del resto della settimana…' : '');
            aggiornaScelte(giorno);
            disegna();
            if (restanti.length) {
                const esiti = await Promise.allSettled(restanti.map(caricaGiorno));
                if (questa !== richiesta) return;
                const mancanti = esiti.filter((esito) => esito.status === 'rejected').length;
                mostraStato(mancanti ? `Il dipartimento delle aule si basa su ${7 - mancanti} giorni su 7: alcuni giorni della settimana non sono arrivati.` : '', Boolean(mancanti));
                campi.stato.classList.remove('aule-stato--errore');
                aggiornaScelte(giorno);
                disegna();
            }
            completaEdifici();
        } catch (errore) {
            if (questa !== richiesta) return;
            console.error('Aule libere:', errore);
            campi.sintesi.textContent = 'Dati non disponibili';
            mostraStato('Non riesco a raggiungere il sistema orari dell\'Unical (University Planner). Controlla la connessione e riprova tra poco.', true);
        }
    };

    // Rilegge le prenotazioni di oggi ogni dieci minuti, se la pagina resta aperta.
    const ricaricaOggi = () => {
        const oggi = roma(new Date()).giorno;
        if (document.hidden || !prenotazioni.has(oggi)) return;
        giorniCaricati.delete(oggi);
        prenotazioni.delete(oggi);
        if (campi.giorno.value === oggi) carica();
        else caricaGiorno(oggi).catch(() => {});
    };

    let elencoAule = null;
    const caricaElencoAule = () => {
        if (!elencoAule) {
            elencoAule = caricaAule().then((elenco) => {
                for (const voce of elenco) {
                    const aula = registraAula(voce.id, (voce.descrizione || '').trim(), '', voce.capienza ?? null);
                    aula.posti = voce.capienza ?? null;
                    aula.esclusa = esclusi.test(aula.nome) || esclusi.test(voce.codice) || aula.posti === null || aula.posti >= 999;
                    if (voce.id in memoriaEdifici.aule) {
                        chiesteEdificio.add(voce.id);
                        if (!aula.edificio) aula.edificio = memoriaEdifici.aule[voce.id];
                    }
                }
            });
            elencoAule.catch(() => {
                elencoAule = null;
            });
        }
        return elencoAule;
    };

    // Le aule senza lezioni nella settimana non hanno l'edificio: lo si chiede al sistema orari
    // una aula alla volta (quattro in parallelo) e lo si tiene in memoria per una settimana.
    // Il nome dell'edificio viene dalle lezioni; solo per un edificio mai visto serve un'altra chiamata.
    const memoriaEdifici = (() => {
        const salvata = leggiMemoria(CHIAVE_EDIFICI);
        if (salvata && Date.now() - salvata.salvate < UNA_SETTIMANA) return salvata;
        return { salvate: Date.now(), aule: {} };
    })();
    const chiesteEdificio = new Set();
    const completaEdifici = async () => {
        const daChiedere = [...aule.values()].filter((aula) => !aula.edificio && !aula.esclusa && !chiesteEdificio.has(aula.id));
        if (!daChiedere.length) return;
        daChiedere.forEach((aula) => chiesteEdificio.add(aula.id));
        const coda = [...daChiedere];
        const lavora = async () => {
            while (coda.length) {
                const aula = coda.shift();
                try {
                    const dettaglio = await scarica(`${API}/Aule/getByIdPublic?id=${encodeURIComponent(aula.id)}`, 1);
                    const codice = dettaglio.edificio?.codice;
                    if (codice && !nomiEdifici.has(codice) && dettaglio.edificioId) {
                        const edificio = await scarica(`${API}/Edifici/getByIdPublic?id=${encodeURIComponent(dettaglio.edificioId)}`, 1);
                        if (edificio.descrizione) nomiEdifici.set(codice, edificio.descrizione.trim());
                    }
                    const nome = (codice && nomiEdifici.get(codice)) || '';
                    if (nome && !aula.edificio) aula.edificio = nome;
                    memoriaEdifici.aule[aula.id] = nome;
                } catch {
                    // Senza edificio l'aula resta sotto "Edificio non indicato".
                }
            }
        };
        await Promise.all(Array.from({ length: 4 }, lavora));
        scriviMemoria(CHIAVE_EDIFICI, memoriaEdifici);
        aggiornaScelte(campi.giorno.value);
        disegna();
    };

    opzioniOrario();
    impostaAdesso();
    ripristinaFiltri();

    campi.giorno.addEventListener('change', carica);
    campi.adesso.addEventListener('click', () => {
        impostaAdesso();
        carica();
    });
    campi.riprova.addEventListener('click', carica);
    campi.posti.addEventListener('change', (evento) => {
        const [min, max] = evento.target.value.split('-');
        scegliPosti(Number(min) || 0, max === '' ? null : Number(max));
        disegna();
    });
    [campi.postiMin, campi.postiMax].forEach((campo) => campo.addEventListener('input', () => {
        segnaFascia();
        disegna();
    }));
    campi.cerca.addEventListener('input', disegna);
    [campi.da, campi.a, campi.dipartimento, campi.edificio, campi.ordine].forEach((campo) => campo.addEventListener('change', disegna));
    campi.tipi.addEventListener('change', disegna);
    // Scegliendo "Tutti" a mano, la scelta salvata non deve tornare quando si aggiornano le voci.
    [campi.dipartimento, campi.edificio].forEach((select) => select.addEventListener('change', () => delete select.dataset.salvato));
    campi.rimuovi.addEventListener('click', rimuoviFiltri);
    [campi.giorno, campi.da, campi.a].forEach((campo) => campo.addEventListener('change', () => {
        orarioScelto = true;
        aggiornaAttivi();
    }));
    campi.modulo.addEventListener('input', aggiornaAttivi);

    // Il pannello dei filtri resta aperto o chiuso come l'ha lasciato chi visita.
    campi.pannello.open = leggiMemoria(CHIAVE_PANNELLO) === true;
    campi.pannello.addEventListener('toggle', () => scriviMemoria(CHIAVE_PANNELLO, campi.pannello.open));

    // L'intestazione della tabella resta ferma sotto la barra di navigazione, che è anch'essa fissa.
    const navigazione = document.querySelector('.navigazione');
    const misuraNavigazione = () => radice.style.setProperty('--aule-sopra', `${navigazione ? navigazione.offsetHeight : 0}px`);
    misuraNavigazione();
    window.addEventListener('resize', misuraNavigazione);
    campi.panoramicaTabella.addEventListener('click', (evento) => {
        const bottone = evento.target.closest('[data-ora]');
        if (!bottone) return;
        const ora = Number(bottone.dataset.ora);
        campi.da.value = String(ora * 60);
        campi.a.value = String((ora + 1) * 60);
        orarioScelto = true;
        disegna();
        campi.elenco.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    campi.modulo.addEventListener('submit', (evento) => evento.preventDefault());

    carica();
    setInterval(ricaricaOggi, AGGIORNA_OGNI);
})();
