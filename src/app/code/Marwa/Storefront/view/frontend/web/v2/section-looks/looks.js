/*
 * Section « Les looks » de l'accueil (10/12/2026), posée dans le site : public/section-looks/, deux lignes dans
 * index.html (cette feuille et ce script, après ceux du site ; sous Magento, Model/Shell.php en donne les adresses).
 *
 * Une rangée de vidéos courtes en boucle, comme la rangée « Key items » de Stradivarius : chaque vidéo montre une
 * tenue faite de vrais articles du catalogue. Un clic ouvre « Le look » : ses pièces, avec photo, couleur, prix,
 * tailles, lien vers la fiche et, quand la cabine est prête, « Essayer ».
 *
 * Quand app.js a dessiné l'accueil, la section se pose après « La sélection ». Le tiroir est celui du site (#tiroir) :
 * à droite à l'ordinateur, il monte du bas au téléphone, et se ferme comme les autres (croix, Échap, clic à côté,
 * balayage vers le bas, changement de page). Noms, prix, soldes, tailles et photos viennent de donnees/catalogue.json.
 * Production : la section ne se montre que si looks.json porte "en_ligne": true (accord d'Achraf) ; sinon, seulement
 * sur un site d'essai (localhost).
 *
 * Mouvement : chaque vidéo boucle sans à-coup, à 60 images par seconde (outil section-looks/outils/encoder_look.py).
 * Un look sans vidéo, ou une vidéo qui ne peut pas partir, « respire » : sa photo avance et recule lentement, comme
 * les photos de l'accueil. À la souris, un bandeau monte sur la tuile survolée avec les photos des pièces du look
 * (chargées au premier survol) : chacune mène à son article ; « Voir le look complet », ou un clic ailleurs sur la
 * tuile, ouvre le tiroir du look. Pas de zoom sur une vidéo (elle tremblait). La rangée se tire à la souris (app.js).
 *
 * Poids de la page : chaque tuile montre d'abord une image d'attente (10 à 25 Ko), la première image de sa vidéo ; la
 * vidéo, sans son, ne se charge qu'à l'approche de l'écran (480p, 0,08 à 0,20 Mo, ou 720p, 0,22 à 0,46 Mo, mesuré
 * le 10/12, selon la taille réelle de la tuile), joue tant qu'elle est à l'écran et s'arrête ailleurs. Aucune vidéo ne part si
 * l'appareil demande moins de mouvement ou d'économiser les données ; un bouton met tout en pause (choix gardé).
 */
