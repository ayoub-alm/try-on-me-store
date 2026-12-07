/**
 * Product page (marwa.com style):
 *  - Détails / Matières accordions (one open at a time);
 *  - side panels "Détails de livraison" and "Guide des tailles" ([data-mw-panel-open="id"]);
 *  - round thumbnails over the left of the photo (js/pdp-gallery).
 * Started once by Magento_Catalog::product/view/mw-accordion.phtml.
 */
define([
    'jquery',
    'js/pdp-gallery',
    'domReady!'
], function ($, pdpGallery) {
    'use strict';

    var started = false;

    function accordions() {
        document.querySelectorAll('[data-mw-accordion]').forEach(function (acc) {
            acc.addEventListener('click', function (e) {
                var btn = e.target.closest('.mw-acc__btn'),
                    wasOpen;

                if (!btn) {
                    return;
                }
                wasOpen = btn.getAttribute('aria-expanded') === 'true';
                acc.querySelectorAll('.mw-acc__btn').forEach(function (other) {
                    other.setAttribute('aria-expanded', 'false');
                    document.getElementById(other.getAttribute('aria-controls')).hidden = true;
                });
                if (!wasOpen) {
                    btn.setAttribute('aria-expanded', 'true');
                    document.getElementById(btn.getAttribute('aria-controls')).hidden = false;
                }
            });
        });
    }

    function panels() {
        var html = document.documentElement,
            opened = null,
            lastFocus = null;

        // Panels are rendered inside the sticky info column: move them to <body> so they cover the page.
        document.querySelectorAll('.mw-panel').forEach(function (panel) {
            document.body.appendChild(panel);
        });

        function close() {
            if (!opened) {
                return;
            }
            var panel = opened;

            opened = null;
            panel.classList.remove('is-open');
            html.classList.remove('mw-panel-open');
            window.setTimeout(function () {
                panel.hidden = true;
            }, 300);
            if (lastFocus && lastFocus.focus) {
                lastFocus.focus();
            }
        }

        function open(panel, trigger) {
            close();
            lastFocus = trigger || document.activeElement;
            opened = panel;
            panel.hidden = false;
            html.classList.add('mw-panel-open');
            window.requestAnimationFrame(function () {
                window.requestAnimationFrame(function () {
                    panel.classList.add('is-open');
                    var btn = panel.querySelector('.mw-panel__close');

                    if (btn) {
                        btn.focus();
                    }
                });
            });
        }

        document.addEventListener('click', function (e) {
            var trigger = e.target.closest('[data-mw-panel-open]'),
                panel;

            if (trigger) {
                panel = document.getElementById(trigger.getAttribute('data-mw-panel-open'));
                if (panel) {
                    e.preventDefault();
                    open(panel, trigger);
                }
                return;
            }
            if (opened && e.target.closest('[data-mw-panel-close]')) {
                e.preventDefault();
                close();
            }
        });
        document.addEventListener('keydown', function (e) {
            if (e.key === 'Escape') {
                close();
            }
        });
    }

    return function () {
        if (started) {
            return;
        }
        started = true;
        accordions();
        panels();
        document.querySelectorAll('[data-gallery-role="gallery-placeholder"]').forEach(function (el) {
            pdpGallery(el);
        });
    };
});
