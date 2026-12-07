/**
 * Search overlay (marwa.com style).
 *  - Opens from any [data-mw-search-open] element (the header search field opens it on focus / click);
 *  - before typing: recent searches (kept in this browser), popular searches, recommended products carousel;
 *  - while typing: instant product results + matching categories (debounced, previous request cancelled);
 *  - Enter or "Voir tous les résultats" goes to the full results page; Escape / backdrop / X closes.
 */
define(['domReady!'], function () {
    'use strict';

    var STORAGE_KEY = 'mw_recent_searches';
    var MAX_RECENT = 6;

    function format(text, value) {
        return String(text).replace('%1', value);
    }

    function el(tag, className, text) {
        var node = document.createElement(tag);

        if (className) {
            node.className = className;
        }
        if (text !== undefined && text !== null) {
            node.textContent = text;
        }
        return node;
    }

    return function (config, root) {
        var html = document.documentElement,
            input = root.querySelector('.mws__input'),
            form = root.querySelector('.mws__form'),
            clearBtn = root.querySelector('[data-mws-clear]'),
            recentBox = root.querySelector('[data-mws-recent]'),
            chips = root.querySelector('[data-mws-chips]'),
            suggestBox = root.querySelector('[data-mws-suggest]'),
            suggestList = root.querySelector('[data-mws-suggest-list]'),
            title = root.querySelector('[data-mws-title]'),
            allLink = root.querySelector('[data-mws-all]'),
            status = root.querySelector('[data-mws-status]'),
            track = root.querySelector('[data-mws-track]'),
            prev = root.querySelector('[data-mws-prev]'),
            next = root.querySelector('[data-mws-next]'),
            labels = config.labels || {},
            recommended = null,
            controller = null,
            timer = null,
            lastFocus = null,
            lastQuery = null,
            cache = {};

        // The overlay must sit above the sticky header and the theme wrappers.
        document.body.appendChild(root);

        /* ---------- recent searches ---------- */
        function readRecent() {
            try {
                var list = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || '[]');

                return Array.isArray(list) ? list.filter(function (t) { return typeof t === 'string' && t; }) : [];
            } catch (e) {
                return [];
            }
        }

        function writeRecent(list) {
            try {
                window.localStorage.setItem(STORAGE_KEY, JSON.stringify(list.slice(0, MAX_RECENT)));
            } catch (e) { /* storage unavailable: no memory */ }
        }

        function remember(term) {
            term = (term || '').trim();
            if (term.length < config.minLength) {
                return;
            }
            writeRecent([term].concat(readRecent().filter(function (t) {
                return t.toLowerCase() !== term.toLowerCase();
            })));
        }

        function renderRecent() {
            var list = readRecent();

            chips.innerHTML = '';
            list.forEach(function (term) {
                var li = el('li', 'mws__chip'),
                    pick = el('button', 'mws__chip-term', term),
                    remove = el('button', 'mws__chip-remove');

                pick.type = 'button';
                pick.addEventListener('click', function () {
                    setQuery(term, true);
                });
                remove.type = 'button';
                remove.setAttribute('aria-label', format(labels.remove || 'Supprimer « %1 »', term));
                remove.addEventListener('click', function () {
                    writeRecent(readRecent().filter(function (t) { return t !== term; }));
                    renderRecent();
                    input.focus();
                });
                li.appendChild(pick);
                li.appendChild(remove);
                chips.appendChild(li);
            });
            recentBox.hidden = list.length === 0;
        }

        /* ---------- product cards ---------- */
        function card(p) {
            var li = el('li', 'mws__card'),
                a = el('a', 'mws__card-link'),
                media = el('span', 'mws__card-media'),
                img = el('img'),
                info = el('span', 'mws__card-info'),
                prices = el('span', 'mws__card-prices');

            a.href = p.url;
            img.src = p.image;
            img.alt = '';
            img.loading = 'lazy';
            img.width = 420;
            img.height = 630;
            media.appendChild(img);
            if (p.tryOn) {
                // Same data attribute as the listing badges: Marwa_VirtualTryOn opens the fitting room on click.
                var badge = el('span', 'mws__tryon');

                badge.setAttribute('role', 'button');
                badge.setAttribute('tabindex', '0');
                badge.setAttribute('data-vto-product', p.tryOn);
                badge.setAttribute('aria-label', format(labels.tryOnLabel || 'Essayer %1', p.name));
                badge.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v4M12 17v4M3 12h4M17 12h4"/></svg>';
                badge.appendChild(el('span', '', labels.tryOn || 'Try-On'));
                media.appendChild(badge);
            }
            if (p.discount) {
                media.appendChild(el('span', 'mws__card-discount', '-' + p.discount + '%'));
            }
            info.appendChild(el('span', 'mws__card-name', p.name));
            if (p.oldPrice) {
                prices.appendChild(el('s', 'mws__card-old', p.oldPrice));
            }
            prices.appendChild(el('span', p.oldPrice ? 'mws__card-price mws__card-price--sale' : 'mws__card-price', p.price));
            info.appendChild(prices);
            a.appendChild(media);
            a.appendChild(info);
            a.addEventListener('click', function (e) {
                if (e.target.closest('[data-vto-product]')) {
                    // The badge opens the fitting room (Marwa_VirtualTryOn listens on document) instead of the page.
                    e.preventDefault();
                    close();
                    return;
                }
                remember(input.value);
            });
            li.appendChild(a);
            return li;
        }

        function renderProducts(products, asGrid) {
            track.innerHTML = '';
            track.scrollLeft = 0;
            track.classList.toggle('mws__track--grid', !!asGrid);
            products.forEach(function (p) {
                track.appendChild(card(p));
            });
            updateArrows();
        }

        function updateArrows() {
            var scrollable = !track.classList.contains('mws__track--grid') && track.scrollWidth > track.clientWidth + 4;

            prev.hidden = !scrollable;
            next.hidden = !scrollable;
            if (scrollable) {
                prev.disabled = track.scrollLeft <= 2;
                next.disabled = track.scrollLeft + track.clientWidth >= track.scrollWidth - 2;
            }
        }

        function scrollTrack(direction) {
            track.scrollBy({ left: direction * Math.max(track.clientWidth * 0.8, 200), behavior: 'smooth' });
        }

        /* ---------- states ---------- */
        function showRecommended() {
            lastQuery = '';
            root.classList.remove('is-searching', 'is-empty');
            title.textContent = labels.recommended || 'Produits recommandés';
            allLink.hidden = true;
            suggestBox.hidden = true;
            status.textContent = '';
            if (recommended) {
                renderProducts(recommended.products || [], false);
                return;
            }
            fetchJson(config.suggestUrl).then(function (data) {
                recommended = data;
                if (lastQuery === '') {
                    renderProducts(data.products || [], false);
                }
            }).catch(function () { /* keep the overlay usable without recommendations */ });
        }

        function showResults(data) {
            var count = data.total || 0;

            root.classList.add('is-searching');
            root.classList.toggle('is-empty', !data.products.length);
            title.textContent = format(labels.results || 'Résultats pour « %1 »', data.query);
            allLink.href = data.resultsUrl;
            allLink.textContent = format(labels.all || 'Voir tous les résultats (%1)', count);
            allLink.hidden = !data.products.length;
            suggestList.innerHTML = '';
            (data.suggestions || []).forEach(function (s) {
                var li = el('li'),
                    a = el('a', '', s.label);

                a.href = s.url;
                li.appendChild(a);
                suggestList.appendChild(li);
            });
            suggestBox.hidden = !(data.suggestions || []).length;
            if (data.products.length) {
                status.textContent = '';
                renderProducts(data.products, true);
            } else {
                track.innerHTML = '';
                updateArrows();
                status.textContent = format(labels.empty || 'Aucun résultat pour « %1 ».', data.query) + ' ' + (labels.emptyHint || '');
            }
        }

        function fetchJson(url) {
            if (controller) {
                controller.abort();
            }
            controller = 'AbortController' in window ? new AbortController() : null;
            return fetch(url, {
                credentials: 'same-origin',
                headers: { 'X-Requested-With': 'XMLHttpRequest', 'Accept': 'application/json' },
                signal: controller ? controller.signal : undefined
            }).then(function (res) {
                if (!res.ok) {
                    throw new Error('HTTP ' + res.status);
                }
                return res.json();
            });
        }

        function runSearch(query) {
            var url;

            query = query.trim();
            if (query === lastQuery) {
                return;
            }
            if (query.length < config.minLength) {
                showRecommended();
                return;
            }
            lastQuery = query;
            if (cache[query.toLowerCase()]) {
                showResults(cache[query.toLowerCase()]);
                return;
            }
            root.classList.add('is-loading');
            url = config.suggestUrl + (config.suggestUrl.indexOf('?') < 0 ? '?' : '&') + 'q=' + encodeURIComponent(query);
            fetchJson(url).then(function (data) {
                cache[query.toLowerCase()] = data;
                if (query === lastQuery) {
                    showResults(data);
                }
            }).catch(function (e) {
                if (e && e.name === 'AbortError') {
                    return;
                }
                status.textContent = labels.error || '';
            }).then(function () {
                if (query === lastQuery) {
                    root.classList.remove('is-loading');
                }
            });
        }

        function setQuery(value, immediate) {
            input.value = value;
            clearBtn.hidden = value === '';
            input.focus();
            window.clearTimeout(timer);
            if (immediate) {
                runSearch(value);
            } else {
                timer = window.setTimeout(function () { runSearch(value); }, 220);
            }
        }

        /* ---------- open / close ---------- */
        function open(initial) {
            if (!root.hidden) {
                input.focus();
                return;
            }
            lastFocus = document.activeElement;
            root.hidden = false;
            html.classList.add('mws-open');
            renderRecent();
            input.value = initial || '';
            clearBtn.hidden = !input.value;
            input.focus(); // synchronous: keeps the phone keyboard open
            window.requestAnimationFrame(function () {
                root.classList.add('is-open');
            });
            lastQuery = null;
            if (input.value.trim().length >= config.minLength) {
                runSearch(input.value);
            } else {
                showRecommended();
            }
        }

        function close() {
            if (root.hidden) {
                return;
            }
            root.classList.remove('is-open');
            html.classList.remove('mws-open');
            window.setTimeout(function () {
                root.hidden = true;
            }, 250);
            if (lastFocus && lastFocus.focus && !lastFocus.hasAttribute('data-mw-search-open')) {
                lastFocus.focus();
            }
        }

        /* ---------- events ---------- */
        document.addEventListener('focusin', function (e) {
            var opener = e.target.closest && e.target.closest('[data-mw-search-open]');

            if (opener && root.hidden) {
                open(opener.value || '');
                opener.blur();
            }
        });
        document.addEventListener('click', function (e) {
            var opener = e.target.closest('[data-mw-search-open]');

            if (opener) {
                e.preventDefault();
                open(opener.value || '');
            }
        });
        root.addEventListener('click', function (e) {
            var term = e.target.closest('[data-mws-term]');

            if (e.target.closest('[data-mws-close]')) {
                close();
            } else if (term) {
                e.preventDefault();
                setQuery(term.getAttribute('data-mws-term'), true);
            }
        });
        document.addEventListener('keydown', function (e) {
            if (root.hidden) {
                return;
            }
            if (e.key === 'Escape') {
                e.preventDefault();
                close();
            } else if (e.key === 'Tab') { // keep the keyboard inside the overlay
                var focusable = Array.prototype.filter.call(
                    root.querySelectorAll('a[href]:not([hidden]), button:not([hidden]):not([disabled]), input, [tabindex="0"]'),
                    function (node) { return node.offsetParent !== null; }
                );
                if (!focusable.length) {
                    return;
                }
                if (e.shiftKey && document.activeElement === focusable[0]) {
                    e.preventDefault();
                    focusable[focusable.length - 1].focus();
                } else if (!e.shiftKey && document.activeElement === focusable[focusable.length - 1]) {
                    e.preventDefault();
                    focusable[0].focus();
                }
            }
        });
        input.addEventListener('input', function () {
            setQuery(input.value, false);
        });
        form.addEventListener('submit', function (e) {
            if (input.value.trim().length < 1) {
                e.preventDefault();
                return;
            }
            remember(input.value);
        });
        clearBtn.addEventListener('click', function () {
            setQuery('', true);
        });
        root.querySelector('[data-mws-recent-clear]').addEventListener('click', function () {
            writeRecent([]);
            renderRecent();
            input.focus();
        });
        allLink.addEventListener('click', function () {
            remember(input.value);
        });
        prev.addEventListener('click', function () { scrollTrack(-1); });
        next.addEventListener('click', function () { scrollTrack(1); });
        track.addEventListener('scroll', updateArrows, { passive: true });
        window.addEventListener('resize', updateArrows);

        // Search terms typed on the results page are remembered too.
        if (document.body.classList.contains('catalogsearch-result-index')) {
            remember(new URLSearchParams(window.location.search).get('q') || '');
        }
    };
});
