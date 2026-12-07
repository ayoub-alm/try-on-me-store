/**
 * Zara-style header behaviour:
 *  - the theme menu (#ttr_menu) becomes a left side drawer opened by the burger button;
 *  - on category pages the filters column becomes a right side drawer opened by "Filtres";
 *  - "Se connecter" turns into "Mon compte" once the shopper is logged in;
 *  - html.zr-scrolled adds a thin line under the header after scrolling.
 */
define([
    'jquery',
    'Magento_Customer/js/customer-data',
    'domReady!'
], function ($, customerData) {
    'use strict';

    function closeButton(label, extraClass) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'zr-drawer__close' + (extraClass ? ' ' + extraClass : '');
        btn.setAttribute('aria-label', label);
        btn.innerHTML = '<span aria-hidden="true"></span>';
        return btn;
    }

    return function (config, header) {
        var html = document.documentElement;
        var menu = document.getElementById('ttr_menu');
        var sidebar = document.getElementById('ttr_sidebar_left');
        var backdrop = document.querySelector('[data-zr-backdrop]');
        var toggle = header.querySelector('[data-zr-menu-toggle]');
        var lastFocus = null;
        var menuClose = null;
        var filtersClose = null;

        function isOpen() {
            return html.classList.contains('zr-menu-open') || html.classList.contains('zr-filters-open');
        }

        function closeAll() {
            if (!isOpen()) {
                return;
            }
            html.classList.remove('zr-menu-open', 'zr-filters-open');
            backdrop.hidden = true;
            toggle.setAttribute('aria-expanded', 'false');
            if (lastFocus && lastFocus.focus) {
                lastFocus.focus();
            }
        }

        function open(kind) {
            lastFocus = document.activeElement;
            html.classList.remove('zr-menu-open', 'zr-filters-open');
            html.classList.add(kind === 'filters' ? 'zr-filters-open' : 'zr-menu-open');
            backdrop.hidden = false;
            toggle.setAttribute('aria-expanded', String(kind !== 'filters'));
            var focusTarget = kind === 'filters' ? filtersClose : menuClose;
            if (focusTarget) {
                window.setTimeout(function () { focusTarget.focus(); }, 50);
            }
        }

        /* ---------- menu drawer ---------- */
        if (menu) {
            menu.setAttribute('role', 'dialog');
            menu.setAttribute('aria-modal', 'true');
            menu.setAttribute('aria-label', 'Menu');
            menuClose = closeButton(config.closeLabel || 'Fermer');
            menuClose.addEventListener('click', closeAll);
            menu.insertBefore(menuClose, menu.firstChild);

            var top = document.querySelector('[data-zr-drawer-top]');
            var bottom = document.querySelector('[data-zr-drawer-bottom]');
            if (top) {
                top.hidden = false;
                menu.insertBefore(top, menuClose.nextSibling);
            }
            if (bottom) {
                bottom.hidden = false;
                menu.appendChild(bottom);
            }
            // In the drawer, parent categories are real links: sub-categories are always listed below them.
            menu.querySelectorAll('[data-toggle="dropdown"]').forEach(function (a) {
                a.removeAttribute('data-toggle');
            });
        }
        toggle.addEventListener('click', function () {
            if (html.classList.contains('zr-menu-open')) {
                closeAll();
            } else {
                open('menu');
            }
        });

        /* ---------- filters drawer (category / search pages) ---------- */
        if (sidebar && sidebar.querySelector('.filter-options, .filter-current')) {
            var toolbar = document.querySelector('.toolbar-products');
            if (toolbar) {
                html.classList.add('zr-has-filters');
                var filtersBtn = document.createElement('button');
                filtersBtn.type = 'button';
                filtersBtn.className = 'zr-filter-btn';
                filtersBtn.textContent = config.filtersLabel || 'Filtres';
                filtersBtn.addEventListener('click', function () { open('filters'); });
                toolbar.insertBefore(filtersBtn, toolbar.firstChild);

                filtersClose = closeButton(config.closeLabel || 'Fermer', 'zr-drawer__close--right');
                filtersClose.addEventListener('click', closeAll);
                sidebar.insertBefore(filtersClose, sidebar.firstChild);
                sidebar.setAttribute('role', 'dialog');
                sidebar.setAttribute('aria-modal', 'true');
                sidebar.setAttribute('aria-label', config.filtersLabel || 'Filtres');
            }
        }

        backdrop.addEventListener('click', closeAll);
        document.addEventListener('keydown', function (e) {
            if (e.key === 'Escape') {
                closeAll();
            }
        });

        /* ---------- grid view switcher (category / search pages) ----------
         * Two densities: "small" (4 columns on desktop, 2 on phones) and "big" (2 / 1).
         * The choice is remembered in the browser; a blocked storage just means no memory. */
        (function () {
            var bar = document.querySelector('.toolbar-products');
            var grid = document.querySelector('.products-grid .zr-feed');
            if (!bar || !grid) {
                return;
            }
            var KEY = 'zr_grid_view';
            var saved = null;
            try { saved = window.localStorage.getItem(KEY); } catch (e) { saved = null; }

            var wrap = document.createElement('div');
            wrap.className = 'zr-view';
            wrap.setAttribute('role', 'group');
            wrap.setAttribute('aria-label', config.viewLabel || 'Affichage');

            function make(view, label, cells) {
                var b = document.createElement('button');
                b.type = 'button';
                b.className = 'zr-view__btn zr-view__btn--' + view;
                b.setAttribute('aria-label', label);
                b.innerHTML = '<span aria-hidden="true">' + new Array(cells + 1).join('<i></i>') + '</span>';
                b.addEventListener('click', function () { set(view, true); });
                wrap.appendChild(b);
                return b;
            }
            var btnBig = make('big', config.viewBigLabel || 'Grandes photos', 2);
            var btnSmall = make('small', config.viewSmallLabel || 'Petites photos', 4);

            function set(view, remember) {
                grid.classList.toggle('zr-feed--big', view === 'big');
                btnBig.setAttribute('aria-pressed', String(view === 'big'));
                btnSmall.setAttribute('aria-pressed', String(view !== 'big'));
                if (remember) {
                    try { window.localStorage.setItem(KEY, view); } catch (e) { /* storage unavailable */ }
                }
            }
            set(saved === 'big' ? 'big' : 'small', false);

            var sorter = bar.querySelector('.toolbar-sorter');
            bar.insertBefore(wrap, sorter ? sorter.nextSibling : null);
        }());

        /* ---------- account label ---------- */
        var account = header.querySelector('[data-zr-account]');
        if (account) {
            var customer = customerData.get('customer');
            var syncAccount = function (data) {
                account.textContent = data && data.firstname ? config.accountLabel : config.loginLabel;
            };
            syncAccount(customer());
            customer.subscribe(syncAccount);
        }

        /* ---------- feed items fade in while scrolling ---------- */
        var feedItems = document.querySelectorAll('.zr-feed__item');
        var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (feedItems.length && 'IntersectionObserver' in window && !reduceMotion) {
            var observer = new IntersectionObserver(function (entries) {
                entries.forEach(function (entry) {
                    if (entry.isIntersecting) {
                        entry.target.classList.add('is-visible');
                        observer.unobserve(entry.target);
                    }
                });
            }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
            feedItems.forEach(function (item) {
                var box = item.getBoundingClientRect();
                if (box.top < window.innerHeight) {
                    return; // already on screen: never hide it
                }
                item.classList.add('zr-reveal');
                observer.observe(item);
            });
        }

        /* ---------- header line after scrolling ---------- */
        var onScroll = function () {
            html.classList.toggle('zr-scrolled', window.scrollY > 4);
        };
        window.addEventListener('scroll', onScroll, { passive: true });
        onScroll();
    };
});
