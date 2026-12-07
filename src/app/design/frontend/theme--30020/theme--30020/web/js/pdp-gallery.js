/**
 * Round thumbnails stacked over the left side of the product photo (marwa.com style), drawn from the
 * Magento gallery (fotorama) data. Rebuilt whenever the gallery images change, e.g. when a colour
 * swatch is selected. On phones they become small dots under the photo (css/pdp.css).
 */
define(['jquery'], function ($) {
    'use strict';

    return function (placeholder) {
        var $placeholder = $(placeholder),
            nav = document.createElement('div'),
            signature = '',
            fotorama = null;

        nav.className = 'mw-gal-nav';
        nav.setAttribute('aria-label', 'Photos');
        nav.hidden = true;
        placeholder.parentNode.insertBefore(nav, placeholder.nextSibling);

        function markActive() {
            var index = fotorama ? fotorama.activeIndex : 0;

            Array.prototype.forEach.call(nav.children, function (btn, i) {
                btn.classList.toggle('is-active', i === index);
                btn.setAttribute('aria-current', i === index ? 'true' : 'false');
            });
        }

        function build() {
            var data = (fotorama && fotorama.data) || [],
                sig = data.map(function (item) {
                    return item.thumb || item.img;
                }).join('|');

            if (sig === signature) {
                markActive();
                return;
            }
            signature = sig;
            nav.innerHTML = '';
            nav.hidden = data.length < 2;
            data.forEach(function (item, i) {
                var btn = document.createElement('button'),
                    img = document.createElement('img');

                btn.type = 'button';
                btn.className = 'mw-gal-nav__item';
                btn.setAttribute('aria-label', 'Photo ' + (i + 1) + ' / ' + data.length);
                img.src = item.thumb || item.img;
                img.alt = '';
                img.loading = 'lazy';
                btn.appendChild(img);
                btn.addEventListener('click', function () {
                    fotorama.show({ index: i });
                });
                nav.appendChild(btn);
            });
            markActive();
        }

        function attach() {
            var api = $placeholder.data('gallery'),
                $fotorama;

            if (!api || !api.fotorama || fotorama) {
                return;
            }
            fotorama = api.fotorama;
            $fotorama = $placeholder.find('[data-gallery-role="gallery"]');
            $fotorama.on('fotorama:show fotorama:showend fotorama:load fotorama:ready', build);
            build();
        }

        $placeholder.on('gallery:loaded', attach);
        attach();
    };
});
