# Footfall — Game design e architettura (Reddit Game of the Day Hackathon)

Created by: Claude
Date: November 16, 2026
Source: https://redditgameofday2026.devpost.com/
Type: Doc

<aside>
🧭

Game design + architettura Devvit per il concept "Labirinto che ricorda", scelto per [Reddit's Game of the Day Hackathon 2026](https://app.notion.com/p/Reddit-s-Game-of-the-Day-Hackathon-2026-419bed77a71781698809ebf88e814553?pvs=21). Scadenza invio: December 8, 2026 6:00 PM (PST). Nome di lavoro: **Footfall** (alternative: Wornpath, Fossil Maze).

</aside>

## Vincoli dal regolamento ufficiale

Dal PDF delle Official Rules letto il November 16, 2026.

- **Subreddit di test**: pubblico e con **meno di 200 membri**; il post demo deve far girare il gioco. I giudici possono valutare anche solo da descrizione, immagini e video.
- **Consegna**: link all'app ([developers.reddit.com/apps/{app-name}](http://developers.reddit.com/apps/{app-name})), descrizione testuale, [**README.md**](http://README.md) dettagliato nella root dell'app (gioco e come si gioca), link al subreddit e al post demo. Facoltativi: video sotto 1 minuto (YouTube/Vimeo), repo pubblico, survey feedback.
- **Lingua**: tutti i materiali in inglese.
- **Originalità e diritti**: solo materiali di cui si hanno diritti o licenze; l'invio deve essere opera originale. Assistenza tecnica di terzi ammessa se il risultato nasce da idee e creatività dell'autore e l'autore ne possiede tutti i diritti. L'AI non è menzionata.
- **Verifica vincitori**: controllano il ruolo del vincitore nella creazione, quindi tenere storico dei commit e documenti di design.
- **Grafica**: preferire grafica disegnata in codice (Canvas/SVG); immagini interamente generate da AI sono una zona grigia sui diritti. Per chiarimenti: richiesta scritta a [support@devpost.com](mailto:support@devpost.com) (sezione 11.6).
- **Valutazione**: Stage 1 pass/fail (aderenza al tema e uso di Devvit), Stage 2 con i 4 criteri a pari peso. In caso di pareggio vince chi ha più punti in Delightful UX, poi Polish.

## 1. Pitch

**One maze. Everyone walks it. The crowd wears it down.**

Ogni giorno c'è un solo labirinto per tutto il subreddit. Ogni passo lascia usura sul pavimento: quando una cella è stata calpestata da troppi giocatori, crolla e diventa un muro. Le strade ovvie si chiudono durante la giornata, chi gioca tardi deve trovare percorsi nuovi e prende più punti. A mezzanotte il labirinto si "fossilizza": resta la mappa di cosa ha fatto la community quel giorno.

Perché vince sui criteri:

- **Delightful UX**: si capisce guardando la heatmap delle orme, nessuna regola da leggere.
- **Polish**: scope piccolo (griglia 15×15, un'azione principale), quindi tutto il budget va in animazioni, audio e feel.
- **Reddit-y**: la community è la meccanica (ogni muro è un giocatore vero), senza temi su karma o subreddit.
- **Daily content**: seed nuovo ogni giorno e il labirinto cambia di ora in ora.

## 2. Core loop

1. Apri il post del giorno: vedi il labirinto con la heatmap delle orme e i muri crollati finora ("Explorers today: 1,284").
2. Fai la tua run ufficiale (1 al giorno): swipe/tap per muoverti dall'ingresso all'uscita.
3. A fine run vedi il punteggio, quante celle rare hai calpestato e quali crolli hai "causato".
4. Il tuo percorso aggiunge usura: se fa crollare una cella, il muro porta il tuo nome ("u/xyz sealed this corridor").
5. Torni domani: nuovo labirinto, streak, e il fossile di ieri nel commento fissato.

## 3. Regole

### Labirinto

- Griglia 15×15 (mobile-first), generata da seed = data UTC.
- Generazione: recursive backtracker + **braiding** (rimozione di ~40% dei vicoli ciechi) per avere molti percorsi alternativi. Senza braiding il gioco non funziona: con un solo percorso il primo crollo lo chiuderebbe.
- Ingresso e uscita fissi; 3 **reliquie** opzionali sparse (bonus, invogliano a deviare).

### Usura e crolli

- Ogni cella ha un contatore `wear`, incrementato di 1 per ogni run completata che la attraversa (una volta per run).
- Soglia di crollo dinamica: `threshold = max(3, ceil(k · √giocatori_oggi))`, con `k` da tarare (partire da 1.5). Così il ritmo dei crolli scala sia su subreddit piccoli sia grandi.
- Prima di trasformare una cella in muro, il server fa una **BFS ingresso→uscita**. Se il crollo scollegherebbe il labirinto, la cella diventa **crepata** invece che muro: resta percorribile ma costa 2 passi. Garanzia: il labirinto è sempre risolvibile.
- Ingresso, uscita e le loro celle adiacenti non crollano mai.
- Facoltativo, da testare: i muri più vecchi di N ore tornano celle crepate ("erosione"), per evitare che a sera resti un solo corridoio.

### Run

- 1 run ufficiale al giorno, poi modalità pratica illimitata sullo stesso labirinto (non conta e non lascia usura).
- La run usa lo stato del labirinto **al momento in cui la inizi**: un crollo che avviene mentre giochi non ti blocca a metà.
- Limite di passi: 3× la lunghezza del percorso minimo al momento dell'inizio (evita run infinite che consumano tutta la mappa).

## 4. Punteggio

`score = 1000 + efficienza + rarità + reliquie + era`

- **Efficienza**: fino a +300, in base a quanto ti avvicini al percorso minimo disponibile quando hai iniziato.
- **Rarità**: somma su ogni cella di `20 / (1 + wear)` misurato quando ci sei passato. Premia chi esplora strade poco battute; è il ponte con l'idea "Soluzione rara".
- **Reliquie**: +100 ciascuna.
- **Era**: moltiplicatore 1.0–1.5 in base alla percentuale di celle crollate quando hai iniziato. Compensa chi gioca tardi su un labirinto più chiuso.

Classifiche: giornaliera, settimanale (somma), streak. Statistiche secondarie visibili sul profilo: celle sigillate totali, reliquie trovate.

## 5. Integrazione Reddit (bonus nei criteri)

- **Post giornaliero automatico** creato dallo scheduler a mezzanotte UTC.
- **Fossile**: a fine giornata un commento fissato con la mappa finale, i corridoi più battuti, chi ha sigillato più celle e la run con più rarità.
- **Share run**: pulsante che pubblica, solo su azione dell'utente, un commento con il tuo risultato in forma di mini-griglia emoji (stile Wordle). Genera discussione nei commenti.
- **Muri firmati**: toccando un muro vedi chi l'ha sigillato e quando.
- **Flair**: titoli in base a streak e ruolo (Pathfinder, Wallmaker, Relic Hunter).
- **Streak** giornaliera con protezione di 1 giorno a settimana.
- **Snoovatar** come pedina del giocatore, se l'API lo consente (da verificare), altrimenti avatar generico.

## 6. Contenuto ricorrente

- Seed giornaliero + modificatore della settimana a rotazione: nebbia (vedi solo 3 celle attorno), porte a senso unico, chiavi e lucchetti, labirinto più grande la domenica.
- Archivio dei fossili passati, rigiocabili in pratica.

## 7. UX e feel

- **Splash inline** nel feed: heatmap animata del labirinto di oggi + contatore esploratori + pulsante "Walk today's maze". È la prima cosa che vedono i giudici.
- **Tutorial di 10 secondi** interattivo: mini-labirinto 5×5 in cui vedi una cella crollare dopo il passaggio di 3 "fantasmi".
- Animazioni chiave: orme che si stampano mentre cammini, cella che si crepa e poi si alza come muro (in realtime anche mentre guardi), fossile finale.
- Audio leggero: passi, crepa, crollo.
- Identità visiva propria (es. pietra/terracotta o carta topografica), evitando UI "generata": è esplicitamente penalizzata.

## 8. Architettura Devvit Web

<aside>
⚠️

Nomi esatti delle API (scheduler, realtime, flair, commenti come utente, Snoovatar) da verificare sulla documentazione Devvit Web prima di implementare: non è stato possibile consultarla durante la stesura.

</aside>

### Stack

- **Client**: React per UI e overlay + Canvas 2D (o Phaser) per la griglia. Uno solo dei due motori grafici, per restare leggeri su mobile.
- **Server**: endpoint HTTP su Devvit Web (Hono), stato in Redis.
- **Scheduler**: cron giornaliero per rollover e post.
- **Realtime**: canale per giorno per notificare i crolli ai client aperti.
- Logica condivisa (generazione, BFS, validazione, punteggio) in un modulo `core/` puro, importato sia da client che da server e coperto da test.

### Modello dati (Redis)

| Chiave | Tipo | Contenuto |
| --- | --- | --- |
| `day:{d}:meta` | hash | seed, modificatore, stato, versione griglia |
| `day:{d}:grid` | string | stato celle (aperta/crepata/muro), 1 byte per cella |
| `day:{d}:wear` | hash | cella → usura |
| `day:{d}:sealed` | hash | cella → userId e timestamp del crollo |
| `day:{d}:runs` | hash | userId → run (mosse, punteggio, versione di partenza) |
| `day:{d}:lb` | zset | classifica giornaliera |
| `week:{w}:lb` | zset | classifica settimanale |
| `user:{id}` | hash | streak, ultimo giorno, statistiche |
| `postmap` | hash | postId → giorno |

### Endpoint

- `GET /api/state`: griglia, heatmap, contatori, stato della mia run.
- `POST /api/run/start`: blocca la versione della griglia per la run, restituisce token.
- `POST /api/run/submit`: invia le mosse; il server le rigioca, calcola il punteggio e applica l'usura.
- `GET /api/leaderboard?scope=day|week`
- `GET /api/fossil/{d}`
- `POST /api/share`: commento del risultato, solo su azione esplicita dell'utente.

### Flusso di submit (punto critico)

1. Valida: una sola run ufficiale per utente al giorno, token valido.
2. Rigioca le mosse sulla griglia della versione di partenza: adiacenza, muri, limite di passi, tempo minimo plausibile (anti-bot).
3. In transazione Redis (watch/multi/exec): incrementa `wear` per le celle attraversate, salva la run, aggiorna classifiche.
4. Per ogni cella oltre soglia: BFS sulla griglia corrente; se resta risolvibile diventa muro, altrimenti crepata. Aggiorna `sealed` e la versione della griglia.
5. Pubblica i crolli sul canale realtime del giorno.

Con tanti submit in parallelo, la transazione può fallire: retry con backoff. Se diventa un collo di bottiglia, i crolli si possono applicare in batch ogni minuto.

### Cron di mezzanotte UTC

1. Chiude il giorno (stato = fossil) e calcola le statistiche del fossile.
2. Pubblica e fissa il commento del fossile sul post di ieri.
3. Aggiorna streak e flair.
4. Genera il labirinto di oggi e crea il nuovo post.

Il rollover deve essere idempotente: se il cron gira due volte non deve creare due post.

## 9. Piano di sviluppo (in ordine)

1. `core/`: generatore con seed + braiding, BFS, replay e validazione, punteggio. Test unitari.
2. Server: endpoint, Redis, transazione di submit.
3. Client: griglia, movimento, heatmap, schermata risultati.
4. Realtime dei crolli + animazioni.
5. Scheduler: post giornaliero e fossile.
6. Integrazione Reddit: share, flair, muri firmati.
7. Polish: splash, tutorial, audio, identità visiva.
8. Simulazione con bot (centinaia di run sintetiche) per tarare `k`, la soglia e l'erosione.
9. Subreddit demo (pubblico, meno di 200 membri) popolato con qualche giorno di storico e post demo autoesplicativo.
10. Materiali di consegna in inglese: [README.md](http://README.md) nella root dell'app, descrizione Devpost, video sotto 1 minuto.

## 10. Rischi e mitigazioni

| Rischio | Mitigazione |
| --- | --- |
| Pochi giocatori nel demo (subreddit sotto i 200 membri): nessun crollo visibile | Necessario, non opzionale: soglia minima bassa (2–3) per community piccole, bot di seeding nei giorni del demo dichiarati come tali, e almeno qualche giorno di fossili già presenti nell'archivio |
| A sera il labirinto è un corridoio unico | Braiding alto, celle crepate invece di muri, erosione dei muri vecchi |
| Chi gioca presto ha un vantaggio | Moltiplicatore era + bonus rarità |
| Cheat (mosse inventate) | Replay lato server sulla versione di partenza, limite di passi, tempo minimo |
| Concorrenza sui submit | Transazioni Redis con retry, batch dei crolli se serve |
| UI percepita come generica | Direzione artistica definita prima del polish |

## 11. Domande aperte

- Nome definitivo e direzione artistica.
- Canvas 2D o Phaser.
- Dimensione griglia: 15×15 fisso o crescente nella settimana.
- Erosione dei muri: sì o no (decidere dopo la simulazione).