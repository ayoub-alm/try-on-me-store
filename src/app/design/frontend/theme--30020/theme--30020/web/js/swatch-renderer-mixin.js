/**
 * Product page swatches, like marwa.com: the first colour in stock is selected on arrival (so the
 * gallery, price and stock show a real variant), and a size is selected when only one is available.
 * Category listings are not changed.
 */
define(['jquery'], function ($) {
    'use strict';

    return function (SwatchRenderer) {
        $.widget('mage.SwatchRenderer', SwatchRenderer, {
            _RenderControls: function () {
                this._super();

                if (this.inProductList) {
                    return;
                }
                this.element.find('.' + this.options.classes.attributeClass).each(function () {
                    var $attribute = $(this),
                        $available,
                        isColor;

                    if ($attribute.attr('data-option-selected')) {
                        return; // already chosen (URL parameters, back button...)
                    }
                    $available = $attribute.find('.swatch-option:not(.disabled)');
                    isColor = $attribute.attr('data-attribute-code') === 'color';
                    if ($available.length && (isColor || $available.length === 1)) {
                        $available.first().trigger('click');
                    }
                });
            }
        });

        return $.mage.SwatchRenderer;
    };
});