(() => {
    'use strict';

    const SCRIPT = document.currentScript;
    const ICI = new URL('.', SCRIPT ? SCRIPT.src : location.href).href;       // dossier de section-looks/
    const REGLAGES = (() => {                                               // réglages posés par Magento sur app.js
        try {
            const s = document.querySelector('script[data-magento]');
            return s ? JSON.parse(s.dataset.magento) : null;
        } catch {
            return null;
        }
    })();
    const DONNEES = REGLAGES ? REGLAGES.donnees : '';
    /* site d'essai : le PC (site local, site Magento d'essai) ; ailleurs, la section attend "en_ligne": true */
    const ESSAI = /^(localhost|127\.0\.0\.1|\[::1\])$|\.(localhost|test|local)$/.test(location.hostname);

    /* ---------- Outils (mêmes règles que app.js) ---------- */
    const ECHAPPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ECHAPPES[c]);
    const prix = (n) => `${Math.round(Number(n) || 0).toLocaleString('fr-FR')} DHS`;
    const pluriel = (n, mot) => `${n} ${mot}${n > 1 ? 's' : ''}`;
    const fichier = (nom) => encodeURIComponent(String(nom)).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
    const photo = (base, taille) => `${DONNEES}media/${taille}/${fichier(base)}.webp`;
    const lienArticle = (ref, couleur = 0) => `#/article/${fichier(ref)}${couleur > 0 ? `/${couleur}` : ''}`;
    const prixVente = (a) => (a.o && a.o < a.p ? a.o : a.p);
    const video = (id, taille) => `${ICI}videos/${id}-${taille}.mp4`;
    const affiche = (id, taille) => `${ICI}videos/${id}-affiche${taille === 480 ? '-480' : ''}.webp`;
    const ICONE_CABINE = '<svg aria-hidden="true"><use href="#i-cabine"/></svg>';
    const ICONE_PAUSE = '<svg class="lk-arret" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14M16 5v14"/></svg>'
        + '<svg class="lk-lire" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15l12-7.5z"/></svg>';

    const RACINE = document.documentElement;
    const moinsDeMouvement = matchMedia('(prefers-reduced-motion: reduce)');
    const economie = () => {
        const c = navigator.connection;
        return Boolean(c && (c.saveData || /(^|-)2g$/.test(c.effectiveType || '')));
    };
    const memoire = {
        lire: () => { try { return localStorage.getItem('marwa-looks-pause') === '1'; } catch { return false; } },
        ecrire: (v) => { try { localStorage.setItem('marwa-looks-pause', v ? '1' : '0'); } catch { /* navigation privée */ } },
    };

    let cat = null;
    let parRef = null;
    let looks = [];
    let enPause = memoire.lire();
    let videoTiroir = null;
    const sansVideo = () => moinsDeMouvement.matches || economie();
    const libellePause = () => (enPause ? 'Remettre les looks en mouvement' : 'Mettre en pause le mouvement des looks');

    /* ---------- Données ---------- */
    async function charger() {
        const [c, l] = await Promise.all([
            fetch(`${DONNEES}donnees/catalogue.json`).then((r) => { if (!r.ok) throw new Error(`catalogue : ${r.status}`); return r.json(); }),
            fetch(`${ICI}looks.json`).then((r) => { if (!r.ok) throw new Error(`looks : ${r.status}`); return r.json(); }),
        ]);
        if (l.en_ligne !== true && !ESSAI) return;     // pas encore validée pour la production : rien n'est montré
        cat = c;
        parRef = new Map(cat.articles.map((a) => [a.s, a]));
        /* une pièce absente du catalogue (retirée de la vente) est ôtée du look ; un look sans pièce n'est pas montré */
        looks = l.looks.filter((look) => !look.masque).map((look) => ({
            ...look,
            pieces: look.pieces.map((p) => {
                const a = parRef.get(p.s);
                if (!a) return null;
                const ci = Math.max(0, a.c.findIndex((x) => x.l === p.c));
                return { a, ci, c: a.c[ci] };
            }).filter(Boolean),
        })).filter((look) => look.pieces.length);
    }

    /* ---------- La section ---------- */
    const imagePiece = ({ a, c }) => (a.k === 'chaussures' && c.j ? c.j : c.i);
    function section() {
        const s = document.createElement('section');
        s.className = `bloc looks${enPause ? ' en-pause' : ''}`;
        s.id = 'looks';
        s.setAttribute('aria-labelledby', 't-looks');
        s.innerHTML = `
 <div class="tete voile"><h2 id="t-looks">Les looks</h2><button type="button" class="looks-pause" data-pause="${enPause}" aria-label="${libellePause()}">${ICONE_PAUSE}</button></div>
 <div class="looks-piste" data-glisse>${looks.map((look) => {
        const total = look.pieces.reduce((t, p) => t + prixVente(p.a), 0);
        const fixe = look.video === false || economie();      // pas de vidéo : la photo respire
        /* la photo d'une pièce mène à son article ; le reste de la tuile ouvre le look complet */
        const vignettes = look.pieces.map((p) => `<a class="look-piece" href="${lienArticle(p.a.s, p.ci)}" aria-label="${esc(p.a.n)}, ${esc(p.c.l)} : voir l'article"><img data-src="${photo(imagePiece(p), 'p')}" alt="" decoding="async" width="240" height="360"></a>`).join('');
        return `<div class="look voile${fixe ? ' fixe' : ''}" data-look="${esc(look.id)}">
  <button type="button" class="look-ouvrir" aria-label="${esc(look.nom)} : voir le look complet, ${pluriel(look.pieces.length, 'pièce')}"><span class="look-nom">${esc(look.nom)}</span><span class="look-suite">${pluriel(look.pieces.length, 'pièce')} · ${prix(total)}</span></button>
  <span class="look-cadre"><span class="look-vue"><img src="${affiche(look.id, 480)}" srcset="${affiche(look.id, 480)} 480w, ${affiche(look.id, 720)} 720w" sizes="(max-width:480px) 62vw, (max-width:991px) 42vw, (max-width:1199px) 25vw, 20vw" alt="" loading="lazy" decoding="async" width="480" height="854"></span><span class="look-pieces"><span class="look-vignettes">${vignettes}</span><button type="button" class="look-voir" tabindex="-1" aria-hidden="true"><span>Voir le look complet</span><svg viewBox="0 0 18 10" aria-hidden="true"><path d="M0 5h16.5M12.5 1l4 4-4 4"/></svg></button></span></span>
 </div>`;
    }).join('')}</div>`;
        return s;
    }

    /* Vidéo d'une tuile : posée à l'approche de l'écran, en 720p seulement si la tuile en a vraiment besoin */
    const aVideo = (id) => (looks.find((l) => l.id === id) || {}).video !== false;
    function poserVideo(tuile) {
        if (tuile.querySelector('video') || sansVideo() || !aVideo(tuile.dataset.look)) return null;
        const cadre = tuile.querySelector('.look-vue');
        const taille = cadre.clientWidth * (window.devicePixelRatio || 1) > 700 ? 720 : 480;
        const v = document.createElement('video');
        v.muted = true;
        v.defaultMuted = true;
        v.loop = true;
        v.playsInline = true;
        v.preload = 'metadata';
        v.setAttribute('muted', '');
        v.setAttribute('playsinline', '');
        v.setAttribute('disablepictureinpicture', '');
        v.setAttribute('aria-hidden', 'true');
        v.tabIndex = -1;
        v.src = video(tuile.dataset.look, taille);      // l'image d'attente est déjà dessous : pas de poster en double
        v.addEventListener('playing', () => v.classList.add('joue'));
        v.addEventListener('error', () => {           // vidéo absente ou illisible : la photo respire à sa place
            v.remove();
            tuile.classList.add('fixe');
        });
        cadre.append(v);
        return v;
    }

    const visibles = new Set();
    function lire(v) {
        if (!v || enPause || document.hidden || sansVideo()) return;
        const essai = v.play();
        if (essai && essai.catch) essai.catch(() => { /* lecture refusée (mode économie) : l'image reste */ });
    }

    let approche = null;
    let vue = null;
    function suivre(s) {
        for (const o of [approche, vue]) if (o) o.disconnect();
        visibles.clear();
        const tuiles = [...s.querySelectorAll('.look')];
        if (!('IntersectionObserver' in window)) {
            for (const el of s.querySelectorAll('.voile')) el.classList.remove('voile');
            return;
        }
        /* apparition, comme les blocs du site */
        const voile = new IntersectionObserver((entrees) => {
            for (const e of entrees) {
                if (!e.isIntersecting) continue;
                e.target.classList.remove('voile');
                voile.unobserve(e.target);
            }
        }, { rootMargin: '0px 0px -5% 0px' });
        for (const el of s.querySelectorAll('.voile')) voile.observe(el);
        approche = new IntersectionObserver((entrees) => {
            for (const e of entrees) {
                if (!e.isIntersecting) continue;
                poserVideo(e.target);
                approche.unobserve(e.target);
            }
        }, { rootMargin: '300px 400px' });
        /* une vidéo joue quand le quart de sa tuile au moins est à l'écran */
        vue = new IntersectionObserver((entrees) => {
            for (const e of entrees) {
                const dedans = e.isIntersecting && e.intersectionRatio >= 0.25;
                const v = e.target.querySelector('video') || (dedans ? poserVideo(e.target) : null);
                e.target.classList.toggle('en-vue', dedans);
                if (dedans) {
                    visibles.add(e.target);
                    lire(v);
                } else {
                    visibles.delete(e.target);
                    if (v) v.pause();
                }
            }
        }, { threshold: [0, 0.25] });
        for (const t of tuiles) {
            approche.observe(t);
            vue.observe(t);
        }
    }

    function basculerPause(bouton) {
        enPause = !enPause;
        memoire.ecrire(enPause);
        bouton.dataset.pause = String(enPause);
        bouton.setAttribute('aria-label', libellePause());
        const s = bouton.closest('#looks');
        if (s) s.classList.toggle('en-pause', enPause);
        for (const t of document.querySelectorAll('#looks .look')) {
            const v = t.querySelector('video') || (!enPause && visibles.has(t) ? poserVideo(t) : null);
            if (!v) continue;
            if (enPause) v.pause();
            else if (visibles.has(t)) lire(v);
        }
    }

    /* ---------- Le tiroir « Le look » ---------- */
    function corpsLook(look) {
        const total = look.pieces.reduce((t, p) => t + prixVente(p.a), 0);
        const media = sansVideo() || enPause || look.video === false
            ? `<img src="${affiche(look.id, 480)}" alt="" decoding="async">`
            : `<video src="${video(look.id, 480)}" poster="${affiche(look.id, 480)}" muted loop playsinline autoplay disablepictureinpicture aria-hidden="true" tabindex="-1"></video>`;
        const pieces = look.pieces.map(({ a, ci, c }) => {
            const lien = lienArticle(a.s, ci);
            const chaussure = a.k === 'chaussures';
            const image = chaussure && c.j ? c.j : c.i;
            const solde = a.o && a.o < a.p;
            const tailles = (a.t || []).length > 1 ? `Tailles : ${a.t.map(esc).join(' · ')}` : (a.t && a.t[0] === 'TU' ? 'Taille unique' : `Taille : ${esc((a.t || [])[0] || '')}`);
            const cabine = JSON.stringify({ id: cat.articles.indexOf(a) + 1, name: a.n, image: photo(c.i, 'p'), sku: a.s });
            return `<li class="lk-piece">
  <a class="cadre" href="${lien}" tabindex="-1" aria-hidden="true"><img src="${photo(image, 'p')}" alt="" loading="lazy" decoding="async" width="240" height="360"></a>
  <div>
   <a class="nom" href="${lien}">${esc(a.n)}</a>
   <p class="lk-couleur">${esc(c.l)}</p>
   <p class="prix">${solde ? `<span class="solde">${prix(a.o)}</span><s><span class="sr">au lieu de </span>${prix(a.p)}</s>` : `<span>${prix(a.p)}</span>`}</p>
   <p class="lk-tailles">${tailles}</p>
   <p class="lk-actions"><a class="lien" href="${lien}">Voir l'article</a><button type="button" class="lien essai-lien" data-vto-product="${esc(cabine)}" aria-label="Essayer ${esc(a.n)} en cabine d'essayage">${ICONE_CABINE}<span>Essayer</span></button></p>
  </div>
 </li>`;
        }).join('');
        return `<div class="lk">
 <div class="lk-tete">
  <div class="lk-media">${media}</div>
  <div>
   <p class="lk-nom">${esc(look.nom)}</p>
   <p class="lk-compte note">${pluriel(look.pieces.length, 'pièce')} du catalogue</p>
   <p class="lk-total"><span>Le look complet</span><b>${prix(total)}</b></p>
  </div>
 </div>
 <ul class="lk-pieces">${pieces}</ul>
 <p class="note lk-mention">Mannequin et vidéo créés par IA à partir des photos de nos articles. Prix et tailles du catalogue.</p>
</div>`;
    }

    function ouvrirLook(id) {
        const look = looks.find((l) => l.id === id);
        const tiroir = document.getElementById('tiroir');
        if (!look || !tiroir) return;
        if (tiroir.open) tiroir.close();
        tiroir.className = 'ample';                 // pas « look » : c'est la classe des tuiles
        tiroir.dataset.genre = 'look';
        document.getElementById('tiroir-titre').textContent = 'Le look';
        document.getElementById('tiroir-corps').innerHTML = corpsLook(look);
        decharger();                                // celle d'un look précédent n'est plus dans la page
        videoTiroir = tiroir.querySelector('.lk-media video');
        tiroir.showModal();
        tiroir.scrollTop = 0;
    }

    /* La vidéo du tiroir s'arrête et se décharge à la fermeture (croix, Échap, clic à côté, changement de page).
       app.js vide le tiroir à sa fermeture avant cet appel : la vidéo est donc gardée depuis l'ouverture. */
    function decharger() {
        const v = videoTiroir;
        if (!v || (v.isConnected && document.getElementById('tiroir').open)) return;    // encore à l'écran
        videoTiroir = null;
        v.pause();
        v.removeAttribute('src');
        v.load();
    }

    /* ---------- Pose sur l'accueil ---------- */
    function poser() {
        if (!looks.length || document.getElementById('looks')) return;
        const selection = document.getElementById('selection');
        if (!selection) return;                     // pas sur l'accueil
        const s = section();
        selection.after(s);
        suivre(s);
    }

    function ecouter() {
        const tiroir = document.getElementById('tiroir');
        if (tiroir) tiroir.addEventListener('close', decharger);
        document.addEventListener('click', (e) => {
            if (!(e.target instanceof Element)) return;
            const pause = e.target.closest('#looks .looks-pause');
            if (pause) {
                basculerPause(pause);
                return;
            }
            if (e.target.closest('#looks .look-piece')) return;       // la photo d'une pièce : le lien mène à l'article
            const tuile = e.target.closest('#looks .look');
            if (tuile && e.target.closest('.look-ouvrir, .look-pieces')) ouvrirLook(tuile.dataset.look);
        });
        /* les photos des pièces d'une tuile ne se chargent qu'au premier survol à la souris (ou au clavier) */
        const vignettes = (e) => {
            if (!(e.target instanceof Element) || (e.type === 'pointerover' && e.pointerType !== 'mouse')) return;
            const tuile = e.target.closest('#looks .look');
            if (!tuile || tuile.dataset.vignettes) return;
            tuile.dataset.vignettes = '1';
            for (const img of tuile.querySelectorAll('.look-vignettes img[data-src]')) {
                img.src = img.dataset.src;
                img.removeAttribute('data-src');
            }
        };
        document.addEventListener('pointerover', vignettes);
        document.addEventListener('focusin', vignettes);
        document.addEventListener('visibilitychange', () => {
            for (const t of document.querySelectorAll('#looks .look')) {
                const v = t.querySelector('video');
                if (!v) continue;
                if (document.hidden) v.pause();
                else if (visibles.has(t)) lire(v);
            }
        });
        const majMouvement = () => {
            RACINE.classList.toggle('looks-sans-mouvement', moinsDeMouvement.matches);     // rien ne bouge : pas de bouton
            if (!sansVideo()) return;
            for (const v of document.querySelectorAll('#looks video')) {
                v.pause();
                v.classList.remove('joue');
            }
        };
        if (moinsDeMouvement.addEventListener) moinsDeMouvement.addEventListener('change', majMouvement);
        majMouvement();
        /* app.js redessine l'accueil (arrivée, retour, passage téléphone ou ordinateur) : la section revient */
        const main = document.getElementById('contenu');
        if (main) new MutationObserver(poser).observe(main, { childList: true });
    }

    charger().then(() => {
        ecouter();
        poser();
    }).catch((erreur) => console.error('looks :', erreur));
})();
