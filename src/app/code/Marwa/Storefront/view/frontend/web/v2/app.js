/*
 * Site Marwa, version 2. Boutique statique : aucun serveur d'application, aucun service extérieur.
 * Données : donnees/catalogue.json et donnees/fiches/<référence>.json, fabriqués par construire.py.
 * Tout texte affiché passe par esc(). Panier et favoris restent dans le navigateur ; rien n'est envoyé.
 *
 * Le même fichier sert aussi dans Magento (module Marwa_Storefront, posé par outils/poser_magento.py) : la page
 * de Magento écrit alors ses réglages sur la balise de ce script (data-magento), les fichiers viennent de deux
 * dossiers absolus, le panier est celui de Magento et « Commander » ouvre sa vraie commande.
 * Sans ces réglages, rien ne change ici.
 */
(() => {
    'use strict';

    /* ---------- Outils ---------- */
    const $ = (s, r = document) => r.querySelector(s);
    const $$ = (s, r = document) => [...r.querySelectorAll(s)];
    const ECHAPPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ECHAPPES[c]);
    const sansAccent = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    const prix = (n) => `${Math.round(Number(n) || 0).toLocaleString('fr-FR')} DHS`;
    const pluriel = (n, mot) => `${n} ${mot}${n > 1 ? 's' : ''}`;
    const fichier = (nom) => encodeURIComponent(String(nom)).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
    const MAGENTO = (() => {                           // réglages posés par Magento, absents sur le site local
        try {
            const pose = document.currentScript && document.currentScript.dataset.magento;
            return pose ? JSON.parse(pose) : null;
        } catch {
            return null;
        }
    })();
    const ACTIFS = MAGENTO ? MAGENTO.actifs : '';      // dossier de campagne/ et de cabine/
    const DONNEES = MAGENTO ? MAGENTO.donnees : '';    // dossier de donnees/ et de media/
    const actif = (chemin) => (MAGENTO && MAGENTO.fichiers && MAGENTO.fichiers[chemin]) || `${ACTIFS}${chemin}`;
    /* Magento sert la même page à ses adresses de rayon, de fiche et de recherche : l'adresse devient la racine
       suivie de la route du site, comme sur le site local. */
    if (MAGENTO && location.pathname !== MAGENTO.racine) history.replaceState(null, '', MAGENTO.racine + MAGENTO.route);
    const photo = (base, taille) => `${DONNEES}media/${taille}/${fichier(base)}.webp`;
    const icone = (nom) => `<svg aria-hidden="true"><use href="#i-${nom}"/></svg>`;
    const lienArticle = (ref, couleur = 0) => `#/article/${fichier(ref)}${couleur > 0 ? `/${couleur}` : ''}`;
    const doux = () => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');
    const anime = () => !matchMedia('(prefers-reduced-motion: reduce)').matches;
    const cleAdresse = () => location.hash || '#/';
    /* Téléphone : toutes les photos d'une même pièce se balaient au doigt (cartes, fiche, vedette, cabine, photo
       agrandie). « Étroit » suit la largeur de l'écran, « tactile » le doigt. */
    const ETROIT = matchMedia('(max-width: 767px)');
    const TACTILE = matchMedia('(hover: none), (pointer: coarse)').matches;
    const SOURIS = matchMedia('(min-width: 768px) and (hover: hover) and (pointer: fine)');   // là où les cartes montrent leurs tailles
    const plusieursPhotos = () => TACTILE || ETROIT.matches;

    const memoire = {
        lire(cle, defaut) {
            try {
                const v = JSON.parse(localStorage.getItem(cle));
                return v == null ? defaut : v;
            } catch {
                return defaut;
            }
        },
        ecrire(cle, valeur) {
            try {
                localStorage.setItem(cle, JSON.stringify(valeur));
            } catch { /* stockage refusé : l'état reste en mémoire le temps de la visite */ }
        },
    };

    /* ---------- État ---------- */
    const main = $('#contenu');
    const tiroir = $('#tiroir');
    const loupe = $('#loupe');
    const PAS = 24;            // cartes ajoutées à chaque fois
    const SEUIL = 500;         // livraison offerte à partir de ce montant (texte du site de base)
    const HEX = /^#[0-9a-f]{6}$/i;
    const LETTRES = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL', '4XL', 'TU'];
    const TRIS = [['defaut', 'Sélection'], ['prix-croissant', 'Prix croissant'], ['prix-decroissant', 'Prix décroissant'], ['nom', 'Nom']];
    const RAYONS_ACCUEIL = ['manteaux', 'vestes', 'robes', 'pullovers', 'chemises', 'pantalons', 'jeans', 'tops', 'tuniques', 'chaussures', 'echarpes'];
    /* Démonstration de la cabine sur l'accueil : quatre robes photographiées de la même façon (même studio, même
       cadrage), pour que la pièce change sans que la silhouette bouge. Photos officielles, dites comme telles. */
    const TENUES = ['R5508H27', 'R5509-A-H27', 'R5513H27', 'R5504H27'];

    let cat = null;                  // le catalogue
    const parRef = new Map();        // référence -> article
    const parFamille = new Map();    // identifiant -> famille
    const fiches = new Map();        // fiches déjà lues
    const reglages = new Map();      // filtres et tri, par rayon
    const positions = new Map();     // défilement et cartes affichées, par adresse
    let favoris = new Set();
    let panier = [];                 // [{ s: référence, c: indice de couleur, t: taille, q: quantité }]
    let vue = 'rythme';              // 'rythme' : rangées de 1, 2, 1, 3, 1, 2, 1, 4 ; 'petite' : grille régulière
    let page = { nom: '' };
    let liste = null;                // la grille en cours : { articles, teintes, couleurs, affiches }
    let parLien = false;             // vrai quand l'adresse change par un clic (et non par « précédent »)
    let tour = 0;

    const enPromo = (a) => Boolean(a.o) && a.o < a.p;
    const prixVente = (a) => (enPromo(a) ? a.o : a.p);
    const blocPrix = (a) => (enPromo(a)
        ? `<span class="solde">${prix(a.o)}</span><s><span class="sr">au lieu de </span>${prix(a.p)}</s>`
        : `<span>${prix(a.p)}</span>`);
    const nomFamille = (id) => (parFamille.get(id) ? parFamille.get(id).nom : '');
    const rangTaille = (t) => (LETTRES.includes(t) ? LETTRES.indexOf(t) : 100 + (parseFloat(t) || 0));
    const nbPieces = () => panier.reduce((s, l) => s + l.q, 0);
    /* pièces mises en cabine (gardées par le module de la cabine) : pour un compteur dessiné après son dernier comptage */
    const nbCabine = () => {
        try {
            const t = JSON.parse(localStorage.getItem('vto_fitting_room') || '[]');
            return Array.isArray(t) ? t.length : 0;
        } catch {
            return 0;
        }
    };
    const prixLigne = (l) => (l.p > 0 ? l.p : prixVente(parRef.get(l.s)));   // l.p : prix lu dans le panier de Magento
    const totalPanier = () => panier.reduce((s, l) => s + prixLigne(l) * l.q, 0);
    const noteLivraison = (t) => (t >= SEUIL
        ? 'Livraison offerte.'
        : `Livraison offerte à partir de ${prix(SEUIL)} d'achat : il manque ${prix(SEUIL - t)}.`);

    function styleCouleur(hex, nuancier) {
        const fond = HEX.test(hex) ? hex : '#f4f4f4';
        return `background-color:${fond}${nuancier ? `;background-image:url(${DONNEES}media/n/${fichier(nuancier)}.webp)` : ''}`;
    }

    /* ---------- Annonce brève ---------- */
    let minuterie = 0;
    function annoncer(texte) {
        const a = $('#annonce');
        a.hidden = false;
        a.textContent = texte;
        if (a.showPopover) {
            try { a.hidePopover(); } catch { /* déjà fermée */ }
            try { a.showPopover(); } catch { /* reste visible par l'attribut hidden retiré */ }
        }
        clearTimeout(minuterie);
        minuterie = setTimeout(() => {
            if (a.hidePopover) {
                try { a.hidePopover(); } catch { /* déjà fermée */ }
            }
            a.hidden = true;
        }, 2600);
    }

    /* ---------- Cartes et grilles ---------- */
    /* Tailles d'une carte, à la souris (12/2026) : les vraies tailles de Marwa, écrites et rangées
       comme sur la fiche ; une taille épuisée dans la couleur montrée est barrée. Un clic met la pièce au panier dans
       cette couleur et cette taille, comme sur la fiche. */
    const taillesCarte = (liste, dispo = null) => liste.map((t) => {
        const ok = !dispo || Boolean(dispo[t]);
        const dite = t === 'TU' ? 'Taille unique' : `Taille ${t}`;
        return `<button type="button" class="taille-carte" data-taille-carte="${esc(t)}"${ok ? '' : ' disabled'} aria-label="${esc(dite)}${ok ? ', ajouter au panier' : ', épuisée'}">${esc(t)}</button>`;
    }).join('');
    function carte(a, o = {}) {
        let ci = Number.isInteger(o.couleur) ? o.couleur : 0;
        if (o.teintes && o.teintes.size) {
            const k = a.c.findIndex((c) => c.g.some((g) => o.teintes.has(g)));
            if (k >= 0) ci = k;
        }
        if (!a.c[ci]) ci = 0;
        const c = a.c[ci];
        const lien = lienArticle(a.s, ci);
        const rang = o.rang || 0;
        const classes = `carte${rang ? ` r${rang}` : ''}${o.droite ? ' droite' : ''}${o.voile === false ? '' : ' voile'}`;
        let largeurs = '(min-width:1200px) 25vw, (min-width:768px) 34vw, 50vw';
        if (rang === 1) largeurs = '(min-width:768px) 50vw, 100vw';
        else if (rang === 2) largeurs = '50vw';
        else if (rang === 3) largeurs = '34vw';
        else if (rang === 4) largeurs = '(min-width:768px) 25vw, 50vw';
        /* liste d'un rayon à l'ordinateur : 3 photos par ligne dès 1 200 px, 2 en dessous ; le téléphone garde ses rangées */
        if (o.liste) largeurs = `(min-width:1200px) 34vw, (min-width:768px) 50vw, ${rang === 1 ? '100vw' : rang === 3 ? '34vw' : '50vw'}`;
        const delai = o.place ? ` style="transition-delay:${o.place * 80}ms"` : '';
        const remise = enPromo(a) ? Math.round((1 - a.o / a.p) * 100) : 0;
        const etiquette = remise ? `-${remise}\u00a0%` : (a.f.includes('nouveautes') ? 'Nouveau' : '');
        const aime = favoris.has(a.s);
        const coeur = `data-favori="${esc(a.s)}" aria-pressed="${aime}" aria-label="${aime ? 'Retirer des favoris' : 'Ajouter aux favoris'}"`;
        const essai = `data-vto-product="${chargeCabine(a, c.i)}" aria-label="Essayer ${esc(a.n)} en cabine d'essayage"`;
        const nuances = a.c.length > 1
            ? `<div class="nuances">${a.c.slice(0, 5).map((x, i) => `<button type="button" class="nuance" style="${styleCouleur(x.h, x.n)}" data-nuance="${i}" aria-pressed="${i === ci}" aria-label="${esc(x.l)}" title="${esc(x.l)}"></button>`).join('')}${a.c.length > 5 ? `<span class="reste">+${a.c.length - 5}</span>` : ''}</div>`
            : `<div class="nuances une"><span class="nuance" style="${styleCouleur(c.h, c.n)}" role="img" aria-label="Couleur : ${esc(c.l)}" title="${esc(c.l)}"></span></div>`;
        /* téléphone : les photos de la pièce se balaient au doigt (les suivantes arrivent quand la carte approche de
           l'écran) ; souris : une seule photo, la seconde au survol */
        const vues = o.fond && !ETROIT.matches ? [c.i] : vuesCarte(c);
        const tailles = a.t && a.t.length
            ? `<div class="tailles-carte" role="group" aria-label="Tailles">${taillesCarte(a.t)}</div>`
            : '';
        /* « La sélection » de l'accueil, à l'ordinateur : la photo entière à la hauteur de l'écran, ses côtés remplis
           par une copie floue d'elle-même (comme les deux premières photos de l'accueil) ; masquée ailleurs */
        const fond = o.fond ? `<img class="fond" src="${photo(c.i, 'p')}" alt="" aria-hidden="true" loading="lazy" decoding="async">` : '';
        return `<article class="${classes}" data-ref="${esc(a.s)}" data-ci="${ci}"${delai}>
<a class="cadre" href="${lien}" tabindex="-1" aria-hidden="true"${c.j ? ` data-autre="${esc(c.j)}"` : ''}><span class="defile${vues.length > 1 ? ' multi' : ''}" data-glisse>${vues.map((v) => imageCarte(v, largeurs)).join('')}</span>${fond}<span class="points">${pointsPhotos(vues.length)}</span></a>
<div class="coin"><button type="button" class="essai-carte" ${essai}>${icone('cabine')}<span>Essayer</span></button>${etiquette ? `<span class="etiquette${remise ? ' remise' : ''}">${etiquette}</span>` : ''}</div>
<button type="button" class="coeur" ${coeur}>${icone('coeur')}</button>
<div class="infos"><a class="nom" href="${lien}">${esc(a.n)}</a><p class="prix">${blocPrix(a)}</p>${nuances}${tailles}${rang === 1 ? `<p class="suite-carte"><a class="lien decouvrir" href="${lien}" tabindex="-1" aria-hidden="true">Découvrir</a><button type="button" class="lien essai-lien" ${essai}>Essayer en direct</button></p>` : ''}</div>
</article>`;
    }

    const imageCarte = (base, largeurs) => `<img src="${photo(base, 'p')}" srcset="${photo(base, 'p')} 480w, ${photo(base, 'g')} 769w" sizes="${largeurs}" alt="" loading="lazy" decoding="async" width="480" height="720" data-f="${esc(base)}">`;
    const pointsPhotos = (n, la = 0) => (n > 1 ? Array.from({ length: n }, (_, k) => `<i${k === la ? ' class="la"' : ''}></i>`).join('') : '');
    const vuesCarte = (c) => (plusieursPhotos() && c.j && c.j !== c.i ? [c.i, c.j] : [c.i]);
    /* À l'ordinateur, une carte de « La sélection » (photo entière, côtés remplis par sa copie floue) garde une seule
       photo, la seconde au survol, même quand le navigateur se dit tactile : sinon ses photos à balayer du téléphone
       s'y affichaient coupées, séparées par des bandes floues (vu par Achraf le 10/12/2026). Le téléphone garde les siennes. */
    const photoSeule = (c) => !ETROIT.matches && Boolean(c && c.querySelector('img.fond'));

    /* Les autres photos de la pièce (dos, détail) sont dans sa fiche : elles rejoignent la carte quand elle approche
       de l'écran, sans rien charger pour les cartes jamais vues. */
    const observateurPhotos = 'IntersectionObserver' in window
        ? new IntersectionObserver((entrees) => {
            for (const e of entrees) {
                if (!e.isIntersecting) continue;
                observateurPhotos.unobserve(e.target);
                completerPhotos(e.target);
            }
        }, { rootMargin: '700px 0px' })
        : null;

    function attendrePhotos(c) {
        if (!observateurPhotos || c.dataset.photos) return;
        c.dataset.photos = '1';
        observateurPhotos.observe(c);
    }

    async function completerPhotos(c) {
        const a = parRef.get(c.dataset.ref);
        const defile = $('.defile', c);
        if (!a || !defile) return;
        const ci = Number(c.dataset.ci) || 0;
        let f = null;
        try {
            f = await chargerFiche(a.s);
        } catch {
            return;                                    // sans la fiche, la carte garde ses deux photos
        }
        if (!c.isConnected || (Number(c.dataset.ci) || 0) !== ci) return;
        const vues = $$('img', defile);
        const deja = new Set(vues.map((i) => i.dataset.f));
        const autres = ((f.couleurs[ci] || {}).photos || []).map((p) => p.f).filter((n) => n && !deja.has(n)).slice(0, Math.max(0, 6 - vues.length));
        if (vues[1]) vues[1].loading = 'eager';        // la deuxième photo est prête avant le premier balayage
        if (!autres.length) return;
        defile.insertAdjacentHTML('beforeend', autres.map((v) => imageCarte(v, vues[0] ? vues[0].sizes : '50vw')).join(''));
        defile.classList.add('multi');
        $('.points', c).innerHTML = pointsPhotos(vues.length + autres.length, Math.round(defile.scrollLeft / Math.max(1, defile.clientWidth)));
    }

    // Rangées d'une liste : une grande photo, puis 2, une, 3, une, 2, une, 4, et on recommence (15 articles par tour).
    const RYTHME = [1, 2, 1, 3, 1, 2, 1, 4];
    const TOUR = RYTHME.reduce((s, n) => s + n, 0);
    function rangee(i, total) {
        if (total <= 4) return { rang: total, place: i, droite: false };   // très peu d'articles : une seule rangée
        let debut = Math.floor(i / TOUR) * TOUR;
        let seules = Math.floor(i / TOUR) * RYTHME.filter((n) => n === 1).length;
        for (const n of RYTHME) {
            if (i < debut + n) {
                // une fin de liste incomplète se partage la largeur : pas de case vide
                const rang = Math.min(n, total - debut);
                return { rang, place: i - debut, droite: rang === 1 && seules % 2 === 1 };
            }
            if (n === 1) seules += 1;
            debut += n;
        }
        return { rang: 0, place: 0, droite: false };
    }

    // la seconde photo d'une carte ne se charge qu'au premier survol à la souris
    function secondePhoto(cadre) {
        if (!cadre || !cadre.dataset.autre || $('.autre', cadre) || $('.defile.multi', cadre)) return;
        const premiere = $('img', cadre);
        const img = new Image();
        img.className = 'autre';
        img.alt = '';
        img.decoding = 'async';
        img.sizes = premiere ? premiere.sizes : '50vw';
        img.srcset = `${photo(cadre.dataset.autre, 'p')} 480w, ${photo(cadre.dataset.autre, 'g')} 769w`;
        img.addEventListener('load', () => img.classList.add('pret'), { once: true });
        img.src = photo(cadre.dataset.autre, 'p');
        cadre.append(img);
    }

    /* Une photo d'article qui n'arrive pas : redemandée une fois sans passer par le cache du navigateur, puis dans
       l'autre taille, puis remplacée par une autre photo de la même pièce (même couleur d'abord) ; en dernier recours
       le cadre reste gris, sans icône d'image cassée. Vu le 09/12/2026 : une photo de la recherche manquait dans le
       Chrome d'Achraf alors que le serveur du site d'essai l'avait envoyée en entier. */
    const PHOTO_ARTICLE = /\/media\/([pg])\/([^/?#]+)\.webp(?:[?#]|$)/;
    let parPhoto = null;                               // nom d'une photo : sa pièce
    function autresPhotos(base) {
        if (!parPhoto) {
            parPhoto = new Map();
            for (const a of cat ? cat.articles : []) for (const c of a.c) for (const f of [c.i, c.j]) if (f) parPhoto.set(f, a);
        }
        const a = parPhoto.get(base);
        if (!a) return [];
        const sienne = a.c.find((c) => c.i === base || c.j === base);
        const ordre = [sienne, ...a.c.filter((c) => c !== sienne)].flatMap((c) => [c.i, c.j]);
        return [...new Set(ordre.filter((f) => f && f !== base))];
    }
    function reprendrePhoto(e) {
        const img = e.target;
        if (!(img instanceof HTMLImageElement)) return;
        const m = PHOTO_ARTICLE.exec(img.currentSrc || img.src || '');
        if (!m) return;
        const base = decodeURIComponent(m[2]);
        const deja = (img.dataset.reprises || '').split('|').filter(Boolean);
        const pas = deja.includes(base) ? Number(img.dataset.pas || 0) + 1 : 0;   // une autre photo posée ici repart de zéro
        if (!pas) img.dataset.reprises = base;
        img.dataset.pas = String(pas);
        let suivante = '';
        if (pas === 0) suivante = `${photo(base, m[1])}?reprise=${Date.now()}`;                       // la même, sans le cache
        else if (pas === 1) suivante = `${photo(base, m[1] === 'p' ? 'g' : 'p')}?reprise=${Date.now()}`;   // l'autre taille
        else if (pas < 5) {
            const autre = autresPhotos(base).find((f) => !img.dataset.reprises.split('|').includes(f));
            if (autre) {
                img.dataset.reprises += `|${autre}`;
                suivante = photo(autre, 'p');
            }
        }
        if (!suivante) {
            img.classList.add('perdue');
            return;
        }
        img.classList.remove('perdue');
        img.removeAttribute('srcset');
        img.src = suivante;
    }
    function photoArrivee(e) {
        if (e.target instanceof HTMLImageElement && e.target.classList.contains('perdue')) e.target.classList.remove('perdue');
    }

    const observateur = 'IntersectionObserver' in window
        ? new IntersectionObserver((entrees) => {
            for (const e of entrees) {
                if (e.isIntersecting) {
                    e.target.classList.remove('voile');
                    observateur.unobserve(e.target);
                    // la grande carte d'une rangée seule montre ses tailles sans survol : elles arrivent avec elle
                    if (e.target.matches('.carte.r1') && !e.target.closest('#grille')) preparerTailles(e.target);
                }
            }
        }, { rootMargin: '0px 0px -5% 0px' })
        : null;

    function devoiler(racine = main) {
        for (const c of $$('.voile', racine)) {
            if (observateur) observateur.observe(c);
            else c.classList.remove('voile');
        }
        if (plusieursPhotos()) for (const c of $$('.carte', racine)) if (!photoSeule(c)) attendrePhotos(c);
    }

    function monterGrille({ articles, teintes = null, couleurs = null, reprise = 0 }) {
        liste = { articles, teintes, couleurs, affiches: 0 };
        const g = $('#grille');
        if (!g) return;
        g.className = `grille${vue === 'rythme' ? ' rythme' : ''}`;
        g.innerHTML = '';
        suite(Math.max(PAS, reprise));
    }

    function suite(combien = PAS) {
        const g = $('#grille');
        if (!liste || !g) return;
        const debut = liste.affiches;
        const lot = liste.articles.slice(debut, debut + combien);
        g.insertAdjacentHTML('beforeend', lot.map((a, k) => {
            const r = vue === 'rythme' ? rangee(debut + k, liste.articles.length) : {};
            return carte(a, {
                ...r,
                liste: vue === 'rythme',
                teintes: liste.teintes,
                couleur: liste.couleurs ? liste.couleurs.get(a.s) : undefined,
            });
        }).join(''));
        liste.affiches += lot.length;
        const bouton = $('#suite');
        if (bouton) bouton.hidden = liste.affiches >= liste.articles.length;
        devoiler(g);
    }

    function remplir() {
        const repere = $('.suite');
        if (!repere || !liste) return;
        let garde = 0;
        while (liste.affiches < liste.articles.length && repere.getBoundingClientRect().top < innerHeight + 900 && garde < 40) {
            suite();
            garde += 1;
        }
    }

    /* ---------- En-tête ---------- */
    /* L'en-tête prend l'état que demande l'écran placé sous lui (data-barre) : rien = blanc sur la photo, sans
       logo ; « passe » = blanc sur la photo, avec le logo ; « passe sombre » = noir sur une photo claire.
       Partout ailleurs : fond de verre blanc, texte noir. « nuit » dit au reste de la page (pastille flottante
       de la cabine) qu'on est sur un écran sombre. */
    let repli = false;               // téléphone : l'en-tête se range quand la page descend
    let dernierY = 0;
    function etatBarre() {
        const barre = $('#barre');
        let classes = 'encre passe';
        if (page.nom === 'accueil') {
            const y = barre.offsetHeight * 0.6;
            for (const s of $$('[data-barre]', main)) {
                const r = s.getBoundingClientRect();
                if (r.height && r.top <= y && r.bottom > y) {
                    classes = s.dataset.barre;
                    break;
                }
            }
        }
        if (classes.includes('encre') && scrollY > 4) classes += ' defile';
        if (repli) classes += ' repli';
        if (barre.className !== classes) barre.className = classes;
        document.documentElement.classList.toggle('nuit', !classes.includes('encre') && !classes.includes('sombre'));
        document.documentElement.classList.toggle('repli', repli);
    }

    function majCompteurs() {
        const n = nbPieces();
        $('#compte').textContent = n;
        const sac = $('#bouton-panier');
        sac.classList.toggle('plein', n > 0);
        sac.setAttribute('aria-label', n ? `Panier, ${pluriel(n, 'article')}` : 'Panier, vide');
        const coeur = $('#lien-favoris');
        coeur.classList.toggle('plein', favoris.size > 0);
        coeur.setAttribute('aria-label', favoris.size ? `Favoris, ${pluriel(favoris.size, 'article')}` : 'Favoris');
    }

    /* ---------- Accueil ---------- */
    function sourcesCampagne(nom) {
        const c = cat.campagne[nom];
        const tailles = c ? [...c.tailles].sort((a, b) => a - b) : [];
        return {
            src: tailles.length ? `${ACTIFS}campagne/${nom}-${tailles[tailles.length - 1]}.webp` : '',
            srcset: tailles.map((l) => `${ACTIFS}campagne/${nom}-${l}.webp ${l}w`).join(', '),
        };
    }

    function imageCampagne(nom, alt, largeurs, premiere = false) {
        const s = sourcesCampagne(nom);
        return `${fondCampagne(nom)}<img src="${s.src}" srcset="${s.srcset}" sizes="${largeurs}" alt="${esc(alt)}" decoding="async" ${premiere ? 'fetchpriority="high"' : 'loading="lazy"'}>`;
    }

    /* Fond flou de la même photo : sur un écran très large la photo est montrée entière, le fond remplit les côtés. */
    function fondCampagne(nom) {
        const c = cat.campagne[nom];
        const petite = c ? Math.min(...c.tailles) : 0;
        return petite ? `<img class="fond" src="${ACTIFS}campagne/${nom}-${petite}.webp" alt="" aria-hidden="true" loading="lazy" decoding="async">` : '';
    }

    /* Couleur montrée par chaque carte d'une vitrine de l'accueil (4 cartes par ligne à l'ordinateur) : la même
       couleur deux fois coûte le plus, puis la même famille dans une ligne, puis juste au-dessus, puis ailleurs ; à
       égalité, la couleur principale de la pièce. */
    function couleursVariees(articles, parLigne = 4) {
        const prises = [];
        return articles.map((a, p) => {
            let choix = 0;
            let mieux = Infinity;
            a.c.slice(0, 5).forEach((c, k) => {
                let cout = k;
                prises.forEach((x, q) => {
                    if (x.l === c.l || x.h === c.h) cout += 100;
                    if (!(x.g || []).some((g) => (c.g || []).includes(g))) return;
                    cout += 10;
                    if (Math.floor(q / parLigne) === Math.floor(p / parLigne)) cout += 50;
                    if (q === p - parLigne) cout += 30;
                });
                if (cout < mieux) {
                    mieux = cout;
                    choix = k;
                }
            });
            prises.push(a.c[choix]);
            return choix;
        });
    }

    const selection0 = () => cat.selection.map((s) => parRef.get(s.s)).find(Boolean);
    let vueCabine = null;            // observe l'écran de la cabine sur l'accueil

    function pageAccueil() {
        page = { nom: 'accueil' };
        const selection = cat.selection.map((s) => ({ a: parRef.get(s.s), c: s.c })).filter((s) => s.a);
        const dejaVus = new Set(selection.map((s) => s.a.s));
        /* à l'accueil, seulement des pièces à plusieurs couleurs avec au moins deux photos dans chacune (demande
           d'Achraf du 10/12/2026) ; les hauts d'abord, puis les bas */
        const vitrine = (a) => a.c.length > 1 && a.c.slice(0, 5).every((c) => c.j && c.j !== c.i);
        const bas = (a) => a.k === 'pantalons' || a.k === 'jeans';
        const nouveautes = cat.articles.filter((a) => a.f.includes('nouveautes') && !dejaVus.has(a.s) && vitrine(a))
            .sort((x, y) => bas(x) - bas(y)).slice(0, 8);
        /* une couleur par carte, sans répéter une couleur dans une ligne ni d'une ligne à l'autre : les bas des
           ensembles reprenaient les quatre couleurs des hauts de la ligne du dessus (remarque d'Achraf du 10/12/2026) */
        const teintesNouveautes = couleursVariees(nouveautes);
        const rayons = RAYONS_ACCUEIL.map((id) => {
            const f = parFamille.get(id);
            const a = cat.articles.find((x) => x.k === id && !dejaVus.has(x.s)) || cat.articles.find((x) => x.k === id);
            return f && a ? `<a class="voile" href="#/boutique/${fichier(id)}"><div class="cadre"><img src="${photo(a.c[0].i, 'p')}" srcset="${photo(a.c[0].i, 'p')} 480w, ${photo(a.c[0].i, 'g')} 769w" sizes="(max-width:480px) 62vw, (max-width:991px) 42vw, (max-width:1199px) 25vw, 20vw" alt="" loading="lazy" decoding="async"></div><span>${esc(f.nom)}</span></a>` : '';
        }).join('');
        const blocs = `
<section class="bloc" id="selection" aria-labelledby="t-selection">
 <div class="tete nue voile"><h2 id="t-selection">La sélection</h2><a class="lien" href="#/boutique/tout">Tout voir</a></div>
 <div class="grille rythme">${selection.map((s, i) => carte(s.a, { couleur: s.c, fond: true, ...rangee(i, selection.length) })).join('')}</div>
</section>

<section class="bloc" aria-labelledby="t-rayons">
 <div class="tete voile"><h2 id="t-rayons">Shoppez par catégorie</h2></div>
 <div class="piste" data-glisse>${rayons}</div>
</section>

<section class="bloc" aria-labelledby="t-nouveautes">
 <div class="tete voile"><h2 id="t-nouveautes">Shoppez les nouveautés</h2><a class="lien" href="#/boutique/nouveautes">Voir tout</a></div>
 <div class="grille">${nouveautes.map((a, i) => carte(a, { couleur: teintesNouveautes[i] })).join('')}</div>
</section>`;

        /* deux dessins : celui du téléphone, et à l'ordinateur l'accueil de midi (la page est redessinée quand la
           fenêtre passe d'une taille à l'autre, voir le démarrage) */
        const cabine = ETROIT.matches ? accueilTelephone(blocs) : accueilEcran(blocs);
        /* l'écran de la cabine : il s'anime à l'arrivée, sa démonstration ne tourne que lorsqu'il est à l'écran, et la
           pastille flottante de la cabine s'efface tant qu'il est là */
        if ('IntersectionObserver' in window) {
            vueCabine = new IntersectionObserver(([v]) => {
                cabine.classList.toggle('en-vue', v.isIntersecting);
                if (v.isIntersecting) cabine.classList.add('arrivee');
                document.documentElement.classList.toggle('cabine-en-vue', v.isIntersecting);
            }, { threshold: 0.2 });
            vueCabine.observe(cabine);
        } else {
            cabine.classList.add('arrivee');
        }
        devoiler();
        return '';
    }

    /* Accueil du téléphone : une vedette plein écran, quatre visuels de campagne qui se balaient au doigt, puis la
       cabine en écran noir. Dernier champ d'une lame (« air ») : la tête du mannequin touche le haut de la photo ; la
       photo commence alors sous l'en-tête, et son haut est prolongé par la couleur du ciel ou du fond de studio, au
       lieu de passer sous le logo et les icônes. */
    function accueilTelephone(blocs) {
        const lames = [
            ['accueil-rouge', '#/boutique/nouveautes', '<h1 class="logo"><span class="sr">marwa</span></h1><em>Nouvelle collection</em>', false],
            ['accueil-noir', '#/boutique/vestes', `<b>${esc(nomFamille('vestes') || 'Vestes')}</b><em>Découvrir</em>`, false],
            ['manteaux-portrait', '#/boutique/manteaux', '<b>Manteaux</b><em>Découvrir</em>', true],
            ['denim-silhouette', '#/boutique/jeans', '<b>Denim</b><em>Découvrir</em>', true],
        ].filter(([visuel]) => cat.campagne[visuel]);
        const imageLame = (visuel, i) => {
            const s = sourcesCampagne(visuel);
            return `<img src="${s.src}" srcset="${s.srcset}" sizes="100vw" alt="" decoding="async" ${i ? 'loading="lazy"' : 'fetchpriority="high"'}>`;
        };

        /* La cabine : la démonstration fait passer quatre pièces sur le même cadrage ; elles sont côte à côte sur une
           bande et se balaient au doigt */
        const tenues = TENUES.map((ref) => parRef.get(ref)).filter(Boolean);
        if (!tenues.length) tenues.push(selection0() || cat.articles[0]);
        const t0 = tenues[0];
        const mots = ['Nouvelle collection', "Essayez avant d'acheter", "Livraison offerte à partir de 500 DHS d'achat"];
        const bandeau = [...mots, ...mots].map((m, i) => `<span${i % mots.length === 1 ? ' class="plein si-cabine"' : ''}>${esc(m)}</span>`).join('');

        main.innerHTML = `
<section class="vedette" id="vedette" data-barre="passe" aria-label="Nouvelle collection">
 <div class="v-cadre">
  <div class="v-defile" data-glisse>${lames.map(([visuel, lien, texte, air], i) => `<a class="v-lame v-${visuel}${air ? ' air' : ''}" href="${lien}">${imageLame(visuel, i)}<span class="v-texte">${texte}</span></a>`).join('')}</div>
  <div class="v-traits" aria-hidden="true">${lames.map((_, i) => `<i${i ? '' : ' class="la"'}><b></b></i>`).join('')}</div>
 </div>
</section>

<section class="experience" id="cabine" data-barre="passe" aria-labelledby="t-cabine">
 <div class="ex-miroir">
  <div class="ex-cadre">
   <div class="ex-bande" data-glisse>${tenues.map((a) => `<img src="${photo(a.c[0].i, 'g')}" srcset="${photo(a.c[0].i, 'p')} 480w, ${photo(a.c[0].i, 'g')} 769w" sizes="100vw" alt="" loading="lazy" decoding="async">`).join('')}</div>
   <span class="ex-balayage" aria-hidden="true"></span>
   <span class="ex-viseur" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
   <span class="ex-direct" aria-hidden="true">En direct</span>
   <button type="button" class="ex-piece" data-vto-product="${chargeCabine(t0, t0.c[0].i)}" aria-label="Essayer ${esc(t0.n)} en cabine d'essayage"><img src="${photo(t0.c[0].i, 'p')}" alt="" loading="lazy" decoding="async"><span><small>À l'essai</small><b>${esc(t0.n)}</b></span><i>Essayer${icone('fleche')}</i></button>
  </div>
  <div class="ex-portant" role="group" aria-label="Pièces de la démonstration">${tenues.map((a, i) => `<button type="button" data-tenue="${i}" aria-pressed="${i === 0}" aria-label="${esc(a.n)}"><img src="${photo(a.c[0].i, 'p')}" alt="" loading="lazy" decoding="async"></button>`).join('')}</div>
 </div>
 <div class="ex-texte">
  <p class="sur">Exclusivité Marwa</p>
  <h2 id="t-cabine">Essayez <em>avant</em> d'acheter</h2>
  <p class="ex-phrase">Ajoutez des pièces à votre cabine, ouvrez la caméra et voyez-les sur vous, en direct.</p>
  <ol class="ex-etapes"><li><b>01</b><span>Choisissez vos pièces</span></li><li><b>02</b><span>Ouvrez la caméra</span></li><li><b>03</b><span>Voyez-les sur vous, en direct</span></li></ol>
  <button type="button" class="bouton grand" data-vto-open="fitting-room" aria-label="Ouvrir la cabine d'essayage">${icone('cabine')}<span>Ouvrir la cabine<span class="vc-complement"> d'essayage</span></span></button>
  <p class="ex-astuce">Ou touchez ${icone('cabine')} sur une photo pour essayer la pièce.</p>
  <p class="ex-note">Démonstration : photos officielles des articles.</p>
 </div>
</section>

<div class="bandeau" aria-hidden="true"><div class="bandeau-piste">${bandeau}</div></div>
${blocs}`;

        animerVedette();
        animerCabine(tenues);
        return $('.experience', main);
    }

    /* Accueil de l'ordinateur : celui du 09/12/2026 à midi, qu'Achraf préfère (retour du soir) : trois scènes de
       campagne plein écran, puis la vitrine de la cabine, une photo officielle en pied dans le cadre d'une caméra. */
    function accueilEcran(blocs) {
        const nom = (ref) => (parRef.get(ref) ? parRef.get(ref).n : '');
        const moitie = '(max-width:767px) 100vw, 50vw';
        /* Photo officielle en pied d'un article, pour la seconde moitié d'une scène */
        const enPied = (ref) => {
            const a = parRef.get(ref);
            return a ? `<img class="fond" src="${photo(a.c[0].i, 'p')}" alt="" aria-hidden="true" loading="lazy" decoding="async"><img src="${photo(a.c[0].i, 'g')}" srcset="${photo(a.c[0].i, 'p')} 480w, ${photo(a.c[0].i, 'g')} 769w" sizes="${moitie}" alt="" loading="lazy" decoding="async">` : '';
        };
        const piedDenim = enPied('PJDEMOCUH27');
        const modele = parRef.get('R5508H27') || (selection0() || cat.articles[0]);

        main.innerHTML = `
<section class="scene ouverture" id="accueil" data-barre="" aria-label="Nouvelle collection">
 <div class="duo">
  <a href="${lienArticle('V1504H27')}">${imageCampagne('accueil-noir', `${nom('V1504H27')}, visuel de campagne`, moitie, true)}</a>
  <a href="${lienArticle('V1506H27')}">${imageCampagne('accueil-rouge', `${nom('V1506H27')}, visuel de campagne`, moitie, true)}</a>
 </div>
 <div class="identite"><h1 class="logo"><span class="sr">marwa</span></h1><a class="souligne" href="#/boutique/nouveautes">Nouvelle collection</a></div>
 <button type="button" class="bas" data-descendre aria-label="Voir la suite">${icone('bas')}</button>
</section>

<section class="scene ocean" id="manteaux" data-barre="passe" aria-labelledby="t-manteaux">
 <a class="plein" href="${lienArticle('M911H27', 1)}"><picture>
  <source media="(max-aspect-ratio: 1/1)" srcset="${sourcesCampagne('manteaux-portrait').srcset}" sizes="100vw">
  ${imageCampagne('manteaux-paysage', `${nom('M911H27')}, visuel de campagne`, '100vw').replace(fondCampagne('manteaux-paysage'), '')}
 </picture>${fondCampagne('manteaux-paysage')}</a>
 <div class="legende"><h2 id="t-manteaux">Manteaux</h2><a class="souligne" href="#/boutique/manteaux">Découvrir</a></div>
</section>

<section class="scene jeans" id="denim" data-barre="passe sombre" aria-labelledby="t-denim">
 <div class="duo">
  <a href="${lienArticle('PJDEMOCUH27')}">${imageCampagne('denim-silhouette', `${nom('PJDEMOCUH27')}, visuel de campagne`, moitie)}</a>
  <a class="pied" href="${lienArticle('PJDEMOCUH27')}" tabindex="-1" aria-hidden="true">${piedDenim}</a>
 </div>
 <div class="legende"><h2 id="t-denim">Denim</h2><a class="souligne" href="#/boutique/jeans">Découvrir</a></div>
</section>

<section class="vitrine-cabine" id="cabine" aria-labelledby="t-cabine">
 <div class="vc-visuel"><img class="fond" src="${photo(modele.c[0].i, 'p')}" alt="" aria-hidden="true" loading="lazy" decoding="async"><img src="${photo(modele.c[0].i, 'g')}" srcset="${photo(modele.c[0].i, 'p')} 480w, ${photo(modele.c[0].i, 'g')} 769w" sizes="(max-width:767px) 100vw, 50vw" alt="" loading="lazy" decoding="async" width="480" height="720"><span class="vc-viseur" aria-hidden="true"><i></i><i></i><i></i><i></i></span><span class="vc-direct" aria-hidden="true">En direct</span></div>
 <div class="vc-texte">
  <p class="sur">Exclusivité Marwa</p>
  <h2 id="t-cabine">Essayez <em>avant</em> d'acheter</h2>
  <p class="vc-phrase">Ajoutez des pièces à votre cabine, ouvrez la caméra et voyez-les sur vous, en direct.</p>
  <button type="button" class="bouton grand" data-vto-open="fitting-room" aria-label="Ouvrir la cabine d'essayage">${icone('cabine')}<span>Ouvrir la cabine<span class="vc-complement"> d'essayage</span></span></button>
  <p class="vc-astuce">Ou touchez ${icone('cabine')} sur une photo pour essayer la pièce.</p>
 </div>
</section>
${blocs}`;

        // chaque scène s'anime quand elle entre dans l'écran
        const entree = 'IntersectionObserver' in window
            ? new IntersectionObserver((vues) => {
                for (const v of vues) {
                    if (!v.isIntersecting) continue;
                    v.target.classList.add('arrivee');
                    entree.unobserve(v.target);
                }
            }, { threshold: 0.3 })
            : null;
        for (const s of $$('.scene', main)) {
            if (entree) entree.observe(s);
            else s.classList.add('arrivee');
        }
        return $('.vitrine-cabine', main);
    }

    /* Vedette du téléphone : le trait du visuel affiché se remplit, puis le visuel suivant arrive. L'horloge est
       une animation de la feuille de style : sans mouvement demandé (réglage du téléphone), rien n'avance seul. */
    function majTraits(defile) {
        const i = Math.round(defile.scrollLeft / Math.max(1, defile.clientWidth));
        $$('.v-traits i', defile.parentElement).forEach((t, k) => {
            t.classList.toggle('fait', k < i);
            t.classList.toggle('la', k === i);
        });
    }

    function animerVedette() {
        const defile = $('.v-defile', main);
        if (!defile) return;
        const zone = defile.parentElement;
        zone.addEventListener('animationend', (e) => {
            if (e.animationName !== 'v-remplit') return;
            const traits = $$('.v-traits i', zone);
            const i = Math.round(defile.scrollLeft / Math.max(1, defile.clientWidth));
            const r = zone.getBoundingClientRect();
            if (r.bottom < 120 || r.top > innerHeight || document.hidden || !defile.clientWidth || document.querySelector('dialog[open]')) {
                const t = traits[i];                   // hors de l'écran : le visuel attend son tour
                if (t) {
                    t.classList.remove('la');
                    void t.offsetWidth;
                    t.classList.add('la');
                }
                return;
            }
            const suivant = (i + 1) % traits.length;
            defile.scrollTo({ left: suivant * defile.clientWidth, behavior: suivant ? 'smooth' : 'instant' });
        });
        const tenir = () => zone.classList.add('tenu');
        const lacher = () => zone.classList.remove('tenu');
        for (const geste of ['touchstart', 'pointerdown']) defile.addEventListener(geste, tenir, { passive: true });
        for (const geste of ['touchend', 'touchcancel', 'pointerup', 'pointercancel', 'pointerleave']) defile.addEventListener(geste, lacher, { passive: true });
    }

    /* Démonstration de la cabine : la pièce suivante descend sous une ligne de balayage, comme à l'essai.
       Un clic sur une vignette du portant choisit la pièce ; sinon elles passent une à une. Au téléphone, les
       pièces sont côte à côte sur une bande : elles se balaient au doigt, comme toutes les photos du site. */
    function animerCabine(tenues) {
        const cadre = $('.ex-cadre', main);
        if (!cadre || tenues.length < 2) return;
        const miroir = cadre.parentElement;
        const bande = $('.ex-bande', cadre);
        const base = $('.ex-photo:not(.ex-arrive)', cadre);
        const arrive = $('.ex-arrive', cadre);
        const piece = $('.ex-piece', cadre);
        const boutons = $$('[data-tenue]', miroir);
        let la = 0;
        let occupe = false;
        /* la pièce affichée : son étiquette (qui l'envoie en cabine) et sa vignette au portant */
        const etiqueter = (i) => {
            const a = tenues[i];
            const image = a.c[0].i;
            la = i;
            $('img', piece).src = photo(image, 'p');
            $('b', piece).textContent = a.n;
            piece.setAttribute('data-vto-product', donneesCabine(a, image));
            piece.setAttribute('aria-label', `Essayer ${a.n} en cabine d'essayage`);
            boutons.forEach((b, k) => b.setAttribute('aria-pressed', String(k === i)));
        };
        const poser = (i) => {
            const image = tenues[i].c[0].i;
            etiqueter(i);
            base.srcset = `${photo(image, 'p')} 480w, ${photo(image, 'g')} 769w`;
            base.src = photo(image, 'g');
            const fin = () => {
                cadre.classList.remove('change');
                occupe = false;
            };
            if (base.decode) base.decode().then(fin, fin);
            else fin();
        };
        let montrer = (i) => {
            if (occupe || i === la || !tenues[i] || !cadre.isConnected) return;
            if (!anime()) {
                poser(i);
                return;
            }
            occupe = true;
            const lancer = () => {
                arrive.onload = null;
                void cadre.offsetWidth;
                cadre.classList.add('change');
                setTimeout(() => poser(i), 1250);
            };
            arrive.onerror = () => { occupe = false; };
            arrive.onload = lancer;
            arrive.src = photo(tenues[i].c[0].i, 'g');
            if (arrive.complete && arrive.naturalWidth) lancer();
        };
        if (bande) {
            let attente = false;
            let finLigne = 0;
            bande.addEventListener('scroll', () => {
                if (attente) return;
                attente = true;
                requestAnimationFrame(() => {
                    attente = false;
                    const i = Math.round(bande.scrollLeft / Math.max(1, bande.clientWidth));
                    if (i === la || !tenues[i]) return;
                    etiqueter(i);
                    /* la ligne de balayage passe sur la nouvelle pièce, et l'attente repart de zéro */
                    cadre.classList.remove('change');
                    void cadre.offsetWidth;
                    cadre.classList.add('change');
                    clearTimeout(finLigne);
                    finLigne = setTimeout(() => cadre.classList.remove('change'), 1250);
                });
            }, { passive: true });
            montrer = (i) => {
                if (i === la || !tenues[i] || !cadre.isConnected) return;
                bande.scrollTo({ left: i * bande.clientWidth, behavior: i ? doux() : 'instant' });
            };
            /* le doigt posé sur le miroir arrête l'attente : rien ne change sous lui */
            const tenir = () => cadre.classList.add('tenu');
            const lacher = () => cadre.classList.remove('tenu');
            bande.addEventListener('touchstart', tenir, { passive: true });
            for (const geste of ['touchend', 'touchcancel']) bande.addEventListener(geste, lacher, { passive: true });
        } else {
            /* écran tactile large (tablette) : un balayage sur le miroir passe à la pièce suivante, ou revient */
            let x0 = null;
            let y0 = 0;
            cadre.addEventListener('touchstart', (e) => {
                x0 = e.touches.length === 1 ? e.touches[0].clientX : null;
                y0 = e.touches.length === 1 ? e.touches[0].clientY : 0;
            }, { passive: true });
            cadre.addEventListener('touchend', (e) => {
                if (x0 == null) return;
                const dx = e.changedTouches[0].clientX - x0;
                const dy = e.changedTouches[0].clientY - y0;
                x0 = null;
                if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.4) montrer((la + (dx < 0 ? 1 : -1) + tenues.length) % tenues.length);
            }, { passive: true });
        }
        miroir.addEventListener('click', (e) => {
            const b = e.target instanceof Element ? e.target.closest('[data-tenue]') : null;
            if (b) montrer(Number(b.dataset.tenue));
        });
        /* l'attente entre deux pièces est une animation de la feuille de style (le trait sous le miroir) : hors de
           l'écran, ou sans mouvement demandé, elle ne tourne pas et rien ne change seul */
        miroir.addEventListener('animationiteration', (e) => {
            if (e.animationName === 'ex-attente' && !document.hidden && !document.querySelector('dialog[open]')) montrer((la + 1) % tenues.length);
        });
    }

    /* ---------- Rayons ---------- */
    function reglageDe(id) {
        if (!reglages.has(id)) reglages.set(id, { tailles: new Set(), teintes: new Set(), max: null, promo: false, tri: 'defaut' });
        return reglages.get(id);
    }

    const nbFiltres = (r) => r.tailles.size + r.teintes.size + (r.max != null ? 1 : 0) + (r.promo ? 1 : 0);

    function filtrer(base, r) {
        const sortie = base.filter((a) => {
            if (r.promo && !enPromo(a)) return false;
            if (r.max != null && prixVente(a) > r.max) return false;
            if (r.tailles.size && !a.t.some((t) => r.tailles.has(t))) return false;
            if (r.teintes.size && !a.c.some((c) => c.g.some((g) => r.teintes.has(g)))) return false;
            return true;
        });
        if (r.tri === 'prix-croissant') sortie.sort((a, b) => prixVente(a) - prixVente(b));
        else if (r.tri === 'prix-decroissant') sortie.sort((a, b) => prixVente(b) - prixVente(a));
        else if (r.tri === 'nom') sortie.sort((a, b) => a.n.localeCompare(b.n, 'fr'));
        return sortie;
    }

    function pageBoutique(id, memo) {
        const famille = id === 'tout' ? { id: 'tout', nom: 'Toute la collection' } : parFamille.get(id);
        if (!famille) return pageIntrouvable("Ce rayon n'existe pas.");
        page = { nom: 'boutique', liste: id, base: id === 'tout' ? cat.articles : cat.articles.filter((a) => a.f.includes(id)) };
        const r = reglageDe(id);
        const rayons = [{ id: 'tout', nom: 'Tout' }, ...cat.familles.filter((f) => f.n > 0)]
            .map((f) => `<a href="#/boutique/${fichier(f.id)}"${f.id === id ? ' aria-current="page"' : ''}>${esc(f.nom)}</a>`).join('');
        main.innerHTML = `<div class="page">
<h1 class="titre-page">${esc(famille.nom)}</h1>
<nav class="rayons" aria-label="Rayons">${rayons}</nav>
<div class="outils-liste">
 <button type="button" class="lien" data-tiroir="filtres">Filtres<span id="nb-filtres"></span></button>
 <p class="nombre" id="nombre" aria-live="polite"></p>
 <div class="tri"><label for="tri">Trier par</label><select id="tri">${TRIS.map(([v, n]) => `<option value="${v}"${v === r.tri ? ' selected' : ''}>${n}</option>`).join('')}</select></div>
 <div class="vues" role="group" aria-label="Affichage">
  <button type="button" class="vue grande" data-vue="rythme" aria-pressed="${vue === 'rythme'}" aria-label="Grandes photos en rangées"><span><i></i><i></i></span></button>
  <button type="button" class="vue petite" data-vue="petite" aria-pressed="${vue === 'petite'}" aria-label="Petites photos, grille régulière"><span><i></i><i></i><i></i><i></i></span></button>
 </div>
</div>
<div class="actifs" id="actifs"></div>
<div class="grille" id="grille"></div>
<p class="vide" id="vide" hidden>Aucun article ne correspond à ces filtres.</p>
<div class="suite"><button type="button" class="lien" id="suite" hidden>Voir plus</button></div>
</div>`;
        rafraichirListe(memo ? memo.n : 0);
        const courant = $('.rayons [aria-current]');
        if (courant) courant.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'instant' });
        return famille.nom;
    }

    function puces(r) {
        const p = [];
        for (const t of r.tailles) p.push(`<button type="button" data-oter="taille" data-valeur="${esc(t)}" aria-label="Retirer le filtre taille ${esc(t)}">Taille ${esc(t)}</button>`);
        for (const g of r.teintes) p.push(`<button type="button" data-oter="teinte" data-valeur="${g}" aria-label="Retirer le filtre couleur ${esc(cat.teintes[g])}">${esc(cat.teintes[g])}</button>`);
        if (r.max != null) p.push(`<button type="button" data-oter="max" aria-label="Retirer le filtre de prix">Jusqu'à ${prix(r.max)}</button>`);
        if (r.promo) p.push('<button type="button" data-oter="promo" aria-label="Retirer le filtre promotions">Promotions</button>');
        if (p.length) p.push('<button type="button" class="tout" data-oter="tout">Tout effacer</button>');
        return p.join('');
    }

    function rafraichirListe(reprise = 0) {
        if (page.nom !== 'boutique') return;
        const r = reglageDe(page.liste);
        const articles = filtrer(page.base, r);
        const n = nbFiltres(r);
        $('#nombre').textContent = n ? `${pluriel(articles.length, 'article')} sur ${page.base.length}` : pluriel(articles.length, 'article');
        $('#nb-filtres').textContent = n ? ` (${n})` : '';
        $('#actifs').innerHTML = puces(r);
        $('#vide').hidden = articles.length > 0;
        monterGrille({ articles, teintes: r.teintes, reprise });
        const bouton = $('#voir-resultats');
        if (bouton) bouton.textContent = `Voir ${pluriel(articles.length, 'article')}`;
    }

    function corpsFiltres() {
        if (page.nom !== 'boutique') return '';
        const r = reglageDe(page.liste);
        const base = page.base;
        const tailles = new Map();
        for (const a of base) for (const t of a.t) tailles.set(t, (tailles.get(t) || 0) + 1);
        const rangees = [...tailles.keys()].sort((x, y) => rangTaille(x) - rangTaille(y));
        const teintes = cat.teintes.map((nom, i) => [i, nom, base.filter((a) => a.c.some((c) => c.g.includes(i))).length]).filter((t) => t[2] > 0);
        const tarifs = base.map(prixVente);
        const mini = Math.floor(Math.min(...tarifs) / 10) * 10;
        const maxi = Math.ceil(Math.max(...tarifs) / 10) * 10;
        const promos = base.filter(enPromo).length;
        const total = filtrer(base, r).length;
        return `<form id="filtres">
<div class="filtre"><h3>Taille</h3><div class="en-ligne">${rangees.map((t) => `<label><input type="checkbox" name="taille" value="${esc(t)}"${r.tailles.has(t) ? ' checked' : ''}><span>${t === 'TU' ? 'Taille unique' : esc(t)}</span></label>`).join('')}</div></div>
<div class="filtre"><h3>Couleur</h3>${teintes.map(([i, nom, n]) => `<label><input type="checkbox" name="teinte" value="${i}"${r.teintes.has(i) ? ' checked' : ''}><span>${esc(nom)}</span><span class="n">(${n})</span></label>`).join('')}</div>
${maxi > mini ? `<div class="filtre"><h3>Prix</h3><input type="range" name="max" min="${mini}" max="${maxi}" step="10" value="${r.max == null ? maxi : Math.min(maxi, Math.max(mini, r.max))}" aria-label="Prix maximum"><p class="note" id="prix-max">Jusqu'à ${prix(r.max == null ? maxi : r.max)}</p></div>` : ''}
${promos ? `<div class="filtre"><h3>Offres</h3><label><input type="checkbox" name="promo"${r.promo ? ' checked' : ''}><span>Articles en promotion</span><span class="n">(${promos})</span></label></div>` : ''}
<div class="tiroir-pied"><button type="button" class="bouton" data-fermer id="voir-resultats">Voir ${pluriel(total, 'article')}</button><button type="button" class="lien" id="effacer-filtres">Effacer les filtres</button></div>
</form>`;
    }

    let filtresEnAttente = false;
    function lireFiltres() {
        if (filtresEnAttente) return;
        filtresEnAttente = true;
        requestAnimationFrame(() => {
            filtresEnAttente = false;
            const f = $('#filtres');
            if (!f || page.nom !== 'boutique') return;
            const r = reglageDe(page.liste);
            r.tailles = new Set($$('input[name=taille]:checked', f).map((i) => i.value));
            r.teintes = new Set($$('input[name=teinte]:checked', f).map((i) => Number(i.value)));
            const promo = $('input[name=promo]', f);
            r.promo = Boolean(promo && promo.checked);
            const curseur = $('input[name=max]', f);
            if (curseur) {
                const v = Number(curseur.value);
                r.max = v >= Number(curseur.max) ? null : v;
                $('#prix-max').textContent = `Jusqu'à ${prix(v)}`;
            }
            rafraichirListe();
            scrollTo({ top: 0, behavior: 'instant' });
        });
    }

    function oterFiltre(genre, valeur) {
        if (page.nom !== 'boutique') return;
        const r = reglageDe(page.liste);
        if (genre === 'taille') r.tailles.delete(valeur);
        else if (genre === 'teinte') r.teintes.delete(Number(valeur));
        else if (genre === 'max') r.max = null;
        else if (genre === 'promo') r.promo = false;
        else if (genre === 'tout') {
            r.tailles.clear();
            r.teintes.clear();
            r.max = null;
            r.promo = false;
        }
        rafraichirListe();
        if (tiroir.open && tiroir.dataset.genre === 'filtres') $('#tiroir-corps').innerHTML = corpsFiltres();
    }

    function changerVue(v) {
        if (v !== 'rythme' && v !== 'petite') return;
        vue = v;
        memoire.ecrire('marwa-v2-vue', vue);
        for (const b of $$('[data-vue]')) b.setAttribute('aria-pressed', String(b.dataset.vue === vue));
        if (liste) monterGrille({ articles: liste.articles, teintes: liste.teintes, couleurs: liste.couleurs, reprise: liste.affiches });
    }

    function changerNuance(bouton) {
        const c = bouton.closest('.carte');
        const a = c && parRef.get(c.dataset.ref);
        const i = Number(bouton.dataset.nuance);
        if (!a || !a.c[i]) return;
        const cadre = $('.cadre', c);
        const defile = $('.defile', cadre);
        const premiere = $('img', defile);
        const vues = photoSeule(c) ? [a.c[i].i] : vuesCarte(a.c[i]);
        c.dataset.ci = String(i);
        delete c.dataset.photos;
        defile.innerHTML = vues.map((v) => imageCarte(v, premiere ? premiere.sizes : '50vw')).join('');
        defile.classList.toggle('multi', vues.length > 1);
        defile.scrollLeft = 0;
        const fond = $('img.fond', cadre);              // la copie floue suit la couleur montrée
        if (fond) fond.src = photo(a.c[i].i, 'p');
        $('.points', cadre).innerHTML = pointsPhotos(vues.length);
        const autre = $('.autre', cadre);
        if (autre) autre.remove();
        if (a.c[i].j) cadre.dataset.autre = a.c[i].j;
        else delete cadre.dataset.autre;
        for (const l of $$('a[href^="#/article/"]', c)) l.setAttribute('href', lienArticle(a.s, i));
        for (const n of $$('.nuance', c)) n.setAttribute('aria-pressed', String(n === bouton));
        const boite = $('.tailles-carte', c);            // les tailles suivent la couleur montrée
        if (boite) {
            delete boite.dataset.ci;
            preparerTailles(c);
        }
        /* la cabine essaie la couleur affichée ; les autres photos de cette couleur rejoignent la carte */
        for (const b of $$('[data-vto-product]', c)) b.setAttribute('data-vto-product', donneesCabine(a, a.c[i].i));
        if (plusieursPhotos() && !photoSeule(c)) {
            if (observateurPhotos) observateurPhotos.unobserve(c);
            attendrePhotos(c);
        }
    }

    /* La fiche d'une pièce, demandée une seule fois même quand la souris repasse sur la carte */
    const fichesEnCours = new Map();
    function ficheUnique(ref) {
        if (fiches.has(ref)) return Promise.resolve(fiches.get(ref));
        if (!fichesEnCours.has(ref)) fichesEnCours.set(ref, chargerFiche(ref).finally(() => fichesEnCours.delete(ref)));
        return fichesEnCours.get(ref);
    }

    /* Au survol (ou au clavier) : toutes les tailles de la pièce, celles qui manquent dans la couleur montrée barrées */
    async function preparerTailles(c) {
        if (!SOURIS.matches) return;
        const boite = $('.tailles-carte', c);
        const a = boite && parRef.get(c.dataset.ref);
        const ci = Number(c.dataset.ci) || 0;
        if (!a || boite.dataset.ci === String(ci)) return;
        let f = null;
        try {
            f = await ficheUnique(a.s);
        } catch { /* fiche absente : on garde les tailles du catalogue */ }
        const coul = f && f.couleurs && f.couleurs[ci];
        if (!c.isConnected || (Number(c.dataset.ci) || 0) !== ci) return;
        if (!coul || !coul.tailles || !(f.tailles || []).length) {
            boite.dataset.repli = '1';                 // les tailles en stock du catalogue se montrent alors
            return;
        }
        boite.innerHTML = taillesCarte(f.tailles, coul.tailles);
        boite.dataset.ci = String(ci);
    }

    /* Une taille touchée sur une carte : la pièce va au panier dans la couleur montrée, comme depuis la fiche */
    async function ajouterDepuisCarte(bouton) {
        const c = bouton.closest('.carte');
        const a = c && parRef.get(c.dataset.ref);
        const taille = bouton.dataset.tailleCarte;
        if (!a || !taille || bouton.disabled || c.dataset.ajout) return;
        const ci = Number(c.dataset.ci) || 0;
        c.dataset.ajout = '1';                           // un ajout à la fois depuis une même carte
        try {
            let f = null;
            try {
                f = await ficheUnique(a.s);
            } catch { /* fiche absente : la page de l'article prend le relais */ }
            const coul = f && f.couleurs && f.couleurs[ci];
            if (!coul || !coul.tailles) {
                parLien = true;
                location.hash = lienArticle(a.s, ci);
            } else if (!coul.tailles[taille]) {
                preparerTailles(c);
                annoncer(`${taille === 'TU' ? 'Taille unique' : `Taille ${taille}`} épuisée dans cette couleur`);
            } else if (MAGENTO) {
                await ajouterMagento({ ref: a.s, couleur: ci, taille, f });
            } else {
                const ligne = panier.find((l) => l.s === a.s && l.c === ci && l.t === taille);
                if (ligne) ligne.q = Math.min(9, ligne.q + 1);
                else panier.push({ s: a.s, c: ci, t: taille, q: 1 });
                enregistrerPanier();
                ouvrirTiroir('panier');
            }
        } finally {
            delete c.dataset.ajout;
        }
    }

    /* ---------- Favoris et recherche ---------- */
    function pageFavoris(memo) {
        page = { nom: 'favoris' };
        const articles = cat.articles.filter((a) => favoris.has(a.s));
        main.innerHTML = `<div class="page">
<h1 class="titre-page">Favoris${articles.length ? ` (${articles.length})` : ''}</h1>
${articles.length
        ? '<div class="grille" id="grille"></div><div class="suite"><button type="button" class="lien" id="suite" hidden>Voir plus</button></div>'
        : '<p class="vide">Aucun favori pour l\'instant. Le cœur posé sur chaque photo garde un article ici.</p><p><a class="lien" href="#/boutique/nouveautes">Découvrir les nouveautés</a></p>'}
</div>`;
        if (articles.length) monterGrille({ articles, reprise: memo ? memo.n : 0 });
        return 'Favoris';
    }

    function basculerFavori(ref) {
        if (!parRef.has(ref)) return;
        const ajoute = !favoris.has(ref);
        if (ajoute) favoris.add(ref);
        else favoris.delete(ref);
        memoire.ecrire('marwa-v2-favoris', [...favoris]);
        majCompteurs();
        for (const b of $$('[data-favori]')) {
            if (b.dataset.favori !== ref) continue;
            b.setAttribute('aria-pressed', String(ajoute));
            if (b.classList.contains('envie')) b.textContent = ajoute ? "Retirer de ma liste d'envie" : "Ajouter à ma liste d'envie";
            else b.setAttribute('aria-label', ajoute ? 'Retirer des favoris' : 'Ajouter aux favoris');
        }
        annoncer(ajoute ? 'Ajouté aux favoris' : 'Retiré des favoris');
        if (page.nom === 'favoris' && !ajoute) {
            const y = scrollY;
            pageFavoris({ n: liste ? liste.affiches : 0 });
            scrollTo({ top: y, behavior: 'instant' });
        }
    }

    /* ---------- Recherche qui comprend la phrase ---------- */
    // « noires » doit trouver « noir », « vestes » « veste », « manteaux » « manteau » : on cherche la racine du mot
    const RACINES = { blanche: 'blanc', blanches: 'blanc', violette: 'violet', violettes: 'violet', longue: 'long', longues: 'long' };
    function racine(mot) {
        if (RACINES[mot]) return RACINES[mot];
        let r = mot;
        if (r.length > 4 && r.endsWith('x')) r = r.slice(0, -1);
        if (r.length > 3 && r.endsWith('s')) r = r.slice(0, -1);
        if (r.length > 3 && r.endsWith('e')) r = r.slice(0, -1);
        return r;
    }
    const motsBruts = (texte) => sansAccent(texte).split(/[^a-z0-9]+/).filter(Boolean);

    // mots sans valeur de recherche ; « s », « m », « l » seuls viennent des apostrophes (les tailles se lisent en majuscules)
    const VIDES = new Set(['de', 'du', 'des', 'le', 'la', 'les', 'un', 'une', 'en', 'et', 'a', 'au', 'aux', 'pour', 'avec', 'd', 'l', 's', 'm', 'j', 'je',
        'cherche', 'veux', 'voudrais', 'femme', 'femmes', 'dame', 'couleur', 'dhs', 'dh', 'mad', 'dirham', 'dirhams', 'prix', 'article', 'articles']);
    // autres façons de dire la même chose (français courant et anglais)
    const SYNONYMES = {
        pullover: ['pull'], pullovers: ['pull'], sweater: ['pull', 'sweat'], sweatshirt: ['sweat'], hoodie: ['capuche'],
        tshirt: ['top', 'shirt'], tee: ['top', 'shirt'], chemisier: ['chemisier', 'chemise', 'blouse'],
        foulard: ['echarpe', 'chale'], botte: ['bottines'], bottes: ['bottines'], boots: ['bottines'], sneakers: ['baskets'], tennis: ['baskets'],
        cuir: ['cuir', 'similicuir'], simili: ['similicuir'], denim: ['denim', 'jean'], jeans: ['jean'],
        fleuri: ['fleurs', 'floral'], fleurie: ['fleurs', 'floral'], fleur: ['fleurs', 'floral'], fleurs: ['fleurs', 'floral'],
        dress: ['robe'], coat: ['manteau'], jacket: ['veste'], shirt: ['chemise'], pants: ['pantalon'], trousers: ['pantalon'],
        shoes: ['chaussures'], scarf: ['echarpe'], skirt: ['jupe'],
        black: ['noir'], white: ['blanc'], red: ['rouge'], blue: ['bleu'], green: ['vert'], pink: ['rose'], brown: ['marron'],
        grey: ['gris'], gray: ['gris'], yellow: ['jaune'], purple: ['violet'],
    };
    // articles que le catalogue ne vend pas : on ne les « corrige » pas en un mot voisin (« short » ne devient pas « shirt »)
    const HORS_CATALOGUE = new Set(['short', 'shorts', 'bermuda', 'maillot', 'lingerie', 'sac', 'sacs', 'bijou', 'bijoux', 'lunettes', 'chaussettes',
        'pyjama', 'costume', 'bonnet', 'gant', 'gants', 'casquette', 'chapeau', 'collant', 'collants', 'body', 'salopette', 'sandales', 'montre', 'parfum']);
    // mot de couleur -> numéro de la teinte du catalogue (cat.teintes)
    const TEINTES_MOTS = new Map(Object.entries({
        noir: 0, gris: 1, anthracite: 1, blanc: 2, ecru: 2, ivoire: 2, creme: 2, beige: 3, sable: 3, nude: 3,
        marron: 4, brun: 4, camel: 4, taupe: 4, chocolat: 4, rouge: 5, bordeaux: 5, brique: 5, rose: 6, fuchsia: 6,
        orange: 7, jaune: 7, moutarde: 7, vert: 8, kaki: 8, olive: 8, bleu: 9, marine: 9, violet: 10, lilas: 10, mauve: 10, prune: 10,
        imprime: 11, multicolore: 11,
    }).map(([mot, g]) => [racine(mot), g]));
    const IDEES = ['Robe longue', 'Manteau camel', 'Pantalon large', 'Pull en maille', 'Jean large', 'Veste en similicuir', 'Chemise rayée',
        'Écharpe à franges', 'Robe noire moins de 250 DHS', 'Nouveautés taille M', 'Promotions'];

    const vocabulaire = new Map();   // racine -> { mot, n, son }
    const racinesNoms = new Set();   // racines vues dans les noms d'articles
    const racinesCouleurs = new Set();
    const phrases = new Map();       // débuts de noms d'articles -> nombre d'articles
    const toutesTailles = new Set();
    let idees = [];                  // les idées qui donnent au moins un article
    let recentes = [];               // dernières recherches, gardées dans le navigateur
    let tourIndice = 0;

    const son = (m) => m.replace(/eaux?|au/g, 'o').replace(/ph/g, 'f').replace(/y/g, 'i').replace(/(.)\1/g, '$1').replace(/[esxt]+$/, '');

    function preparerRecherche() {
        const noter = (mots) => {
            for (const m of mots) {
                if (m.length < 3) continue;
                const r = racine(m);
                const v = vocabulaire.get(r);
                if (v) v.n += 1;
                else vocabulaire.set(r, { mot: m, n: 1, son: son(r) });
            }
        };
        for (const a of cat.articles) {
            const nom = motsBruts(a.n);
            const autres = motsBruts([a.s, ...a.f.map(nomFamille)].join(' '));
            a.nr = new Set(nom.map(racine));
            for (const r of a.nr) racinesNoms.add(r);
            const teintes = [];
            for (const c of a.c) {
                const w = motsBruts(c.l);
                c.r = new Set(w.map(racine));
                c.x = ` ${w.join(' ')} `;
                for (const r of c.r) racinesCouleurs.add(r);
                teintes.push(...w);
            }
            const tous = [...nom, ...autres, ...teintes];
            a.r = new Set(tous.map(racine));
            a.x = ` ${tous.join(' ')} `;
            noter(tous);
            for (const taille of a.t) toutesTailles.add(taille);
            const debuts = a.n.toLowerCase().split(/\s+/);
            for (let k = 1; k <= 3 && k <= debuts.length; k += 1) {
                const dernier = sansAccent(debuts[k - 1]);
                if (VIDES.has(dernier) || /\d/.test(dernier)) continue;
                const p = debuts.slice(0, k).join(' ');
                phrases.set(p, (phrases.get(p) || 0) + 1);
            }
        }
        idees = IDEES.filter((i) => chercher(i).articles.length > 0);
        const gardees = memoire.lire('marwa-v2-recherches', []);
        recentes = Array.isArray(gardees) ? gardees.filter((x) => typeof x === 'string' && x.trim()).map((x) => x.slice(0, 80)).slice(0, 6) : [];
    }

    // distance d'édition (lettres changées, ajoutées, ôtées ou inversées), abandonnée dès qu'elle dépasse max
    function distance(a, b, max) {
        if (Math.abs(a.length - b.length) > max) return max + 1;
        let avant = null;
        let ligne = Array.from({ length: b.length + 1 }, (_, j) => j);
        for (let i = 1; i <= a.length; i += 1) {
            const nouvelle = [i];
            let mini = i;
            for (let j = 1; j <= b.length; j += 1) {
                let v = Math.min(ligne[j] + 1, nouvelle[j - 1] + 1, ligne[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
                if (avant && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, avant[j - 2] + 1);
                nouvelle[j] = v;
                if (v < mini) mini = v;
            }
            if (mini > max) return max + 1;
            avant = ligne;
            ligne = nouvelle;
        }
        return ligne[b.length];
    }

    // le mot du catalogue le plus proche d'un mot inconnu (faute de frappe ou écriture au son)
    function corriger(r) {
        if (r.length < 3 || /^\d+$/.test(r)) return null;
        const max = r.length <= 4 ? 1 : (r.length <= 7 ? 2 : 3);
        const sr = son(r);
        let mieux = null;
        for (const [rac, v] of vocabulaire) {
            const d = Math.min(distance(r, rac, max), distance(sr, v.son, max) + 0.5);
            if (d <= max && (!mieux || d < mieux.d || (d === mieux.d && v.n > mieux.n))) mieux = { d, n: v.n, racine: rac, mot: v.mot };
        }
        return mieux;
    }

    const connu = (r, enCours) => vocabulaire.has(r) || TEINTES_MOTS.has(r)
        || ((r.length >= 4 || enCours) && [...vocabulaire.keys()].some((k) => k.startsWith(r)));

    // Lit la phrase : mots, couleurs, tailles, budget, promotions, nouveautés.
    function comprendre(q, enCours = false) {
        const c = { termes: [], tailles: new Set(), min: null, max: null, promo: false, neuf: false, moinsCher: false, corrections: [] };
        const nombre = (v) => Math.max(0, Math.min(99999, parseInt(v, 10) || 0));
        for (const m of String(q).matchAll(/(?:^|[\s,;])(XXS|XS|S|M|L|XL|XXL|TU)(?=$|[\s,;.])/g)) {
            if (toutesTailles.has(m[1])) c.tailles.add(m[1]);
        }
        let s = ` ${sansAccent(q).replace(/t(?:ee)?[\s-]?shirts?/g, 'tshirt')} `;
        s = s.replace(/entre\s+(\d{2,5})\s*(?:et|a|-)\s*(\d{2,5})/g, (_, a, b) => {
            c.min = Math.min(nombre(a), nombre(b));
            c.max = Math.max(nombre(a), nombre(b));
            return ' ';
        });
        s = s.replace(/(?:moins de|moins que|max(?:imum)?(?: de)?|jusqu.?a|sous|inferieur a|pas plus de|budget(?: de)?|<=?)\s*(\d{2,5})/g, (_, a) => { c.max = nombre(a); return ' '; });
        s = s.replace(/(?:plus de|min(?:imum)?(?: de)?|a partir de|superieur a|au moins|>=?)\s*(\d{2,5})/g, (_, a) => { c.min = nombre(a); return ' '; });
        s = s.replace(/(\d{2,5})\s*(?:dhs?|mad|dirhams?)(?![a-z])/g, (_, a) => { c.max = nombre(a); return ' '; });
        s = s.replace(/(?:taille|pointure|size)\s+([a-z0-9]{1,3})(?![a-z0-9])/g, (tout, a) => {
            if (!toutesTailles.has(a.toUpperCase())) return tout;
            c.tailles.add(a.toUpperCase());
            return ' ';
        });
        s = s.replace(/pas chers?|petits? prix|bon marche|moins chers?/g, () => { c.moinsCher = true; return ' '; });
        s = s.replace(/nouvelles? collections?/g, () => { c.neuf = true; return ' '; });
        const mots = s.split(/[^a-z0-9]+/).filter(Boolean);
        mots.forEach((w, k) => {
            const dernier = enCours && k === mots.length - 1;
            if (VIDES.has(w)) return;
            if (/^(soldes?|promos?|promotions?|reductions?|remises?)$/.test(w)) { c.promo = true; return; }
            if (/^(nouveau|nouveaux|nouveautes?|nouvelles?|new)$/.test(w)) { c.neuf = true; return; }
            if (/^(xxs|xs|xl|xxl|tu)$/.test(w) && toutesTailles.has(w.toUpperCase())) { c.tailles.add(w.toUpperCase()); return; }
            if (/^\d+$/.test(w)) {
                const n = nombre(w);
                if (n <= 48 && toutesTailles.has(w)) { c.tailles.add(w); return; }
                if (n >= 50) { if (c.max == null) c.max = n; return; }
            }
            let alt = (SYNONYMES[w] || [w]).map(racine);
            let mot = SYNONYMES[w] ? SYNONYMES[w][0] : w;
            if (!alt.some((r) => connu(r, dernier)) && !HORS_CATALOGUE.has(w)) {
                const proche = corriger(alt[0]);
                if (proche) {
                    c.corrections.push([w, proche.mot]);
                    alt = [proche.racine];
                    mot = proche.mot;
                }
            }
            const teinte = TEINTES_MOTS.get(alt[0]);
            const couleur = teinte !== undefined || (racinesCouleurs.has(alt[0]) && !racinesNoms.has(alt[0]));
            c.termes.push({ mot, alt, dernier, teinte, couleur });
        });
        return c;
    }

    const prefixe = (t, r) => r.length >= 4 || t.dernier;
    const motTrouve = (a, t) => t.alt.some((r) => a.r.has(r) || (prefixe(t, r) && a.x.includes(` ${r}`)));
    const couleurTrouvee = (a, t, parTeinte) => a.c.findIndex((c) => t.alt.some((r) => c.r.has(r) || (prefixe(t, r) && c.x.includes(` ${r}`)))
        || (parTeinte && t.teinte !== undefined && c.g.includes(t.teinte)));

    let derniere = { q: null, r: null };
    function chercher(q, enCours = false) {
        const cle = `${enCours ? 1 : 0}|${q}`;
        if (derniere.q === cle) return derniere.r;
        const c = comprendre(q, enCours);
        const sortie = { articles: [], couleurs: new Map(), compris: [], corrige: '', approche: false };
        const contraint = c.promo || c.neuf || c.moinsCher || c.min != null || c.max != null || c.tailles.size > 0;
        if (c.termes.length || contraint) {
            const base = cat.articles.filter((a) => (!c.promo || enPromo(a) || a.f.includes('soldes'))
                && (!c.neuf || a.f.includes('nouveautes'))
                && (c.max == null || prixVente(a) <= c.max) && (c.min == null || prixVente(a) >= c.min)
                && (!c.tailles.size || a.t.some((x) => c.tailles.has(x))));
            const noter = (a, parTeinte) => {
                let points = a.f.includes('nouveautes') ? 0.2 : 0;
                let trouves = 0;
                let ci = -1;
                for (const terme of c.termes) {
                    if (terme.couleur) {
                        const i = couleurTrouvee(a, terme, parTeinte);
                        if (i >= 0) {
                            trouves += 1;
                            points += 1;
                            if (ci < 0) ci = i;
                        }
                    } else if (motTrouve(a, terme)) {
                        trouves += 1;
                        points += terme.alt.some((r) => a.nr.has(r)) ? 3 : 1;
                    }
                }
                return { a, points, trouves, ci };
            };
            let elargie = false;
            let notes = base.map((a) => noter(a, false)).filter((n) => n.trouves === c.termes.length);
            if (!notes.length && c.termes.some((x) => x.teinte !== undefined)) {
                notes = base.map((a) => noter(a, true)).filter((n) => n.trouves === c.termes.length);
                elargie = notes.length > 0;
            }
            if (!notes.length && c.termes.length > 1) {
                const partielles = base.map((a) => noter(a, true)).filter((n) => n.trouves > 0);
                const mieux = Math.max(0, ...partielles.map((n) => n.trouves));
                notes = partielles.filter((n) => n.trouves === mieux);
                sortie.approche = notes.length > 0;
            }
            if (c.moinsCher) notes.sort((x, y) => prixVente(x.a) - prixVente(y.a));
            else notes.sort((x, y) => y.points - x.points);
            sortie.articles = notes.map((n) => n.a);
            for (const n of notes) if (n.ci > 0) sortie.couleurs.set(n.a.s, n.ci);
            for (const terme of c.termes) {
                if (terme.couleur) sortie.compris.push(elargie && terme.teinte !== undefined ? `Teinte : ${cat.teintes[terme.teinte].toLowerCase()}` : `Couleur : ${terme.mot}`);
                else sortie.compris.push(terme.mot.charAt(0).toUpperCase() + terme.mot.slice(1));
            }
            for (const taille of c.tailles) sortie.compris.push(`Taille ${taille}`);
            if (c.min != null) sortie.compris.push(`À partir de ${prix(c.min)}`);
            if (c.max != null) sortie.compris.push(`Jusqu'à ${prix(c.max)}`);
            if (c.promo) sortie.compris.push('Promotions');
            if (c.neuf) sortie.compris.push('Nouveautés');
            if (c.moinsCher) sortie.compris.push('Du moins cher au plus cher');
            if (c.corrections.length) sortie.corrige = `Lu ${c.corrections.map(([de, vers]) => `« ${vers} » pour « ${de} »`).join(', ')}.`;
        }
        derniere = { q: cle, r: sortie };
        return sortie;
    }

    // débuts de noms d'articles qui prolongent ce qui est écrit
    function suggestions(q) {
        const s = sansAccent(q).trim().replace(/\s+/g, ' ');
        if (s.length < 2) return [];
        const mots = s.split(' ');
        const sortie = [];
        for (const [p, n] of phrases) {
            const sp = sansAccent(p);
            if (sp === s) continue;
            if (sp.startsWith(s) || mots.every((m) => ` ${sp}`.includes(` ${m}`))) sortie.push([p, n, sp.startsWith(s)]);
        }
        return sortie.sort((x, y) => (Number(y[2]) - Number(x[2])) || (y[1] - x[1])).slice(0, 5);
    }

    function memoriser(q) {
        const texte = String(q || '').trim().slice(0, 80);
        if (texte.length < 2) return;
        recentes = [texte, ...recentes.filter((x) => sansAccent(x) !== sansAccent(texte))].slice(0, 6);
        memoire.ecrire('marwa-v2-recherches', recentes);
    }

    function allerRecherche(q) {
        const texte = String(q || '').trim().slice(0, 80);
        if (texte.length < 2) return;
        memoriser(texte);
        const cible = `#/recherche/${fichier(texte)}`;
        if (cible === cleAdresse()) {
            fermerTout();
        } else {
            parLien = true;
            location.hash = cible;
        }
    }

    const puceLue = (texte) => `<span class="puce">${esc(texte)}</span>`;
    const puceIdee = (texte) => `<button type="button" class="puce" data-chercher="${esc(texte)}">${esc(texte)}</button>`;
    function vignette(a, ci = 0) {
        const c = a.c[ci] || a.c[0];
        return `<a class="mini-carte" href="${lienArticle(a.s, a.c[ci] ? ci : 0)}"><span class="cadre"><img src="${photo(c.i, 'p')}" alt="" loading="lazy" decoding="async" width="240" height="360"></span><span class="nom">${esc(a.n)}</span><span class="prix">${blocPrix(a)}</span></a>`;
    }

    function accueilRecherche() {
        const neufs = cat.articles.filter((a) => a.f.includes('nouveautes')).slice(0, 4);
        return `<div class="trouve"><div class="pistes">
${recentes.length ? `<section><h3>Recherches récentes<button type="button" class="lien" id="oublier">Effacer</button></h3><div class="puces">${recentes.map(puceIdee).join('')}</div></section>` : ''}
<section><h3>Idées de recherche</h3><div class="puces">${idees.map(puceIdee).join('')}</div></section>
<p class="note">Écrivez comme vous parlez : un article, une couleur, une taille, un budget. Par exemple « robe noire taille M moins de 250 DHS ».</p>
</div>
<section class="apercus"><h3>Nouveautés</h3><div class="mini-grille">${neufs.map((a) => vignette(a)).join('')}</div></section></div>`;
    }

    function corpsRecherche() {
        const indice = idees.length ? idees[tourIndice % idees.length] : '';
        return `<form class="recherche" id="recherche" role="search">${icone('loupe')}<label class="sr" for="q">Rechercher un article</label>
<input id="q" type="search" name="q" placeholder="${esc(indice || 'Rechercher')}" data-indice="${esc(indice)}" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" maxlength="80" autofocus>
<button type="button" class="lien" id="q-vider" hidden>Effacer</button></form>
<div id="resultats" aria-live="polite">${accueilRecherche()}</div>`;
    }

    function majResultats() {
        const champ = $('#q');
        const zone = $('#resultats');
        if (!champ || !zone) return;
        const q = champ.value.trim();
        $('#q-vider').hidden = !champ.value;
        if (q.length < 2) {
            zone.innerHTML = accueilRecherche();
            return;
        }
        const r = chercher(q, true);
        const sug = suggestions(q);
        const tape = sansAccent(q).replace(/\s+/g, ' ');
        const ligne = ([p, n, prolonge]) => {
            const texte = p.charAt(0).toUpperCase() + p.slice(1);
            const montre = prolonge ? `${esc(texte.slice(0, tape.length))}<b>${esc(texte.slice(tape.length))}</b>` : esc(texte);
            return `<li><button type="button" data-chercher="${esc(p)}"><span>${montre}</span><span class="n">${n}</span></button></li>`;
        };
        const n = r.articles.length;
        zone.innerHTML = `<div class="trouve"><div class="pistes">
${r.compris.length ? `<section><h3>Compris</h3><div class="puces lues">${r.compris.map(puceLue).join('')}</div>${r.corrige ? `<p class="note">${esc(r.corrige)}</p>` : ''}</section>` : ''}
${sug.length ? `<section><h3>Suggestions</h3><ul class="suggestions">${sug.map(ligne).join('')}</ul></section>` : ''}
${n ? '' : `<section><h3>Idées de recherche</h3><div class="puces">${idees.map(puceIdee).join('')}</div></section>`}
</div>
<section class="apercus">${n
        ? `<h3>${r.approche ? 'Résultats approchants' : pluriel(n, 'article')}</h3><div class="mini-grille">${r.articles.slice(0, 8).map((a) => vignette(a, r.couleurs.get(a.s) || 0)).join('')}</div>
<div class="actions"><a class="bouton clair" href="#/recherche/${fichier(q)}">${n > 1 ? `Voir les ${n} résultats` : 'Voir le résultat'}</a></div>`
        : `<p class="vide">Aucun article pour « ${esc(q)} ».</p>`}</section></div>`;
    }

    function pageRecherche(q, memo) {
        const requete = String(q || '').trim().slice(0, 80);
        page = { nom: 'recherche', q: requete };
        const r = chercher(requete);
        const n = r.articles.length;
        main.innerHTML = `<div class="page">
<h1 class="titre-page">Recherche : ${esc(requete)}</h1>
<p class="sous-titre">${n ? `${r.approche ? 'Résultats approchants : ' : ''}${pluriel(n, 'article')}` : 'Aucun article'}</p>
${r.compris.length ? `<div class="puces lues">${r.compris.map(puceLue).join('')}<button type="button" class="lien" data-tiroir="recherche">Modifier</button></div>` : ''}
${r.corrige ? `<p class="note">${esc(r.corrige)}</p>` : ''}
${n
        ? '<div class="grille" id="grille"></div><div class="suite"><button type="button" class="lien" id="suite" hidden>Voir plus</button></div>'
        : `<p class="vide">Essayez un autre mot : un article, une couleur, une taille ou un budget.</p><div class="puces">${idees.map(puceIdee).join('')}</div>`}
</div>`;
        if (n) monterGrille({ articles: r.articles, couleurs: r.couleurs, reprise: memo ? memo.n : 0 });
        return 'Recherche';
    }

    // le mot du champ de l'en-tête change : une idée de recherche à la fois
    function tournerIndice() {
        const mot = $('#indice');
        if (!mot || !idees.length || tiroir.open || document.hidden) return;
        tourIndice += 1;
        const courtes = idees.filter((i) => i.length <= 22);
        if (!courtes.length) return;
        mot.textContent = tourIndice % 2 ? courtes[Math.floor(tourIndice / 2) % courtes.length] : 'Rechercher';
        mot.classList.remove('tourne');
        void mot.offsetWidth;
        mot.classList.add('tourne');
    }

    /* ---------- Défilement doux ----------
       La molette d'une souris fait avancer la page par à-coups : ici la page glisse jusqu'à sa cible.
       Laissés au navigateur : pavé tactile et écran tactile (déjà doux), accueil (les scènes s'aimantent seules),
       tiroirs, cabine, listes qui défilent seules, zoom (Ctrl) et « mouvement réduit ». */
    function defilementDoux() {
        if (!matchMedia('(hover: hover) and (pointer: fine)').matches) return;
        let cible = scrollY;
        let courant = scrollY;
        let tour = 0;
        const defileSeul = (el) => {
            for (let n = el; n && n !== document.body && n instanceof Element; n = n.parentElement) {
                if (n.scrollHeight > n.clientHeight + 1 && /(auto|scroll)/.test(getComputedStyle(n).overflowY)) return true;
            }
            return false;
        };
        const pas = () => {
            courant += (cible - courant) * 0.14;
            if (Math.abs(cible - courant) < 0.6) courant = cible;
            scrollTo({ top: courant, behavior: 'instant' });
            tour = courant === cible ? 0 : requestAnimationFrame(pas);
        };
        addEventListener('wheel', (e) => {
            if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.shiftKey || !e.deltaY) return;
            if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
            if (document.documentElement.classList.contains('accueil')) return;
            if (document.querySelector('dialog[open], [data-vto-modal]:not([hidden])')) return;
            const cran = e.deltaMode === 1 ? e.deltaY * 40 : e.deltaMode === 2 ? e.deltaY * innerHeight : e.deltaY;
            if (e.deltaMode === 0 && Math.abs(cran) < 50) return;            // pavé tactile : déjà progressif
            if (e.target instanceof Element && defileSeul(e.target)) return;
            e.preventDefault();
            if (!tour) { cible = scrollY; courant = scrollY; }
            const fin = document.documentElement.scrollHeight - innerHeight;
            cible = Math.max(0, Math.min(fin, cible + cran));
            if (!tour) tour = requestAnimationFrame(pas);
        }, { passive: false });
        /* un clic, une touche ou la barre de défilement reprennent la main */
        for (const geste of ['pointerdown', 'keydown', 'hashchange']) {
            addEventListener(geste, () => { if (tour) { cancelAnimationFrame(tour); tour = 0; } }, true);
        }
    }

    /* ---------- Cabine d'essayage ----------
       Le module du site d'Ayoub (Marwa_VirtualTryOn), posé tel quel par outils/poser_cabine.py : même fenêtre,
       même script, même feuille de style. Le service d'essayage n'affiche le direct que dans les sites qu'il
       autorise (liste « sites_cabine » de la production) : sans cela la cabine s'ouvre, caméra seule. */
    const CABINE = { url: (MAGENTO && MAGENTO.cabine) || 'https://d3k6bpy0o4l6hz.cloudfront.net' };
    const pieceCabine = (a, image) => ({ id: cat.articles.indexOf(a) + 1, name: a.n, image: photo(image, 'p'), sku: a.s });
    const donneesCabine = (a, image) => JSON.stringify(pieceCabine(a, image));     // pour un attribut posé par le script
    const chargeCabine = (a, image) => esc(donneesCabine(a, image));               // pour un attribut écrit dans du HTML

    /* « À essayer aussi », dans la cabine : l'article regardé et ses voisins de rayon, puis les quatre pièces de
       la démonstration, puis la sélection de l'accueil. La cabine retire d'elle-même celles déjà mises de côté. */
    function suggestionsCabine() {
        const vues = new Set();
        const liste = [];
        const prendre = (a, ci = 0) => {
            if (!a || vues.has(a.s) || liste.length >= 8) return;
            vues.add(a.s);
            liste.push(pieceCabine(a, (a.c[ci] || a.c[0]).i));
        };
        if (page.nom === 'article') {
            prendre(page.a, page.couleur);
            cat.articles.filter((x) => x.k === page.a.k).slice(0, 4).forEach((x) => prendre(x));
        }
        for (const ref of TENUES) prendre(parRef.get(ref));
        for (const s of cat.selection) prendre(parRef.get(s.s), s.c);
        return liste;
    }

    async function poserCabine() {
        try {
            const r = await fetch(`${ACTIFS}cabine/fenetre.html`);
            if (!r.ok) throw new Error(`cabine : ${r.status}`);
            const fenetre = await r.text();
            const feuille = document.createElement('link');
            feuille.rel = 'stylesheet';
            feuille.href = actif('cabine/tryon.css');
            document.head.appendChild(feuille);
            document.body.insertAdjacentHTML('beforeend', fenetre);
            let fabrique = null;
            window.define = (dependances, f) => { fabrique = f(); };   // le script est un module RequireJS : define([], fabrique)
            await new Promise((fait, rate) => {
                const script = document.createElement('script');
                script.src = actif('cabine/tryon.js');
                script.onload = fait;
                script.onerror = () => rate(new Error('cabine : script non chargé'));
                document.head.appendChild(script);
            });
            delete window.define;
            const reglage = { camera: { facingMode: 'user', mirror: true }, api: { enabled: false, url: '', interval: 1500 }, live: { enabled: true, url: CABINE.url, suggestions: suggestionsCabine() } };
            const cabine = fabrique(reglage, $('[data-vto-modal]'));
            /* un tiroir ouvert (menu, recherche, panier) passe devant toute la page : il se ferme quand la cabine
               s'ouvre ; « À essayer aussi » est alors refait d'après la page où se trouve la cliente */
            document.addEventListener('click', (e) => {
                if (!(e.target.closest && e.target.closest('[data-vto-product], [data-vto-open]'))) return;
                fermerTout();
                reglage.live.suggestions = suggestionsCabine();
                if (cabine.renderSuggestions) cabine.renderSuggestions();
            }, true);
            /* « Ajouter au panier » de la cabine : ici il mène à la fiche de l'article, où la taille se choisit */
            $('[data-vto-modal] [data-role="add-to-cart"]').addEventListener('click', (e) => {
                const article = cabine.current && parRef.get(cabine.current.sku);
                if (!article) return;
                e.stopImmediatePropagation();
                window.MarwaTryOn.close();
                location.hash = lienArticle(article.s);
            }, true);
            /* téléphone : quand une pièce entre dans « Vos articles » hors de l'écran (ajoutée depuis « À essayer aussi »,
               plus loin dans la bande), la bande glisse jusqu'à elle. La liste du module est seulement observée. */
            const plateau = $('[data-vto-modal] .vto-tray');
            const vosArticles = plateau && plateau.querySelector('[data-role="tray"]');
            if (vosArticles) {
                new MutationObserver(() => {
                    if (!ETROIT.matches || !plateau.offsetWidth || plateau.classList.contains('is-expanded')) return;
                    const piece = vosArticles.querySelector('.is-active') || vosArticles.lastElementChild;
                    if (!piece) return;
                    const avant = piece.offsetLeft - 16;
                    const apres = piece.offsetLeft + piece.offsetWidth + 16 - plateau.clientWidth;
                    if (plateau.scrollLeft > avant) plateau.scrollTo({ left: Math.max(0, avant), behavior: doux() });
                    else if (plateau.scrollLeft < apres) plateau.scrollTo({ left: apres, behavior: doux() });
                }).observe(vosArticles, { childList: true });
            }
            /* À la souris, dans une fenêtre étroite d'ordinateur : la molette fait défiler la bande repliée et la bande
               se tire à la main ; le clic qui termine un glissé ne choisit aucune pièce. Au doigt, le défilement du
               navigateur reste seul (Achraf : « cela doit être scrollable pour être gérable »). */
            if (plateau) {
                const replie = () => ETROIT.matches && !plateau.classList.contains('is-expanded');
                plateau.addEventListener('wheel', (e) => {
                    if (!replie() || e.ctrlKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return;   // pavé tactile : déjà de côté
                    const max = plateau.scrollWidth - plateau.clientWidth;
                    if (max <= 0) return;
                    e.preventDefault();
                    const pas = e.deltaMode === 1 ? 32 : (e.deltaMode === 2 ? plateau.clientWidth : 1);
                    plateau.scrollLeft = Math.min(max, Math.max(0, plateau.scrollLeft + e.deltaY * pas));
                }, { passive: false });
                let tire = null;
                let finTire = 0;
                plateau.addEventListener('pointerdown', (e) => {
                    if (e.pointerType !== 'mouse' || e.button !== 0 || !replie() || e.target.closest('.vto-tray__head')) return;
                    tire = { id: e.pointerId, x: e.clientX, depart: plateau.scrollLeft, bouge: false };
                });
                plateau.addEventListener('pointermove', (e) => {
                    if (!tire || e.pointerId !== tire.id) return;
                    const ecart = e.clientX - tire.x;
                    if (!tire.bouge) {
                        if (Math.abs(ecart) < 6) return;
                        tire.bouge = true;
                        plateau.setPointerCapture(e.pointerId);
                        plateau.classList.add('se-tire');
                    }
                    plateau.scrollLeft = tire.depart - ecart;
                });
                const lacher = () => {
                    if (!tire) return;
                    if (tire.bouge) finTire = performance.now();
                    tire = null;
                    plateau.classList.remove('se-tire');
                };
                plateau.addEventListener('pointerup', lacher);
                plateau.addEventListener('pointercancel', lacher);
                plateau.addEventListener('click', (e) => {
                    if (performance.now() - finTire < 300) {
                        e.stopPropagation();
                        e.preventDefault();
                    }
                }, true);
            }
            document.documentElement.classList.add('cabine-prete');
        } catch (erreur) {
            console.error(erreur);   // sans cabine, le site marche : ses boutons restent cachés
        }
    }

    /* ---------- Fiche article ---------- */
    let vueAjout = null;             // téléphone : dit si le bouton « Ajouter au panier » de la page est à l'écran

    async function chargerFiche(ref) {
        if (!fiches.has(ref)) {
            const r = await fetch(`${DONNEES}donnees/fiches/${fichier(ref)}.json`);
            if (!r.ok) throw new Error(`fiche ${ref} : ${r.status}`);
            fiches.set(ref, await r.json());
        }
        return fiches.get(ref);
    }

    async function pageArticle(ref, indice, actuel) {
        const a = parRef.get(ref);
        if (!a) return pageIntrouvable("Cet article n'est plus au catalogue.");
        const f = await chargerFiche(ref);
        if (!actuel()) return null;
        let ci = Number.parseInt(indice, 10);
        if (!Number.isInteger(ci) || !f.couleurs[ci]) ci = 0;
        page = { nom: 'article', ref, a, f, couleur: ci, taille: null, photos: [], vueLoupe: 0, guide: null };
        rendreArticle();
        return a.n;
    }

    const MATIERES = /^(composition|tissu|mati[èe]re)/i;
    const paragraphes = (paires) => paires.map(([e, t]) => `<p>${e ? `<strong>${esc(e)} :</strong> ` : ''}${esc(t)}</p>`).join('');

    function rendreArticle() {
        const { a, f, couleur: ci } = page;
        const c = f.couleurs[ci];
        const photos = c.photos && c.photos.length ? c.photos : [{ f: (a.c[ci] || a.c[0]).i, r: 'photo' }];
        page.photos = photos;
        const disponibles = f.tailles.filter((t) => c.tailles[t]);
        if (page.taille && !c.tailles[page.taille]) page.taille = null;
        // une seule taille encore en stock : elle est choisie d'office, un geste de moins pour la cliente
        if (!page.taille && disponibles.length === 1) page.taille = disponibles[0];
        const unique = f.tailles.every((t) => t === 'TU');
        page.guide = unique ? null : a.k === 'chaussures' ? 'chaussures' : a.k === 'pantalons' || a.k === 'jeans' ? 'bas' : 'hauts';
        const famille = parFamille.get(a.k);
        const aime = favoris.has(a.s);
        const promo = f.promo && f.promo < f.prix;

        const details = f.details.filter(([e]) => !MATIERES.test(e));
        const matieres = f.details.filter(([e]) => MATIERES.test(e));
        const entretien = (f.entretien || []).filter((t) => /\s/.test(String(t).trim()));
        const volets = [['Détails', `${paragraphes(details)}<p class="ref">Référence : ${esc(f.sku)}</p>`, false]];   // fermé au départ (10/12/2026)
        if (matieres.length || entretien.length) volets.push(['Matières', `${paragraphes(matieres)}${entretien.length ? `<p><strong>Entretien :</strong> ${esc(entretien.join(' · '))}</p>` : ''}`, false]);
        if (f.idees.length) volets.push(['Idées de tenue', paragraphes(f.idees), false]);

        const meme = cat.articles.filter((x) => x.k === a.k);
        const rang = meme.indexOf(a);
        const voisins = [...meme.slice(rang + 1), ...meme.slice(0, Math.max(0, rang))].slice(0, 8);

        main.innerHTML = `<div class="fiche">
<div class="galerie">
 <button type="button" class="essai-photo" data-vto-product="${chargeCabine(a, photos[0].f)}" aria-label="Essayer ${esc(a.n)} en cabine d'essayage">${icone('cabine')}<span>Essayer en direct</span></button>
 <div class="rail" tabindex="-1" data-glisse>${photos.map((p, i) => `<button type="button" data-photo="${i}" aria-label="Agrandir la photo ${i + 1} sur ${photos.length}"><img src="${photo(p.f, 'g')}" alt="${esc(a.n)}, ${esc(c.libelle)}, ${esc(p.r)}" width="769" height="1154" decoding="async" ${i ? 'loading="lazy"' : 'fetchpriority="high"'}></button>`).join('')}</div>
 ${photos.length > 1 ? `<div class="vignettes">${photos.map((p, i) => `<button type="button" data-vignette="${i}" aria-current="${i === 0}" aria-label="Photo ${i + 1} : ${esc(p.r)}"><img src="${photo(p.f, 'p')}" alt="" loading="lazy" width="58" height="87"></button>`).join('')}</div><span class="compte-photos" aria-hidden="true"><b>1</b> / ${photos.length}</span>` : ''}
</div>
<div class="resume">
 <ol class="fil"><li><a href="#/">Accueil</a></li>${famille ? `<li><a href="#/boutique/${fichier(famille.id)}">${esc(famille.nom)}</a></li>` : ''}<li aria-current="page">${esc(a.n)}</li></ol>
 <h1>${esc(a.n)}</h1>
 <p class="prix-fiche">${promo ? `<span class="solde">${prix(f.promo)}</span><s><span class="sr">au lieu de </span>${prix(f.prix)}</s><span class="remise">-${Math.round((1 - f.promo / f.prix) * 100)}\u00a0%</span>` : `<span>${prix(f.prix)}</span>`}</p>
 <div class="choix"><span class="nom-choix">Couleur</span><span class="valeur">${esc(c.libelle)}</span>
  <div class="options" role="group" aria-label="Couleur">${f.couleurs.map((x, i) => `<button type="button" class="pastille" style="${styleCouleur(x.hex, x.nuancier)}" data-couleur="${i}" aria-pressed="${i === ci}" aria-label="${esc(x.libelle)}" title="${esc(x.libelle)}"></button>`).join('')}</div>
 </div>
 <div class="choix"><span class="nom-choix">Taille</span><span class="valeur" id="taille-choisie">${page.taille ? esc(page.taille === 'TU' ? 'Unique' : page.taille) : ''}</span>
  <div class="options" role="group" aria-label="Taille">${f.tailles.map((t) => `<button type="button" class="taille" data-taille="${esc(t)}" aria-pressed="${t === page.taille}"${c.tailles[t] ? '' : ` disabled aria-label="${esc(t)}, épuisé"`}>${esc(t)}</button>`).join('')}</div>
  <p class="erreur" id="erreur-taille" role="alert" hidden>Choisissez une taille.</p>
 </div>
 ${page.guide ? `<div class="guide"><button type="button" data-panneau="tailles">${icone('regle')}<span>Guide des tailles</span></button></div>` : ''}
 <div class="ajout"><button type="button" class="bouton grand" id="ajouter" data-ajouter${disponibles.length ? '' : ' disabled'}>${disponibles.length ? 'Ajouter au panier' : 'Épuisé'}</button></div>
 <div class="essayage"><button type="button" class="bouton clair grand" data-vto-product="${chargeCabine(a, photos[0].f)}">${icone('cabine')}<span>Essayer virtuellement</span></button><p class="note">Voyez cet article sur vous, en direct avec votre caméra.</p></div>
 <div class="liens-fiche"><button type="button" data-panneau="livraison">Détails de livraison</button><button type="button" class="envie" data-favori="${esc(a.s)}" aria-pressed="${aime}">${aime ? "Retirer de ma liste d'envie" : "Ajouter à ma liste d'envie"}</button></div>
 <div class="accordeon">${volets.map(([titre, corps, ouvert]) => `<details${ouvert ? ' open' : ''}><summary>${titre}<i></i></summary><div class="contenu">${corps}</div></details>`).join('')}</div>
</div>
</div>
${voisins.length ? `<section class="famille" aria-labelledby="t-famille">
 <div class="tete">${famille ? `<span class="sur">${esc(famille.nom)}</span>` : ''}<h2 id="t-famille">De la même famille</h2>${famille ? `<a class="lien" href="#/boutique/${fichier(famille.id)}">Voir tout</a>` : ''}</div>
 <div class="grille">${voisins.map((x) => carte(x)).join('')}</div>
</section>` : ''}
<div class="barre-achat" role="group" aria-label="Acheter cet article">
 <button type="button" class="ba-essai" data-vto-product="${chargeCabine(a, photos[0].f)}" aria-label="Essayer ${esc(a.n)} en cabine d'essayage">${icone('cabine')}<span>Essayer</span></button>
 <button type="button" class="ba-ajout" data-ajouter${disponibles.length ? '' : ' disabled'}><span>${disponibles.length ? 'Ajouter au panier' : 'Épuisé'}</span><b>${prix(promo ? f.promo : f.prix)}</b></button>
</div>`;

        const rail = $('.rail', main);
        let attente = false;
        rail.addEventListener('scroll', () => {
            if (attente) return;
            attente = true;
            requestAnimationFrame(() => {
                attente = false;
                const i = Math.round(rail.scrollLeft / Math.max(1, rail.clientWidth));
                for (const b of $$('.vignettes button', main)) b.setAttribute('aria-current', String(Number(b.dataset.vignette) === i));
                const compte = $('.compte-photos b', main);
                if (compte) compte.textContent = i + 1;
            });
        }, { passive: true });
        /* téléphone : la barre d'achat reste sous le pouce ; elle se range quand le bouton de la page est à l'écran */
        if (vueAjout) vueAjout.disconnect();
        vueAjout = null;
        if ('IntersectionObserver' in window) {
            const barreAchat = $('.barre-achat', main);
            vueAjout = new IntersectionObserver(([v]) => barreAchat.classList.toggle('rangee', v.isIntersecting));
            vueAjout.observe($('.ajout', main));
        }
        devoiler();
    }

    function allerPhoto(i) {
        const rail = $('.rail', main);
        if (!rail || !page.photos) return;
        const k = Math.max(0, Math.min(page.photos.length - 1, i));
        rail.scrollTo({ left: k * rail.clientWidth, behavior: doux() });
    }

    function changerCouleur(i) {
        if (page.nom !== 'article' || !page.f.couleurs[i] || i === page.couleur) return;
        page.couleur = i;
        history.replaceState(null, '', lienArticle(page.ref, i));
        rendreArticle();
        const pastille = $(`.pastille[data-couleur="${i}"]`, main);
        if (pastille) pastille.focus({ preventScroll: true });
    }

    function choisirTaille(t) {
        if (page.nom !== 'article') return;
        page.taille = page.taille === t ? null : t;
        for (const b of $$('.taille', main)) b.setAttribute('aria-pressed', String(b.dataset.taille === page.taille));
        $('#taille-choisie').textContent = page.taille ? (page.taille === 'TU' ? 'Unique' : page.taille) : '';
        $('#erreur-taille').hidden = true;
    }

    /* Photo agrandie : toutes les photos de la couleur sont côte à côte sur une bande. Elles se balaient au doigt
       (ou se tirent à la souris) ; un toucher agrandit la photo affichée ; les flèches et le clavier passent de
       l'une à l'autre. */
    function ouvrirLoupe(i) {
        if (!page.photos || !page.photos.length) return;
        const n = page.photos.length;
        page.vueLoupe = Math.max(0, Math.min(n - 1, i));
        const bande = $('.loupe-bande', loupe);
        bande.innerHTML = page.photos.map((p, k) => `<div class="loupe-vue"><img src="${photo(p.f, 'g')}" alt="${esc(page.a.n)}, ${esc(p.r)}" decoding="async"${k === page.vueLoupe ? '' : ' loading="lazy"'}></div>`).join('');
        for (const b of $$('.tour', loupe)) b.hidden = n < 2;
        majCompteLoupe();
        if (!loupe.open) loupe.showModal();
        bande.scrollTo({ left: page.vueLoupe * bande.clientWidth, behavior: 'instant' });
    }

    function majCompteLoupe() {
        $('.loupe-compte', loupe).textContent = page.photos.length > 1 ? `${page.vueLoupe + 1} / ${page.photos.length}` : '';
    }

    /* la bande a défilé : la photo affichée change, une photo agrandie reprend sa taille */
    function vueLoupe(i) {
        if (!page.photos || !page.photos[i] || i === page.vueLoupe) return;
        page.vueLoupe = i;
        for (const image of $$('img.agrandie', loupe)) image.classList.remove('agrandie');
        majCompteLoupe();
    }

    function tournerLoupe(pas) {
        if (!loupe.open || !page.photos || page.photos.length < 2) return;
        const bande = $('.loupe-bande', loupe);
        const n = page.photos.length;
        const vers = (page.vueLoupe + pas + n) % n;
        /* de la dernière à la première (et l'inverse) : sans repasser devant toutes les autres */
        bande.scrollTo({ left: vers * bande.clientWidth, behavior: Math.abs(vers - page.vueLoupe) === 1 ? doux() : 'instant' });
    }

    /* ---------- Panier ---------- */
    function lirePanier() {
        const brut = memoire.lire('marwa-v2-panier', []);
        if (!Array.isArray(brut)) return [];
        return brut
            .filter((l) => l && parRef.has(l.s) && parRef.get(l.s).c[l.c] && typeof l.t === 'string' && Number.isInteger(l.q) && l.q > 0)
            .map((l) => ({ s: l.s, c: l.c, t: l.t.slice(0, 8), q: Math.min(l.q, 9) }));
    }

    const titrePanier = () => (panier.length ? `Panier (${nbPieces()})` : 'Panier');

    function htmlLignes() {
        return `<ul class="lignes">${panier.map((l, i) => {
            const a = parRef.get(l.s);
            const c = a.c[l.c] || a.c[0];
            const lien = lienArticle(a.s, l.c);
            return `<li class="ligne">
<a class="vignette" href="${lien}" tabindex="-1" aria-hidden="true"><img src="${photo(c.i, 'p')}" alt="" loading="lazy" width="84" height="126"></a>
<div><a class="l-nom" href="${lien}">${esc(a.n)}</a>
 <p class="l-detail">${esc(c.l)} · ${l.t === 'TU' ? 'Taille unique' : `Taille ${esc(l.t)}`}</p>
 <div class="quantite"><button type="button" data-quantite="-1" data-ligne="${i}" aria-label="Diminuer la quantité">${icone('moins')}</button><span>${l.q}</span><button type="button" data-quantite="1" data-ligne="${i}" aria-label="Augmenter la quantité"${l.q >= 9 ? ' disabled' : ''}>${icone('plus')}</button></div>
</div>
<div class="l-droite"><span>${prix(prixLigne(l) * l.q)}</span><button type="button" class="retirer" data-retirer="${i}">Retirer</button></div>
</li>`;
        }).join('')}</ul>`;
    }

    function corpsPanier() {
        if (!panier.length) return '<p class="vide">Votre panier est vide.</p><div class="actions"><a class="bouton clair" href="#/boutique/nouveautes">Découvrir les nouveautés</a></div>';
        const t = totalPanier();
        return `${htmlLignes()}
<p class="total fort"><span>Total</span><span>${prix(t)}</span></p>
<p class="note">${noteLivraison(t)}</p>
<div class="actions"><a class="bouton" href="#/commande">Commander</a><a class="bouton clair" href="#/panier">Voir le panier</a></div>`;
    }

    function recapPanier(actions) {
        const t = totalPanier();
        return `<h2>Récapitulatif</h2>
<p class="total"><span>${pluriel(nbPieces(), 'article')}</span><span>${prix(t)}</span></p>
<p class="total"><span>Livraison</span><span>${t >= SEUIL ? 'Offerte' : 'Non comprise'}</span></p>
<p class="total fort"><span>Total</span><span>${prix(t)}</span></p>
<p class="note">${noteLivraison(t)}</p>${actions}`;
    }

    function pagePanier() {
        page = { nom: 'panier' };
        rendrePanier();
        return 'Panier';
    }

    function rendrePanier() {
        main.innerHTML = `<div class="page">
<h1 class="titre-page">${titrePanier()}</h1>
${panier.length ? `<div class="partage">
 <div>${htmlLignes()}</div>
 <aside class="recap" aria-label="Récapitulatif">${recapPanier('<div class="actions"><a class="bouton" href="#/commande">Commander</a><a class="bouton clair" href="#/boutique/tout">Continuer mes achats</a></div>')}</aside>
</div>` : '<p class="vide">Votre panier est vide.</p><p><a class="lien" href="#/boutique/nouveautes">Découvrir les nouveautés</a></p>'}
</div>`;
    }

    async function pageCommande() {
        if (MAGENTO) {
            /* dans Magento, la commande est la sienne : livraison, paiement et confirmation réels */
            page = { nom: 'commande', faite: true };
            main.innerHTML = '<p class="attente">Ouverture de la commande…</p>';
            await synchro;
            /* la commande remplace cette adresse dans l'historique : « Retour » ramène au panier, pas ici */
            if (panier.length) location.replace(MAGENTO.commande);
            else rendreCommande();
            return 'Commande';
        }
        page = { nom: 'commande', faite: false };
        rendreCommande();
        return 'Commande';
    }

    function recapCommande() {
        return `${recapPanier('')}<ul class="lignes">${panier.map((l) => {
            const a = parRef.get(l.s);
            const c = a.c[l.c] || a.c[0];
            return `<li class="total"><span>${l.q} × ${esc(a.n)} (${esc(c.l)}, ${esc(l.t)})</span><span>${prix(prixLigne(l) * l.q)}</span></li>`;
        }).join('')}</ul>`;
    }

    function rendreCommande() {
        if (!panier.length) {
            main.innerHTML = '<div class="page"><h1 class="titre-page">Commande</h1><p class="vide">Votre panier est vide.</p><p><a class="lien" href="#/boutique/nouveautes">Découvrir les nouveautés</a></p></div>';
            return;
        }
        main.innerHTML = `<div class="page">
<h1 class="titre-page">Commande</h1>
<div class="partage">
 <form class="champs" id="commande">
  <h2>Vos coordonnées</h2>
  <div class="champ"><label for="c-nom">Nom et prénom</label><input id="c-nom" name="nom" autocomplete="name" required></div>
  <div class="champ"><label for="c-tel">Téléphone</label><input id="c-tel" name="tel" type="tel" inputmode="tel" autocomplete="tel" required></div>
  <div class="champ"><label for="c-adresse">Adresse</label><input id="c-adresse" name="adresse" autocomplete="street-address" required></div>
  <div class="champ"><label for="c-ville">Ville</label><input id="c-ville" name="ville" autocomplete="address-level2" required></div>
  <p class="note">Démonstration : cette page ne transmet et n'enregistre rien. La livraison et le paiement restent ceux du site de base.</p>
  <button class="bouton" type="submit">Valider</button>
 </form>
 <aside class="recap" id="recap-commande" aria-label="Récapitulatif">${recapCommande()}</aside>
</div>
</div>`;
    }

    function validerCommande() {
        const n = nbPieces();
        const t = totalPanier();
        panier = [];
        enregistrerPanier();
        page.faite = true;
        main.innerHTML = `<div class="page"><div class="etroit">
<h1 class="titre-page">Démonstration terminée</h1>
<div class="texte"><p>Le parcours de commande est allé jusqu'au bout : ${pluriel(n, 'article')}, ${prix(t)}.</p>
<p><strong>Aucune commande n'a été transmise et aucune coordonnée n'a été enregistrée.</strong></p>
<p><a href="#/boutique/nouveautes">Continuer mes achats</a></p></div>
</div></div>`;
        scrollTo({ top: 0, behavior: 'instant' });
        main.focus({ preventScroll: true });
    }

    function enregistrerPanier() {
        if (!MAGENTO) memoire.ecrire('marwa-v2-panier', panier);
        majCompteurs();
    }

    function apresPanier(retour, sansFoyer = false) {
        enregistrerPanier();
        if (tiroir.open && tiroir.dataset.genre === 'panier') {
            $('#tiroir-titre').textContent = titrePanier();
            $('#tiroir-corps').innerHTML = corpsPanier();
        }
        if (page.nom === 'panier') rendrePanier();
        if (page.nom === 'commande' && !page.faite) {
            const recap = $('#recap-commande');
            if (panier.length && recap) recap.innerHTML = recapCommande();
            else rendreCommande();
        }
        if (sansFoyer) return;
        const cible = (retour && $(retour)) || (tiroir.open ? $('.fermer', tiroir) : null);
        if (cible) cible.focus({ preventScroll: true });
    }

    function ajouterAuPanier() {
        if (page.nom !== 'article') return;
        if (!page.taille) {
            /* téléphone : les tailles montent dans une feuille, et celle qui est touchée met l'article au panier */
            if (ETROIT.matches && $('.taille:not([disabled])', main)) {
                ouvrirTiroir('pointure');
                return;
            }
            $('#erreur-taille').hidden = false;
            const premiere = $('.taille:not([disabled])', main);
            if (premiere) premiere.focus();
            return;
        }
        if (MAGENTO) {
            ajouterMagento();
            return;
        }
        const ligne = panier.find((l) => l.s === page.ref && l.c === page.couleur && l.t === page.taille);
        if (ligne) ligne.q = Math.min(9, ligne.q + 1);
        else panier.push({ s: page.ref, c: page.couleur, t: page.taille, q: 1 });
        enregistrerPanier();
        ouvrirTiroir('panier');
    }

    function changerQuantite(i, pas) {
        const l = panier[i];
        if (!l) return;
        if (MAGENTO) {
            quantiteMagento(i, l.q + pas, `[data-quantite="${pas}"][data-ligne="${i}"]:not([disabled])`);
            return;
        }
        l.q += pas;
        if (l.q <= 0) panier.splice(i, 1);
        else l.q = Math.min(9, l.q);
        apresPanier(`[data-quantite="${pas}"][data-ligne="${i}"]:not([disabled])`);
    }

    /* ---------- Panier de Magento (seulement quand Magento sert le site) ----------
       Le panier affiché est celui de la session Magento. Chaque geste part vers ses adresses habituelles
       (checkout/cart/add, checkout/sidebar/updateItemQty, checkout/sidebar/removeItem), puis le panier est relu
       (customer/section/load) : ce que la cliente voit est toujours ce que Magento a retenu. */
    let pont = null;                      // identifiants de Magento : attributs, options de couleur et de taille, produits
    let synchro = Promise.resolve();      // dernière lecture du panier, pour attendre qu'elle soit finie

    function cleFormulaire() {
        const lue = document.cookie.match(/(?:^|;\s*)form_key=([^;]+)/);
        if (lue) return decodeURIComponent(lue[1]);
        const signes = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
        const cle = [...crypto.getRandomValues(new Uint8Array(16))].map((n) => signes[n % signes.length]).join('');
        document.cookie = `form_key=${cle}; path=/; SameSite=Lax${location.protocol === 'https:' ? '; Secure' : ''}`;
        return cle;
    }

    async function lirePont() {
        if (!pont) {
            const r = await fetch(MAGENTO.pont, { headers: { Accept: 'application/json' } });
            if (!r.ok) throw new Error(`pont : ${r.status}`);
            const lu = await r.json();
            lu.refs = new Map(Object.entries(lu.produits).map(([ref, p]) => [String(p[0]), ref]));
            lu.libelles = {};                                   // identifiant d'option -> libellé, par attribut
            for (const [code, options] of Object.entries(lu.options)) {
                lu.libelles[code] = new Map(Object.entries(options).map(([libelle, id]) => [String(id), libelle]));
            }
            pont = lu;
        }
        return pont;
    }

    async function envoyerMagento(chemin, champs) {
        const r = await fetch(MAGENTO.base + chemin, {
            method: 'POST',
            body: new URLSearchParams({ ...champs, form_key: cleFormulaire() }),
            headers: { 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json' },
        });
        if (!r.ok) throw new Error(`${chemin} : ${r.status}`);
        return r.json().catch(() => ({}));
    }

    async function lireSections(noms) {
        const r = await fetch(`${MAGENTO.base}customer/section/load/?sections=${noms}&force_new_section_timestamp=true&_=${Date.now()}`, {
            headers: { 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json' },
        });
        if (!r.ok) throw new Error(`sections : ${r.status}`);
        return r.json();
    }

    /* Messages laissés par Magento (stock insuffisant, adresse déjà inscrite…). Il les range dans un témoin
       quand il redirige, dans la session sinon : les deux sont lus, donc vidés, à chaque lecture. Sans cela ils
       s'afficheraient plus tard, sur la page de commande. */
    let avis = [];

    function noterAvis(sections) {
        const lus = [];
        try {
            const temoin = document.cookie.match(/(?:^|;\s*)mage-messages=([^;]*)/);
            if (temoin && temoin[1]) {
                lus.push(...JSON.parse(decodeURIComponent(temoin[1].replace(/\+/g, ' '))));
                document.cookie = 'mage-messages=; path=/; max-age=0; SameSite=Strict';
            }
        } catch { /* témoin illisible : rien à montrer */ }
        avis = [...lus, ...((sections.messages || {}).messages || [])].filter(Boolean);
    }

    /* Premier message du genre demandé (« error »…), en texte seul. */
    function avisMagento(genre) {
        const m = avis.find((x) => !genre || x.type === genre);
        return m ? (new DOMParser().parseFromString(String(m.text), 'text/html').body.textContent || '').trim() : '';
    }

    async function lirePanierMagento() {
        const sections = await lireSections('cart,messages');
        noterAvis(sections);
        const articles = (sections.cart && sections.cart.items) || [];
        if (!articles.length) return [];                        // panier vide : le pont n'est pas demandé
        const p = await lirePont();
        const lignes = [];
        for (const article of articles) {
            const ref = p.refs.get(String(article.product_id));
            const a = ref && parRef.get(ref);
            if (!a) continue;                                   // article que le site ne montre pas
            /* choix de la cliente : reconnu par les identifiants de Magento, à défaut par le libellé affiché */
            const choix = (code, nom) => {
                const options = article.options || [];
                const parId = options.find((x) => String(x.option_id) === String(p.attributs[code]));
                if (parId && p.libelles[code] && p.libelles[code].has(String(parId.option_value))) {
                    return p.libelles[code].get(String(parId.option_value));
                }
                const parNom = options.find((x) => sansAccent(x.label) === nom);
                return parNom ? String(parNom.value).trim().toLowerCase() : '';
            };
            let c = 0;
            const couleur = choix('color', 'couleur');
            if (couleur && a.c.length > 1) {
                const f = await chargerFiche(ref);
                c = Math.max(0, f.couleurs.findIndex((x) => String(x.officiel).trim().toLowerCase() === couleur));
            }
            lignes.push({
                s: ref, c, t: choix('size', 'taille').toUpperCase() || 'TU', q: Math.max(1, Math.round(Number(article.qty) || 1)),
                id: String(article.item_id), p: Number(article.product_price_value) || 0,
            });
        }
        /* Magento donne le dernier article en premier : ici l'ordre d'ajout, comme sur le site local */
        return lignes.sort((x, y) => Number(x.id) - Number(y.id));
    }

    function synchroniserPanier(retour, sansFoyer = false) {
        synchro = synchro.then(lirePanierMagento).then((lignes) => {
            panier = lignes;
            apresPanier(retour, sansFoyer);
        }).catch((erreur) => console.error(erreur));
        return synchro;
    }

    async function ajouterMagento(o = page) {
        const { ref, couleur: ci, taille, f } = o;
        const depuisFiche = o === page;                 // depuis une carte, le bouton de la fiche ouverte ne bouge pas
        if (depuisFiche) for (const b of $$('[data-ajouter]', main)) b.disabled = true;
        try {
            const p = await lirePont();
            const produit = p.produits[ref];
            if (!produit) throw new Error(`article absent de Magento : ${ref}`);
            const champs = { product: produit[0], qty: 1 };
            for (const code of produit[1]) {                    // attributs à choisir : couleur, taille, ou aucun
                const valeur = String(code === 'color' ? f.couleurs[ci].officiel : taille).trim().toLowerCase();
                const choix = (p.options[code] || {})[valeur];
                if (!choix) throw new Error(`option inconnue de Magento : ${code} = ${valeur}`);
                champs[`super_attribute[${p.attributs[code]}]`] = choix;
            }
            const avant = nbPieces();
            await envoyerMagento('checkout/cart/add/', champs);
            await synchroniserPanier(null, true);
            if (nbPieces() > avant) ouvrirTiroir('panier');
            else annoncer(avisMagento('error') || "Cet article n'a pas pu être ajouté au panier");
        } catch (erreur) {
            console.error(erreur);
            annoncer("Cet article n'a pas pu être ajouté au panier");
        }
        if (depuisFiche && page.nom === 'article' && page.ref === ref) for (const b of $$('[data-ajouter]', main)) b.disabled = false;
    }

    async function quantiteMagento(i, quantite, retour) {
        const l = panier[i];
        if (!l) return;
        try {
            const r = quantite <= 0
                ? await envoyerMagento('checkout/sidebar/removeItem/', { item_id: l.id })
                : await envoyerMagento('checkout/sidebar/updateItemQty/', { item_id: l.id, item_qty: Math.min(9, quantite) });
            if (r && r.success === false) annoncer(String(r.error_message || "Le panier n'a pas pu être mis à jour"));
        } catch (erreur) {
            console.error(erreur);
            annoncer("Le panier n'a pas pu être mis à jour");
        }
        await synchroniserPanier(retour);
    }

    async function abonnerMagento(f) {
        const adresse = String(new FormData(f).get('email') || '').trim();
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(adresse)) {
            annoncer('Indiquez une adresse e-mail valide');
            return;
        }
        try {
            await fetch(MAGENTO.lettre, { method: 'POST', body: new URLSearchParams({ email: adresse, form_key: cleFormulaire() }) });
            noterAvis(await lireSections('messages'));
            const refus = avisMagento('error');
            if (!refus) f.reset();
            annoncer(refus || 'Merci, votre inscription est enregistrée');
        } catch (erreur) {
            console.error(erreur);
            annoncer("L'inscription n'a pas pu être enregistrée");
        }
    }

    /* ---------- Aide, guide des tailles, livraison ---------- */
    /* Guide des tailles : mesures et lettres de Marwa, tableau de ses fiches articles (SIZE.png, mai 2023), qui
       corrige l'image d'avril 2022 de son ancien guide des tailles. Une lettre est la même sur le
       dessin, dans le tableau et dans son conseil ; un repère touché s'éclaire partout. */
    const MESURES = {
        A: ['Tour de taille', "Mesurez à l'endroit le plus fin de la taille, sans serrer."],
        B: ['Tour de poitrine', "Mesurez horizontalement, à l'endroit le plus fort de la poitrine."],
        C: ['Tour de bassin', "Mesurez à l'endroit le plus fort du bassin, pieds joints."],
        D: ['Longueur côté', "Mesurez de la taille jusqu'à la cheville, le long de la jambe."],
    };
    // taille, équivalences, puis A, B, C et D en centimètres
    const TAILLES_MARWA = [
        ['XS', '30/32', 65, 80, 93, 103],
        ['S', '34/36', 70, 86, 98, 104],
        ['M', '38/40', 75, 92, 103, 105],
        ['L', '42/44', 80, 98, 108, 106],
        ['XL', '46/48', 85, 104, 113, 107],
        ['XXL', '50/52', 90, 110, 118, 108],
    ];
    const reperes = (lettres) => lettres.map((l) => [l, ...MESURES[l]]);
    const colonnes = (lettres) => TAILLES_MARWA.map(([t, eq, ...v]) => [t, eq, ...lettres.map((l) => v['ABCD'.indexOf(l)])]);
    // Marwa n'a pas encore de guide des pointures (ses fiches chaussures montraient le tableau des vêtements) : longueur du pied
    // tirée de la pointure de Paris, pointure = (longueur du pied + 1 cm) × 1,5
    const longueurPied = (p) => (p / 1.5 - 1).toFixed(1).replace(/\.0$/, '').replace('.', ',');
    const NOTE_CORPS = 'Mesures du corps, en centimètres ; elles peuvent varier légèrement selon le modèle.';
    const GUIDES = {
        hauts: { nom: 'Hauts et robes', tete: 'Taille', dessin: () => silhouette(['A', 'B', 'C']), reperes: reperes(['A', 'B', 'C']), rangs: colonnes(['A', 'B', 'C']), note: NOTE_CORPS },
        bas: { nom: 'Pantalons et jeans', tete: 'Taille', dessin: () => silhouette(['A', 'C', 'D']), reperes: reperes(['A', 'C', 'D']), rangs: colonnes(['A', 'C', 'D']), note: NOTE_CORPS },
        chaussures: {
            nom: 'Chaussures', tete: 'Pointure', dessin: () => PIED,
            reperes: [['A', 'Longueur du pied', "Posez le pied à plat sur une feuille, le talon contre un mur. Marquez le bout de l'orteil le plus long, puis mesurez depuis le mur."]],
            rangs: [35, 36, 37, 38, 39, 40, 41, 42].map((p) => [String(p), '', longueurPied(p)]),
            note: 'Longueur du pied, en centimètres. Entre deux pointures, prenez la plus grande.',
        },
    };
    // dessins faits pour ce site, dans ses couleurs : peau blanche, justaucorps gris du trait, traits noirs
    const SILHOUETTE_CORPS = '<path class="peau" d="M94 57C94 63 93.5 69 92.5 73C91 77 85 80 78 81.5C72 82.5 67 84 65 88C63.5 92 66.5 100 71 105C71 112 70 116 71 122C72 129 73 133 74 138C76 146 78 154 77 160C76 168 75 174 73 182C70 190 68 198 69 206C70 224 72.5 248 75 272C76.5 286 77 296 76.5 306C76 318 76.5 330 77.5 342C79.5 366 83 394 84.5 414C85 420 84 426 84 432C84 439 86.5 446 90.5 447C94 448 95 443 94.5 436C94.5 428 94 420 94 414C93 396 92 370 92.5 348C93 334 92 318 92.5 306C93.5 286 96 262 97.5 244C98 238 99 235 100 234C101 235 102 238 102.5 244C104 262 106.5 286 107.5 306C108 318 107 334 107.5 348C108 370 107 396 106 414C106 420 105.5 428 105.5 436C105 443 106 448 109.5 447C113.5 446 116 439 116 432C116 426 115 420 115.5 414C117 394 120.5 366 122.5 342C123.5 330 124 318 123.5 306C123 296 123.5 286 125 272C127.5 248 130 224 131 206C132 198 130 190 127 182C125 174 124 168 123 160C122 154 124 146 126 138C127 133 128 129 129 122C130 116 129 112 129 105C133.5 100 136.5 92 135 88C133 84 128 82.5 122 81.5C115 80 109 77 107.5 73C106.5 69 106 63 106 57Z"/><path class="tissu" d="M84 83C84 92 76 98 72 104C71 112 70 116 71 122C72 129 73 133 74 138C76 146 78 154 77 160C76 168 75 174 73 182C71 188 70 194 70 200C80 214 90 227 97 234L103 234C110 227 120 214 130 200C130 194 129 188 127 182C125 174 124 168 123 160C122 154 124 146 126 138C127 133 128 129 129 122C130 116 129 112 128 104C124 98 116 92 116 83C112 100 104 108 100 108C96 108 88 100 84 83Z"/>';
    const SILHOUETTE_DESSUS = '<path class="peau" d="M67 85C61 88 58.5 97 58.5 108C58.5 124 57 140 56 156C55 170 55.5 186 57 204C58 214 58.5 220 58.5 226C57.5 234 58 243 61 249C63.5 252 66 250 66 245C66.5 239 65.5 231 64.5 225C64 214 63.5 202 63 190C62.5 176 62.5 166 63.5 156C64.5 144 67 128 69.5 116C70.5 111 71 107 71 104C71 96 70 88 67 85Z"/><path class="peau" d="M133 85C139 88 141.5 97 141.5 108C141.5 124 143 140 144 156C145 170 144.5 186 143 204C142 214 141.5 220 141.5 226C142.5 234 142 243 139 249C136.5 252 134 250 134 245C133.5 239 134.5 231 135.5 225C136 214 136.5 202 137 190C137.5 176 137.5 166 136.5 156C135.5 144 133 128 130.5 116C129.5 111 129 107 129 104C129 96 130 88 133 85Z"/><g class="peau"><ellipse cx="100" cy="42" rx="13" ry="17.5"/></g><path class="cheveux" d="M87 44C86.5 28 94 23.5 100 23.5C106 23.5 113.5 28 113 44C111 34 106 29.5 100 29.5C94 29.5 89 34 87 44Z"/><circle class="cheveux" cx="100" cy="18.5" r="6.5"/>';
    // par lettre : tracé de la mesure, place de sa marque, et ses bornes s'il en a
    const LIGNES = {
        A: ['M77 160C88 166 112 166 123 160', 100, 164.5],
        B: ['M71 122C84 129 116 129 129 122', 100, 127.3],
        C: ['M69 206C84 214 116 214 131 206', 100, 212],
        D: ['M80 162C77 190 75 220 78 250C81 290 82 340 88 414', 78, 250, 'M83 414H93'],
    };
    const PIED = '<svg class="gt-dessin gt-pied" viewBox="2 30 106 250" role="img" aria-label="Pied posé à plat, talon contre un mur : où prendre la mesure"><path class="hachures" d="M14 270l-6 8M26 270l-6 8M38 270l-6 8M50 270l-6 8M62 270l-6 8M74 270l-6 8M86 270l-6 8M98 270l-6 8M110 270l-6 8"/><path class="mur" d="M4 269.5H106"/><path class="peau" d="M60 268C47 268 40 258 40 244C40 228 44 212 44 196C44 178 38 160 32 140C27 122 22 104 23 88C22 70 24 50 30 43C33 39 40 38 44 42C48 46 49 55 48 64C49 56 51 48 56 47.5C61 47 63 54 63.5 66C64 59 66 54 70.5 54C75 54 77 60 77 70C77.5 65 79.5 61 83 61C87 61 89 67 88.5 76C89 73 91 70.5 94 71C98.5 71.5 100.5 79 99.5 92C98 118 92 150 88 176C85 200 84 222 82 240C80 258 72 268 60 268Z"/><g data-mesure="A"><path class="gt-borne" d="M9 39H35"/><path class="gt-ligne" d="M14 39V268"/></g><g class="gt-marque" data-mesure="A"><circle cx="14" cy="153.5" r="8.5"/><text x="14" y="157.1">A</text></g></svg>';
    const LIVRAISON = "<p>Livraison offerte à partir de 500 DHS d'achat.</p><p>Votre commande est préparée puis confiée au transporteur ; vous êtes contacté(e) avant la livraison.</p>";
    const RETOURS = '<p>Un article ne vous convient pas ? Contactez le service client pour organiser un échange ou un retour.</p>';
    const CONTACT = '<p>Service client : <a href="tel:+212660745631">+212 660745631</a></p>';
    const A_REPRENDRE = '<p>Ce texte est celui du site de base ; il sera repris tel quel dans cette version.</p>';

    function silhouette(lettres) {
        const lignes = lettres.map((l) => `<g data-mesure="${l}"><path class="gt-ligne" d="${LIGNES[l][0]}"/>${LIGNES[l][3] ? `<path class="gt-borne" d="${LIGNES[l][3]}"/>` : ''}</g>`).join('');
        const marques = lettres.map((l) => {
            const [, x, y] = LIGNES[l];
            return `<g class="gt-marque" data-mesure="${l}"><circle cx="${x}" cy="${y}" r="8.5"/><text x="${x}" y="${(y + 3.6).toFixed(1)}">${l}</text></g>`;
        }).join('');
        return `<svg class="gt-dessin gt-silhouette" viewBox="46 8 108 446" role="img" aria-label="Silhouette : où prendre les mesures">${SILHOUETTE_CORPS}${lignes}${SILHOUETTE_DESSUS}${marques}</svg>`;
    }

    // la taille choisie sur la fiche est marquée, aussi par son équivalence (un jean en 38 : la ligne M 38/40)
    const estChoisie = (r, t) => !!t && (r[0] === t || r[1].split('/').includes(t));

    function tableauGuide(g, choisie) {
        const tete = `<tr><th scope="col">${g.tete}</th>${g.reperes.map(([l, nom]) => `<th scope="col" data-mesure="${l}"><button type="button" data-repere="${l}"><span class="gt-lettre">${l}</span><span>${nom}</span></button></th>`).join('')}</tr>`;
        const rangs = g.rangs.map((r) => `<tr${estChoisie(r, choisie) ? ' class="choisie" aria-current="true"' : ''}><th scope="row">${r[0]}${r[1] ? `<small>${r[1]}</small>` : ''}</th>${r.slice(2).map((v, k) => `<td data-mesure="${g.reperes[k][0]}">${v}</td>`).join('')}</tr>`).join('');
        return `<table class="mesures gt-table" data-colonnes="${g.reperes.length + 1}"><thead>${tete}</thead><tbody>${rangs}</tbody></table>`;
    }

    function cadreGuide(id, visible, choisie) {
        const g = GUIDES[id];
        return `<div class="gt-cadre" role="tabpanel" id="gt-${id}" aria-labelledby="gt-onglet-${id}"${visible ? '' : ' hidden'}>
<figure class="gt-figure">${g.dessin()}</figure>
${tableauGuide(g, choisie)}
<p class="gt-note">${g.note}</p>
<div class="gt-conseils"><h3>Comment prendre ${g.reperes.length > 1 ? 'vos mesures' : 'la mesure'}</h3><ol class="gt-reperes">${g.reperes.map(([l, nom, conseil]) => `<li data-mesure="${l}"><button type="button" data-repere="${l}" aria-pressed="false"><span class="gt-lettre">${l}</span><span><strong>${nom}</strong> ${conseil}</span></button></li>`).join('')}</ol></div>
</div>`;
    }

    // un onglet par type d'article ; la taille choisie n'est marquée que dans le tableau de l'article
    function guideTailles(genre) {
        const actif = GUIDES[genre] ? genre : 'hauts';
        const choisie = page.nom === 'article' ? page.taille : null;
        const ids = Object.keys(GUIDES);
        return `<div class="guide-tailles">
<div class="gt-onglets" role="tablist" aria-label="Type d'article">${ids.map((id) => `<button type="button" role="tab" id="gt-onglet-${id}" aria-controls="gt-${id}" aria-selected="${id === actif}" data-guide="${id}">${GUIDES[id].nom}</button>`).join('')}</div>
${ids.map((id) => cadreGuide(id, id === actif, id === genre ? choisie : null)).join('\n')}
</div>`;
    }

    // un repère touché (lettre du tableau ou conseil) éclaire sa ligne sur le dessin, sa colonne et son conseil
    function montrerRepere(lettre, cadre) {
        const l = cadre.dataset.repere === lettre ? '' : lettre;
        cadre.dataset.repere = l;
        cadre.classList.toggle('eclaire', !!l);
        for (const x of $$('[data-mesure]', cadre)) x.classList.toggle('actif', x.dataset.mesure === l);
        for (const b of $$('.gt-reperes [data-repere]', cadre)) b.setAttribute('aria-pressed', String(b.dataset.repere === l));
    }

    function changerGuide(el) {
        const guide = el.closest('.guide-tailles');
        if (!guide) return;
        for (const o of $$('[data-guide]', guide)) {
            o.setAttribute('aria-selected', String(o === el));
            $(`#${o.getAttribute('aria-controls')}`, guide).hidden = o !== el;
        }
    }

    function pageAide(section) {
        const sections = [
            ['livraisons', 'Livraisons', LIVRAISON],
            ['retours', 'Retours', RETOURS],
            ['guide-des-tailles', 'Guide des tailles', guideTailles('tout')],
            ['faq', 'FAQ', A_REPRENDRE],
            ['contact', 'Contact', CONTACT],
            ['cgv', 'CGV', A_REPRENDRE],
            ['confidentialite', 'Politique de confidentialité', A_REPRENDRE],
            ['mentions-legales', 'Mentions légales', A_REPRENDRE],
        ];
        page = { nom: 'aide', ancre: sections.some((s) => s[0] === section) ? `aide-${section}` : null };
        main.innerHTML = `<div class="page"><div class="etroit">
<h1 class="titre-page">Aide &amp; services</h1>
${sections.map(([id, titre, corps]) => `<section class="rubrique" id="aide-${id}"><h2>${titre}</h2><div class="texte">${corps}</div></section>`).join('')}
</div></div>`;
        return 'Aide';
    }

    function pageIntrouvable(message = "Cette page n'existe pas.") {
        page = { nom: 'introuvable' };
        main.innerHTML = `<div class="page centre"><h1 class="titre-page">Page introuvable</h1><p class="vide">${esc(message)}</p><p><a class="lien" href="#/">Retour à l'accueil</a></p></div>`;
        return 'Page introuvable';
    }

    /* ---------- Tiroirs ---------- */
    function corpsMenu() {
        const apercu = (id) => {
            const a = id === 'tout' ? cat.articles[0] : (cat.articles.find((x) => x.k === id) || cat.articles.find((x) => x.f.includes(id)));
            return a ? a.c[0].i : '';
        };
        const lien = (id, nom) => `<a href="#/boutique/${fichier(id)}" data-apercu="${esc(apercu(id))}" data-nom="${esc(nom)}">${esc(nom)}</a>`;
        const liens = (groupe) => cat.familles.filter((f) => f.groupe === groupe && f.n > 0).map((f) => `<li>${lien(f.id, f.nom)}</li>`).join('');
        const premiere = apercu('nouveautes');
        return `<div class="menu-plan">
<div class="menu-liste">
<button type="button" class="menu-cabine" data-vto-open="fitting-room">${icone('cabine')}<span><b>Cabine d'essayage</b><small>Essayez en direct, avec votre caméra</small></span><b class="nombre-cabine" data-vto-count${nbCabine() ? '' : ' hidden'}>${nbCabine()}</b>${icone('fleche')}</button>
<nav aria-label="Rayons"><ul class="menu">
<li>${lien('nouveautes', 'Nouveautés')}</li>
<li><span>Vêtements</span><ul class="deux">${liens('Vêtements')}</ul></li>
<li><span>Accessoires</span><ul>${liens('Accessoires')}</ul></li>
<li>${lien('soldes', 'Soldes')}</li>
<li>${lien('tout', 'Toute la collection')}</li>
</ul></nav>
<ul class="menu-bas"><li><button type="button" data-tiroir="recherche">Rechercher</button></li><li><a href="#/favoris">Favoris${favoris.size ? ` (${favoris.size})` : ''}</a></li><li><a href="#/panier">Panier (${nbPieces()})</a></li><li><a href="#/aide">Aide</a></li><li><a href="tel:+212660745631">+212 660745631</a></li></ul>
</div>
<a class="menu-photo" id="menu-photo" href="#/boutique/nouveautes" tabindex="-1" aria-hidden="true">${premiere ? `<img src="${photo(premiere, 'g')}" alt="">` : ''}<span>Nouveautés</span></a>
</div>`;
    }

    // au survol d'un rayon du menu, la photo du rayon prend la place de la précédente
    function apercuMenu(lien) {
        const cadre = $('#menu-photo');
        if (!cadre || !lien.dataset.apercu || cadre.dataset.montre === lien.dataset.apercu) return;
        cadre.dataset.montre = lien.dataset.apercu;
        cadre.setAttribute('href', lien.getAttribute('href'));
        $('span', cadre).textContent = lien.dataset.nom;
        const img = new Image();
        img.alt = '';
        img.addEventListener('load', () => {
            if (cadre.dataset.montre !== lien.dataset.apercu) return;
            for (const vieille of $$('img', cadre)) vieille.classList.add('sort');
            cadre.prepend(img);
            setTimeout(() => { for (const vieille of $$('img.sort', cadre)) vieille.remove(); }, 600);
        }, { once: true });
        img.src = photo(lien.dataset.apercu, 'g');
    }

    // dans la recherche, la souris (ou le clavier) sur une idée ou une suggestion montre ses articles à côté, sans rien taper
    let attenteApercu = 0;
    function apercuRecherche(bouton) {
        const zone = $('#resultats .apercus');
        const q = bouton.dataset.chercher;
        if (!zone || !q || zone.dataset.montre === q) return;
        clearTimeout(attenteApercu);
        attenteApercu = setTimeout(() => {
            if (!bouton.isConnected) return;
            const r = chercher(q, true);
            const vus = new Set();
            const uniques = r.articles.filter((a) => !vus.has(a.s) && vus.add(a.s));
            const n = uniques.length;
            if (!n) return;
            zone.dataset.montre = q;
            for (const b of $$('#resultats .pistes .vu')) b.classList.remove('vu');
            bouton.classList.add('vu');
            zone.classList.add('survol');
            zone.innerHTML = `<h3>${esc(q.charAt(0).toUpperCase() + q.slice(1))} · ${pluriel(n, 'article')}</h3><div class="mini-grille">${uniques.slice(0, 8).map((a) => vignette(a, r.couleurs.get(a.s) || 0)).join('')}</div>
<div class="actions"><a class="bouton clair" href="#/recherche/${fichier(q)}">${n > 1 ? `Voir les ${n} résultats` : 'Voir le résultat'}</a></div>`;
        }, 140);
    }

    function surSurvol(e) {
        const t = e.target instanceof Element ? e.target : null;
        if (!t) return;
        const lien = t.closest('[data-apercu]');
        if (lien) {
            apercuMenu(lien);
            return;
        }
        const piste = t.closest('#resultats .pistes [data-chercher]');
        if (piste) {
            apercuRecherche(piste);
            return;
        }
        const c = t.closest('.carte');
        if (!c) return;
        if (e.type === 'pointerover' && e.pointerType === 'mouse') secondePhoto($('.cadre', c));
        preparerTailles(c);                            // souris ou clavier ; rien là où les tailles ne s'affichent pas
    }

    /* Téléphone : « Ajouter au panier » sans taille choisie fait monter les tailles */
    function corpsTailles() {
        if (page.nom !== 'article') return '';
        const c = page.f.couleurs[page.couleur];
        return `<div class="tailles-feuille" role="group" aria-label="Taille">${page.f.tailles.map((t) => `<button type="button" class="taille" data-taille-ajout="${esc(t)}"${c.tailles[t] ? '' : ` disabled aria-label="${esc(t)}, épuisé"`}>${esc(t)}</button>`).join('')}</div>
${page.guide ? '<p class="suite-feuille"><button type="button" class="lien" data-panneau="tailles">Guide des tailles</button></p>' : ''}`;
    }

    const TIROIRS = {
        menu: { classe: 'gauche', titre: () => 'Menu', corps: corpsMenu },
        filtres: { classe: '', titre: () => 'Filtres', corps: corpsFiltres },
        recherche: { classe: 'haut', titre: () => 'Rechercher', corps: corpsRecherche },
        panier: { classe: 'ample', titre: titrePanier, corps: corpsPanier },
        tailles: { classe: 'panneau', titre: () => 'Guide des tailles', corps: () => `<div class="texte">${guideTailles(page.guide)}</div>` },
        livraison: { classe: 'panneau', titre: () => 'Détails de livraison', corps: () => `<div class="texte">${LIVRAISON}<h3>Échanges et retours</h3>${RETOURS}<p><a href="#/aide/contact">Contacter le service client</a></p></div>` },
        pointure: { classe: 'feuille', titre: () => 'Choisissez votre taille', corps: corpsTailles },
    };

    function ouvrirTiroir(genre) {
        const t = TIROIRS[genre];
        if (!t || !cat) return;
        if (genre === 'filtres' && page.nom !== 'boutique') return;
        if (genre === 'pointure' && page.nom !== 'article') return;
        if (tiroir.open) tiroir.close();
        tiroir.className = t.classe;
        tiroir.dataset.genre = genre;
        $('#tiroir-titre').textContent = t.titre();
        $('#tiroir-corps').innerHTML = t.corps();
        tiroir.showModal();
        tiroir.scrollTop = 0;
    }

    function fermerTout() {
        if (tiroir.open) tiroir.close();
        if (loupe.open) loupe.close();
    }

    /* ---------- Adresses ---------- */
    function lireAdresse() {
        return location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map((m) => {
            try {
                return decodeURIComponent(m);
            } catch {
                return m;
            }
        });
    }

    async function router() {
        tour += 1;
        const jeton = tour;
        const actuel = () => jeton === tour;
        const viaLien = parLien;
        parLien = false;
        fermerTout();
        const [nom = '', a = '', b = ''] = lireAdresse();
        const memo = viaLien ? null : positions.get(cleAdresse()) || null;
        liste = null;
        for (const o of [vueCabine, vueAjout]) if (o) o.disconnect();
        vueCabine = null;
        vueAjout = null;
        document.documentElement.classList.remove('cabine-en-vue');
        let titre = '';
        try {
            if (nom === '') titre = pageAccueil();
            else if (nom === 'boutique') titre = pageBoutique(a || 'tout', memo);
            else if (nom === 'article') titre = await pageArticle(a, b, actuel);
            else if (nom === 'panier') titre = pagePanier();
            else if (nom === 'commande') titre = await pageCommande();
            else if (nom === 'favoris') titre = pageFavoris(memo);
            else if (nom === 'recherche') titre = pageRecherche(a, memo);
            else if (nom === 'aide') titre = pageAide(a);
            else titre = pageIntrouvable();
        } catch (erreur) {
            console.error(erreur);
            if (!actuel()) return;
            titre = pageIntrouvable("Cette page n'a pas pu être affichée.");
        }
        if (!actuel()) return;
        main.classList.remove('entre');
        void main.offsetWidth;
        main.classList.add('entre');
        const accueil = page.nom === 'accueil';
        document.title = accueil ? 'marwa · Nouvelle collection' : `${titre} · marwa`;
        document.documentElement.classList.toggle('accueil', accueil);
        document.body.classList.toggle('interieur', !accueil);
        const cible = !memo && page.ancre ? document.getElementById(page.ancre) : null;
        if (cible) cible.scrollIntoView({ behavior: 'instant', block: 'start' });
        else scrollTo({ top: memo ? memo.y : 0, behavior: 'instant' });
        repli = false;
        dernierY = Math.max(0, scrollY);
        /* fiche et commande : la pastille flottante de la cabine (grand écran) laisse la place à la page */
        document.body.classList.toggle('sans-bulle', page.nom === 'article' || page.nom === 'commande');
        etatBarre();
        if (viaLien) main.focus({ preventScroll: true });
    }

    /* ---------- Écouteurs ---------- */
    function surClic(e) {
        const t = e.target;
        if (!(t instanceof Element)) return;
        if (t === tiroir) {
            const r = tiroir.getBoundingClientRect();
            if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) tiroir.close();
            return;
        }
        if (t.matches('#loupe img')) {
            t.classList.toggle('agrandie');
            return;
        }
        const el = t.closest('a, button');
        if (!el) return;
        if (el.matches('a') && el.closest('#resultats')) memoriser($('#q') ? $('#q').value : '');
        if (el.matches('a')) {
            if (el.classList.contains('evitement')) {
                e.preventDefault();
                main.focus();
                return;
            }
            const href = el.getAttribute('href') || '';
            if (!href.startsWith('#/') || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
            if (href === cleAdresse()) {
                e.preventDefault();
                fermerTout();
                scrollTo({ top: 0, behavior: doux() });
            } else {
                parLien = true;
            }
            return;
        }
        const d = el.dataset;
        if ('chercher' in d) allerRecherche(d.chercher);
        else if (el.id === 'oublier') {
            recentes = [];
            memoire.ecrire('marwa-v2-recherches', recentes);
            majResultats();
        } else if (el.id === 'q-vider') {
            $('#q').value = '';
            $('#q').focus();
            majResultats();
        } else if ('tiroir' in d) ouvrirTiroir(d.tiroir);
        else if ('panneau' in d) ouvrirTiroir(d.panneau);
        else if ('repere' in d) {
            const cadre = el.closest('.gt-cadre');
            if (cadre) montrerRepere(d.repere, cadre);
        } else if ('guide' in d) changerGuide(el);
        else if ('fermer' in d) tiroir.close();
        else if ('fermerLoupe' in d) loupe.close();
        else if ('loupe' in d) tournerLoupe(Number(d.loupe));
        else if ('favori' in d) basculerFavori(d.favori);
        else if ('tailleCarte' in d) ajouterDepuisCarte(el);
        else if ('nuance' in d) changerNuance(el);
        else if ('vue' in d) changerVue(d.vue);
        else if ('oter' in d) oterFiltre(d.oter, d.valeur);
        else if ('photo' in d) ouvrirLoupe(Number(d.photo));
        else if ('vignette' in d) allerPhoto(Number(d.vignette));
        else if ('couleur' in d) changerCouleur(Number(d.couleur));
        else if ('taille' in d) choisirTaille(d.taille);
        else if ('quantite' in d) changerQuantite(Number(d.ligne), Number(d.quantite));
        else if ('retirer' in d) {
            if (MAGENTO) quantiteMagento(Number(d.retirer), 0);
            else {
                panier.splice(Number(d.retirer), 1);
                apresPanier();
            }
        } else if ('descendre' in d) {
            /* l'écran suivant affiché (celui de la cabine reste caché tant qu'elle n'est pas chargée) */
            let suivante = el.closest('.scene').nextElementSibling;
            while (suivante && !suivante.getBoundingClientRect().height) suivante = suivante.nextElementSibling;
            if (suivante) suivante.scrollIntoView({ behavior: doux(), block: 'start' });
        } else if ('tailleAjout' in d) {
            if (page.nom !== 'article') return;
            if (page.taille !== d.tailleAjout) choisirTaille(d.tailleAjout);
            tiroir.close();
            ajouterAuPanier();
        } else if (el.id === 'suite') suite();
        else if ('ajouter' in d) ajouterAuPanier();
        else if (el.id === 'effacer-filtres') oterFiltre('tout');
    }

    function surEnvoi(e) {
        const f = e.target;
        if (!(f instanceof HTMLFormElement)) return;
        e.preventDefault();
        if (f.id === 'lettre' && MAGENTO) {
            abonnerMagento(f);
        } else if (f.id === 'lettre') {
            f.reset();
            annoncer("Démonstration : aucune adresse n'est enregistrée");
        } else if (f.id === 'recherche') {
            // champ vide : la recherche part sur l'idée affichée dans le champ
            allerRecherche($('#q').value.trim() || $('#q').dataset.indice);
        } else if (f.id === 'commande') {
            validerCommande();
        }
    }

    function surSaisie(e) {
        const t = e.target;
        if (!(t instanceof Element)) return;
        if (t.id === 'q') majResultats();
        else if (t.closest('#filtres')) lireFiltres();
    }

    function surChangement(e) {
        const t = e.target;
        if (t instanceof HTMLSelectElement && t.id === 'tri' && page.nom === 'boutique') {
            reglageDe(page.liste).tri = TRIS.some(([v]) => v === t.value) ? t.value : 'defaut';
            rafraichirListe();
        }
    }

    function surTouche(e) {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        const pas = e.key === 'ArrowRight' ? 1 : -1;
        if (loupe.open) {
            tournerLoupe(pas);
            return;
        }
        const rail = e.target instanceof Element ? e.target.closest('.rail') : null;
        if (rail && page.photos) {
            e.preventDefault();
            const i = Math.round(rail.scrollLeft / Math.max(1, rail.clientWidth)) + pas;
            allerPhoto(i);
            const bouton = $(`[data-photo="${Math.max(0, Math.min(page.photos.length - 1, i))}"]`, rail);
            if (bouton) bouton.focus({ preventScroll: true });
        }
    }

    let trame = false;
    function surDefilement() {
        if (trame) return;
        trame = true;
        requestAnimationFrame(() => {
            trame = false;
            if (!cat) return;
            /* téléphone : l'en-tête se range quand la page descend, et revient dès qu'elle remonte */
            const y = Math.max(0, scrollY);
            if (!ETROIT.matches || y < 80) repli = false;
            else if (y > dernierY + 6) repli = true;
            else if (y < dernierY - 6) repli = false;
            dernierY = y;
            etatBarre();
            positions.set(cleAdresse(), { y: scrollY, n: liste ? liste.affiches : 0 });
            remplir();
        });
    }

    /* ---------- Gestes : photos qui se balaient, feuilles ---------- */
    /* Les points d'une carte et les traits de la vedette suivent la photo affichée. Le défilement d'une liste ne
       remonte pas la page : il est écouté à la descente. */
    const glissent = new WeakSet();
    function surGlisse(e) {
        const el = e.target;
        if (!(el instanceof Element) || glissent.has(el)) return;
        const genre = ['defile', 'v-defile', 'loupe-bande'].find((c) => el.classList.contains(c));
        if (!genre) return;
        glissent.add(el);
        requestAnimationFrame(() => {
            glissent.delete(el);
            const i = Math.round(el.scrollLeft / Math.max(1, el.clientWidth));
            if (genre === 'v-defile') majTraits(el);
            else if (genre === 'loupe-bande') vueLoupe(i);
            else {
                const points = el.nextElementSibling;
                if (points) [...points.children].forEach((p, k) => p.classList.toggle('la', k === i));
            }
        });
    }

    /* À la souris, une liste qui se balaie au doigt se tire : photos d'une carte ou d'une fiche, rayons. Le clic qui
       termine le geste n'ouvre rien. */
    function glisserSouris() {
        let zone = null;
        let x0 = 0;
        let depart = 0;
        let aimantee = false;
        let tire = false;
        let vientDeTirer = false;
        document.addEventListener('pointerdown', (e) => {
            if (e.pointerType !== 'mouse' || e.button !== 0 || !(e.target instanceof Element)) return;
            const el = e.target.closest('[data-glisse]');
            if (!el || el.scrollWidth <= el.clientWidth + 1) return;
            zone = el;
            x0 = e.clientX;
            depart = el.scrollLeft;
            tire = false;
            aimantee = getComputedStyle(el).scrollSnapType.includes('mandatory');
        });
        document.addEventListener('pointermove', (e) => {
            if (!zone) return;
            const dx = e.clientX - x0;
            if (!tire && Math.abs(dx) < 6) return;
            if (!tire) {
                tire = true;
                zone.classList.add('tire');
            }
            zone.scrollLeft = depart - dx;
        });
        const fin = () => {
            if (!zone) return;
            const el = zone;
            zone = null;
            if (!tire) return;
            vientDeTirer = true;
            setTimeout(() => { vientDeTirer = false; }, 80);
            if (!aimantee) {
                el.classList.remove('tire');
                return;
            }
            /* une photo par écran : la liste finit sur la photo vers laquelle elle a été tirée */
            const l = Math.max(1, el.clientWidth);
            const dx = el.scrollLeft - depart;
            const vers = Math.round(depart / l) + (Math.abs(dx) > l * 0.12 ? Math.sign(dx) : 0);
            const derniere = Math.round((el.scrollWidth - l) / l);
            el.scrollTo({ left: Math.max(0, Math.min(derniere, vers)) * l, behavior: doux() });
            setTimeout(() => el.classList.remove('tire'), 420);
        };
        document.addEventListener('pointerup', fin);
        document.addEventListener('pointercancel', fin);
        document.addEventListener('click', (e) => {
            if (!vientDeTirer) return;
            vientDeTirer = false;
            e.preventDefault();
            e.stopImmediatePropagation();
        }, true);
        document.addEventListener('dragstart', (e) => {
            if (e.target instanceof Element && e.target.closest('[data-glisse]')) e.preventDefault();
        });
    }

    /* Téléphone : une feuille montée du bas se referme d'un balayage vers le bas, par sa poignée ou par son
       contenu quand il est déjà tout en haut */
    function gestesFeuille() {
        let y0 = null;
        let dy = 0;
        tiroir.addEventListener('touchstart', (e) => {
            y0 = null;
            if (!ETROIT.matches || tiroir.classList.contains('haut') || tiroir.classList.contains('gauche') || e.touches.length !== 1 || !(e.target instanceof Element)) return;
            const surPoignee = e.touches[0].clientY - tiroir.getBoundingClientRect().top < 56;
            if (!surPoignee && (tiroir.scrollTop > 0 || e.target.closest('input, select, textarea, [data-glisse]'))) return;
            y0 = e.touches[0].clientY;
            dy = 0;
        }, { passive: true });
        tiroir.addEventListener('touchmove', (e) => {
            if (y0 == null) return;
            dy = e.touches[0].clientY - y0;
            tiroir.style.transition = 'none';
            tiroir.style.transform = dy > 0 ? `translateY(${dy}px)` : '';
        }, { passive: true });
        const fin = () => {
            if (y0 == null) return;
            y0 = null;
            tiroir.style.transition = '';
            tiroir.style.transform = '';
            if (dy > 110) tiroir.close();
            dy = 0;
        };
        tiroir.addEventListener('touchend', fin);
        tiroir.addEventListener('touchcancel', fin);
    }

    /* ---------- Démarrage ---------- */
    async function demarrer() {
        try {
            const r = await fetch(`${DONNEES}donnees/catalogue.json`);
            if (!r.ok) throw new Error(`catalogue : ${r.status}`);
            cat = await r.json();
        } catch (erreur) {
            console.error(erreur);
            main.innerHTML = MAGENTO
                ? '<p class="attente">Le catalogue n\'a pas pu être chargé. Rechargez la page.</p>'
                : '<p class="attente">Le catalogue n\'a pas pu être chargé. Ouvrez le site par son serveur local (voir LISEZ-MOI.md), puis rechargez la page.</p>';
            return;
        }
        for (const f of cat.familles) parFamille.set(f.id, f);
        for (const a of cat.articles) {
            parRef.set(a.s, a);
        }
        preparerRecherche();
        const aimes = memoire.lire('marwa-v2-favoris', []);
        favoris = new Set(Array.isArray(aimes) ? aimes.filter((s) => parRef.has(s)) : []);
        panier = MAGENTO ? [] : lirePanier();
        /* le panier de Magento arrive pendant que la page se dessine ; un refus laissé par la commande est dit */
        if (MAGENTO) synchroniserPanier(null, true).then(() => { if (avisMagento('error')) annoncer(avisMagento('error')); });
        vue = memoire.lire('marwa-v2-vue', 'rythme') === 'petite' ? 'petite' : 'rythme';
        $('#annee').textContent = new Date().getFullYear();
        majCompteurs();

        if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
        tiroir.addEventListener('close', () => {
            if (!tiroir.open) $('#tiroir-corps').innerHTML = '';   // un tiroir fermé ne garde rien dans la page
        });
        document.addEventListener('click', surClic);
        document.addEventListener('submit', surEnvoi);
        poserCabine();
        defilementDoux();
        document.addEventListener('input', surSaisie);
        document.addEventListener('change', surChangement);
        document.addEventListener('keydown', surTouche);
        document.addEventListener('pointerover', surSurvol);
        document.addEventListener('focusin', surSurvol);
        document.addEventListener('error', reprendrePhoto, true);       // les erreurs d'image ne remontent pas : capture
        document.addEventListener('load', photoArrivee, true);
        document.addEventListener('scroll', surGlisse, { capture: true, passive: true });
        glisserSouris();
        gestesFeuille();
        /* du téléphone au grand écran (fenêtre redimensionnée, tablette tournée) : la page est redessinée pour sa taille */
        ETROIT.addEventListener('change', () => { if (cat) router(); });
        setInterval(tournerIndice, 2800);
        addEventListener('hashchange', router);
        /* retour depuis la commande de Magento sur une page gardée en mémoire : le panier a pu changer */
        if (MAGENTO) addEventListener('pageshow', (e) => { if (e.persisted) synchroniserPanier(null, true); });
        addEventListener('scroll', surDefilement, { passive: true });
        addEventListener('resize', surDefilement, { passive: true });
        await router();
        // l'en-tête prend son premier état sans fondu, puis retrouve ses transitions
        requestAnimationFrame(() => requestAnimationFrame(() => document.documentElement.classList.remove('demarrage')));
    }

    demarrer();
})();
