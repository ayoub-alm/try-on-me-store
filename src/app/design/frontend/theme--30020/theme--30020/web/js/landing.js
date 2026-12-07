/**
 * Home page motion (theme--30020):
 *  - manifesto words fill in from grey to black as the block scrolls through the screen;
 *  - category index: the hovered category's photo follows the cursor (pointer devices only);
 *  - editorial photo moves slower than the page (parallax);
 *  - sections fade up when they first enter the screen;
 *  - the fitting-room band opens the header's fitting room.
 * Everything is skipped (content stays fully visible) for visitors who prefer reduced motion.
 */
define(['domReady!'], function () {
    'use strict';

    var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var finePointer = window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches;

    function splitWords(el) {
        var words = el.textContent.trim().split(/\s+/);
        el.textContent = '';
        return words.map(function (word, i) {
            var span = document.createElement('span');
            span.className = 'zr-word';
            span.textContent = word;
            el.appendChild(span);
            if (i < words.length - 1) {
                el.appendChild(document.createTextNode(' '));
            }
            return span;
        });
    }

    function initFitting() {
        document.querySelectorAll('[data-zr-open-fitting]').forEach(function (btn) {
            var target = document.querySelector('[data-vto-open="fitting-room"]');
            if (!target) {
                btn.hidden = true;
                return;
            }
            btn.addEventListener('click', function () { target.click(); });
        });
    }

    function initIndex() {
        var index = document.querySelector('[data-zr-index]');
        if (!index || !finePointer || reduced) {
            return;
        }
        index.classList.add('is-live');
        index.addEventListener('mousemove', function (e) {
            var box = index.getBoundingClientRect();
            index.style.setProperty('--mx', (e.clientX - box.left) + 'px');
            index.style.setProperty('--my', (e.clientY - box.top) + 'px');
        });
    }

    return function () {
        initFitting();
        initIndex();

        if (reduced) {
            return;
        }

        var manifesto = document.querySelector('[data-zr-words]');
        var words = manifesto ? splitWords(manifesto) : [];
        var parallax = Array.prototype.slice.call(document.querySelectorAll('[data-zr-parallax]'));
        var ticking = false;

        if (manifesto) {
            manifesto.classList.add('is-split');
        }

        function update() {
            var vh = window.innerHeight;
            ticking = false;

            if (words.length) {
                var box = manifesto.getBoundingClientRect();
                // 0 when the text's top reaches 85% of the screen, 1 when its bottom reaches 45%.
                var p = (vh * 0.85 - box.top) / (box.height + vh * 0.4);
                var lit = Math.round(Math.max(0, Math.min(1, p)) * words.length);
                words.forEach(function (w, i) { w.classList.toggle('is-on', i < lit); });
            }

            parallax.forEach(function (el) {
                var frame = el.parentNode.getBoundingClientRect();
                if (frame.bottom < 0 || frame.top > vh) {
                    return;
                }
                // scale(1.18) leaves 9% spare on each side: never move further than 8%.
                var max = frame.height * 0.08;
                var shift = Math.max(-max, Math.min(max, (frame.top + frame.height / 2 - vh / 2) * -0.12));
                el.style.transform = 'translate3d(0,' + shift.toFixed(1) + 'px,0) scale(1.18)';
            });
        }

        function onScroll() {
            if (!ticking) {
                ticking = true;
                window.requestAnimationFrame(update);
            }
        }

        window.addEventListener('scroll', onScroll, { passive: true });
        window.addEventListener('resize', onScroll);
        update();

        if ('IntersectionObserver' in window) {
            var io = new IntersectionObserver(function (entries) {
                entries.forEach(function (entry) {
                    if (entry.isIntersecting) {
                        entry.target.classList.add('is-in');
                        io.unobserve(entry.target);
                    }
                });
            }, { rootMargin: '0px 0px -12% 0px' });
            document.querySelectorAll('.zr-index__link, .zr-tryon, .zr-editorial .mw-editorial__content, .mw-duo__item')
                .forEach(function (el, i) {
                    el.classList.add('zr-rise');
                    el.style.setProperty('--d', (i % 5) * 70 + 'ms');
                    io.observe(el);
                });
        }
    };
});
